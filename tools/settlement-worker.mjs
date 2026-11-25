import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { connectClearing } from "../contracts/scripts/merchant-clearing.mjs";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const { id } = createRequire(new URL("../contracts/package.json", import.meta.url))("ethers");

// Only local merchant orders are test approvals. Partner approval data requires its own verified source.
export async function syncSettlements(db, chain) {
  const session = await db.connect();
  try {
    if (!(await session.query("select pg_try_advisory_lock(45290271) as locked")).rows[0].locked)
      return;
    const currentBlock = await chain.p.getBlock("latest");
    const rows = (
      await session.query(
        `
      select r.shop,r.order_id,r.gross-r.discount as net,r.tx from redemption r
      left join merchant_clearing c on (r.shop,r.order_id)=(c.shop,c.order_id)
      where r.reason=0 and r.gross>r.discount and r.shop=any($2::integer[])
      and (c.ref is null or (c.paid_tx is null and c.due<=to_timestamp($1)))
      order by r.created limit 25
    `,
        [
          chain.config.chain === 56357
            ? Math.max(currentBlock.timestamp, Math.floor(Date.now() / 1000) - 3)
            : currentBlock.timestamp,
          (
            await Promise.all(
              [1, 2, 3].map(async (shop) =>
                BigInt(await chain.merchant(shop)) !== 0n ? shop : null
              )
            )
          ).filter(Boolean),
        ]
      )
    ).rows;
    for (const row of rows) {
      const ref = id("itgo:pos:v1:" + row.shop + ":" + row.order_id);
      const data = await chain.record(row.tx, { ref, net: row.net, shop: row.shop });
      await session.query(
        `insert into merchant_clearing(shop,order_id,ref,chain_id,clearing,amount,due,accepted_tx,paid_tx)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict(shop,order_id) do update set paid_tx=coalesce(merchant_clearing.paid_tx,excluded.paid_tx)`,
        [
          row.shop,
          row.order_id,
          data.ref,
          data.chain,
          data.clearing,
          data.net,
          data.due,
          data.accepted,
          data.paid,
        ]
      );
    }
  } finally {
    try {
      await session.query("select pg_advisory_unlock(45290271)");
    } finally {
      session.release();
    }
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const database = new URL(process.env.ITGO_DATABASE_URL.replace(/^jdbc:/, ""));
  database.username = process.env.ITGO_DB_USER;
  database.password = process.env.ITGO_DB_PASSWORD;
  const db = new pg.Pool({ connectionString: database.toString(), max: 2 });
  const network = Number(process.env.ITGO_CHAIN_ID || 31337);
  if (network === 56357 && process.env.ITGO_TEST_SETTLEMENT !== "true")
    throw Error("Explicit test order clearing must be enabled");
  let chain;
  try {
    chain = await connectClearing({
      rpc: process.env.ITGO_RPC_URL,
      network,
      file: process.env.ITGO_CLEARING_FILE,
      privateKey: process.env.ITGO_CLEARING_PRIVATE_KEY,
      couponFile: process.env.ITGO_DEPLOYMENT,
      initialize: network === 31337,
    });
    do {
      try {
        await syncSettlements(db, chain);
      } catch (e) {
        if (process.argv.includes("--once")) throw e;
        console.error("Settlement reconciliation pending", e.code || e.name);
      }
      if (process.argv.includes("--once")) break;
      await delay(5000);
    } while (true);
  } catch (e) {
    console.error("Settlement worker stopped", e.code || e.name);
    process.exitCode = 1;
  } finally {
    await db.end();
    if (chain) await chain.p.destroy();
  }
}
