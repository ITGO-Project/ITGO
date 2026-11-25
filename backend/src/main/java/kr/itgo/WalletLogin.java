package kr.itgo;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.math.BigInteger;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.web3j.crypto.Keys;
import org.web3j.crypto.Sign;

@Service
class WalletLogin {
  private final Access access;
  private final JdbcTemplate db;
  private final Set<String> origins;

  WalletLogin(
      Access access,
      JdbcTemplate db,
      @Value("${ITGO_WEB_ORIGINS:http://127.0.0.1:3018,http://localhost:3018}") String origins) {
    this.access = access;
    this.db = db;
    this.origins = Set.copyOf(Arrays.stream(origins.split(",")).map(String::trim).toList());
  }

  record Request(String address, long chainId) {}

  record Answer(UUID id, String signature) {}

  private String origin(HttpServletRequest req) {
    String value = req.getHeader("Origin");
    if (value == null || !origins.contains(value)) throw invalid();
    return value;
  }

  Map<String, Object> challenge(Request input, HttpServletRequest req, HttpServletResponse res) {
    String origin = origin(req);
    if (input.address() == null
        || !input.address().matches("0x[0-9a-fA-F]{40}")
        || input.chainId() <= 0) throw invalid();
    var browser = access.browser(req, res, true);
    String address = Keys.toChecksumAddress(input.address().toLowerCase(Locale.ROOT));
    var issued = Instant.now().truncatedTo(ChronoUnit.SECONDS);
    var expires = issued.plusSeconds(300);
    var nonce = HexFormat.of().formatHex(access.random(16));
    var message =
        URI.create(origin).getRawAuthority()
            + " wants you to sign in with your Ethereum account:\n"
            + address
            + "\n\nSign in to ITGO. This signature does not move funds.\n\nURI: "
            + origin
            + "\nVersion: 1\nChain ID: "
            + input.chainId()
            + "\nNonce: "
            + nonce
            + "\nIssued At: "
            + issued
            + "\nExpiration Time: "
            + expires;
    var id = UUID.randomUUID();
    db.update("delete from login_challenge where expires<=now()");
    db.update(
        "insert into login_challenge values(?,?,?,?,?,?)",
        id,
        browser.id(),
        address.toLowerCase(Locale.ROOT),
        origin,
        message,
        java.sql.Timestamp.from(expires));
    return Map.of("id", id, "message", message);
  }

  @Transactional
  public Map<String, Object> verify(Answer input, HttpServletRequest req, HttpServletResponse res) {
    var browser = access.browser(req, null, false);
    if (input.id() == null
        || input.signature() == null
        || !input.signature().matches("0x[0-9a-fA-F]{130}")) throw invalid();
    var challenge =
        db.queryForList(
            """
            delete from login_challenge where id=? and browser=? and origin=? and expires>now()
            returning message,address
            """,
            input.id(),
            browser.id(),
            origin(req));
    if (challenge.size() != 1) throw invalid();
    String address = (String) challenge.getFirst().get("address");
    try {
      byte[] bytes = HexFormat.of().parseHex(input.signature().substring(2));
      int v = Byte.toUnsignedInt(bytes[64]);
      if (v < 27) v += 27;
      byte[] s = Arrays.copyOfRange(bytes, 32, 64);
      if ((v != 27 && v != 28)
          || new BigInteger(1, s).compareTo(Sign.CURVE_PARAMS.getN().shiftRight(1)) > 0)
        throw invalid();
      var sig = new Sign.SignatureData((byte) v, Arrays.copyOfRange(bytes, 0, 32), s);
      var key =
          Sign.signedPrefixedMessageToKey(
              ((String) challenge.getFirst().get("message")).getBytes(StandardCharsets.UTF_8), sig);
      if (!address.equals("0x" + Keys.getAddress(key))) throw invalid();
    } catch (java.security.SignatureException | IllegalArgumentException ex) {
      throw invalid();
    }
    // A real wallet owns its own persistent profile. Anonymous nontransferable coupons keep their
    // original owner.
    db.update(
        "insert into guest values(?,?,?,now()+interval '30 days') on conflict(wallet) do nothing",
        UUID.randomUUID(),
        Access.digest(HexFormat.of().formatHex(access.random(32))),
        address);
    UUID owner = db.queryForObject("select id from guest where wallet=?", UUID.class, address);
    revoke(req);
    String session = HexFormat.of().formatHex(access.random(32));
    db.update(
        "insert into wallet_session values(?,?,now()+interval '8 hours')",
        Access.digest(session),
        owner);
    access.set(res, "itgo_wallet", session, 8);
    return Map.of("address", address);
  }

  void disconnect(HttpServletRequest req, HttpServletResponse res) {
    revoke(req);
    access.set(res, "itgo_wallet", "", 0);
  }

  private void revoke(HttpServletRequest req) {
    db.update(
        "delete from wallet_session where secret=? or expires<=now()",
        access.cookie(req, "itgo_wallet"));
  }

  private static ApiProblem invalid() {
    return new ApiProblem(401, "SIWE_INVALID", "로그인 서명을 확인할 수 없어요. 다시 연결해 주세요.");
  }
}
