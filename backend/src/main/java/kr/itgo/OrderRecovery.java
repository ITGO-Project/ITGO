package kr.itgo;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@EnableScheduling
class OrderRecovery {
  private static final Logger log = LoggerFactory.getLogger(OrderRecovery.class);
  private final JdbcTemplate db;
  private final TerminalService service;

  OrderRecovery(JdbcTemplate db, TerminalService service) {
    this.db = db;
    this.service = service;
  }

  @Scheduled(fixedDelay = 5000L, initialDelay = 10000L)
  void retry() {
    var pending =
        db.queryForList(
            """
            update pos_intent set next_try=now()+interval '30 seconds' where (shop,order_id) in
            (select shop,order_id from pos_intent where not finished and next_try<=now()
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
}
