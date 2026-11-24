package kr.itgo;

import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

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
  final CouponLedger ledger;

  TerminalService(JdbcTemplate db, CouponLedger ledger) {
    this.db = db;
    this.ledger = ledger;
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

  @Transactional
  public Map<String, Object> finish(int shop, UUID order) {
    TravelService.lock(db, shop + ":" + order);
    var rows =
        db.queryForList(
            """
            select i.token,i.gross,i.finished,g.wallet from pos_intent i join ticket t on t.token=i.token
            join pass p on p.id=t.pass join guest g on g.id=p.guest where i.shop=? and i.order_id=?\
            """,
            shop,
            order);
    if (rows.isEmpty()) throw ApiProblem.missing();
    var row = rows.getFirst();
    if (!Boolean.TRUE.equals(row.get("finished"))) {
      long token = ((Number) row.get("token")).longValue();
      int gross = (Integer) row.get("gross");
      var r = ledger.redeem(token, (String) row.get("wallet"), shop, gross, reference(shop, order));
      db.update(
          """
          insert into redemption(id,shop,order_id,token,gross,discount,reason,tx,block_no,block_hash,log_index,created)
          values(?,?,?,?,?,?,?,?,?,?,?,?)\
          """,
          UUID.randomUUID(),
          shop,
          order,
          token,
          gross,
          r.discount(),
          r.reason(),
          r.tx(),
          r.block(),
          r.blockHash(),
          r.logIndex(),
          Timestamp.from(r.time()));
      db.update("update pos_intent set finished=true where shop=? and order_id=?", shop, order);
    }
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

  Map<String, Object> proof(int shop, UUID order) {
    var item = result(shop, order);
    var hash = (String) item.get("tx");
    var block = (String) item.get("block_hash");
    int index = (int) item.get("log_index");
    boolean verified =
        ledger.verifyEvent(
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
    return Map.of(
        "verified",
        verified,
        "network",
        "로컬 EVM",
        "chain_id",
        ledger.deployment.chainId(),
        "contract",
        ledger.deployment.contract(),
        "event",
        "TravelRedemption",
        "order_ref",
        reference(shop, order),
        "receipt",
        item);
  }

  Map<String, Object> dashboard(int shop) {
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
        "plan",
        db.queryForList("select purpose,amount,modified from growth_plan where shop=?", shop));
  }

  void plan(int shop, String purpose, long amount) {
    if (purpose == null
        || purpose.trim().length() < 2
        || purpose.length() > 300
        || amount < 10000
        || amount > 1000000000L)
      throw new ApiProblem(400, "PLAN_INVALID", "사용 계획과 목표 금액을 확인해 주세요.");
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
