package kr.itgo;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class TravelService {
  final JdbcTemplate db;
  private final CouponLedger ledger;
  private final Access access;

  private final TransactionTemplate writes;

  TravelService(JdbcTemplate db, CouponLedger ledger, Access access,
      PlatformTransactionManager transactions) {
    this.db = db;
    this.ledger = ledger;
    this.access = access;
    this.writes = new TransactionTemplate(transactions);
  }

  Map<String, Object> catalog() {
    return Map.of(
        "courses",
        db.queryForList(
            """
            select c.id,c.name,c.theme,c.minutes,c.description,c.cover,c.cover_alt,
                   p.kind,p.price,p.price as premium_price,p.id as premium_course
            from course c join course p on p.parent=c.id and p.kind='paid' order by c.id
            """),
        "stops",
        db.queryForList(
            """
            select p.parent as course,st.seq,s.id,s.name,s.area,s.category,s.photo,s.photo_alt,
                   s.venue_photo,s.venue_alt,s.minimum,coalesce(st.discount_override,s.discount) as discount,
                   case when st.discount_override is null then s.benefit
                        else to_char(st.discount_override,'FM999,999') || '원 할인' end as benefit
            from course p join stop st on st.course=p.id join shop s on s.id=st.shop
            where p.kind='paid' order by p.parent,st.seq
            """));
  }

  Map<String, Object> wallet(UUID guest) {
    return Map.of(
        "passes",
        db.queryForList(
            """
            select p.id,p.course,c.name,c.kind,c.cover,c.cover_alt,p.tx,p.block_no,p.issued from pass p join course c on c.id=p.course
            where p.guest=? order by issued desc\
            """,
            guest),
        "tickets",
        db.queryForList(
            """
            select t.token,p.course,s.id as shop,s.name,s.photo,s.photo_alt,s.venue_photo,s.venue_alt,s.area,
              case when st.discount_override is null then s.benefit else to_char(st.discount_override,'FM999,999') || '원 할인' end as benefit,
              s.minimum,coalesce(st.discount_override,s.discount) as discount,t.expires,
              case when r.id is not null then 'used' when t.expires<=now() then 'expired' else 'available' end as state,
              r.tx as use_tx,r.gross,r.discount as saved,r.created as used_at,
              f.purpose as funding_purpose,f.amount as funding_target,f.product_url as funding_url
            from ticket t join pass p on p.id=t.pass join shop s on s.id=t.shop
            left join redemption r on r.token=t.token and r.reason=0
            left join merchant_funding f on f.shop=s.id and f.stage='recruiting' and r.id is not null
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
    var passes =
        db.queryForList(
            "select id,tx,block_no from pass where guest=? and course=?", guest.id(), course);
    if (passes.isEmpty()) throw ApiProblem.missing();
    var pass = passes.getFirst();
    var tickets =
        db.queryForList(
            """
            select t.token,t.shop,s.name,t.expires from ticket t join shop s on s.id=t.shop
            where t.pass=? order by t.token
            """,
            pass.get("id"));
    var expected =
        tickets.stream()
            .map(
                t ->
                    new CouponLedger.Ticket(
                        (long) t.get("token"),
                        (int) t.get("shop"),
                        ((Timestamp) t.get("expires")).toInstant()))
            .toList();
    boolean verified =
        ledger.verifyIssuance(
            (String) pass.get("tx"),
            (long) pass.get("block_no"),
            course,
            guest.wallet(),
            grantRef(guest.id(), course),
            expected);
    return Map.of(
        "verified",
        verified,
        "network",
        ledger.networkName(),
        "chain_id",
        ledger.deployment.chainId(),
        "contract",
        ledger.deployment.contract(),
        "event",
        "TravelPassIssued",
        "tx",
        pass.get("tx"),
        "block_no",
        pass.get("block_no"),
        "tickets",
        tickets);
  }

  Map<String, Object> issueGranted(Access.Guest guest, int course) {
    if (db.queryForList(
            "select 1 from pass where guest=? and course=?", Integer.class, guest.id(), course)
        .isEmpty()) {
      if (db.queryForList("select 1 from course where id=?", Integer.class, course).isEmpty())
        throw ApiProblem.missing();
      db.update(
          "insert into pass_intent(guest,course) values(?,?) on conflict do nothing",
          guest.id(),
          course);
      finishPass(guest.id(), course);
    }
    return wallet(guest.id());
  }

  boolean acceptingHolderCoupons() {
    return ledger.acceptingHolderCoupons();
  }

  private String grantRef(UUID guest, int course) {
    if (course != 31) return CouponLedger.hash("pass:" + course + ":" + guest);
    var proof =
        db.queryForMap(
            "select chain_id,units,token_id,wallet from holder_award where guest=?", guest);
    return CouponLedger.hash(
        "itgo:holder:v1:"
            + proof.get("chain_id")
            + ":"
            + proof.get("units")
            + ":"
            + proof.get("token_id")
            + ":"
            + proof.get("wallet"));
  }

  void finishPass(UUID guest, int course) {
    var intent =
        db.queryForMap(
            """
            select i.finished,i.failure_code,g.wallet from pass_intent i join guest g on g.id=i.guest
            where i.guest=? and i.course=?
            """,
            guest,
            course);
    if (Boolean.TRUE.equals(intent.get("finished"))) return;
    if (intent.get("failure_code") != null) throw CouponLedger.reverted();
    CouponLedger.Issuance issuance;
    try {
      issuance = ledger.issue(course, (String) intent.get("wallet"), grantRef(guest, course));
    } catch (ApiProblem e) {
      if ("LEDGER_REVERTED".equals(e.code))
        db.update(
            "update pass_intent set failure_code=? where guest=? and course=? and not finished",
            e.code,
            guest,
            course);
      throw e;
    }
    writes.executeWithoutResult(
        status -> {
          if (Boolean.TRUE.equals(
              db.queryForObject(
                  "select finished from pass_intent where guest=? and course=? for update",
                  Boolean.class,
                  guest,
                  course))) return;
          var stores =
              db.queryForList(
                  "select shop from stop where course=? order by seq", Integer.class, course);
          if (!stores.equals(issuance.tickets().stream().map(CouponLedger.Ticket::shop).toList()))
            throw new ApiProblem(503, "COURSE_MISMATCH", "발급 조건과 가맹점 목록을 대조하고 있어요.");
          var id = UUID.randomUUID();
          db.update(
              "insert into pass(id,guest,course,tx,block_no) values(?,?,?,?,?)",
              id,
              guest,
              course,
              issuance.tx(),
              issuance.block());
          for (var ticket : issuance.tickets())
            db.update(
                "insert into ticket(token,pass,shop,expires) values(?,?,?,?)",
                ticket.token(),
                id,
                ticket.shop(),
                Timestamp.from(ticket.expires()));
          db.update(
              "update pass_intent set finished=true where guest=? and course=?", guest, course);
        });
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
