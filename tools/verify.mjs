import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
const contractTools = createRequire(new URL("../contracts/package.json", import.meta.url));
const { Contract, JsonRpcProvider, id: evmHash } = contractTools("ethers");
const base = process.env.ITGO_TEST_WEB || "http://127.0.0.1:3018";
const rpcUrl = process.env.ITGO_TEST_RPC || "http://127.0.0.1:8558";
const runtime = process.env.ITGO_TEST_RUNTIME || fileURLToPath(new URL("../.itgo/", import.meta.url));
const key = async (name) => (await readFile(path.join(runtime, name), "utf8")).trim();
function client() {
  let cookie = "";
  return async (path, body, status = 200) => {
    const res = await fetch(base + "/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-ITGO-Request": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.headers.getSetCookie().length)
      cookie = res.headers
        .getSetCookie()
        .map((x) => x.split(";")[0])
        .join("; ");
    const payload = await res.text();
    let data;
    try {
      data = payload ? JSON.parse(payload) : {};
    } catch {
      data = {};
    }
    const accepted = Array.isArray(status) ? status : [status];
    assert.ok(
      accepted.includes(res.status),
      path + " response " + res.status + " " + (data.code || ""),
    );
    return data;
  };
}
const guest = client(),
  stranger = client(),
  cafe = client(),
  grill = client();
const db = new pg.Client({
  host: "127.0.0.1",
  port: Number(process.env.ITGO_TEST_DB_PORT || 55448),
  user: "itgo",
  database: process.env.ITGO_TEST_DB_NAME || "postgres",
  password: await key("db-password"),
});
async function query(sql, params = []) {
  return (await db.query(sql, params)).rows;
}
async function rpc(method, params) {
  const reply = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const data = await reply.json();
  assert.ok(!data.error, method);
  return data.result;
}
await db.connect();
try {
  const catalog = await guest("/catalog");
  assert.equal(catalog.courses.length, 3);
  await stranger("/merchant/state", undefined, 401);
  await guest("/session", {});
  await stranger("/session", {});
  const [first, again] = await Promise.all([guest("/passes/11", {}), guest("/passes/11", {})]);
  assert.deepEqual(first.passes, again.passes);
  assert.equal(first.tickets.length, 3);
  const cafeTicket = first.tickets.find((t) => t.shop === 2);
  assert.ok(cafeTicket);
  const issuance = await guest("/passes/11/receipt");
  assert.equal(issuance.verified, true);
  assert.equal(issuance.tx, first.passes[0].tx);
  assert.deepEqual(issuance.tickets.map(t => [t.token, t.shop]), first.tickets.map(t => [t.token, t.shop]));
  await stranger("/passes/11/receipt", undefined, 404);
  await guest("/tickets/" + cafeTicket.token + "/receipt", undefined, 404);
  await stranger("/tickets/" + cafeTicket.token + "/qr", {}, 409);
  const initial = await cafe("/merchant/login", { shop: 2, key: await key("cafe-key") });
  await grill("/merchant/login", { shop: 1, key: await key("grill-key") });
  const qr = await guest("/tickets/" + cafeTicket.token + "/qr", {});
  assert.ok(Date.parse(qr.expires) > Date.now());
  const send = (who, order, amount, expected) =>
    who("/merchant/orders", { order, code: qr.code, gross: amount }, expected);
  const wrong = await send(grill, randomUUID(), 6000, 409);
  assert.equal(wrong.code, "WRONG_SHOP");
  const small = await send(cafe, randomUUID(), 1000, 409);
  assert.equal(small.code, "BELOW_MINIMUM");
  const order = randomUUID();
  const [success, retry] = await Promise.all([
    send(cafe, order, 6000, 200),
    send(cafe, order, 6000, 200),
  ]);
  assert.equal(success.tx, retry.tx);
  assert.equal(success.discount, 1000);
  assert.equal(success.token, cafeTicket.token);
  assert.equal((await send(cafe, order, 7000, 409)).code, "ORDER_CONFLICT");
  const duplicate = await send(cafe, randomUUID(), 6000, 409);
  assert.equal(duplicate.reason, 5);
  assert.equal(duplicate.discount, 0);
  assert.notEqual(duplicate.tx, success.tx);
  await grill("/merchant/proof/" + order, undefined, 404);
  await guest("/tickets/" + cafeTicket.token + "/qr", {}, 409);
  const wallet = await guest("/wallet");
  assert.equal(wallet.tickets.find((t) => t.token === cafeTicket.token).state, "used");
  const state = await cafe("/merchant/state");
  assert.equal(state.totals.uses - initial.totals.uses, 1);
  assert.equal(state.totals.discount - initial.totals.discount, 1000);
  const proof = await cafe("/merchant/proof/" + order);
  assert.equal(proof.verified, true);
  const customer = await guest("/tickets/" + cafeTicket.token + "/receipt");
  assert.equal(customer.verified, true);
  for (const field of ["token","tx","block_hash","block_no","log_index","discount","gross","reason"]) {
    assert.equal(customer.receipt[field], proof.receipt[field], field);
  }
  assert.equal(customer.order_ref, proof.order_ref);
  assert.ok(!("history" in customer) && !("shop_uses" in customer) && !("order_id" in customer.receipt));
  await stranger("/tickets/" + cafeTicket.token + "/receipt", undefined, 404);
  const outcomes = [[order, 0, 1000, true], [duplicate.order_id, 5, 0, true]];
  for (const p of [proof, await cafe("/merchant/proof/" + duplicate.order_id)]) {
    assert.deepEqual(p.history.map(r => [r.order_id, r.reason, r.discount, r.verified]), outcomes);
    assert.equal(p.shop_uses, state.totals.uses);
  }
  const cafeUses = await cafe("/merchant/uses");
  assert.ok(cafeUses.orders.some(r => r.order_id === order));
  assert.ok(cafeUses.orders.every(r => r.reason === 0));
  assert.ok(!(await grill("/merchant/uses")).orders.some(r => r.order_id === order));
  assert.ok(!(await cafe("/merchant/uses?before=" + order)).orders.some(r => r.order_id === order));
  const actual = await rpc("eth_getTransactionReceipt", [success.tx]);
  assert.equal(actual.blockHash, success.block_hash);
  assert.equal(actual.status, "0x1");
  assert.equal(Number(BigInt(actual.blockNumber)), success.block_no);
  const ev = actual.logs.find(
    (x) =>
      x.address.toLowerCase() === proof.contract.toLowerCase() &&
      x.topics[1] === proof.order_ref &&
      Number(BigInt(x.logIndex)) === success.log_index,
  );
  assert.ok(ev);
  assert.equal(Number(BigInt(ev.topics[2])), cafeTicket.token);
  assert.equal(Number(BigInt(ev.topics[3])), 2);
  const vals = ev.data
    .slice(2)
    .match(/.{64}/g)
    .map((x) => Number(BigInt("0x" + x)));
  assert.deepEqual(vals, [0, 6000, 1000]);
  const [stored] = await query(
    "select tx,reason,discount from redemption where shop=2 and order_id=$1",
    [order],
  );
  assert.equal(stored.tx, success.tx);
  assert.equal(stored.discount, 1000);
  assert.equal(stored.reason, 0);
  // Two terminals present the same unused coupon at once, each with its own physical order.
  const another = await guest("/passes/12", {});
  const second = another.tickets.find((t) => t.course === 12 && t.shop === 2);
  const secondQr = await guest("/tickets/" + second.token + "/qr", {});
  const contenders = await Promise.all(
    [randomUUID(), randomUUID()].map(async (id) => {
      const path = "/merchant/orders";
      const c = client();
      await c("/merchant/login", { shop: 2, key: await key("cafe-key") });
      return c(path, { order: id, code: secondQr.code, gross: 6000 }, [200, 409]);
    }),
  );
  assert.deepEqual(contenders.map((r) => r.reason).sort(), [0, 5]);
  // Represent an interrupted worker after the local chain mined its transaction but before the DB write.
  const recovered = await guest("/passes/13", {});
  const third = recovered.tickets.find((t) => t.course === 13 && t.shop === 2);
  const thirdQr = await guest("/tickets/" + third.token + "/qr", {});
  const recoveryId = randomUUID();
  const hash = createHash("sha256").update(thirdQr.code).digest("hex");
  await query("insert into pos_intent(shop,order_id,token,qr_hash,gross) values(2,$1,$2,$3,6000)", [
    recoveryId,
    third.token,
    hash,
  ]);
  const [holder] = await query(
    "select g.wallet from ticket t join pass p on p.id=t.pass join guest g on g.id=p.guest where t.token=$1",
    [third.token],
  );
  const deployment = JSON.parse(await key("deployment.json"));
  const provider = new JsonRpcProvider(rpcUrl);
  let mined;
  try {
    const signer = await provider.getSigner(deployment.operator);
    const relay = new Contract(
      deployment.contract,
      ["function redeemTravelOrder(uint256,address,uint256,uint256,bytes32) returns(uint8)"],
      signer,
    );
    mined = await (
      await relay.redeemTravelOrder(
        third.token,
        holder.wallet,
        2,
        6000,
        evmHash("itgo:pos:v1:2:" + recoveryId),
      )
    ).wait();
  } finally {
    await provider.destroy();
  }
  let restored = false;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const [item] = await query("select finished from pos_intent where shop=2 and order_id=$1", [
      recoveryId,
    ]);
    if (item?.finished) {
      restored = true;
      break;
    }
  }
  assert.ok(restored, "pending order must be recovered");
  const recoveredProof = await cafe("/merchant/proof/" + recoveryId);
  assert.equal(recoveredProof.verified, true);
  assert.equal(recoveredProof.receipt.tx, mined.hash);
  console.log(
    JSON.stringify(
      {
        check: "PASS",
        coverage: [
          "course+free pass",
          "concurrent pass issue",
          "traveler ownership",
          "merchant scope",
          "minimum spend",
          "exact retry",
          "distinct-order reuse",
          "concurrent reuse",
          "guest wallet",
          "merchant totals",
          "database+receipt log fields",
          "same receipt for traveler and merchant",
          "owner-scoped pass and coupon receipts",
          "per-coupon outcomes and store-scoped growth orders",
          "durable recovery",
        ],
        order,
        token: success.token,
        chain: proof.chain_id,
        tx: success.tx,
        blocked: duplicate.tx,
      },
      null,
      2,
    ),
  );
} finally {
  await db.end();
}
