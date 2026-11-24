import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import pg from "pg";
import { fps, captureViewport, captureScale, encode } from "./film.mjs";
import { checkCouponUx } from "./check-coupon-ux.mjs";
const root = fileURLToPath(new URL("../", import.meta.url)),
  runtime = path.join(root, ".itgo");
const rehearsal = process.argv.includes("--rehearsal"),
  base = process.env.ITGO_TEST_WEB || "http://127.0.0.1:3018";
const out = path.join(root, rehearsal ? ".itgo/rehearsal" : "evidence"),
  screens = path.join(out, "screens");
const scratch = path.join(runtime, "capture-" + Date.now());
await Promise.all([mkdir(screens, { recursive: true }), mkdir(scratch, { recursive: true })]);
const key = async (file) => (await readFile(path.join(runtime, file), "utf8")).trim();
const browser = await chromium.launch(
  process.env.ITGO_BROWSER_CHANNEL ? { channel: process.env.ITGO_BROWSER_CHANNEL } : {},
);
const mobile = {
  // Render slide stills at three times the 280 by 590 screen inside the deck's phones.
  viewport: rehearsal ? { width: 420, height: 885 } : captureViewport,
  deviceScaleFactor: rehearsal ? 2 : captureScale,
  isMobile: true,
  hasTouch: true,
  locale: "ko-KR",
  timezoneId: "Asia/Seoul",
  reducedMotion: "reduce",
};
const [tourContext, terminalContext] = await Promise.all([
  browser.newContext(mobile),
  browser.newContext(mobile),
]);
const [tour, terminal] = await Promise.all([tourContext.newPage(), terminalContext.newPage()]);
const failures = [];
for (const p of [tour, terminal]) p.on("pageerror", (e) => failures.push(e.message));
const btn = (p, name) => p.getByRole("button", { name, exact: true });
async function shot(p, name) {
  await p.locator("img").evaluateAll(async (images) => {
    const visible = images.filter((image) => {
      const rect = image.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight;
    });
    await Promise.all(visible.map((image) => image.decode()));
  });
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name);
  await p.screenshot({ path: path.join(screens, name + ".png"), animations: "disabled", scale: rehearsal ? "device" : "css" });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let foreground = tour,
  closingReady = false,
  recording = true,
  frames;
const touches = [], samples = [];
const touchscreens = new Map();
let recordedPresses = 0;
for (const [page, actor] of [[tour, "traveler"], [terminal, "merchant"]]) {
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "* { -webkit-tap-highlight-color: transparent !important; }";
      document.head.appendChild(style);
    }, { once: true });
  });
  if (!rehearsal) {
    touchscreens.set(page, await page.context().newCDPSession(page));
    await page.exposeBinding("recordFilmTouch", (_, tap) => {
      if (recording && foreground === page) touches.push({ ...tap, actor });
    });
  }
}
async function tap(target) {
  if (rehearsal) return target.tap();
  await target.tap({ trial: true });
  const point = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
    const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
    if (!element.contains(document.elementFromPoint(x, y))) throw Error("The tap target is covered");
    // Only record the actual press, after Playwright has scrolled and checked the target.
    addEventListener("pointerdown", (event) => {
      if (event.isTrusted && event.pointerType === "touch") {
        void window.recordFilmTouch({ x: event.clientX, y: event.clientY, time: performance.timeOrigin + event.timeStamp });
      }
    }, { capture: true, once: true });
    return { x, y };
  });
  const screen = touchscreens.get(target.page());
  // A short press leaves time to see the target before the app handles the release.
  await screen.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  recordedPresses++;
  try {
    await sleep(240);
  } finally {
    await screen.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
}
try {
  await Promise.all([tour.goto(base), terminal.goto(base + "/merchant")]);
  await btn(tour, "이 코스의 패스 보기").waitFor();
  await terminal.getByLabel("매장 접근 키").fill(await key("cafe-key"));
  await btn(terminal, "매장 열기").click();
  await btn(terminal, "쿠폰 QR 확인").waitFor();
  const before = Number.parseInt(await terminal.getByTestId("merchant-uses").innerText(), 10);
  if (!rehearsal) assert.equal(before, 0, "Record in a fresh studio checkout with no prior cafe uses.");
  const start = performance.now(),
    at = async (seconds) => {
      if (!rehearsal) await sleep(Math.max(0, start + seconds * 1000 - performance.now()));
    };
  if (!rehearsal)
    frames = (async () => {
      for (let i = 0; i < 55 * fps && recording; i++) {
        await at(i / fps);
        if (!recording) break;
        if (i >= 48 * fps) assert.ok(closingReady, "The final coupon history must be ready by 48 seconds");
        const visiblePage = foreground;
        samples.push({ time: Date.now(), actor: visiblePage === tour ? "traveler" : "merchant" });
        await visiblePage.screenshot({
          type: "jpeg",
          quality: 91,
          path: path.join(scratch, "frame-" + String(i).padStart(4, "0") + ".jpg"),
          timeout: 8000,
        });
      }
    })();
  let first = null,
    reuse = null;
  terminal.on("response", async (r) => {
    if (r.url().endsWith("/api/merchant/orders") && [200, 409].includes(r.status())) {
      const d = await r.json().catch(() => null);
      if (d?.reason === 0) first = d;
      if (d?.reason === 5) reuse = d;
    }
  });
  if (rehearsal) {
    const passButton = await btn(tour, "이 코스의 패스 보기").boundingBox();
    const navigation = await tour.getByRole("navigation", { name: "여행 메뉴" }).boundingBox();
    assert.ok(passButton && navigation && passButton.y + passButton.height <= navigation.y,
      "The course screenshot must show the pass button above the navigation");
  }
  await shot(tour, "course");
  await at(0.8);
  await tap(btn(tour, "부산"));
  await at(2.1);
  await tap(btn(tour, "부산 코스 보기"));
  await at(3.1);
  await tap(tour.getByRole("button", { name: /부산 동부 해안 코스 가게/ }));
  await at(4.9);
  await tap(btn(tour, "이 코스의 패스 보기"));
  await btn(tour, "무료 패스 받기").waitFor();
  await shot(tour, "pass");
  await at(6.2);
  await tap(tour.getByRole("button", { name: /^유료 패스/ }));
  await tour.getByText("혜택과 가격을 준비하고 있어요.").waitFor();
  assert.equal(await tour.locator(".stops .stop").count(), 0);
  await shot(tour, "paid-preview");
  await at(8.0);
  await tap(btn(tour, "무료 패스"));
  await at(9.2);
  await tap(btn(tour, "무료 패스 받기"));
  await tour.getByRole("heading", { name: "내 패스", exact: true }).waitFor();
  const cafeCoupon = btn(tour, "광안리 카페 B QR 보기");
  await cafeCoupon.waitFor();
  await shot(tour, "wallet");
  const serials = await tour.locator(".coupon-list .coupon-identity small").allTextContents();
  assert.equal(new Set(serials).size, 3);
  const passId = await btn(tour, "광안리 카페 B 쿠폰 상세").locator(".coupon-identity small").innerText();
  await at(10.65);
  await tap(btn(tour, "광안리 카페 B 쿠폰 상세"));
  const availableTicket = tour.getByRole("dialog", { name: "쿠폰 상세" }).locator(".detail-ticket");
  await availableTicket.waitFor();
  const ticketBlue = await availableTicket.evaluate((el) => getComputedStyle(el).backgroundColor);
  assert.equal(await availableTicket.locator(".coupon-identity small").innerText(), passId);
  await shot(tour, "benefit");
  await at(12.55);
  await tap(btn(tour, "매장에서 QR 제시"));
  const qr = tour.locator(".qr-panel svg");
  await qr.waitFor();
  assert.equal(await tour.locator(".detail-ticket.presenting .coupon-identity small").innerText(), passId);
  const qrImage = await qr.screenshot();
  await shot(tour, "qr");
  await at(17.2);
  foreground = terminal;
  await at(17.65);
  await tap(btn(terminal, "쿠폰 QR 확인"));
  await at(18.85);
  const [picker] = await Promise.all([
    terminal.waitForEvent("filechooser"),
    tap(btn(terminal, "QR 이미지")),
  ]);
  await picker.setFiles({ name: "presented-coupon.png", mimeType: "image/png", buffer: qrImage });
  await terminal.getByText("쿠폰 코드를 읽었어요").waitFor();
  await at(20.5);
  const amount = terminal.getByLabel("할인 전 주문 금액", { exact: true });
  await tap(amount);
  await amount.pressSequentially("6000", { delay: rehearsal ? 0 : 80 });
  await shot(terminal, "counter");
  await at(22.3);
  await tap(btn(terminal, "쿠폰 사용 확정"));
  await terminal.getByRole("heading", { name: "쿠폰 사용 완료", exact: true }).waitFor();
  await shot(terminal, "accepted");
  await tour.getByRole("heading", { name: "사용 내역", exact: true }).waitFor();
  const redeemedTicket = tour.getByRole("dialog", { name: "사용 내역" }).locator(".detail-ticket");
  assert.equal(await redeemedTicket.evaluate((el) => getComputedStyle(el).backgroundColor), ticketBlue);
  assert.equal(await redeemedTicket.locator(".coupon-identity small").innerText(), passId);
  const statusLine = redeemedTicket.locator(".ticket-state");
  assert.equal(await statusLine.innerText(), "사용 완료");
  assert.equal(await statusLine.locator(".redemption-check").getAttribute("aria-hidden"), "true");
  await shot(tour, "coupon-used");
  await at(24.5);
  foreground = tour;
  await at(25.3);
  await tap(tour.getByText("이 쿠폰의 사용 기록 보기", { exact: true }));
  await tour.getByText("매장 주문과 블록체인 기록이 일치해요", { exact: true }).waitFor();
  await shot(tour, "traveler-receipt");
  await at(28.5);
  foreground = terminal;
  await at(28.95);
  await tap(terminal.getByText("같은 주문이나 쿠폰 다시 확인", {exact: true}));
  await at(30.05);
  await tap(btn(terminal, "같은 쿠폰으로 새 주문"));
  await at(31.5);
  await tap(btn(terminal, "쿠폰 사용 확정"));
  await terminal.getByRole("heading", { name: "이미 사용한 쿠폰이에요" }).waitFor();
  await shot(terminal, "rejected");
  await at(37.1);
  await tap(btn(terminal, "매장 이용 기록 보기"));
  assert.equal(
    Number.parseInt(await terminal.getByTestId("merchant-uses").innerText(), 10),
    before + 1,
  );
  const accepted = terminal.getByRole("button", { name: /쿠폰 사용 완료 .*1,000원 할인/ }).first();
  await accepted.waitFor();
  await shot(terminal, "merchant");
  await btn(tour, "닫기").click();
  await btn(tour, "여행 기록").click();
  await tour.getByRole("heading", { name: "방문한 가게" }).waitFor();
  if (rehearsal) await tour.locator(".toast").waitFor({ state: "hidden" });
  await shot(tour, "report");
  await at(41.95);
  await tap(accepted);
  const history = terminal.getByRole("region", { name: "같은 쿠폰의 사용 기록" });
  await history.getByText("첫 사용 주문", { exact: true }).waitFor();
  await history.getByText("재사용 거절", { exact: true }).waitFor();
  assert.equal(await history.locator(".history-order").count(), 2);
  assert.equal(await history.locator(".history-total strong").innerText(), (before + 1) + "건");
  const ledger = terminal.getByText("블록체인 기록 보기", { exact: true });
  await at(43.75);
  await tap(ledger);
  await terminal.getByText("블록 번호", { exact: true }).scrollIntoViewIfNeeded();
  await at(46.65);
  await tap(ledger);
  await terminal.getByRole("heading", { name: "1,000원 할인을 적용했어요" }).scrollIntoViewIfNeeded();
  const historyBox = await history.boundingBox();
  assert.ok(historyBox.y >= 0 && historyBox.y + historyBox.height <= mobile.viewport.height, "All outcomes must fit in the closing mobile frame");
  await shot(terminal, "proof");
  closingReady = true;
  await at(55);
  if (frames) await frames;
  recording = false;
  if (!rehearsal) {
    assert.equal(touches.length, recordedPresses, "Each visible press has one touch marker");
    // Match touch-downs to the actual frame capture times. A ripple stops when the film cuts to the other role.
    const timeline = touches.map(({ time, x, y, actor }) => {
      const frame = samples.findIndex(sample => sample.actor === actor && sample.time >= time);
      assert.ok(frame >= 0 && samples[frame].time - time < 250, "A tap missed its visible screen");
      let last = frame;
      while (last < frame + 4 && samples[last + 1]?.actor === actor) last++;
      return { actor, x, y, frame, start: frame / fps, end: (last + 1) / fps };
    });
    assert.ok(timeline.some(t => t.actor === "traveler") && timeline.some(t => t.actor === "merchant"));
    await writeFile(path.join(scratch, "touches.json"), JSON.stringify(timeline, null, 2));
  }
  assert.deepEqual(failures, []);
  assert.ok(first?.tx && reuse?.tx);
  assert.equal(first.token, reuse.token);
  assert.notEqual(first.order_id, reuse.order_id);
  const proof = await (
    await terminalContext.request.get(base + "/api/merchant/proof/" + first.order_id)
  ).json();
  const rejected = await (
    await terminalContext.request.get(base + "/api/merchant/proof/" + reuse.order_id)
  ).json();
  assert.equal(proof.verified, true);
  assert.equal(rejected.verified, true);
  assert.deepEqual(proof.history.map(r => [r.reason, r.discount, r.verified]), [[0, 1000, true], [5, 0, true]]);
  assert.equal(proof.shop_uses, before + 1);
  const travelerReceipt = await (await tourContext.request.get(base + "/api/tickets/" + first.token + "/receipt")).json();
  assert.equal(travelerReceipt.verified, true);
  for (const field of ["token", "tx", "block_hash", "block_no", "log_index", "discount"]) {
    assert.equal(travelerReceipt.receipt[field], proof.receipt[field], field);
  }
  const headerBefore = terminal.getByRole("heading", { name: "1,000원 할인을 적용했어요", exact: true });
  await history.getByRole("button", { name: /재사용 거절/ }).click();
  await terminal.getByRole("heading", { name: "이미 쓴 쿠폰이라 할인을 적용하지 않았어요" }).waitFor();
  await history.getByRole("button", { name: /첫 사용 주문/ }).click();
  await headerBefore.waitFor();
  const db = new pg.Client({
    host: "127.0.0.1",
    port: Number(process.env.ITGO_TEST_DB_PORT || 55448),
    user: "itgo",
    database: "postgres",
    password: await key("db-password"),
  });
  await db.connect();
  let stored;
  try {
    stored = (
      await db.query(
        "select order_id, token, reason, gross, discount, tx, block_no, block_hash, log_index from redemption where shop=2 and order_id in ($1,$2) order by block_no",
        [first.order_id, reuse.order_id],
      )
    ).rows;
  } finally {
    await db.end();
  }
  const rpc = async (method, params) =>
    (
      await (
        await fetch(process.env.ITGO_TEST_RPC || "http://127.0.0.1:8558", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        })
      ).json()
    ).result;
  const receipts = await Promise.all(stored.map((row) => rpc("eth_getTransactionReceipt", [row.tx])));
  for (const [i, row] of stored.entries()) {
    assert.equal(receipts[i].blockHash, row.block_hash);
    assert.equal(receipts[i].status, "0x1");
  }
  await writeFile(
    path.join(out, "receipt.json"),
    JSON.stringify(
      {
        network: "Local EVM 31337",
        captured_at: new Date().toISOString(),
        shop: "광안리 카페 B",
        counter_before: before,
        counter_after: before + 1,
        proof,
        rejected,
        traveler: travelerReceipt,
        postgres: stored,
        evm_receipts: receipts,
      },
      null,
      2,
    ) + "\n",
  );
  const ownerContext = await browser.newContext(mobile);
  const owner = await ownerContext.newPage();
  await owner.goto(base + "/merchant");
  await owner.getByRole("combobox").selectOption("1");
  await owner.getByLabel("매장 접근 키").fill(await key("grill-key"));
  await btn(owner, "매장 열기").click();
  await owner.getByRole("button", { name: /가게 성장 계획/ }).click();
  await owner
    .getByLabel("어디에 사용할 예정인가요?")
    .fill("두 번째 매장을 열기 위한 주방 공간과 설비를 준비합니다.");
  await owner.getByLabel("필요 금액 (원)").fill("30000000");
  await btn(owner, "초안 저장").click();
  await owner.getByRole("button", { name: /가게 성장 계획 보기/ }).click();
  await owner.getByRole("heading", { name: "가게 성장 계획" }).waitFor();
  await shot(owner, "growth-plan");
  await ownerContext.close();
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: "ko-KR" });
  await desktop.goto(base);
  await btn(desktop, "이 코스의 패스 보기").waitFor();
  assert.equal(await desktop.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await shot(desktop, "desktop");
  await btn(tour,"코스 탐색").click();
  await btn(tour,"광안리 카페 B 지도 정보").click();
  await tour.getByRole("dialog",{name:"광안리 카페 B"}).waitFor();
  await shot(tour,"venue");
  await btn(tour, "닫기").click();
  await btn(tour, "내 패스").click();
  await tour.getByRole("button", { name: /코스 발급 내역$/ }).first().click();
  const issuance = tour.getByRole("dialog", {name: "패스 발급 내역"});
  await issuance.getByText("제휴 가게 쿠폰 3장을 한 번에 발급했어요.", {exact:true}).waitFor();
  assert.equal(await issuance.locator(".issued-tickets li").count(), 3);
  await shot(tour, "pass-issuance");
  await issuance.getByRole("button", {name: "광안리 카페 B 쿠폰 #" + first.token + " 열기"}).click();
  await tour.getByRole("dialog", {name: "사용 내역"}).waitFor();
  await btn(tour, "닫기").click();
  for (const [name, frame] of [["해운대 갈비집 A", "grill-ticket"], ["이기대 소품샵 C", "workshop-ticket"]]) {
    await btn(tour, name + " 쿠폰 상세").click();
    const dialog = tour.getByRole("dialog", { name: "쿠폰 상세" });
    await dialog.locator(".ticket-face").waitFor();
    assert.ok(serials.includes(await dialog.locator(".coupon-identity small").innerText()));
    await shot(tour, frame);
    await btn(tour, "닫기").click();
  }
  await desktop.setViewportSize({ width: 360, height: 740 });
  await desktop.getByRole("button", { name: "부산", exact: true }).click();
  await desktop.getByRole("link", { name: "여행 사진 출처" }).click();
  await desktop.getByRole("heading", { name: "여행 사진 출처" }).waitFor();
  assert.equal(await desktop.locator(".source-photo img").count(), 3);
  assert.equal(await desktop.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await desktop.close();
  if (rehearsal) await checkCouponUx(browser, terminalContext, base);
  else await encode(scratch, out);
  console.log(
    JSON.stringify({
      status: "PASS",
      mode: rehearsal ? "rehearsal" : "55s",
      uses: before + 1,
      receipt: first.tx,
      rejected: reuse.tx,
      output: out,
    }),
  );
} finally {
  recording = false;
  if (frames) await frames.catch(() => {});
  await browser.close();
}
