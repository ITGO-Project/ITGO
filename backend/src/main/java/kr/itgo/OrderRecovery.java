package kr.itgo;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@EnableScheduling
@ConditionalOnProperty(name = "itgo.recovery.enabled", matchIfMissing = true)
class OrderRecovery {
  private static final Logger log = LoggerFactory.getLogger(OrderRecovery.class);
  private final JdbcTemplate db;
  private final TerminalService service;
  private final TravelService travel;

  OrderRecovery(JdbcTemplate db, TerminalService service, TravelService travel) {
    this.db = db;
    this.service = service;
    this.travel = travel;
  }

  @Scheduled(fixedDelay = 5000L, initialDelay = 10000L)
  void retry() {
    var pending =
        db.queryForList(
            """
            update pos_intent set attempts=attempts+1,
            next_try=now()+make_interval(secs => least(120, 5 * (1 << least(attempts,5)))) where (shop,order_id) in
            (select shop,order_id from pos_intent where not finished and failure_code is null and next_try<=now()
            order by next_try limit 12 for update skip locked) returning shop,order_id\
            """);
    for (var item : pending) {
      try {
        service.finish((int) item.get("shop"), (UUID) item.get("order_id"));
      } catch (RuntimeException e) {
        log.warn(
            "Order {} waits for reconciliation ({})",
            item.get("order_id"),
            e.getClass().getSimpleName());
      }
    }
  }

  @Scheduled(fixedDelay = 5000L, initialDelay = 10000L)
  void retryPasses() {
    var pending = db.queryForList("""
        update pass_intent set attempts=attempts+1,
        next_try=now()+make_interval(secs => least(120, 5 * (1 << least(attempts,5)))) where (guest,course) in
        (select guest,course from pass_intent where not finished and failure_code is null and next_try<=now()
        order by next_try limit 12 for update skip locked) returning guest,course
        """);
    for (var item : pending) {
      try {
        travel.finishPass((UUID) item.get("guest"), (int) item.get("course"));
      } catch (RuntimeException e) {
        log.warn("Pass reconciliation deferred for course {} ({})", item.get("course"), e.getClass().getSimpleName());
      }
    }
  }
}
