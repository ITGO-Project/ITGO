// Exercises the running KCP partner profile with a dedicated, funded GIWA Sepolia traveler.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { confirmed } from "../contracts/scripts/confirmed.mjs";
const { Contract, Interface, Wallet, JsonRpcProvider, id, getBytes, toUtf8String } = createRequire(
  new URL("../contracts/package.json", import.meta.url)
)("ethers");
const root = new URL("../", import.meta.url);
const loadFile = async (name) => JSON.parse(await readFile(new URL(name, root)));
const profile = await loadFile("contracts/deployments/giwa-investment.json");
const kcp = await loadFile("contracts/deployments/kcp-travel.json");
const attest = await loadFile("evidence/giwa-traveler-attestation.json");
const file = new URL("evidence/public-service-journey.json", root);
const state = new URL(".itgo/staging/kcp-service/", root);
const { site } = JSON.parse(await readFile(new URL("instance.json", state)));
assert.equal(new URL(site).hostname, "127.0.0.1");
const rpc = new JsonRpcProvider("https://sepolia-rpc.giwa.io");
const user = new Wallet(process.env.ITGO_TEST_TRAVELER_PRIVATE_KEY, rpc);
assert.equal(user.address, attest.traveler);
let result = {
  traveler: user.address,
  auth: "Browser SIWE signature through the EIP-1193 test driver",
  checkout: "Simulated PAYCO approval (no external charge)",
  couponChain: kcp.chainId,
  investmentChain: profile.chainId,
  dojang: attest.issuance,
  offering: profile.gateway,
};
try {
  result = JSON.parse(await readFile(file));
  assert.equal(result.traveler, user.address);
  assert.equal(result.offering, profile.gateway);
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const save = () => writeFile(file, JSON.stringify(result, null, 2) + "\n");
async function eventually(label, work, ms = 90000, pause = 2000) {
  let deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const v = await work();
    if (v) return v;
    await delay(pause);
  }
  throw Error("Waiting for " + label);
}
const browserEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("ITGO_")));
const browser = await chromium.launch({ env: browserEnv });
const traveler = await browser.newContext({
  viewport: { width: 390, height: 844 },
  locale: "ko-KR",
});
const terminal = await browser.newContext();
async function api(ctx, path, body) {
  const read = body === undefined;
  for (let attempt = 0; ; attempt++) {
    const response = await ctx.request.fetch(site + "/api" + path, {
      method: read ? "GET" : "POST",
      data: body,
      headers: { "X-ITGO-Request": "1", Origin: site },
      timeout: 30000,
    });
    if (read && attempt < 3 && [429, 502, 503, 504].includes(response.status())) {
      await delay(1000 * (attempt + 1));
      continue;
    }
    const text = await response.text();
    return { status: response.status(), data: text ? JSON.parse(text) : {} };
  }
}
try {
  assert.equal((await rpc.getNetwork()).chainId, 91342n);
  await eventually("KCP service readiness", async () => {
    try {
      const response = await api(traveler, "/health");
      if (response.status !== 200) return false;
      assert.equal(response.data.chain_id, 56357);
      return true;
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      return false;
    }
  }, 45000);
  const page = await traveler.newPage();
  await page.exposeFunction("testSignature", async ({ method, params = [] }) => {
    switch (method) {
      case "eth_requestAccounts":
      case "eth_accounts":
        return [user.address];
      case "eth_chainId":
        return "0x" + profile.chainId.toString(16);
      case "personal_sign": {
        const message = toUtf8String(getBytes(params[0]));
        assert.equal(params[1].toLowerCase(), user.address.toLowerCase());
        assert(
          message.startsWith(new URL(site).host + " wants you to sign in") &&
            message.includes("URI: " + site + "\n")
        );
        return user.signMessage(message);
      }
      case "eth_sendTransaction": {
        const [tx] = params;
        assert.equal(tx.from.toLowerCase(), user.address.toLowerCase());
        assert.equal(tx.to.toLowerCase(), profile.gateway.toLowerCase());
        assert.equal(tx.data, id("participate()").slice(0, 10));
        assert.equal(BigInt(tx.value), 0n);
        const pending = await user.sendTransaction({ to: tx.to, data: tx.data, value: 0 });
        result.participation = pending.hash;
        await save();
        return pending.hash;
      }
      default:
        throw Error("Unexpected test wallet request");
    }
  });
  await page.addInitScript(() => {
    const provider = { isMetaMask: true, request: (r) => window.testSignature(r) };
    window.addEventListener("eip6963:requestProvider", () =>
      window.dispatchEvent(
        new CustomEvent("eip6963:announceProvider", {
          detail: { info: { rdns: "io.metamask" }, provider },
        })
      )
    );
  });
  await page.goto(site);
  await page.getByRole("button", { name: "지갑 연결", exact: true }).click();
  await eventually(
    "wallet session",
    async () => (await api(traveler, "/journey")).data.address === user.address.toLowerCase()
  );
  const wallet = async () => (await api(traveler, "/wallet")).data;
  const ticket = async (course) =>
    (await wallet()).tickets.find((t) => t.course === course && t.shop === 2);
  if (!(await ticket(21))) {
    await page.getByRole("button", { name: "이 코스의 패스 보기" }).click();
    await page.getByRole("button", { name: "유료 패스", exact: true }).click();
    await page.getByRole("button", { name: "PAYCO 결제 흐름 체험" }).click();
    await page.getByRole("button", { name: "테스트 결제 승인" }).click();
  }
  const first = await eventually("paid pass", () => ticket(21));
  const pass = await verifiedPass(21);
  result.passTx = pass.data.tx;
  await save();
  const key = (await readFile(new URL("cafe-key", state), "utf8")).trim();
  assert.equal((await api(terminal, "/merchant/login", { shop: 2, key })).status, 200);
  async function order(name, t) {
    if (result[name]?.receipt) {
      const r = (await api(traveler, "/tickets/" + t.token + "/receipt")).data;
      assert(r.verified && r.receipt.tx === result[name].receipt);
      const m = (await api(terminal, "/merchant/proof/" + result[name].order)).data;
      assert(m.verified && m.receipt.tx === r.receipt.tx);
      return;
    }
    const memo = new URL("journey-" + name + ".json", state);
    let intent;
    try {
      intent = JSON.parse(await readFile(memo));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    if (
      !intent ||
      (Date.parse(intent.expires) < Date.now() && (await ticket(t.course)).state === "available")
    ) {
      const qr = (await api(traveler, "/tickets/" + t.token + "/qr", {})).data;
      assert(qr.code);
      intent = { ...qr, order: randomUUID(), retry: randomUUID() };
      await writeFile(memo, JSON.stringify(intent), { mode: 0o600 });
    }
    const submit = async (orderId) => {
      const v = await api(terminal, "/merchant/orders", {
        code: intent.code,
        order: orderId,
        gross: 6000,
      });
      if (v.status === 503) return null;
      assert([200, 409].includes(v.status), v.data.code);
      return v.data;
    };
    const applied = await eventually("merchant acceptance", () => submit(intent.order));
    assert.equal(applied.reason, 0);
    assert.equal(applied.discount, 1000);
    const rejected = await eventually("repeat rejection", () => submit(intent.retry));
    assert.equal(rejected.reason, 5);
    assert.equal(rejected.discount, 0);
    const client = (await api(traveler, "/tickets/" + t.token + "/receipt")).data;
    const merchant = (await api(terminal, "/merchant/proof/" + intent.order)).data;
    assert(
      client.verified &&
        merchant.verified &&
        client.receipt.tx === merchant.receipt.tx &&
        client.receipt.tx === applied.tx
    );
    result[name] = {
      token: t.token,
      order: intent.order,
      receipt: applied.tx,
      block: client.receipt.block_no,
      gross: 6000,
      discount: 1000,
      repeat: rejected.tx,
      repeatDiscount: 0,
    };
    await save();
    console.log("Public cafe order verified", name, applied.tx);
  }
  await order("first", first);
  await eventually(
    "GIWA confirmed Dojang",
    async () => {
      const v = await api(traveler, "/growth/sync", {});
      return v.data.eligible === true;
    },
    1200000,
    10000
  );
  if (!result.participation) {
    await page.goto(site + "/?view=report");
    await page.getByRole("button", { name: "광안리 카페의 성장 계획" }).click();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "테스트 투자 참여", exact: true }).click();
    await eventually("signed participation", () => result.participation);
  }
  const transaction = await rpc.getTransaction(result.participation);
  assert.equal(
    (await api(traveler, "/growth/participation/receipt", { tx: result.participation })).status,
    200
  );
  assert(transaction && transaction.to.toLowerCase() === profile.gateway.toLowerCase());
  const participation = await confirmed(transaction);
  const units = new Contract(
    profile.units,
    [
      "event AllocationMinted(bytes32 indexed allocationId,address indexed recipient,uint256 indexed tokenId,uint256 quantity)",
    ],
    rpc
  );
  const event = participation.logs
    .filter((l) => l.address.toLowerCase() === profile.units.toLowerCase())
    .map((l) => units.interface.parseLog(l))
    .find((e) => e?.name === "AllocationMinted");
  assert(event && event.args.recipient === user.address && event.args.quantity === 1n);
  const proof = await eventually(
    "confirmed GIWA units and KCP holder reward",
    async () => {
      const response = await api(traveler, "/growth/sync", {});
      return response.status === 200 && response.data.reward?.length === 1 && response.data;
    },
    1200000,
    10000
  );
  const reward = await ticket(31);
  assert(reward && reward.token !== first.token);
  const passReceipt = (await verifiedPass(31)).data;
  const award = proof.reward[0];
  assert.equal(award.source_chain, profile.chainId);
  assert(award.source_block >= participation.blockNumber && award.source_block <= proof.block);
  assert.equal((await rpc.getBlock(award.source_block)).hash, award.source_hash);
  const storedRight = new Contract(profile.units, [
    "function balanceOf(address,uint256) view returns(uint256)",
  ], rpc);
  const scroll = new Contract(profile.scroll, [
    "function isVerified(address,bytes32) view returns(bool)",
  ], rpc);
  const height = { blockTag: award.source_block };
  assert.equal(await storedRight.balanceOf(user.address, event.args.tokenId, height), 1n);
  assert(await scroll.isVerified(user.address, profile.attester, height));
  result.rights = {
    block: participation.blockNumber,
    proofBlock: award.source_block,
    proofHash: award.source_hash,
    quantity: proof.quantity,
    contract: profile.units,
  };
  result.returnIssue = passReceipt.tx;
  await save();
  await order("revisit", reward);
  const more = (await api(traveler, "/growth/sync", {})).data;
  assert.equal(more.reward.length, 1);
  assert.equal(more.reward[0].token, reward.token);
  assert.equal(more.participation_tx, result.participation);
  assert.equal(more.attestation_uid, attest.uid);
  for (const name of ["first", "revisit"]) {
    const entry = result[name];
    const anchor = await eventually("GIWA coupon activity", async () => {
      const guest = (await api(traveler, "/tickets/" + entry.token + "/receipt")).data;
      const store = (await api(terminal, "/merchant/proof/" + entry.order)).data;
      return (
        guest.verified &&
        store.verified &&
        guest.anchor?.destination_chain === 91342 &&
        guest.anchor.destination_tx === store.anchor?.destination_tx &&
        guest.anchor
      );
    });
    entry.activityTx = anchor.destination_tx;
    const shopProof = (await api(terminal, "/merchant/proof/" + entry.order)).data;
    const applied = shopProof.history.filter((order) => order.verified && order.reason === 0);
    assert.equal(applied.length, 1);
    assert.equal(applied[0].order_id, entry.order);
    const rejected = shopProof.history.find((order) => order.verified && order.reason === 5 && order.discount === 0);
    assert(rejected);
    const retry = (await api(terminal, "/merchant/proof/" + rejected.order_id)).data;
    assert(retry.verified && retry.receipt.tx === entry.repeat);
    entry.repeatOrder = rejected.order_id;
  }
  const payments = (await api(terminal, "/merchant/settlements")).data.payments;
  const activity = await api(traveler, "/growth/activity");
  assert.equal(activity.status, 200);
  assert(
    activity.data.evidence?.verified && activity.data.evidence.anchor?.destination_chain === 91342
  );
  const kcpRpc = process.env.ITGO_RPC_URL ? new JsonRpcProvider(process.env.ITGO_RPC_URL) : null;
  try {
    if (kcpRpc) assert.equal((await kcpRpc.getNetwork()).chainId, 56357n);
    const deployment = await loadFile("contracts/deployments/kcp-clearing.json");
    for (const name of ["first", "revisit"]) {
      const entry = result[name];
      assert.equal(payments.filter((payment) => payment.token === entry.token).length, 1);
      assert(!payments.some((payment) => payment.order_id === entry.repeatOrder));
      const row = payments.find((v) => v.order_id === entry.order);
      assert(row && row.net === 5000 && row.accepted_tx);
      const clearing = { net: row.net, due: row.due, accepted: row.accepted_tx, paid: row.paid_tx };
      if (row.paid_tx && kcpRpc) {
        Object.assign(clearing, await verifyTransfer(kcpRpc, deployment, entry, clearing));
      }
      result[name + "Clearing"] = clearing;
    }
  } finally {
    if (kcpRpc) await kcpRpc.destroy();
  }
  await save();
  console.log(
    "Verified signed browser journey across public test chains.",
    result.participation,
    result.returnIssue
  );
} catch (e) {
  console.error(
    "Public service check failed",
    e.name,
    String(e.message)
      .replace(/https?:\/\/\S+/g, "[endpoint]")
      .slice(0, 200)
  );
  process.exitCode = 1;
} finally {
  await browser.close();
  await rpc.destroy();
}

async function verifyTransfer(provider, deployment, entry, clearing) {
  const abi = new Interface([
    "event Accepted(bytes32 indexed ref,uint256 indexed shop,address recipient,uint256 amount,uint64 due)",
    "event Paid(bytes32 indexed ref,address indexed recipient,uint256 amount)",
    "event Transfer(address indexed from,address indexed to,uint256 value)",
  ]);
  async function inBlock(hash) {
    const tx = await provider.getTransactionReceipt(hash);
    assert(tx && tx.status === 1);
    const block = await provider.getBlock(tx.blockNumber);
    assert.equal(tx.blockHash, block.hash);
    return { tx, time: block.timestamp };
  }
  const [use, accepted, payout] = await Promise.all([entry.receipt, clearing.accepted, clearing.paid].map(inBlock));
  const eventsAt = (receipt, address) => receipt.logs
    .filter((log) => log.address.toLowerCase() === address.toLowerCase())
    .map((log) => abi.parseLog(log));
  const reference = id("itgo:pos:v1:2:" + entry.order);
  const reserve = eventsAt(accepted.tx, deployment.clearing).find((event) => event?.name === "Accepted" && event.args.ref === reference);
  assert(reserve && reserve.args.shop === 2n && reserve.args.amount === BigInt(clearing.net));
  assert.equal(Number(reserve.args.due) * 1000, Date.parse(clearing.due));
  const paid = eventsAt(payout.tx, deployment.clearing).find((event) => event?.name === "Paid" && event.args.ref === reference);
  assert(paid && paid.args.amount === BigInt(clearing.net));
  assert.equal(paid.args.recipient, reserve.args.recipient);
  const transfer = eventsAt(payout.tx, deployment.asset).find((event) =>
    event?.name === "Transfer" && event.args.from.toLowerCase() === deployment.clearing.toLowerCase()
    && event.args.to === paid.args.recipient && event.args.value === paid.args.amount);
  assert(transfer && accepted.time >= use.time && payout.time * 1000 >= Date.parse(clearing.due));
  const at = (seconds) => new Date(seconds * 1000).toISOString();
  return { recipient: paid.args.recipient, asset: deployment.asset, couponUsedAt: at(use.time),
    escrowAcceptedAt: at(accepted.time), paidAt: at(payout.time), secondsFromCouponUse: payout.time - use.time };
}

async function verifiedPass(course) {
  return eventually("KCP pass issuance receipt " + course, async () => {
    const response = await api(traveler, "/passes/" + course + "/receipt");
    if ([429, 502, 503, 504].includes(response.status)) return false;
    assert.equal(response.status, 200, response.data.code);
    assert.equal(response.data.chain_id, 56357);
    assert.equal(response.data.verified, true, "KCP pass " + course + " differs from its issuance receipt");
    return response;
  });
}
