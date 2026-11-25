package kr.itgo;

import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class TerminalService {
  static final List<String> REASONS =
      List.of(
          "USED",
          "NOT_OWNER",
          "WRONG_SHOP",
          "EXPIRED",
          "BELOW_MINIMUM",
          "ALREADY_USED",
          "NOT_CONFIRMED",
          "IN_USE",
          "VOIDED");
  final JdbcTemplate db;
  private final CouponLedger ledger;
  private final MerchantFunding funding;

  private final TransactionTemplate writes;
  private final TransactionTemplate snapshots;

  TerminalService(JdbcTemplate db, CouponLedger ledger, PlatformTransactionManager transactions, MerchantFunding funding) {
    this.db = db;
    this.ledger = ledger;
    this.funding = funding;
    writes = new TransactionTemplate(transactions);
    snapshots = new TransactionTemplate(transactions);
    snapshots.setReadOnly(true);
    snapshots.setIsolationLevel(Isolation.REPEATABLE_READ.value());
  }

  record Order(UUID order, String code, int gross) {}

  static String reference(int shop, UUID order) {
    return CouponLedger.hash("itgo:pos:v1:" + shop + ":" + order);
  }

  @Transactional
  public void accept(int shop, Order order) {
    if (order.order() == null
        || order.code() == null
        || !order.code().matches("ITGO1-[A-F0-9]{20}")
        || order.gross() < 1
        || order.gross() > 10000000)
      throw new ApiProblem(400, "ORDER_INVALID", "쿠폰 코드와 매장 주문 금액을 확인해 주세요.");
    var fingerprint = Access.digest(order.code());
    TravelService.lock(db, shop + ":" + order.order());
    var previous =
        db.queryForList(
            "select qr_hash,gross from pos_intent where shop=? and order_id=?",
            shop,
            order.order());
    if (!previous.isEmpty()) {
      var p = previous.getFirst();
      if (!fingerprint.equals(p.get("qr_hash"))
          || ((Number) p.get("gross")).intValue() != order.gross())
        throw new ApiProblem(409, "ORDER_CONFLICT", "같은 주문번호에 다른 요청이 들어왔어요.");
      return;
    }
    var tokens =
        db.queryForList(
            "select token from presentation where code_hash=? and expires>now()",
            Long.class,
            fingerprint);
    if (tokens.isEmpty())
      throw new ApiProblem(410, "QR_EXPIRED", "QR이 만료됐거나 올바르지 않아요. 새 QR을 요청해 주세요.");
    db.update(
        "insert into pos_intent(shop,order_id,token,qr_hash,gross) values(?,?,?,?,?)",
        shop,
        order.order(),
        tokens.getFirst(),
        fingerprint,
        order.gross());
  }

  public Map<String, Object> finish(int shop, UUID order) {
    var rows =
        db.queryForList(
            """
            select i.token,i.gross,i.finished,i.failure_code,i.check_legacy_receipt,g.wallet from pos_intent i join ticket t on t.token=i.token
            join pass p on p.id=t.pass join guest g on g.id=p.guest where i.shop=? and i.order_id=?
            """,
            shop,
            order);
    if (rows.isEmpty()) throw ApiProblem.missing();
    var row = rows.getFirst();
    if (Boolean.TRUE.equals(row.get("finished"))) return result(shop, order);
    if (row.get("failure_code") != null) throw CouponLedger.reverted();
    long token = ((Number) row.get("token")).longValue();
    int gross = (Integer) row.get("gross");
    CouponLedger.Receipt receipt;
    try {
      receipt =
          ledger.redeem(
              token,
              (String) row.get("wallet"),
              shop,
              gross,
              reference(shop, order),
              Boolean.TRUE.equals(row.get("check_legacy_receipt")));
    } catch (ApiProblem e) {
      if ("LEDGER_REVERTED".equals(e.code))
        db.update(
            "update pos_intent set failure_code=? where shop=? and order_id=? and not finished",
            e.code,
            shop,
            order);
      throw e;
    }
    writes.executeWithoutResult(
        status -> {
          if (Boolean.TRUE.equals(
              db.queryForObject(
                  "select finished from pos_intent where shop=? and order_id=? for update",
                  Boolean.class,
                  shop,
                  order))) return;
          db.update(
              """
              insert into redemption(id,shop,order_id,token,gross,discount,reason,tx,block_no,block_hash,log_index,created)
              values(?,?,?,?,?,?,?,?,?,?,?,?)
              """,
              UUID.randomUUID(),
              shop,
              order,
              token,
              gross,
              receipt.discount(),
              receipt.reason(),
              receipt.tx(),
              receipt.block(),
              receipt.blockHash(),
              receipt.logIndex(),
              Timestamp.from(receipt.time()));
          db.update("update pos_intent set finished=true where shop=? and order_id=?", shop, order);
        });
    return result(shop, order);
  }

  Map<String, Object> result(int shop, UUID order) {
    var rows =
        db.queryForList(
            "select"
                + " id,shop,order_id,token,gross,discount,reason,tx,block_no,block_hash,log_index,created"
                + " from redemption where shop=? and order_id=?",
            shop,
            order);
    if (rows.isEmpty()) throw ApiProblem.missing();
    var item = rows.getFirst();
    item.put("code", REASONS.get((int) item.get("reason")));
    return item;
  }

  boolean matchesChain(Map<String, Object> item) {
    int shop = (int) item.get("shop");
    UUID order = (UUID) item.get("order_id");
    var hash = (String) item.get("tx");
    var block = (String) item.get("block_hash");
    int index = (int) item.get("log_index");
    return ledger.verifyEvent(
            hash,
            block,
            ((Number) item.get("block_no")).longValue(),
            index,
            reference(shop, order),
            ((Number) item.get("token")).longValue(),
            shop,
            (int) item.get("reason"),
            (int) item.get("gross"),
            (int) item.get("discount"));
  }

  int chainId() {
    return ledger.deployment.chainId();
  }

  void attachInvestmentRecord(Map<String, Object> target, Map<String, Object> order) {
    if (((Number) order.get("reason")).intValue() != 0) return;
    var anchors =
        db.queryForList(
            """
            select destination_chain,registry,destination_tx,destination_block from growth_activity_receipt
            where shop=? and order_id=? and source_tx=? and source_block_hash=? and log_index=?
            """,
            order.get("shop"),
            order.get("order_id"),
            order.get("tx"),
            order.get("block_hash"),
            order.get("log_index"));
    if (!anchors.isEmpty()) target.put("anchor", anchors.getFirst());
  }

  private Map<String, Object> proofDetails(Map<String, Object> item) {
    var proof =
        new LinkedHashMap<String, Object>(
            Map.of(
                "verified",
                matchesChain(item),
                "network",
                ledger.networkName(),
                "chain_id",
                ledger.deployment.chainId(),
                "contract",
                ledger.deployment.contract(),
                "event",
                "TravelRedemption",
                "order_ref",
                reference((int) item.get("shop"), (UUID) item.get("order_id")),
                "receipt",
                item));
    attachInvestmentRecord(proof, item);
    return proof;
  }

  Map<String, Object> travelerReceipt(UUID guest, long token) {
    var rows =
        db.queryForList(
            """
            select r.* from ticket t join pass p on p.id=t.pass
            join redemption r on r.token=t.token and r.shop=t.shop and r.reason=0
            where p.guest=? and t.token=?
            """,
            guest,
            token);
    if (rows.isEmpty()) throw ApiProblem.missing();
    var item = rows.getFirst();
    var proof = new LinkedHashMap<>(proofDetails(item));
    var customerFields = new LinkedHashMap<String, Object>();
    for (String column :
        List.of(
            "token",
            "reason",
            "gross",
            "discount",
            "tx",
            "block_no",
            "block_hash",
            "log_index",
            "created")) {
      customerFields.put(column, item.get(column));
    }
    proof.put("receipt", customerFields);
    return proof;
  }

  record ProofSnapshot(Map<String, Object> item, List<Map<String, Object>> rows,
      long shopUses, long couponUses) {}

  public Map<String, Object> proof(int shop, UUID order) {
    var snapshot =
        snapshots.execute(
            status -> {
              var item = result(shop, order);
              var rows =
                  db.queryForList(
                      """
                      select distinct on (reason) * from redemption
                      where shop=? and token=? and reason in (0,5)
                      order by reason, (order_id=?) desc, block_no desc, log_index desc
                      """,
                      shop,
                      item.get("token"),
                      order);
              return db.queryForObject(
                  """
                  select count(*) as shop_uses, count(*) filter (where token=?) as coupon_uses
                  from redemption where shop=? and reason=0
                  """,
                  (result, index) -> new ProofSnapshot(item, rows,
                      result.getLong("shop_uses"), result.getLong("coupon_uses")),
                  item.get("token"), shop);
            });
    var proof = new LinkedHashMap<>(proofDetails(snapshot.item()));
    var history = new ArrayList<Map<String, Object>>();
    for (var row : snapshot.rows()) {
      boolean selected = order.equals(row.get("order_id"));
      history.add(Map.of("order_id", row.get("order_id"), "reason", row.get("reason"),
          "discount", row.get("discount"), "block_no", row.get("block_no"),
          "verified", selected ? proof.get("verified") : matchesChain(row)));
    }
    proof.put("history", history);
    proof.put("shop_uses", snapshot.shopUses());
    proof.put("coupon_uses", snapshot.couponUses());
    return proof;
  }

  Map<String, Object> usedOrders(int shop, UUID before) {
    String select =
        """
        select order_id,token,reason,gross,discount,tx,block_no,created
        from redemption where shop=? and reason=0
        """;
    String sort = " order by block_no desc,log_index desc limit 21";
    String cursor =
        """
        and (block_no,log_index) < (select block_no,log_index from redemption
                                    where shop=? and order_id=? and reason=0)
        """;
    var rows = before == null
        ? db.queryForList(select + sort, shop)
        : db.queryForList(select + cursor + sort, shop, shop, before);
    return Map.of(
        "orders", rows.subList(0, Math.min(20, rows.size())), "has_more", rows.size() > 20);
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public Map<String, Object> dashboard(int shop) {
    var totals =
        db.queryForMap(
            """
            select count(*) filter(where reason=0) as uses,count(*) filter(where reason<>0) as rejected,
            coalesce(sum(gross) filter(where reason=0),0) as gross, coalesce(sum(discount) filter(where reason=0),0) as discount
            from redemption where shop=?\
            """,
            shop);
    var logs =
        db.queryForList(
            """
            select order_id,token,reason,gross,discount,tx,block_no,created from redemption where shop=?
            order by block_no desc,log_index desc limit 40\
            """,
            shop);
    return Map.of(
        "shop",
        db.queryForMap("select * from shop where id=?", shop),
        "totals",
        totals,
        "logs",
        logs,
        "issued",
        db.queryForObject("select count(*) from ticket where shop=?", Long.class, shop),
        "months", funding.performance(shop),
        "funding", funding.latest(shop),
        "plan",
        db.queryForList("select purpose,amount,modified from growth_plan where shop=?", shop));
  }

  void plan(int shop, String purpose, long amount) {
    MerchantFunding.checkTerms(purpose, amount);
    db.update(
        """
        insert into growth_plan(shop,purpose,amount) values(?,?,?) on conflict(shop) do update
        set purpose=excluded.purpose,amount=excluded.amount,modified=now()\
        """,
        shop,
        purpose.trim(),
        amount);
  }
}
