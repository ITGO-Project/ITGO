package kr.itgo;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class TravelService {
  final JdbcTemplate db;
  private final CouponLedger ledger;
  private final Access access;

  TravelService(JdbcTemplate db, CouponLedger ledger, Access access) {
    this.db = db;
    this.ledger = ledger;
    this.access = access;
  }

  Map<String, Object> catalog() {
    return Map.of(
        "courses",
        db.queryForList("select * from course order by id"),
        "stops",
        db.queryForList(
            "select stop.course,stop.seq,shop.* from stop join shop on shop.id=stop.shop order by"
                + " course,seq"));
  }

  Map<String, Object> wallet(UUID guest) {
    return Map.of(
        "passes",
        db.queryForList(
            """
            select p.id,p.course,c.name,p.tx,p.block_no,p.issued from pass p join course c on c.id=p.course
            where p.guest=? order by issued desc\
            """,
            guest),
        "tickets",
        db.queryForList(
            """
            select t.token,p.course,s.id as shop,s.name,s.photo,s.photo_alt,s.venue_photo,s.venue_alt,s.area,s.benefit,s.minimum,s.discount,t.expires,
              case when r.id is not null then 'used' when t.expires<=now() then 'expired' else 'available' end as state,
              r.tx as use_tx,r.gross,r.discount as saved,r.created as used_at
            from ticket t join pass p on p.id=t.pass join shop s on s.id=t.shop
            left join redemption r on r.token=t.token and r.reason=0
            join stop st on st.course=p.course and st.shop=s.id
            where p.guest=? order by p.issued desc,st.seq\
            """,
            guest),
        "reservations",
        db.queryForList(
            """
            select r.id,s.name,r.visit_day,r.guests from reservation r join shop s on s.id=r.shop
            where r.guest=? order by r.visit_day\
            """,
            guest));
  }

  static void lock(JdbcTemplate db, String key) {
    db.query(
        "select pg_advisory_xact_lock(hashtextextended(cast(? as text),0))",
        rs -> {
          return null;
        },
        key);
  }

  Map<String, Object> passReceipt(Access.Guest guest, int course) {
    var passes = db.queryForList("select id,tx,block_no from pass where guest=? and course=?", guest.id(), course);
    if (passes.isEmpty()) throw ApiProblem.missing();
    var pass = passes.getFirst();
    var tickets = db.queryForList("""
        select t.token,t.shop,s.name,t.expires from ticket t join shop s on s.id=t.shop
        where t.pass=? order by t.token
        """, pass.get("id"));
    var expected = tickets.stream().map(t -> new CouponLedger.Ticket(
        (long) t.get("token"), (int) t.get("shop"), ((Timestamp) t.get("expires")).toInstant())).toList();
    boolean verified = ledger.verifyIssuance((String) pass.get("tx"), (long) pass.get("block_no"), course,
        guest.wallet(), CouponLedger.hash("pass:" + course + ":" + guest.id()), expected);
    return Map.of("verified", verified, "network", "로컬 EVM", "chain_id", ledger.deployment.chainId(),
        "contract", ledger.deployment.contract(), "event", "TravelPassIssued", "tx", pass.get("tx"),
        "block_no", pass.get("block_no"), "tickets", tickets);
  }

  @Transactional
  public Map<String, Object> issue(Access.Guest guest, int course) {
    var stores =
        db.queryForList("select shop from stop where course=? order by seq", Integer.class, course);
    if (stores.isEmpty()) throw ApiProblem.missing();
    String key = "pass:" + course + ":" + guest.id();
    lock(db, key);
    if (db.queryForList(
            "select 1 from pass where guest=? and course=?", Integer.class, guest.id(), course)
        .isEmpty()) {
      var issuance = ledger.issue(course, guest.wallet(), CouponLedger.hash(key));
      if (!stores.equals(issuance.tickets().stream().map(CouponLedger.Ticket::shop).toList()))
        throw new ApiProblem(503, "COURSE_MISMATCH", "발급 조건과 가맹점 목록을 대조하고 있어요.");
      var id = UUID.randomUUID();
      db.update(
          "insert into pass(id,guest,course,tx,block_no) values(?,?,?,?,?)",
          id,
          guest.id(),
          course,
          issuance.tx(),
          issuance.block());
      for (var t : issuance.tickets())
        db.update(
            "insert into ticket values(?,?,?,?)",
            t.token(),
            id,
            t.shop(),
            Timestamp.from(t.expires()));
    }
    return wallet(guest.id());
  }

  @Transactional
  public Map<String, Object> qr(UUID guest, long token) {
    var list =
        db.queryForList(
            """
            select t.token from ticket t join pass p on p.id=t.pass where t.token=? and p.guest=? and t.expires>now()
            and not exists(select 1 from redemption r where r.token=t.token and r.reason=0)\
            """,
            Long.class,
            token,
            guest);
    if (list.isEmpty()) throw new ApiProblem(409, "QR_UNAVAILABLE", "이 쿠폰은 새 QR을 발급할 수 없어요.");
    String code = access.qrCode();
    var expires =
        db.queryForObject(
            "insert into presentation values(?,?,now()+interval '120 seconds') returning expires",
            Timestamp.class,
            Access.digest(code),
            token);
    return Map.of("code", code, "expires", expires.toInstant(), "token", token);
  }

  @Transactional
  public Map<String, Object> reserve(UUID guest, int shop, LocalDate day, int persons) {
    LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
    if (shop != 1
        || day == null
        || day.isBefore(today)
        || day.isAfter(today.plusDays(60))
        || persons < 1
        || persons > 8) throw new ApiProblem(400, "RESERVATION_INVALID", "예약 날짜와 인원을 확인해 주세요.");
    var id =
        db.queryForObject(
            """
            insert into reservation(id,guest,shop,visit_day,guests) values(?,?,?,?,?)
            on conflict(guest,shop,visit_day) do update set guests=excluded.guests returning id
            """,
            UUID.class,
            UUID.randomUUID(),
            guest,
            shop,
            day,
            persons);
    return Map.of("id", id, "visit_day", day, "guests", persons);
  }
}
