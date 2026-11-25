package kr.itgo;

import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
class GiwaNetwork {
  // Previously deployed GIWA test units. There is no public self-service subscription on this
  // legacy deployment.
  static final String ARCHIVED_UNITS = "0x7608f3a34a751f41de0929a6062832f3b7b97fbd";
  static final String SCROLL = "0xd5077b67dcb56cac8b270c7788fc3e6ee03f17b9";
  static final String ATTESTER =
      "0xaa92f8c143657dde575de430aecaea6ca91f2e6072339b16932d426895d8d678";

  record Deployment(int chainId, String units, String scroll, String attester, String gateway) {}

  record Holding(
      long block, String hash, BigInteger token, BigInteger quantity, boolean eligible) {}

  final Deployment network;
  private final RestClient client;
  private final AtomicLong ids = new AtomicLong();

  GiwaNetwork(
      ObjectMapper mapper,
      @Value("${ITGO_GIWA_DEPLOYMENT:}") String file,
      @Value("${ITGO_GIWA_RPC:https://sepolia-rpc.giwa.io}") URI endpoint)
      throws Exception {
    network =
        file.isBlank()
            ? new Deployment(91342, ARCHIVED_UNITS, SCROLL, ATTESTER, "")
            : mapper.readValue(Path.of(file).toFile(), Deployment.class);
    boolean local =
        network.chainId() == 31338
            && "http".equals(endpoint.getScheme())
            && Set.of("127.0.0.1", "localhost", "[::1]").contains(endpoint.getHost());
    if (!local && !(network.chainId() == 91342 && "https".equals(endpoint.getScheme())))
      throw new IllegalArgumentException("Incorrect GIWA test network");
    for (String address : List.of(network.units(), network.scroll()))
      if (!address.matches("0x[0-9a-fA-F]{40}"))
        throw new IllegalArgumentException("Malformed GIWA deployment");
    if (!network.attester().matches("0x[0-9a-fA-F]{64}")
        || (!network.gateway().isEmpty() && !network.gateway().matches("0x[0-9a-fA-F]{40}")))
      throw new IllegalArgumentException("Malformed offering configuration");
    var factory =
        new JdkClientHttpRequestFactory(
            HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build());
    factory.setReadTimeout(Duration.ofSeconds(8));
    client = RestClient.builder().baseUrl(endpoint.toString()).requestFactory(factory).build();
  }

  static String selector(String name) {
    return CouponLedger.hash(name).substring(0, 10);
  }

  static ApiProblem unavailable() {
    return new ApiProblem(503, "GIWA_UNAVAILABLE", "투자 권리 기록을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.");
  }

  private JsonNode rpc(String method, Object... params) {
    var value = lookup(method, params);
    if (value == null || value.isNull()) throw unavailable();
    return value;
  }

  private JsonNode lookup(String method, Object... params) {
    long id = ids.incrementAndGet();
    try {
      var result =
          client
              .post()
              .body(Map.of("jsonrpc", "2.0", "id", id, "method", method, "params", List.of(params)))
              .retrieve()
              .body(JsonNode.class);
      if (result == null
          || result.path("id").asLong() != id
          || result.has("error")
          || !result.has("result")) throw unavailable();
      return result.get("result");
    } catch (org.springframework.web.client.RestClientException e) {
      throw unavailable();
    }
  }

  private String read(String to, String data, String block) {
    String word = rpc("eth_call", Map.of("to", to, "data", data), block).asText();
    if (!word.matches("0x[0-9a-fA-F]{64}")) throw unavailable();
    return word;
  }

  Holding holding(String address) {
    if (CouponLedger.number(rpc("eth_chainId").asText()) != network.chainId()) throw unavailable();
    // Anvil's safe tag trails its latest locally mined block. The public chain always uses safe.
    var safe = rpc("eth_getBlockByNumber", network.chainId() == 31338 ? "latest" : "safe", false);
    String tag = safe.path("number").asText(), hash = safe.path("hash").asText();
    if (!tag.matches("0x[0-9a-fA-F]+") || !hash.matches("0x[0-9a-fA-F]{64}")) throw unavailable();
    String units = network.units(), scroll = network.scroll(), key = network.attester();
    if (!read(units, selector("scroll()"), tag)
            .equalsIgnoreCase("0x" + CouponLedger.address(scroll))
        || !read(units, selector("allowedAttester()"), tag).equalsIgnoreCase(key)
        || (!network.gateway().isBlank()
            && !read(network.gateway(), selector("units()"), tag)
                .equalsIgnoreCase("0x" + CouponLedger.address(units)))) throw unavailable();
    String tokenWord = read(units, selector("offeringTokenId()"), tag).substring(2);
    BigInteger token = new BigInteger(tokenWord, 16);
    BigInteger count =
        new BigInteger(
            read(
                    units,
                    selector("balanceOf(address,uint256)")
                        + CouponLedger.address(address)
                        + tokenWord,
                    tag)
                .substring(2),
            16);
    long verified =
        CouponLedger.number(
            read(
                scroll,
                selector("isVerified(address,bytes32)")
                    + CouponLedger.address(address)
                    + key.substring(2),
                tag));
    if (!hash.equalsIgnoreCase(rpc("eth_getBlockByNumber", tag, false).path("hash").asText()))
      throw unavailable();
    return new Holding(CouponLedger.number(tag), hash, token, count, verified == 1);
  }

  boolean isSubscription(String hash, String holder) {
    if (network.gateway().isBlank() || hash == null || !hash.matches("0x[0-9a-fA-F]{64}"))
      return false;
    var tx = rpc("eth_getTransactionByHash", hash);
    return holder.equalsIgnoreCase(tx.path("from").asText())
        && network.gateway().equalsIgnoreCase(tx.path("to").asText())
        && selector("participate()").equalsIgnoreCase(tx.path("input").asText())
        && "0x0".equals(tx.path("value").asText());
  }

  boolean confirmedFailure(String hash, Holding snapshot) {
    var receipt = lookup("eth_getTransactionReceipt", hash);
    if (receipt == null || receipt.isNull() || !"0x0".equals(receipt.path("status").asText()))
      return false;
    String tag = receipt.path("blockNumber").asText();
    return tag.matches("0x[0-9a-fA-F]+")
        && CouponLedger.number(tag) <= snapshot.block()
        && receipt.path("blockHash").asText()
            .equalsIgnoreCase(rpc("eth_getBlockByNumber", tag, false).path("hash").asText());
  }

  String attestationUid(String holder, Holding proof) {
    if (network.chainId() != 91342 || !proof.eligible()) return "";
    return read(
        network.scroll(),
        selector("getVerifiedAddressAttestationUid(address,bytes32)")
            + CouponLedger.address(holder)
            + network.attester().substring(2),
        "0x" + Long.toHexString(proof.block()));
  }
}
