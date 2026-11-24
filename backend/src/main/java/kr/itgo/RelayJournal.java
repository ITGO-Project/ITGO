package kr.itgo;

import java.math.BigInteger;
import java.sql.ResultSet;
import java.sql.SQLException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class RelayJournal {
  record Submission(String payloadHash, String signer, long nonce, BigInteger gasPrice, String raw, String hash) {}

  private final JdbcTemplate db;
  RelayJournal(JdbcTemplate db) { this.db = db; }

  private Submission row(ResultSet r, int index) throws SQLException {
    return new Submission(r.getString("payload_hash"), r.getString("signer"), r.getLong("nonce"),
        r.getBigDecimal("gas_price").toBigIntegerExact(), r.getString("raw_tx"), r.getString("tx_hash"));
  }

  Submission get(String ref) {
    return db.query("select * from relay_submission where ref=?", this::row, ref).stream().findFirst().orElse(null);
  }

  // Only nonce allocation is serialized. RPC and signing happen after this transaction commits.
  @Transactional
  public Submission reserve(String ref, String payloadHash, String signer, long pendingNonce, BigInteger gasPrice) {
    TravelService.lock(db, "relay:" + signer);
    var existing = get(ref);
    if (existing != null) return existing;
    db.update("""
        insert into relay_submission(ref,payload_hash,signer,nonce,gas_price)
        select ?,?,?,greatest(?, coalesce(max(nonce)+1,0)),? from relay_submission where signer=?
        """, ref, payloadHash, signer, pendingNonce, new java.math.BigDecimal(gasPrice), signer);
    return get(ref);
  }

  Submission signed(String ref, String raw, String hash) {
    db.update("update relay_submission set raw_tx=?,tx_hash=? where ref=? and raw_tx is null", raw, hash, ref);
    return get(ref);
  }
}
