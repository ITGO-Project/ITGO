package kr.itgo;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class JourneyController {
  private final Access access;
  private final WalletLogin wallet;
  private final PaycoAccount payco;
  private final PassCheckout checkout;
  private final TravelService travel;
  private final GrowthJourney growth;
  private final JdbcTemplate db;

  JourneyController(
      Access access,
      WalletLogin wallet,
      PaycoAccount payco,
      PassCheckout checkout,
      TravelService travel,
      GrowthJourney growth,
      JdbcTemplate db) {
    this.access = access;
    this.wallet = wallet;
    this.payco = payco;
    this.checkout = checkout;
    this.travel = travel;
    this.growth = growth;
    this.db = db;
  }

  @GetMapping("/journey")
  Map<String, Object> journey(HttpServletRequest req) {
    var account = access.connected(req);
    return Map.of(
        "address",
        account == null ? "" : account.wallet(),
        "checkout",
        checkout.mode(),
        "payco_available",
        payco.enabled(),
        "payco_linked",
        payco.linked(account));
  }

  @PostMapping("/login/challenge")
  Map<String, Object> challenge(
      @RequestBody WalletLogin.Request body, HttpServletRequest req, HttpServletResponse res) {
    return wallet.challenge(body, req, res);
  }

  @PostMapping("/login/verify")
  Map<String, Object> verify(
      @RequestBody WalletLogin.Answer body, HttpServletRequest req, HttpServletResponse res) {
    return wallet.verify(body, req, res);
  }

  @PostMapping("/login/logout")
  void logout(HttpServletRequest req, HttpServletResponse res) {
    wallet.disconnect(req, res);
  }

  @PostMapping("/account/payco")
  Map<String, String> payco(HttpServletRequest req, HttpServletResponse res) {
    return payco.start(req, res);
  }

  @GetMapping("/account/payco/return")
  ResponseEntity<Void> returned(
      @RequestParam(required = false) String state,
      @RequestParam(required = false) String code,
      HttpServletRequest req) {
    return ResponseEntity.status(303)
        .header("Referrer-Policy", "no-referrer")
        .location(URI.create("/?payco=" + (payco.finish(state, code, req) ? "linked" : "retry")))
        .build();
  }

  @PostMapping("/checkouts/{course}")
  Map<String, Object> open(@PathVariable int course, HttpServletRequest req) {
    return checkout.open(access.requireWallet(req), course);
  }

  @PostMapping("/checkouts/{id}/sandbox-approval")
  Map<String, Object> approve(@PathVariable UUID id, HttpServletRequest req) {
    var account = access.requireWallet(req);
    int course = checkout.approveRehearsal(account, id);
    return travel.issueGranted(account, course);
  }

  @PostMapping("/checkouts/{id}/cancel")
  void cancel(@PathVariable UUID id, HttpServletRequest req) {
    checkout.cancel(access.requireWallet(req), id);
  }

  @GetMapping("/growth/activity")
  Map<String, Object> activity() {
    return growth.activity();
  }

  @PostMapping("/growth/sync")
  Map<String, Object> reconcile(HttpServletRequest req) {
    return growth.inspect(access.requireWallet(req), true);
  }

  @PostMapping("/growth/participation")
  Map<String, Object> participate(HttpServletRequest req) {
    return growth.participate(access.requireWallet(req));
  }

  record Submitted(String tx) {}

  @PostMapping("/growth/participation/receipt")
  void submitted(@RequestBody Submitted body, HttpServletRequest req) {
    growth.submitted(access.requireWallet(req), body.tx());
  }

  @GetMapping("/merchant/settlements")
  Map<String, Object> settlements(HttpServletRequest req) {
    int shop = access.shop(req);
    var payments =
        db.queryForList(
            """
            select r.order_id,r.token,r.gross,r.discount,r.gross-r.discount as net,r.tx as coupon_tx,
                   r.created as used_at, c.due,
                   c.accepted_tx,c.paid_tx,c.chain_id,c.clearing
            from redemption r left join merchant_clearing c on c.shop=r.shop and c.order_id=r.order_id
            where r.shop=? and r.reason=0 order by r.created desc,r.log_index desc limit 30
            """,
            shop);
    return Map.of("payments", payments);
  }
}
