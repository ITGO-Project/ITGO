import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { paidPass, session, signedTraveler, until } from "./staging-regression.mjs";

export async function checkSlowChain(stage, replica) {
  const { db, rpc, base } = stage;
  const clients = await Promise.all(
    Array.from({ length: 10 }, async (_, i) => {
      const guest = await signedTraveler(i % 2 ? replica : base, base);
      const checkout = await guest.request("/checkouts/13", {});
      return { guest, checkout };
    })
  );
  const tourist = await signedTraveler(base),
    merchant = session(replica, base);
  await tourist.request("/session", {});
  const wallet = await paidPass(tourist, 11);
  const ticket = wallet.tickets.find((t) => t.shop === 1);
  const qr = await tourist.request("/tickets/" + ticket.token + "/qr", {});
  await merchant.request("/merchant/login", { shop: 1, key: stage.grillKey });
  const order = randomUUID();
  const count = async (sql) => Number((await db.query(sql)).rows[0].n);
  const before = await count("select count(*) n from relay_submission");
  await rpc("evm_setAutomine", [false]);
  let requests = [];
  try {
    requests = clients.map(({guest, checkout}) => guest.request("/checkouts/" + checkout.id + "/sandbox-approval", {}, [200, 503]));
    requests.push(
      merchant.request(
        "/merchant/orders",
        { order, code: qr.code, gross: 22000 },
        [200, 503]
      )
    );
    // Attach rejection handlers immediately while the test observes both independent API servers.
    const responses = Promise.all(requests);
    responses.catch(() => {});
    await until(
      "11 distinct journal entries while mining is paused",
      async () =>
        (await count(
          "select count(*) n from relay_submission where raw_tx is not null"
        )) >=
        before + 11
    );
    await until("backlog visible to operations", async () => {
      const metric = await (
        await fetch(stage.metrics + "/itgo.relay.pending")
      ).json();
      return metric.measurements?.some((sample) => sample.value >= 11);
    });
    assert.equal(
      (
        await db.query(
          "select finished from pos_intent where shop=1 and order_id=$1",
          [order]
        )
      ).rows[0].finished,
      false
    );
    for (const api of [base, replica]) {
      for (const path of ["/livez", "/readyz", "/api/catalog"]) {
        assert.equal(
          (await fetch(api + path, { signal: AbortSignal.timeout(3000) }))
            .status,
          200
        );
      }
    }
    await until(
      "no application connection idle in a DB transaction during mining",
      async () =>
        (await count(
          "select count(*) n from pg_stat_activity where datname=current_database() and usename='itgo' and state='idle in transaction'"
        )) === 0
    );
    await rpc("evm_setAutomine", [true]);
    await rpc("evm_mine");
    await responses;
  } finally {
    await rpc("evm_setAutomine", [true]);
    await rpc("evm_mine");
    await Promise.allSettled(requests);
  }
  await until(
    "all independent guest passes in wallets",
    async () =>
      (
        await Promise.all(clients.map(({guest}) => guest.request("/wallet")))
      ).every((w) => w.tickets.length === 2),
    60000
  );
  await until(
    "other merchant order reconciled",
    async () =>
      (
        await db.query(
          "select finished from pos_intent where shop=1 and order_id=$1",
          [order]
        )
      ).rows[0]?.finished,
    60000
  );
  const proof = await merchant.request("/merchant/proof/" + order);
  assert.ok(proof.verified);
  assert.equal(proof.receipt.discount, ticket.discount);
  console.log(
    "PASS: 2 API processes, 11 outstanding operations, catalog/readiness available with mining paused"
  );
  return {
    api_instances: 2,
    pending_operations: 11,
    independent_store_order_recovered: true,
  };
}
