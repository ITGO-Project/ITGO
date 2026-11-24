package kr.itgo;

import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.web3j.crypto.Hash;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Relays only known coupon operations to the pinned local demonstration deployment. */
@Component
class CouponLedger {
  static final String ISSUED = hash("TravelPassIssued(bytes32,address,uint256)");
  static final String COUPON =
      hash("CouponIssued(uint256,uint256,address,uint256,uint256,bytes32,uint64)");
  static final String REDEMPTION =
      hash("TravelRedemption(bytes32,uint256,uint256,uint8,uint256,uint256)");

  record Deployment(
      int chainId,
      String contract,
      String operator,
      long deployedBlock,
      String blockHash,
      String codeHash) {}

  record Ticket(long token, int shop, Instant expires) {}

  record Issuance(String tx, long block, List<Ticket> tickets) {}

  record Receipt(
      String tx,
      long block,
      String blockHash,
      int logIndex,
      int reason,
      int discount,
      Instant time) {}

  private final JdbcTemplate db;
  private final RestClient rpc;
  final Deployment deployment;
  private final AtomicLong sequence = new AtomicLong();

  CouponLedger(
      JdbcTemplate db,
      ObjectMapper mapper,
      @Value("${ITGO_DEPLOYMENT}") String file,
      @Value("${ITGO_RPC_URL:http://127.0.0.1:8558}") URI endpoint)
      throws Exception {
    this.db = db;
    if (!Set.of("localhost", "127.0.0.1", "[::1]").contains(endpoint.getHost())
        || !"http".equals(endpoint.getScheme()))
      throw new IllegalArgumentException("The local relayer requires a loopback RPC");
    deployment = mapper.readValue(Path.of(file).toFile(), Deployment.class);
    if (deployment.chainId() != 31337
        || !deployment.contract().matches("0x[0-9a-fA-F]{40}")
        || !deployment.operator().matches("0x[0-9a-fA-F]{40}"))
      throw new IllegalArgumentException("Unexpected local deployment");
    var transport =
        new JdkClientHttpRequestFactory(
            HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build());
    transport.setReadTimeout(Duration.ofSeconds(6));
    rpc = RestClient.builder().baseUrl(endpoint.toString()).requestFactory(transport).build();
  }

  static String hash(String s) {
    return "0x" + HexFormat.of().formatHex(Hash.sha3(s.getBytes(StandardCharsets.UTF_8)));
  }

  static String uint(long value) {
    return "%064x".formatted(value);
  }

  static String address(String address) {
    return "0".repeat(24) + address.substring(2).toLowerCase(java.util.Locale.ROOT);
  }

  static long number(String hex) {
    return new BigInteger(hex.startsWith("0x") ? hex.substring(2) : hex, 16).longValueExact();
  }

  static long word(String data, int index) {
    return number(data.substring(2 + 64 * index, 66 + 64 * index));
  }

  private static ApiProblem unavailable() {
    return new ApiProblem(503, "LEDGER_UNAVAILABLE", "체인 기록을 확인하는 중이에요. 같은 요청으로 다시 시도해 주세요.");
  }

  private JsonNode call(String method, Object... params) {
    long id = sequence.incrementAndGet();
    try {
      var response =
          rpc.post()
              .body(Map.of("jsonrpc", "2.0", "id", id, "method", method, "params", List.of(params)))
              .retrieve()
              .body(JsonNode.class);
      if (response == null
          || response.path("id").asLong() != id
          || response.has("error")
          || !response.has("result")) throw unavailable();
      return response.get("result");
    } catch (org.springframework.web.client.RestClientException ex) {
      throw unavailable();
    }
  }

  void verify() {
    var d = deployment;
    var block = call("eth_getBlockByNumber", "0x" + Long.toHexString(d.deployedBlock()), false);
    var code = call("eth_getCode", d.contract(), "latest").asText();
    if (number(call("eth_chainId").asText()) != d.chainId()
        || !d.blockHash().equalsIgnoreCase(block.path("hash").asText())
        || !d.codeHash().equalsIgnoreCase(Hash.sha3(code))) throw unavailable();
    String binding =
        d.chainId() + "/" + d.contract().toLowerCase(java.util.Locale.ROOT) + "/" + d.blockHash();
    db.update("insert into ledger_binding values(true,?) on conflict do nothing", binding);
    if (!binding.equals(
        db.queryForObject("select identity from ledger_binding where singleton", String.class)))
      throw unavailable();
  }

  private JsonNode receiptFor(String event, String ref, String calldata) {
    // Multiple JVMs and network retries use the same lock, intent and indexed event.
    db.query(
        "select pg_advisory_xact_lock(394805106)",
        rs -> {
          return null;
        });
    verify();
    var d = deployment;
    var logs =
        call(
            "eth_getLogs",
            Map.of(
                "address",
                d.contract(),
                "fromBlock",
                "0x" + Long.toHexString(d.deployedBlock()),
                "toBlock",
                "latest",
                "topics",
                List.of(event, ref)));
    String tx;
    if (!logs.isEmpty()) tx = logs.get(0).path("transactionHash").asText();
    else
      tx =
          call(
                  "eth_sendTransaction",
                  Map.of(
                      "from",
                      d.operator(),
                      "to",
                      d.contract(),
                      "data",
                      calldata,
                      "gas",
                      "0x989680"))
              .asText();
    for (int i = 0; i < 25; i++) {
      var r = call("eth_getTransactionReceipt", tx);
      if (!r.isNull()) {
        if (!"0x1".equals(r.path("status").asText())
            || !d.contract().equalsIgnoreCase(r.path("to").asText())) throw unavailable();
        var canonical = call("eth_getBlockByNumber", r.path("blockNumber").asText(), false);
        if (!r.path("blockHash").asText().equals(canonical.path("hash").asText()))
          throw unavailable();
        for (var log : r.path("logs")) if (matches(log, event, ref)) return r;
        // A relayed retry may have succeeded with no new logs; return the first committed event.
        var prior =
            call(
                "eth_getLogs",
                Map.of(
                    "address",
                    d.contract(),
                    "fromBlock",
                    "0x" + Long.toHexString(d.deployedBlock()),
                    "toBlock",
                    "latest",
                    "topics",
                    List.of(event, ref)));
        if (!prior.isEmpty()) {
          tx = prior.get(0).path("transactionHash").asText();
          continue;
        }
        throw unavailable();
      }
      try {
        Thread.sleep(120);
      } catch (InterruptedException ex) {
        Thread.currentThread().interrupt();
        throw unavailable();
      }
    }
    throw unavailable();
  }

  private boolean matches(JsonNode log, String signature, String ref) {
    var topics = log.path("topics");
    return deployment.contract().equalsIgnoreCase(log.path("address").asText())
        && signature.equalsIgnoreCase(topics.path(0).asText())
        && ref.equalsIgnoreCase(topics.path(1).asText());
  }

  Issuance issue(int course, String wallet, String ref) {
    String data =
        hash("issueTravelPass(uint256,address,bytes32)").substring(0, 10)
            + uint(course)
            + address(wallet)
            + ref.substring(2);
    var r = receiptFor(ISSUED, ref, data);
    var tickets = issuedTickets(r, course, wallet, ref);
    if (tickets.isEmpty()) throw unavailable();
    return new Issuance(r.path("transactionHash").asText(), number(r.path("blockNumber").asText()), tickets);
  }

  private List<Ticket> issuedTickets(JsonNode receipt, int course, String wallet, String ref) {
    var tickets = new ArrayList<Ticket>();
    for (var log : receipt.path("logs")) {
      var topics = log.path("topics");
      var body = log.path("data").asText();
      if (!deployment.contract().equalsIgnoreCase(log.path("address").asText())
          || !COUPON.equalsIgnoreCase(topics.path(0).asText())) continue;
      if (!topics.path(3).asText().equalsIgnoreCase("0x" + address(wallet))
          || word(body, 0) != course
          || !body.substring(130, 194).equalsIgnoreCase(ref.substring(2))) throw unavailable();
      tickets.add(
          new Ticket(
              number(topics.get(1).asText()),
              Math.toIntExact(number(topics.get(2).asText())),
              Instant.ofEpochSecond(word(body, 3))));
    }
    return tickets;
  }

  private boolean canonicalReceipt(JsonNode receipt, String tx, long height) {
    if (!"0x1".equals(receipt.path("status").asText())
        || !tx.equalsIgnoreCase(receipt.path("transactionHash").asText())
        || !deployment.contract().equalsIgnoreCase(receipt.path("to").asText())
        || number(receipt.path("blockNumber").asText()) != height) return false;
    var block = call("eth_getBlockByNumber", receipt.path("blockNumber").asText(), false);
    return !block.isNull() && receipt.path("blockHash").asText().equalsIgnoreCase(block.path("hash").asText());
  }

  boolean verifyIssuance(String tx, long height, int course, String holder, String ref, List<Ticket> tickets) {
    verify();
    var receipt = call("eth_getTransactionReceipt", tx);
    if (!canonicalReceipt(receipt, tx, height) || tickets.isEmpty()) return false;
    for (var log : receipt.path("logs")) {
      var topics = log.path("topics");
      if (matches(log, ISSUED, ref) && topics.size() == 4
          && ("0x" + address(holder)).equalsIgnoreCase(topics.path(2).asText())
          && number(topics.path(3).asText()) == course)
        return issuedTickets(receipt, course, holder, ref).equals(tickets);
    }
    return false;
  }

  Receipt redeem(long token, String holder, int shop, int gross, String ref) {
    String data =
        hash("redeemTravelOrder(uint256,address,uint256,uint256,bytes32)").substring(0, 10)
            + uint(token)
            + address(holder)
            + uint(shop)
            + uint(gross)
            + ref.substring(2);
    var r = receiptFor(REDEMPTION, ref, data);
    for (var log : r.path("logs"))
      if (matches(log, REDEMPTION, ref)) {
        var topics = log.path("topics");
        var body = log.path("data").asText();
        if (number(topics.get(2).asText()) != token
            || number(topics.get(3).asText()) != shop
            || word(body, 1) != gross) throw unavailable();
        var block = call("eth_getBlockByHash", r.path("blockHash").asText(), false);
        return new Receipt(
            r.path("transactionHash").asText(),
            number(r.path("blockNumber").asText()),
            r.path("blockHash").asText(),
            Math.toIntExact(number(log.path("logIndex").asText())),
            Math.toIntExact(word(body, 0)),
            Math.toIntExact(word(body, 2)),
            Instant.ofEpochSecond(number(block.path("timestamp").asText())));
      }
    throw unavailable();
  }

  boolean verifyEvent(
      String tx,
      String blockHash,
      long blockNumber,
      int logIndex,
      String ref,
      long token,
      int shop,
      int reason,
      int gross,
      int discount) {
    verify();
    var receipt = call("eth_getTransactionReceipt", tx);
    if (!blockHash.equalsIgnoreCase(receipt.path("blockHash").asText())
        || !canonicalReceipt(receipt, tx, blockNumber)) return false;
    for (var log : receipt.path("logs"))
      if (matches(log, REDEMPTION, ref) && number(log.path("logIndex").asText()) == logIndex) {
        var topics = log.path("topics");
        var data = log.path("data").asText();
        return data.length() == 194
            && topics.size() == 4
            && number(topics.get(2).asText()) == token
            && number(topics.get(3).asText()) == shop
            && word(data, 0) == reason
            && word(data, 1) == gross
            && word(data, 2) == discount;
      }
    return false;
  }
}
