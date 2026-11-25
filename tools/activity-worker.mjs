import pg from "pg";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { activityLedger } from "../contracts/scripts/activity-ledger.mjs";

export async function publishActivity(db, ledger) {
  const client = await db.connect();
  try {
    if (!(await client.query("select pg_try_advisory_lock(45290272) as acquired")).rows[0].acquired)
      return;
    const rows = (
      await client.query(`select r.* from redemption r left join growth_activity_receipt a using(shop,order_id)
      where r.shop=2 and r.reason=0 and a.order_id is null order by r.block_no,r.log_index limit 20`)
    ).rows;
    for (const row of rows) {
      const anchor = await ledger.publish(row),
        target = ledger.manifest;
      await client.query(
        `insert into growth_activity_receipt(shop,order_id,source_tx,source_block_hash,log_index,
        destination_chain,registry,destination_tx,destination_block,destination_hash) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing`,
        [
          row.shop,
          row.order_id,
          row.tx,
          row.block_hash,
          row.log_index,
          target.chain,
          target.registry,
          anchor.tx,
          anchor.block,
          anchor.hash,
        ]
      );
    }
  } finally {
    try {
      await client.query("select pg_advisory_unlock(45290272)");
    } finally {
      client.release();
    }
  }
}
if (pathToFileURL(process.argv[1]).href === import.meta.url) {
  const setup = process.argv.includes("--setup");
  let db, ledger;
  try {
    ledger = await activityLedger(process.env, setup || process.env.ITGO_CHAIN_ID === "31337");
    if (setup) {
      console.log("Investment activity registry", ledger.manifest.registry);
    } else {
      const endpoint = new URL(process.env.ITGO_DATABASE_URL.replace(/^jdbc:/, ""));
      endpoint.username = process.env.ITGO_DB_USER;
      endpoint.password = process.env.ITGO_DB_PASSWORD;
      db = new pg.Pool({ connectionString: endpoint.toString(), max: 2 });
      do {
        try {
          await publishActivity(db, ledger);
        } catch (e) {
          if (process.argv.includes("--once")) throw e;
          console.error("Activity publication pending", e.code || e.name);
        }
        if (process.argv.includes("--once")) break;
        await delay(6000);
      } while (true);
    }
  } catch (e) {
    console.error("Activity worker stopped", e.code || e.name);
    process.exitCode = 1;
  } finally {
    if (db) await db.end();
    if (ledger) await ledger.close();
  }
}
