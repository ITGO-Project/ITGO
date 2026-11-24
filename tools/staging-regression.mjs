import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";

const contracts = createRequire(
  new URL("../contracts/package.json", import.meta.url)
);
const { id } = contracts("ethers");

export function session(base) {
  let cookie = "";
  async function request(path, body, expected = 200) {
    const response = await fetch(base + "/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        "X-ITGO-Request": "1",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) cookie = cookies.map((c) => c.split(";")[0]).join("; ");
    const data = await response.json();
    assert.ok(
      [expected].flat().includes(response.status),
      path + " HTTP " + response.status + " " + (data.code || "")
    );
    return data;
  }
  return { request, cookie: () => cookie };
}

export async function until(label, check, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await delay(150);
  }
  throw Error("Timed out waiting for " + label);
}

async function interruptAfterMining(
  stage,
  table,
  event,
  ref,
  action,
  persisted
) {
  const { db, rpc, deployment } = stage;
  const gate = await db.connect();
  let request;
  try {
    await gate.query("begin");
    // Fixture-only DB barrier: reads and command acceptance continue, final projection cannot commit.
    await gate.query("lock table " + table + " in share mode");
    request = action().then(
      () => "returned",
      () => "interrupted"
    );
    const log = await until("mined " + table, async () => {
      const list = await rpc("eth_getLogs", [
        {
          address: deployment.contract,
          fromBlock: "0x" + deployment.deployedBlock.toString(16),
          toBlock: "latest",
          topics: [id(event), ref],
        },
      ]);
      return list[0];
    });
    assert.equal(
      await persisted(),
      false,
      "projection must still be uncommitted"
    );
    await stage.stopApi(true);
    assert.equal(await request, "interrupted");
    return log;
  } finally {
    await gate.query("rollback");
    gate.release();
    await stage.startApi();
  }
}

export async function upgradeInFlight(stage, user, wallet) {
  const merchant = session(stage.base);
  await merchant.request("/merchant/login", { shop: 1, key: stage.grillKey });
  const ticket = wallet.tickets.find((t) => t.shop === 1);
  const qr = await user.request("/tickets/" + ticket.token + "/qr", {});
  const order = randomUUID();
  const hasOrder = async () =>
    (
      await stage.db.query(
        "select 1 from redemption where shop=1 and order_id=$1",
        [order]
      )
    ).rowCount === 1;
  const mined = await interruptAfterMining(
    stage,
    "redemption",
    "TravelRedemption(bytes32,uint256,uint256,uint8,uint256,uint256)",
    id("itgo:pos:v1:1:" + order),
    () =>
      merchant.request("/merchant/orders", {
        order,
        code: qr.code,
        gross: 22000,
      }),
    hasOrder
  );
  await until("pre-upgrade in-flight order", hasOrder);
  const proof = await merchant.request("/merchant/proof/" + order);
  assert.ok(proof.verified);
  assert.equal(proof.receipt.tx, mined.transactionHash);
  const original = await stage.rpc("eth_getTransactionByHash", [
    mined.transactionHash,
  ]);
  const next = await stage.rpc("eth_getTransactionCount", [
    stage.deployment.operator,
    "latest",
  ]);
  assert.equal(
    BigInt(next),
    BigInt(original.nonce) + 1n,
    "upgrade replay broadcast a second transaction"
  );
}

export async function restartRegression(stage) {
  const { base, db } = stage;
  const traveler = session(base),
    merchant = session(base);
  await traveler.request("/session", {});
  const before = await merchant.request("/merchant/login", {
    shop: 2,
    key: stage.cafeKey,
  });
  const wallet = await traveler.request("/passes/11", {});
  const ticket = wallet.tickets.find((t) => t.shop === 2);
  const qr = await traveler.request("/tickets/" + ticket.token + "/qr", {});
  const order = randomUUID(),
    body = { order, code: qr.code, gross: 6000 };
  const ref = id("itgo:pos:v1:2:" + order);
  const hasOrder = async () =>
    (
      await db.query("select 1 from redemption where shop=2 and order_id=$1", [
        order,
      ])
    ).rowCount === 1;
  const mined = await interruptAfterMining(
    stage,
    "redemption",
    "TravelRedemption(bytes32,uint256,uint256,uint8,uint256,uint256)",
    ref,
    () => merchant.request("/merchant/orders", body),
    hasOrder
  );
  await until("order recovery without a client retry", hasOrder);
  async function compare() {
    const guest = await traveler.request(
      "/tickets/" + ticket.token + "/receipt"
    );
    const shop = await merchant.request("/merchant/proof/" + order);
    assert.ok(guest.verified && shop.verified);
    assert.equal(guest.order_ref, ref);
    assert.equal(shop.order_ref, ref);
    for (const field of [
      "token",
      "gross",
      "discount",
      "reason",
      "tx",
      "block_no",
      "block_hash",
      "log_index",
      "created",
    ]) {
      assert.deepEqual(guest.receipt[field], shop.receipt[field], field);
    }
    assert.equal(guest.receipt.tx, mined.transactionHash);
    assert.equal(guest.receipt.block_hash, mined.blockHash);
    assert.equal(guest.receipt.log_index, Number(mined.logIndex));
    assert.equal(guest.receipt.discount, 1000);
    return shop;
  }
  await compare();
  const exact = await merchant.request("/merchant/orders", body);
  assert.equal(exact.tx, mined.transactionHash);
  const rejected = await merchant.request(
    "/merchant/orders",
    { ...body, order: randomUUID() },
    409
  );
  assert.equal(rejected.code, "ALREADY_USED");
  assert.equal(rejected.discount, 0);
  const state = await merchant.request("/merchant/state");
  assert.equal(state.totals.uses - before.totals.uses, 1);
  assert.equal(state.totals.discount - before.totals.discount, 1000);
  assert.equal(state.totals.rejected - before.totals.rejected, 1);

  const other = session(base);
  await other.request("/session", {});
  const {
    rows: [guest],
  } = await db.query(
    "select id from guest where secret=encode(sha256(convert_to($1,'UTF8')),'hex')",
    [other.cookie().split("=")[1]]
  );
  const passRef = id("pass:12:" + guest.id);
  const hasPass = async () =>
    (
      await db.query("select 1 from pass where guest=$1 and course=12", [
        guest.id,
      ])
    ).rowCount === 1;
  const issued = await interruptAfterMining(
    stage,
    "pass",
    "TravelPassIssued(bytes32,address,uint256)",
    passRef,
    () => other.request("/passes/12", {}),
    hasPass
  );
  await until("pass recovery without a client retry", hasPass);
  const proof = await other.request("/passes/12/receipt");
  assert.ok(proof.verified);
  assert.equal(proof.tx, issued.transactionHash);
  assert.equal(proof.tickets.length, 2);
  console.log(
    "PASS: mined before API crash, automatic order AND pass recovery; identical customer/merchant receipt"
  );
  return {
    compare,
    traveler,
    merchant,
    order,
    ticket: ticket.token,
    receipt: {
      order,
      token: ticket.token,
      paid_order_gross: 6000,
      discount: 1000,
      uses: 1,
      rejected: 1,
      tx: mined.transactionHash,
      block_hash: mined.blockHash,
      log_index: Number(mined.logIndex),
      rejection_tx: rejected.tx,
      issuance_tx: issued.transactionHash,
    },
  };
}
