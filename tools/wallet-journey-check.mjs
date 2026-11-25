import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { browserCookies, session, until } from "./staging-regression.mjs";
import { connectClearing } from "../contracts/scripts/merchant-clearing.mjs";
import { syncSettlements } from "./settlement-worker.mjs";
import { activityLedger } from "../contracts/scripts/activity-ledger.mjs";
import { publishActivity } from "./activity-worker.mjs";
const { id, JsonRpcProvider } = createRequire(
  new URL("../contracts/package.json", import.meta.url)
)("ethers");

export async function verifyWalletJourney({
  site,
  base,
  db,
  rpcUrl,
  apiEnv,
  cafeKey,
  startApi,
  stopApi,
}) {
  const investment = JSON.parse(await readFile(apiEnv.ITGO_GIWA_DEPLOYMENT));
  const p = new JsonRpcProvider(apiEnv.ITGO_GIWA_RPC),
    signer = await p.getSigner(2),
    address = await signer.getAddress();
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ko-KR" });
  let clearing, metrics, networkGrants = 0;
  const post = (path, body = {}) =>
    ctx.request.post(site + "/api" + path, {
      data: body,
      headers: { "X-ITGO-Request": "1", Origin: site },
    });
  const get = async (path) => (await ctx.request.get(site + "/api" + path)).json();
  try {
    const page = await ctx.newPage();
    await page.exposeFunction("itgoWalletTransport", async ({ method, params = [] }) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [address];
      if (method === "eth_chainId") return "0x7a6a";
      if (method === "wallet_requestPermissions") {
        assert.deepEqual(params, [{eth_accounts: {}}]);
        networkGrants++;
        return [];
      }
      if (method === "personal_sign") {
        assert.equal(params[1].toLowerCase(), address.toLowerCase());
        return p.send("personal_sign", params);
      }
      if (method === "eth_sendTransaction") {
        const [tx] = params;
        assert.equal(tx.to.toLowerCase(), investment.gateway.toLowerCase());
        assert.equal(tx.data, id("participate()").slice(0, 10));
        assert.equal(BigInt(tx.value), 0n);
        return (await signer.sendTransaction({ to: tx.to, data: tx.data, value: 0 })).hash;
      }
      throw Error("Unexpected wallet method " + method);
    });
    await page.addInitScript(() => {
      let authorizedToSend = false;
      const provider = {
        isMetaMask: true,
        request: async (args) => {
          if (args.method === "eth_sendTransaction" && !authorizedToSend)
            throw Object.assign(new Error("Account consent required on this network"), {code: 4100});
          const answer = await window.itgoWalletTransport(args);
          if (args.method === "wallet_requestPermissions") authorizedToSend = true;
          return answer;
        },
      };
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
    await until(
      "signed wallet session",
      async () => (await get("/journey")).address === address.toLowerCase()
    );
    const challenge = await (await post("/login/challenge", { address, chainId: 31338 })).json();
    const signature = await signer.signMessage(challenge.message);
    assert.equal((await post("/login/verify", { id: challenge.id, signature })).status(), 200);
    assert.equal((await post("/login/verify", { id: challenge.id, signature })).status(), 401);
    assert.equal((await post("/passes/11")).status(), 404);
    assert.equal((await post("/passes/21")).status(), 404);
    assert.equal((await post("/passes/31")).status(), 404);
    const abandoned = await (await post("/checkouts/11")).json();
    await post("/checkouts/" + abandoned.id + "/cancel");
    assert.equal((await post("/checkouts/" + abandoned.id + "/sandbox-approval")).status(), 409);

    await page.getByRole("button", { name: "이 코스의 패스 보기" }).click();
    assert.equal(await page.getByRole("button", { name: /무료 패스|유료 패스/ }).count(), 0);
    await page.getByRole("button", { name: "3,000원에 패스 구매" }).click();
    await page.getByRole("button", { name: "결제하고 패스 받기" }).click();
    await page.getByRole("heading", { name: "내 패스", exact: true }).waitFor();
    let wallet = await get("/wallet");
    const ticket = wallet.tickets.find((t) => t.course === 21 && t.shop === 2);
    assert(ticket && ticket.discount === 1000 && wallet.tickets.length === 3);
    const paid = await (await post("/checkouts/11")).json();
    assert.notEqual(paid.id, abandoned.id);
    const replay = await (await post("/checkouts/" + paid.id + "/sandbox-approval")).json();
    assert.deepEqual(
      replay.tickets.map((x) => x.token),
      wallet.tickets.map((x) => x.token)
    );
    const terminal = session(base);
    await terminal.request("/merchant/login", { shop: 2, key: cafeKey });
    async function redeem(token) {
      const { code } = await (await post("/tickets/" + token + "/qr")).json(),
        order = randomUUID();
      const first = await terminal.request("/merchant/orders", { order, code, gross: 6000 });
      assert.equal(first.reason, 0);
      assert.equal(first.discount, 1000);
      const repeat = await terminal.request(
        "/merchant/orders",
        { order: randomUUID(), code, gross: 6000 },
        409
      );
      assert.equal(repeat.reason, 5);
      const guestReceipt = await get("/tickets/" + token + "/receipt");
      const storeReceipt = await terminal.request("/merchant/proof/" + order);
      assert(guestReceipt.verified && storeReceipt.verified);
      assert.equal(guestReceipt.receipt.tx, storeReceipt.receipt.tx);
      return { order, tx: first.tx, duplicate: repeat.tx };
    }
    const first = await redeem(ticket.token);
    metrics = await activityLedger(apiEnv, true);
    await publishActivity(db, metrics);
    const activityReport = await get("/growth/activity");
    const activity = activityReport.evidence;
    assert(
      activity.verified && activity.tx === first.tx && activity.anchor?.destination_chain === 31338
    );
    const shopOrders = await terminal.request("/merchant/uses");
    assert.equal(activityReport.uses, (await terminal.request("/merchant/state")).totals.uses);
    assert.deepEqual(
      activityReport.recent,
      shopOrders.orders.slice(0, 5).map(({ token, discount, created }) => ({
        token, discount, used_at: created,
      }))
    );
    await publishActivity(db, metrics);
    // A mined but failed subscription must not permanently disable the traveler's next attempt.
    assert.equal((await post("/growth/participation")).status(), 200);
    let failed;
    await p.send("evm_setAutomine", [false]);
    try {
      failed = await signer.sendTransaction({
        to: investment.gateway,
        data: id("participate()").slice(0, 10),
        gasLimit: 25000,
      });
      await p.send("evm_mine", []);
    } finally {
      await p.send("evm_setAutomine", [true]);
    }
    assert.equal((await p.getTransactionReceipt(failed.hash)).status, 0);
    assert.equal((await post("/growth/participation/receipt", { tx: failed.hash })).status(), 200);
    const recovery = await (await post("/growth/sync")).json();
    assert.equal(recovery.failed_participation_tx, failed.hash);
    assert(!recovery.participation_tx && recovery.reward.length === 0);
    await page.getByRole("button", { name: "여행 기록", exact: true }).click();
    await page.getByRole("button", { name: "광안리 카페의 성장 계획" }).click();
    await page.locator(".record-status.is-complete").filter({ hasText: "참여 인증 완료" }).waitFor();
    const usageToggle = page.locator(".activity-history summary");
    await usageToggle.click();
    const usageRows = page.getByRole("list", { name: "최근 쿠폰 사용 거래" }).getByRole("listitem");
    assert.equal(await usageRows.count(), activityReport.recent.length);
    assert.match(await usageRows.first().innerText(), new RegExp("쿠폰 #" + ticket.token));
    await usageToggle.click();
    await page.getByText("이전 참여 거래가 실패했어요.", { exact: false }).waitFor();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "투자 참여하기", exact: true }).click();
    await page.getByRole("button", { name: /재방문 쿠폰 #/ }).waitFor({ timeout: 45000 });
    await page.getByRole("button", { name: /재방문 쿠폰 #/ }).click();
    wallet = await get("/wallet");
    const reward = wallet.tickets.find((t) => t.course === 31);
    assert(reward && reward.shop === 2 && reward.token !== ticket.token);
    assert.equal(networkGrants, 1);
    const checks = await Promise.all([post("/growth/sync"), post("/growth/sync")]);
    for (const response of checks) {
      const award = (await response.json()).reward[0];
      assert.equal(award.token, reward.token);
      assert.equal(award.source_chain, 31338);
      assert.equal((await p.getBlock(award.source_block)).hash, award.source_hash);
    }
    const revisit = await redeem(reward.token);
    clearing = await connectClearing({
      rpc: rpcUrl,
      network: 31337,
      file: apiEnv.ITGO_CLEARING_FILE,
      couponFile: apiEnv.ITGO_DEPLOYMENT,
      initialize: true,
    });
    await syncSettlements(db, clearing);
    const reserved = (await terminal.request("/merchant/settlements")).payments.find(
      (row) => row.order_id === first.order
    );
    assert(reserved?.accepted_tx && !reserved.paid_tx);
    const merchantView = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await merchantView.addCookies(browserCookies(terminal, site));
    const store = await merchantView.newPage();
    await store.goto(site + "/merchant");
    await store.getByRole("button", { name: "시간별 가맹점 정산" }).click();
    const sheet = store.getByRole("dialog", { name: "가맹점 정산" });
    const card = sheet.locator(".journey-order").filter({
      has: store.getByText("쿠폰 #" + ticket.token, { exact: true }),
    });
    await card.locator(".is-pending").filter({ hasText: "정산 예정" }).waitFor();
    assert.match(await card.innerText(), /정산 예정 시각/);
    assert.match(await card.locator(".settlement-amount").innerText(), /할인 후 주문 금액\s*5,000원/);
    assert.doesNotMatch(await sheet.innerText(), /DEMO/);
    await clearing.p.send("evm_increaseTime", [3602]);
    await clearing.p.send("evm_mine", []);
    await syncSettlements(db, clearing);
    const settled = (await terminal.request("/merchant/settlements")).payments.find(
      (row) => row.order_id === first.order
    );
    assert(settled.paid_tx && settled.net === 5000);
    await card.locator(".is-complete").filter({ hasText: "정산 완료" }).waitFor();
    assert.doesNotMatch(await card.innerText(), /정산 예정 시각/);
    await merchantView.close();
    await stopApi(true);
    await startApi();
    const restored = await get("/wallet");
    assert.equal(restored.tickets.filter((t) => t.course === 31).length, 1);
    assert.equal((await get("/tickets/" + ticket.token + "/receipt")).receipt.tx, first.tx);
    assert.equal(
      (await terminal.request("/merchant/settlements")).payments.find(
        (row) => row.order_id === first.order
      ).paid_tx,
      settled.paid_tx
    );
    console.log(
      "PASS: signed wallet → sandbox checkout → QR → hourly test payout → Dojang/units → distinct return coupon, including restart"
    );
    return {
      wallet_auth: "SIWE, browser EIP-1193 test provider",
      payment: "sandbox, no external PAYCO approval",
      coupon_chain: 31337,
      investment_chain: 31338,
      paid_coupon: ticket.token,
      holder_coupon: reward.token,
      first,
      revisit,
      merchant_test_payout: settled.paid_tx,
      investment_rights: 1,
      usage_record_on_investment_chain: activity.anchor.destination_tx,
      duplicate_discount: 0,
      restart: true,
    };
  } finally {
    await browser.close();
    await p.destroy();
    if (clearing) await clearing.p.destroy();
    if (metrics) await metrics.close();
  }
}
