package kr.itgo;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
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
import org.web3j.crypto.Credentials;
import org.web3j.crypto.Hash;
import org.web3j.crypto.RawTransaction;
import org.web3j.crypto.TransactionEncoder;
import org.web3j.utils.Numeric;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Relays known coupon operations to the configured, pinned deployment. */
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
  private final RelayJournal journal;
  private final RestClient rpc;
  private final Credentials signer;
  private final int confirmations;
  private final MeterRegistry meters;
  final Deployment deployment;
  private final AtomicLong sequence = new AtomicLong();

  CouponLedger(
      JdbcTemplate db,
      RelayJournal journal,
      ObjectMapper mapper,
      MeterRegistry meters,
      @Value("${ITGO_DEPLOYMENT}") String file,
      @Value("${ITGO_RPC_URL:http://127.0.0.1:8558}") URI endpoint,
      @Value("${ITGO_OPERATOR_KEY_FILE:}") String keyFile,
      @Value("${ITGO_OPERATOR_PRIVATE_KEY:}") String protectedKey,
      @Value("${ITGO_CHAIN_ID:31337}") int expectedChain,
      @Value("${ITGO_CONFIRMATIONS:1}") int confirmations)
      throws Exception {
    this.db = db;
    this.journal = journal;
    this.meters = meters;
    this.confirmations = confirmations;
    deployment = mapper.readValue(Path.of(file).toFile(), Deployment.class);
    boolean local = Set.of("localhost", "127.0.0.1", "[::1]").contains(endpoint.getHost())
        && "http".equals(endpoint.getScheme()) && expectedChain == 31337;
    if ((!local
            && (!"https".equals(endpoint.getScheme())
                || (keyFile.isBlank() && protectedKey.isBlank())))
        || (!keyFile.isBlank() && !protectedKey.isBlank())
        || expectedChain <= 0
        || deployment.chainId() != expectedChain
        || confirmations < 1
        || !deployment.contract().matches("0x[0-9a-fA-F]{40}")
        || !deployment.operator().matches("0x[0-9a-fA-F]{40}"))
      throw new IllegalArgumentException("Invalid pinned relay configuration");
    signer =
        !protectedKey.isBlank()
            ? parseKey(protectedKey)
            : keyFile.isBlank() ? null : parseKey(Files.readString(Path.of(keyFile)));
    if (signer != null && !signer.getAddress().equalsIgnoreCase(deployment.operator()))
      throw new IllegalArgumentException("Operator key does not match the deployment");
    var transport = new JdkClientHttpRequestFactory(
        HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build());
    transport.setReadTimeout(Duration.ofSeconds(6));
    rpc = RestClient.builder().baseUrl(endpoint.toString()).requestFactory(transport).build();
  }

  private static Credentials parseKey(String value) {
    String hex = Numeric.cleanHexPrefix(value.trim());
    if (!hex.matches("[0-9a-fA-F]{64}") || new BigInteger(hex, 16).signum() <= 0
        || new BigInteger(hex, 16).compareTo(org.web3j.crypto.Sign.CURVE_PARAMS.getN()) >= 0)
      throw new IllegalArgumentException("Invalid operator key file");
    return Credentials.create(hex);
  }

  String networkName() {
    return switch (deployment.chainId()) {
      case 31337 -> "로컬 EVM";
      case 56357 -> "NHN KCP Avalanche 테스트넷";
      default -> "EVM " + deployment.chainId();
    };
  }

  boolean acceptingHolderCoupons() {
    var data = hash("campaignOf(uint256)").substring(0, 10) + uint(31);
    String result =
        call("eth_call", Map.of("to", deployment.contract(), "data", data), "latest").asText();
    return result.length() >= 66 && word(result, 0) == 2;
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
    var timer = Timer.start(meters);
    String outcome = "error";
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
      outcome = "ok";
      return response.get("result");
    } catch (org.springframework.web.client.RestClientException ex) {
      throw unavailable();
    } finally {
      timer.stop(meters.timer("itgo.rpc.duration", "method", method, "outcome", outcome));
    }
  }

  void verify() {
    verify(false);
  }

  private void verify(boolean bind) {
    var d = deployment;
    var block = call("eth_getBlockByNumber", "0x" + Long.toHexString(d.deployedBlock()), false);
    var code = call("eth_getCode", d.contract(), "latest").asText();
    if (number(call("eth_chainId").asText()) != d.chainId()
        || !d.blockHash().equalsIgnoreCase(block.path("hash").asText())
        || !d.codeHash().equalsIgnoreCase(Hash.sha3(code))) throw unavailable();
    String binding =
        d.chainId() + "/" + d.contract().toLowerCase(java.util.Locale.ROOT) + "/" + d.blockHash();
    var stored =
        db.queryForList("select identity from ledger_binding where singleton", String.class);
    if (stored.isEmpty() && !bind) return;
    if (stored.isEmpty()) {
      db.update("insert into ledger_binding values(true,?) on conflict do nothing", binding);
      stored = db.queryForList("select identity from ledger_binding where singleton", String.class);
    }
    if (!stored.equals(List.of(binding))) throw unavailable();
  }

  private static String quantity(BigInteger value) { return "0x" + value.toString(16); }

  private String sign(RelayJournal.Submission entry, String data) {
    var nonce = BigInteger.valueOf(entry.nonce());
    var gas = BigInteger.valueOf(10_000_000);
    if (signer != null) {
      var tx = RawTransaction.createTransaction(nonce, entry.gasPrice(), gas,
          deployment.contract(), BigInteger.ZERO, data);
      return Numeric.toHexString(TransactionEncoder.signMessage(
          tx, deployment.chainId(), signer));
    }
    // Node-managed signing is enabled only for the pinned loopback Anvil deployment.
    return call(
            "eth_signTransaction",
            Map.of(
                "type",
                "0x0",
                "from",
                deployment.operator(),
                "to",
                deployment.contract(),
                "data",
                data,
                "gas",
                quantity(gas),
                "gasPrice",
                quantity(entry.gasPrice()),
                "value",
                "0x0",
                "nonce",
                quantity(nonce),
                "chainId",
                quantity(BigInteger.valueOf(deployment.chainId()))))
        .asText();
  }

  private RelayJournal.Submission prepare(String ref, String data, RelayJournal.Submission entry) {
    String payloadHash = Hash.sha3(data);
    if (entry == null) {
      long pending =
          number(call("eth_getTransactionCount", deployment.operator(), "pending").asText());
      var price =
          new BigInteger(call("eth_gasPrice").asText().substring(2), 16).max(BigInteger.ONE);
      entry = journal.reserve(ref, payloadHash, deployment.operator().toLowerCase(java.util.Locale.ROOT), pending, price);
    }
    if (!payloadHash.equals(entry.payloadHash())) throw unavailable();
    if (entry.raw() != null) return entry;
    if (!deployment.operator().equalsIgnoreCase(entry.signer())) throw unavailable();
    String raw = sign(entry, data);
    if (!raw.matches("0x(?:[0-9a-fA-F]{2})+")) throw unavailable();
    return journal.signed(ref, raw, Hash.sha3(raw));
  }

  // Only legacy/already-executed commands without their original journal entry need an indexed scan.
  private JsonNode findPriorReceipt(String event, String ref, long lastBlock) {
    for (long high = lastBlock; high >= deployment.deployedBlock();) {
      long low = Math.max(deployment.deployedBlock(), high - 1999);
      var logs =
          call(
              "eth_getLogs",
              Map.of(
                  "address",
                  deployment.contract(),
                  "topics",
                  List.of(event, ref),
                  "fromBlock",
                  "0x" + Long.toHexString(low),
                  "toBlock",
                  "0x" + Long.toHexString(high)));
      for (var log : logs) {
        String hash = log.path("transactionHash").asText();
        var receipt = call("eth_getTransactionReceipt", hash);
        long height = number(log.path("blockNumber").asText());
        if (canonicalReceipt(receipt, hash, height)) {
          requireConfirmations(height);
          for (var found : receipt.path("logs")) if (matches(found, event, ref)) return receipt;
        }
      }
      high = low - 1;
    }
    return null;
  }

  private void requireConfirmations(long height) {
    if (confirmations > 1 && number(call("eth_blockNumber").asText()) - height + 1 < confirmations)
      throw unavailable();
  }

  static ApiProblem reverted() {
    return new ApiProblem(409, "LEDGER_REVERTED", "체인에서 이 요청을 거절했어요. 매장에 문의해 주세요.");
  }

  private JsonNode receiptFor(String event, String ref, String calldata, boolean legacyOrder, String passLookup) {
    verify(true);
    var existing = journal.get(ref);
    if (existing == null
        && (legacyOrder
            || (passLookup != null
                && ref.equalsIgnoreCase(
                    call(
                            "eth_call",
                            Map.of("to", deployment.contract(), "data", passLookup),
                            "latest")
                        .asText())))) {
      var original = findPriorReceipt(event, ref, number(call("eth_blockNumber").asText()));
      if (original != null) return original;
    }
    var entry = prepare(ref, calldata, existing);
    String tx = entry.hash();
    var receipt = call("eth_getTransactionReceipt", tx);
    if (receipt.isNull() && call("eth_getTransactionByHash", tx).isNull()) {
      try {
        if (!tx.equalsIgnoreCase(call("eth_sendRawTransaction", entry.raw()).asText()))
          throw unavailable();
      } catch (ApiProblem uncertain) {
        // A timeout or a duplicate broadcast can follow a successful send. Only the saved hash is retried.
        if (call("eth_getTransactionByHash", tx).isNull()) throw uncertain;
      }
    }
    for (int i = 0; i < 25; i++) {
      if (receipt.isNull()) receipt = call("eth_getTransactionReceipt", tx);
      if (!receipt.isNull()) {
        long block = number(receipt.path("blockNumber").asText());
        var canonical = call("eth_getBlockByNumber", receipt.path("blockNumber").asText(), false);
        if (!receipt.path("blockHash").asText().equalsIgnoreCase(canonical.path("hash").asText()))
          throw unavailable();
        requireConfirmations(block);
        if (!tx.equalsIgnoreCase(receipt.path("transactionHash").asText())
            || !deployment.contract().equalsIgnoreCase(receipt.path("to").asText()))
          throw unavailable();
        if (!"0x1".equals(receipt.path("status").asText())) throw reverted();
        for (var log : receipt.path("logs")) if (matches(log, event, ref)) return receipt;
        var original = findPriorReceipt(event, ref, block);
        if (original != null) return original;
        throw unavailable();
      }
      try { Thread.sleep(120); } catch (InterruptedException ex) {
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
    String lookup =
        hash("travelPassOf(uint256,address)").substring(0, 10) + uint(course) + address(wallet);
    var r = receiptFor(ISSUED, ref, data, false, lookup);
    var tickets = issuedTickets(r, course, wallet, ref);
    if (tickets.isEmpty()) throw unavailable();
    return new Issuance(
        r.path("transactionHash").asText(), number(r.path("blockNumber").asText()), tickets);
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
    return !block.isNull()
        && receipt.path("blockHash").asText().equalsIgnoreCase(block.path("hash").asText());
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

  Receipt redeem(long token, String holder, int shop, int gross, String ref, boolean legacyOrder) {
    String data =
        hash("redeemTravelOrder(uint256,address,uint256,uint256,bytes32)").substring(0, 10)
            + uint(token)
            + address(holder)
            + uint(shop)
            + uint(gross)
            + ref.substring(2);
    var r = receiptFor(REDEMPTION, ref, data, legacyOrder, null);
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
