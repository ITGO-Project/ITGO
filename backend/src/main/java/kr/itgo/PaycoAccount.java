package kr.itgo;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.JsonNode;

@Service
class PaycoAccount {
  private final JdbcTemplate db;
  private final Access access;
  private final String clientId, secret, callback;
  private final RestClient http;

  PaycoAccount(
      JdbcTemplate db,
      Access access,
      @Value("${ITGO_PAYCO_CLIENT_ID:}") String clientId,
      @Value("${ITGO_PAYCO_CLIENT_SECRET:}") String secret,
      @Value("${ITGO_PAYCO_CALLBACK:}") String callback) {
    this.db = db;
    this.access = access;
    this.clientId = clientId;
    this.secret = secret;
    this.callback = callback;
    var factory =
        new org.springframework.http.client.JdkClientHttpRequestFactory(
            java.net.http.HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build());
    factory.setReadTimeout(Duration.ofSeconds(7));
    http = RestClient.builder().requestFactory(factory).build();
  }

  boolean enabled() {
    return !clientId.isBlank() && !secret.isBlank() && callback.startsWith("https://");
  }

  boolean linked(Access.Guest account) {
    return account != null
        && !db.queryForList("select 1 from payco_link where guest=?", Integer.class, account.id())
            .isEmpty();
  }

  Map<String, String> start(HttpServletRequest req, HttpServletResponse res) {
    if (!enabled()) throw new ApiProblem(503, "PAYCO_ACCOUNT_PENDING", "PAYCO 서비스 등록을 기다리고 있어요.");
    var guest = access.requireWallet(req);
    String state = HexFormat.of().formatHex(access.random(24)),
        browser = HexFormat.of().formatHex(access.random(24));
    db.update("delete from payco_link_state where expires<=now()");
    db.update(
        "insert into payco_link_state values(?,?,?,?,now()+interval '5 minutes')",
        Access.digest(state),
        Access.digest(browser),
        access.cookie(req, "itgo_wallet"),
        guest.id());
    res.addHeader(
        "Set-Cookie",
        ResponseCookie.from("itgo_payco_link", browser)
            .path("/")
            .httpOnly(true)
            .secure(true)
            .sameSite("Lax")
            .maxAge(Duration.ofMinutes(5))
            .build()
            .toString());
    URI url =
        UriComponentsBuilder.fromUriString("https://id.payco.com/oauth2.0/authorize")
            .queryParam("response_type", "code")
            .queryParam("client_id", clientId)
            .queryParam("redirect_uri", callback)
            .queryParam("state", state)
            .queryParam("serviceProviderCode", "FRIENDS")
            .queryParam("userLocale", "ko_KR")
            .build()
            .encode()
            .toUri();
    return Map.of("url", url.toString());
  }

  boolean finish(String state, String code, HttpServletRequest req) {
    if (!enabled()
        || state == null
        || code == null
        || !state.matches("[a-f0-9]{48}")
        || code.isBlank()
        || code.length() > 2048) return false;
    var links =
        db.queryForList(
            """
            delete from payco_link_state p using wallet_session s where p.state_hash=? and p.browser_hash=? and p.expires>now()
            and s.secret=p.session_hash and s.guest=p.guest and s.expires>now() returning p.guest
            """,
            Access.digest(state),
            access.cookie(req, "itgo_payco_link"));
    if (links.size() != 1) return false;
    var form = new LinkedMultiValueMap<String, String>();
    form.add("grant_type", "authorization_code");
    form.add("client_id", clientId);
    form.add("client_secret", secret);
    form.add("code", code);
    form.add("state", state);
    try {
      var token =
          http.post()
              .uri("https://id.payco.com/oauth2.0/token")
              .contentType(MediaType.APPLICATION_FORM_URLENCODED)
              .body(form)
              .retrieve()
              .body(JsonNode.class);
      if (token == null || token.path("access_token").asText("").isBlank()) return false;
      if (token.has("state") && !state.equals(token.path("state").asText())) return false;
      var profile =
          http.post()
              .uri("https://apis-payco.krp.toastoven.net/payco/friends/find_member_v2.json")
              .header("client_id", clientId)
              .header("access_token", token.path("access_token").asText())
              .contentType(MediaType.APPLICATION_JSON)
              .body(Map.of())
              .retrieve()
              .body(JsonNode.class);
      if (profile == null || !profile.path("header").path("isSuccessful").asBoolean()) return false;
      String member = profile.path("data").path("member").path("idNo").asText("");
      if (member.isBlank()) return false;
      var guest = links.getFirst().get("guest");
      String digest = Access.digest(clientId + "|" + member);
      db.update("insert into payco_link values(?,?) on conflict do nothing", guest, digest);
      return !db.queryForList(
              "select 1 from payco_link where guest=? and member_hash=?",
              Integer.class,
              guest,
              digest)
          .isEmpty();
    } catch (org.springframework.web.client.RestClientException ex) {
      return false;
    }
  }
}
