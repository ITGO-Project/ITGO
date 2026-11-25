package kr.itgo;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class PassCheckout {
  private final JdbcTemplate db;
  private final boolean rehearsal;

  PassCheckout(JdbcTemplate db, @Value("${ITGO_CHECKOUT_MODE:unavailable}") String mode) {
    this.db = db;
    if (!List.of("sandbox", "unavailable").contains(mode))
      throw new IllegalArgumentException("Invalid checkout mode");
    rehearsal = mode.equals("sandbox");
  }

  String mode() {
    return rehearsal ? "sandbox" : "unavailable";
  }

  @Transactional
  public Map<String, Object> open(Access.Guest guest, int base) {
    if (!rehearsal)
      throw new ApiProblem(503, "PAYCO_PENDING", "PAYCO 결제 연동을 준비하고 있어요. 무료 패스는 바로 이용할 수 있어요.");
    var offers =
        db.queryForList("select id,price from course where kind='paid' and parent=?", base);
    if (offers.size() != 1) throw ApiProblem.missing();
    int course = (int) offers.getFirst().get("id"), price = (int) offers.getFirst().get("price");
    TravelService.lock(db, "checkout:" + guest.id() + ":" + course);
    db.update(
        "update pass_checkout set state='expired' where guest=? and course=? and state='open' and"
            + " expires<=now()",
        guest.id(),
        course);
    db.update(
        """
        insert into pass_checkout(id,guest,course,amount,mode,expires) values(?,?,?,?,'sandbox',now()+interval '10 minutes')
        on conflict do nothing
        """,
        UUID.randomUUID(),
        guest.id(),
        course,
        price);
    return db.queryForMap(
        "select id,amount,mode,state,expires,course from pass_checkout where guest=? and course=?"
            + " and state in ('open','approved')",
        guest.id(),
        course);
  }

  @Transactional
  public int approveRehearsal(Access.Guest guest, UUID id) {
    if (!rehearsal) throw ApiProblem.missing();
    var rows =
        db.queryForList(
            "select * from pass_checkout where id=? and guest=? and mode='sandbox' for update",
            id,
            guest.id());
    if (rows.size() != 1) throw ApiProblem.missing();
    var order = rows.getFirst();
    int course = (int) order.get("course");
    if ("approved".equals(order.get("state"))) return course;
    if (!"open".equals(order.get("state"))
        || !((Timestamp) order.get("expires")).toInstant().isAfter(Instant.now()))
      throw new ApiProblem(409, "CHECKOUT_EXPIRED", "결제 요청이 종료됐어요. 패스에서 다시 시작해 주세요.");
    // A rehearsal receipt can only come from this opt-in path, never from a browser redirect or
    // OAuth callback.
    db.update(
        "update pass_checkout set state='approved',approved_at=now(),provider_ref=? where id=?",
        "sandbox:" + id,
        id);
    db.update(
        "insert into pass_intent(guest,course) values(?,?) on conflict do nothing",
        guest.id(),
        course);
    return course;
  }

  void cancel(Access.Guest guest, UUID id) {
    db.update(
        "update pass_checkout set state='cancelled' where guest=? and id=? and state='open'",
        guest.id(),
        id);
  }
}
