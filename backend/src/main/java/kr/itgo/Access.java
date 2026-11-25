package kr.itgo;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import org.springframework.core.env.Environment;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class Access {
  private final JdbcTemplate db;
  private final Environment env;
  private final SecureRandom random = new SecureRandom();

  Access(JdbcTemplate db, Environment env) {
    this.db = db;
    this.env = env;
  }

  record Guest(UUID id, String wallet) {}

  static String digest(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  byte[] random(int size) {
    byte[] raw = new byte[size];
    random.nextBytes(raw);
    return raw;
  }

  String qrCode() {
    return "ITGO1-" + HexFormat.of().withUpperCase().formatHex(random(10));
  }

  String cookie(HttpServletRequest req, String key) {
    if (req.getCookies() != null)
      for (Cookie c : req.getCookies()) if (key.equals(c.getName())) return digest(c.getValue());
    return "";
  }

  void set(HttpServletResponse res, String key, String value, int hours) {
    res.addHeader(
        "Set-Cookie",
        ResponseCookie.from(key, value)
            .httpOnly(true)
            .secure(env.getProperty("ITGO_HTTPS", Boolean.class, false))
            .sameSite("Strict")
            .path("/")
            .maxAge(Duration.ofHours(hours))
            .build()
            .toString());
  }

  Guest guest(HttpServletRequest req, HttpServletResponse res, boolean create) {
    Guest account = connected(req);
    if (account != null) return account;
    return browser(req, res, create);
  }

  Guest connected(HttpServletRequest req) {
    String session = cookie(req, "itgo_wallet");
    if (session.isEmpty()) return null;
    var rows =
        db.query(
            """
            select g.id,g.wallet from wallet_session w join guest g on w.guest=g.id
            where w.secret=? and w.expires>now()
            """,
            (rs, n) -> new Guest(rs.getObject(1, UUID.class), rs.getString(2)),
            session);
    return rows.isEmpty() ? null : rows.getFirst();
  }

  Guest requireWallet(HttpServletRequest req) {
    Guest account = connected(req);
    if (account == null) throw new ApiProblem(401, "WALLET_REQUIRED", "MetaMask로 로그인해 주세요.");
    return account;
  }

  Guest browser(HttpServletRequest req, HttpServletResponse res, boolean create) {
    var matches =
        db.query(
            "select id,wallet from guest where secret=? and expires>now()",
            (r, n) -> new Guest(r.getObject(1, UUID.class), r.getString(2)),
            cookie(req, "itgo_guest"));
    if (!matches.isEmpty()) return matches.getFirst();
    if (!create) throw new ApiProblem(401, "GUEST_SESSION", "여행자 세션이 만료됐어요. 다시 시작해 주세요.");
    var token = Base64.getUrlEncoder().withoutPadding().encodeToString(random(32));
    var guest = new Guest(UUID.randomUUID(), "0x" + HexFormat.of().formatHex(random(20)));
    db.update(
        "insert into guest values(?,?,?,now()+interval '30 days')",
        guest.id(),
        digest(token),
        guest.wallet());
    set(res, "itgo_guest", token, 720);
    return guest;
  }

  int shop(HttpServletRequest req) {
    var ids =
        db.queryForList(
            "select shop from merchant_session where secret=? and expires>now()",
            Integer.class,
            cookie(req, "itgo_terminal"));
    if (ids.isEmpty()) throw new ApiProblem(401, "TERMINAL_SESSION", "가맹점 계정으로 로그인해 주세요.");
    return ids.getFirst();
  }

  void login(int shop, String pin, HttpServletRequest req, HttpServletResponse res) {
    String bucket = shop + ":" + digest(req.getRemoteAddr());
    Integer tries =
        db.queryForObject(
            """
            insert into terminal_throttle values(?,1,now()+interval '5 minutes') on conflict(bucket) do update
            set hits=case when terminal_throttle.expires<now() then 1 else terminal_throttle.hits+1 end,
                expires=case when terminal_throttle.expires<now() then excluded.expires else terminal_throttle.expires end returning hits
            """,
            Integer.class,
            bucket);
    if (tries != null && tries > 24) throw new ApiProblem(429, "TRY_LATER", "잠시 후 다시 로그인해 주세요.");
    String expected = env.getProperty("ITGO_TERMINAL_KEY_" + shop, "");
    if (expected.length() < 10
        || pin == null
        || pin.length() > 256
        || !MessageDigest.isEqual(
            digest(pin).getBytes(StandardCharsets.US_ASCII),
            digest(expected).getBytes(StandardCharsets.US_ASCII)))
      throw new ApiProblem(401, "INVALID_KEY", "가맹점과 접속 코드를 확인해 주세요.");
    String value = Base64.getUrlEncoder().withoutPadding().encodeToString(random(32));
    db.update(
        "insert into merchant_session values(?,?,now()+interval '8 hours')", digest(value), shop);
    set(res, "itgo_terminal", value, 8);
  }

  void logout(HttpServletRequest req, HttpServletResponse res) {
    db.update("delete from merchant_session where secret=?", cookie(req, "itgo_terminal"));
    set(res, "itgo_terminal", "", 0);
  }
}
