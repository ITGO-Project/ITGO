package kr.itgo;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class ApiController {
  record Login(int shop, String key) {}

  record Reservation(int shop, LocalDate day, int persons) {}

  record Plan(String purpose, long amount) {}
  record FundingRequest(UUID id, String purpose, long amount) {}

  private final TravelService travel;
  private final TerminalService terminal;
  private final Access access;
  private final CouponLedger ledger;
  private final MerchantFunding funding;

  ApiController(
      TravelService travel, TerminalService terminal, Access access, CouponLedger ledger, MerchantFunding funding) {
    this.travel = travel;
    this.terminal = terminal;
    this.access = access;
    this.ledger = ledger;
    this.funding = funding;
  }

  @GetMapping("/health")
  Map<String, Object> health() {
    ledger.verify();
    return Map.of("status", "UP", "chain_id", ledger.deployment.chainId());
  }

  @GetMapping("/catalog")
  Map<String, Object> catalog() {
    return travel.catalog();
  }

  @PostMapping("/session")
  Map<String, Object> session(HttpServletRequest req, HttpServletResponse res) {
    var guest = access.guest(req, res, true);
    return travel.wallet(guest.id());
  }

  @GetMapping("/wallet")
  Map<String, Object> wallet(HttpServletRequest req) {
    return travel.wallet(access.guest(req, null, false).id());
  }

  @PostMapping("/tickets/{token}/qr")
  Map<String, Object> qr(@PathVariable long token, HttpServletRequest req) {
    return travel.qr(access.guest(req, null, false).id(), token);
  }

  @GetMapping("/passes/{course}/receipt")
  Map<String, Object> passReceipt(@PathVariable int course, HttpServletRequest req) {
    return travel.passReceipt(access.guest(req, null, false), course);
  }

  @GetMapping("/tickets/{token}/receipt")
  Map<String, Object> ticketReceipt(@PathVariable long token, HttpServletRequest req) {
    return terminal.travelerReceipt(access.guest(req, null, false).id(), token);
  }

  @PostMapping("/reservations")
  Map<String, Object> reserve(@RequestBody Reservation r, HttpServletRequest req) {
    return travel.reserve(access.guest(req, null, false).id(), r.shop(), r.day(), r.persons());
  }

  @PostMapping("/merchant/login")
  Map<String, Object> login(
      @RequestBody Login login, HttpServletRequest req, HttpServletResponse res) {
    if (login.shop() < 1 || login.shop() > 3) throw ApiProblem.missing();
    access.login(login.shop(), login.key(), req, res);
    return terminal.dashboard(login.shop());
  }

  @PostMapping("/merchant/logout")
  void logout(HttpServletRequest req, HttpServletResponse res) {
    access.logout(req, res);
  }

  @GetMapping("/merchant/state")
  Map<String, Object> merchant(HttpServletRequest req) {
    return terminal.dashboard(access.shop(req));
  }

  @PostMapping("/merchant/orders")
  ResponseEntity<Map<String, Object>> order(
      @RequestBody TerminalService.Order order, HttpServletRequest req) {
    int shop = access.shop(req);
    terminal.accept(shop, order);
    var result = terminal.finish(shop, order.order());
    return ResponseEntity.status((int) result.get("reason") == 0 ? 200 : 409).body(result);
  }

  @GetMapping("/merchant/proof/{order}")
  Map<String, Object> proof(@PathVariable UUID order, HttpServletRequest req) {
    return terminal.proof(access.shop(req), order);
  }

  @GetMapping("/merchant/uses")
  Map<String, Object> uses(@RequestParam(required = false) UUID before, HttpServletRequest req) {
    return terminal.usedOrders(access.shop(req), before);
  }

  @PostMapping("/merchant/plan")
  Map<String, Object> plan(@RequestBody Plan plan, HttpServletRequest req) {
    int shop = access.shop(req);
    terminal.plan(shop, plan.purpose(), plan.amount());
    return terminal.dashboard(shop);
  }

  @PostMapping("/merchant/funding")
  Map<String, Object> apply(@RequestBody FundingRequest body, HttpServletRequest req) {
    int shop = access.shop(req);
    funding.submit(shop, body.id(), body.purpose(), body.amount());
    return terminal.dashboard(shop);
  }
}
