package kr.itgo;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class GrowthJourney {
  private final GiwaNetwork giwa;
  private final TravelService travel;
  private final TerminalService terminal;
  private final JdbcTemplate db;
  private final TransactionTemplate writes;

  GrowthJourney(
      GiwaNetwork giwa,
      TravelService travel,
      TerminalService terminal,
      JdbcTemplate db,
      PlatformTransactionManager tx) {
    this.giwa = giwa;
    this.travel = travel;
    this.terminal = terminal;
    this.db = db;
    this.writes = new TransactionTemplate(tx);
  }

  Map<String, Object> activity() {
    var rows =
        db.queryForList(
            """
            select r.*, count(*) over () as total_uses
            from redemption r where shop=2 and reason=0
            order by block_no desc, log_index desc limit 5
            """);
    var info = new LinkedHashMap<String, Object>();
    info.put("uses", rows.isEmpty() ? 0L : rows.getFirst().get("total_uses"));
    info.put(
        "recent",
        rows.stream()
            .map(row -> Map.of(
                "token", row.get("token"),
                "used_at", row.get("created"),
                "discount", row.get("discount")))
            .toList());
    if (!rows.isEmpty()) {
      var item = rows.getFirst();
      var evidence = new LinkedHashMap<String, Object>();
      evidence.put("tx", item.get("tx"));
      evidence.put("block", item.get("block_no"));
      evidence.put("discount", item.get("discount"));
      evidence.put("verified", terminal.matchesChain(item));
      evidence.put("chain", terminal.chainId());
      terminal.attachInvestmentRecord(evidence, item);
      info.put("evidence", evidence);
    }
    return info;
  }

  Map<String, Object> inspect(Access.Guest account, boolean grant) {
    var d = giwa.network;
    var snapshot = giwa.holding(account.wallet());
    var info = new LinkedHashMap<String, Object>();
    info.put("chain", d.chainId());
    info.put("units", d.units());
    info.put("eligible", snapshot.eligible());
    info.put("quantity", snapshot.quantity().toString());
    info.put("block", snapshot.block());
    info.put("block_hash", snapshot.hash());
    boolean accepting = travel.acceptingHolderCoupons();
    info.put("can_join", accepting && !d.gateway().isBlank());
    info.put("benefit_open", accepting);
    info.put("token_id", snapshot.token().toString());
    info.put("attestation_uid", giwa.attestationUid(account.wallet(), snapshot));
    var txs =
        db.queryForList(
            "select join_tx from growth_application where guest=? and chain_id=? and"
                + " lower(units)=lower(?) and join_tx is not null",
            String.class,
            account.id(),
            d.chainId(),
            d.units());
    if (!txs.isEmpty()) {
      String submitted = txs.getFirst();
      boolean failed = snapshot.quantity().signum() == 0 && giwa.confirmedFailure(submitted, snapshot);
      info.put(failed ? "failed_participation_tx" : "participation_tx", submitted);
    }
    if (grant && accepting && snapshot.quantity().signum() > 0 && snapshot.eligible()) {
      writes.executeWithoutResult(
          status -> {
            db.update(
                """
                insert into holder_award(guest,wallet,chain_id,units,token_id,proof_block,proof_hash)
                values(?,?,?,?,?,?,?) on conflict do nothing
                """,
                account.id(),
                account.wallet(),
                d.chainId(),
                d.units().toLowerCase(java.util.Locale.ROOT),
                new java.math.BigDecimal(snapshot.token()),
                snapshot.block(),
                snapshot.hash());
            db.update(
                "insert into pass_intent(guest,course) values(?,31) on conflict do nothing",
                account.id());
          });
      travel.issueGranted(account, 31);
    }
    info.put(
        "reward",
        db.queryForList(
            """
            select t.token,p.tx,h.chain_id as source_chain,h.proof_block as source_block,
                   h.proof_hash as source_hash
            from pass p join ticket t on t.pass=p.id join holder_award h on h.guest=p.guest
            where p.guest=? and p.course=31
            """,
            account.id()));
    return info;
  }

  Map<String, Object> participate(Access.Guest account) {
    if (!travel.acceptingHolderCoupons())
      throw new ApiProblem(409, "BENEFIT_CLOSED", "현재 이 가게의 재방문 쿠폰 모집을 준비하고 있어요.");
    var d = giwa.network;
    if (d.gateway().isBlank())
      throw new ApiProblem(
          409, "OFFER_READ_ONLY", "이 테스트 모집은 보유 내역을 확인할 수 있어요. 신규 참여는 연결을 준비하고 있어요.");
    var holding = giwa.holding(account.wallet());
    if (!holding.eligible())
      throw new ApiProblem(409, "DOJANG_REQUIRED", "이 지갑에 지정 발급자의 Dojang 증명이 필요해요.");
    if (holding.quantity().signum() > 0)
      throw new ApiProblem(409, "ALREADY_HOLDING", "이미 참여한 지갑이에요. 보유 내역을 확인해 주세요.");
    db.update(
        "insert into growth_application(guest,chain_id,units) values(?,?,?) on conflict(guest) do"
            + " nothing",
        account.id(),
        d.chainId(),
        d.units());
    return Map.of(
        "chain",
        d.chainId(),
        "to",
        d.gateway(),
        "data",
        GiwaNetwork.selector("participate()"),
        "value",
        "0x0");
  }

  void submitted(Access.Guest account, String tx) {
    if (!giwa.isSubscription(tx, account.wallet()))
      throw new ApiProblem(400, "INVESTMENT_TX", "이 지갑의 투자 참여 거래를 확인해 주세요.");
    int matched =
        db.update(
            "update growth_application set join_tx=? where guest=? and chain_id=? and"
                + " lower(units)=lower(?)",
            tx.toLowerCase(java.util.Locale.ROOT),
            account.id(),
            giwa.network.chainId(),
            giwa.network.units());
    if (matched != 1) throw ApiProblem.missing();
  }

  @org.springframework.scheduling.annotation.Scheduled(fixedDelay = 15000L, initialDelay = 15000L)
  void reconcileApplications() {
    var pending =
        db.queryForList(
            """
            update growth_application a set last_check=now() where a.guest in (
              select r.guest from growth_application r where r.created>now()-interval '1 day'
              and r.chain_id=? and lower(r.units)=lower(?) and (r.last_check is null or r.last_check<now()-interval '30 seconds')
              and not exists(select 1 from holder_award h where h.guest=r.guest)
              order by r.last_check nulls first limit 12 for update of r skip locked)
            returning a.guest,(select wallet from guest where id=a.guest) as wallet
            """,
            giwa.network.chainId(),
            giwa.network.units());
    for (var row : pending) {
      try {
        inspect(new Access.Guest((UUID) row.get("guest"), (String) row.get("wallet")), true);
      } catch (ApiProblem e) {
        /* Preserve the application for the next confirmed-block check. */
      }
    }
  }
}
