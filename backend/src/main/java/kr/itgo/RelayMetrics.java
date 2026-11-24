package kr.itgo;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class RelayMetrics {
  private final JdbcTemplate db;
  private final AtomicLong pending = new AtomicLong(), oldest = new AtomicLong(), stopped = new AtomicLong();

  RelayMetrics(JdbcTemplate db, MeterRegistry meters) {
    this.db = db;
    Gauge.builder("itgo.relay.pending", pending, AtomicLong::get).register(meters);
    Gauge.builder("itgo.relay.oldest.seconds", oldest, AtomicLong::get).register(meters);
    Gauge.builder("itgo.relay.reverted", stopped, AtomicLong::get).register(meters);
  }

  @Scheduled(fixedDelay = 5000)
  void refresh() {
    db.query("""
        select count(*) filter(where failure_code is null) pending,
        coalesce(extract(epoch from now()-min(accepted) filter(where failure_code is null)),0)::bigint oldest,
        count(*) filter(where failure_code is not null) stopped from (
          select accepted,failure_code from pos_intent where not finished union all
          select accepted,failure_code from pass_intent where not finished
        ) as unfinished
        """, r -> {
      pending.set(r.getLong("pending"));
      oldest.set(r.getLong("oldest"));
      stopped.set(r.getLong("stopped"));
    });
  }
}
