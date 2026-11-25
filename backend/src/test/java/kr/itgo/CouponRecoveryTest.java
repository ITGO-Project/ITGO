package kr.itgo;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Real PostgreSQL transaction boundaries, with only the network peer replaced. */
@SpringBootTest(properties = {"itgo.recovery.enabled=false", "spring.datasource.url=${ITGO_TEST_DATABASE_URL}"})
@EnabledIfEnvironmentVariable(named = "ITGO_TEST_DATABASE_URL", matches = ".+")
class CouponRecoveryTest {
  @Autowired JdbcTemplate db;
  @Autowired TravelService travel;
  @Autowired TerminalService terminal;
  @MockitoBean CouponLedger ledger;

  @Test
  void failedPassRelayLeavesCommittedWorkAndNoPartialTickets() {
    UUID id = UUID.randomUUID();
    String wallet = "0x" + id.toString().replace("-", "") + "00000000";
    db.update("insert into guest values(?,?,?,now()+interval '1 day')",
        id, Access.digest(id.toString()), wallet);
    var guest = new Access.Guest(id, wallet);
    when(ledger.issue(eq(21), eq(wallet), anyString())).thenAnswer(invocation -> {
      assertFalse(TransactionSynchronizationManager.isActualTransactionActive(), "RPC holds a DB transaction");
      throw new ApiProblem(503, "LEDGER_UNAVAILABLE", "pending");
    });
    assertThrows(ApiProblem.class, () -> travel.issueGranted(guest, 21));
    assertEquals(1, count("select count(*) from pass_intent where guest=? and not finished", id));
    assertEquals(0, count("select count(*) from pass where guest=?", id));
  }

  @Test
  void orderRelayRunsOutsideTransactionAndFinalizesOnce() {
    UUID guest = UUID.randomUUID(), pass = UUID.randomUUID(), order = UUID.randomUUID();
    String wallet = "0x" + guest.toString().replace("-", "") + "00000000";
    String tx = CouponLedger.hash(order.toString()), block = CouponLedger.hash(pass.toString());
    long token = -(guest.getMostSignificantBits() & Long.MAX_VALUE);
    db.update("insert into guest values(?,?,?,now()+interval '1 day')", guest, Access.digest(wallet), wallet);
    db.update("insert into pass(id,guest,course,tx,block_no) values(?,?,11,?,1)", pass, guest, block);
    db.update("insert into ticket values(?,?,2,now()+interval '1 day')", token, pass);
    String code = "ITGO1-" + order.toString().replace("-", "").substring(0,20).toUpperCase();
    db.update("insert into presentation values(?,?,now()+interval '1 day')", Access.digest(code), token);
    var input = new TerminalService.Order(order, code, 6000);
    terminal.accept(2, input);
    terminal.accept(2, input);
    var conflict = assertThrows(ApiProblem.class, () -> terminal.accept(2, new TerminalService.Order(order, code, 7000)));
    assertEquals("ORDER_CONFLICT", conflict.code);
    when(ledger.redeem(eq(token), eq(wallet), eq(2), eq(6000), anyString(), eq(false))).thenAnswer(invocation -> {
      assertFalse(TransactionSynchronizationManager.isActualTransactionActive(), "RPC holds a DB transaction");
      return new CouponLedger.Receipt(tx, 2, block, 1, 0, 1000, Instant.now());
    });
    assertEquals(tx, terminal.finish(2, order).get("tx"));
    assertEquals(tx, terminal.finish(2, order).get("tx"));
    verify(ledger, times(1)).redeem(eq(token), eq(wallet), eq(2), eq(6000), anyString(), eq(false));
    assertEquals(1, count("select count(*) from redemption where order_id=? and discount=1000", order));
    assertThrows(ApiProblem.class, () -> terminal.result(1, order));
  }

  private int count(String sql, UUID subject) {
    return db.queryForObject(sql, Integer.class, subject);
  }
}
