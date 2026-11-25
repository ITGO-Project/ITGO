import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { chromium } from "playwright";
import {
  browserCookies,
  paidPass,
  session,
  signedTraveler,
} from "./staging-regression.mjs";

// Only called by the isolated two-chain rehearsal. Decisions below are review fixtures.
export async function verifyTripAndFunding({
  base,
  site,
  db,
  apiEnv,
  run,
  startApi,
  stopApi,
}) {
  const traveler = await signedTraveler(base);
  const wallet = await paidPass(traveler, 11);
  const stores = new Map();
  const expected = [3500, 1000, 3000];
  for (const t of wallet.tickets) {
    const store = session(base);
    await store.request("/merchant/login", {
      shop: t.shop,
      key: apiEnv["ITGO_TERMINAL_KEY_" + t.shop],
    });
    stores.set(t.shop, store);
    const { code } = await traveler.request("/tickets/" + t.token + "/qr", {});
    const order = { order: randomUUID(), code, gross: t.minimum };
    const first = await store.request("/merchant/orders", order);
    assert.equal(first.discount, expected[t.shop - 1]);
    const retry = await store.request(
      "/merchant/orders",
      { ...order, order: randomUUID() },
      409
    );
    assert.equal(retry.discount, 0);
  }
  const grill = stores.get(1),
    other = stores.get(3);
  const state = await grill.request("/merchant/state");
  assert.equal(state.months.length, 6);
  const month = state.months.at(-1);
  const independentlyCounted = await db.query(
    `select count(*)::int as n from redemption
    where shop=1 and reason=0 and to_char(created at time zone 'Asia/Seoul','YYYY-MM')=$1`,
    [month.month]
  );
  assert.equal(month.uses, independentlyCounted.rows[0].n);
  assert.equal(state.funding.length, 0);
  const otherPass = await paidPass(traveler, 12);
  const secondCourse = otherPass.passes.find((p) => p.course === 22);
  const request = {
    id: randomUUID(),
    purpose: "본점 좌석과 주방 확장",
    amount: 10000000,
  };
  await traveler.request("/merchant/funding", request, 401);
  await grill.request("/merchant/funding", { ...request, amount: 1 }, 400);
  const browser = await chromium.launch();
  const travelerContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "ko-KR",
  });
  const storeContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "ko-KR",
  });
  try {
    await travelerContext.addCookies(browserCookies(traveler, site));
    await storeContext.addCookies(browserCookies(grill, site));
    const store = await storeContext.newPage(),
      trip = await travelerContext.newPage();
    await store.goto(site + "/merchant");
    await store.getByRole("link", {name:"거래 실적·성장 자금 신청"}).click();
    const previous = state.months[0];
    const bar = store.getByRole("button", {name:previous.month+" 쿠폰 거래 "+previous.uses+"건"});
    await bar.click();
    assert.equal(await bar.getAttribute("aria-pressed"), "true");
    await store.getByRole("button", {name:month.month+" 쿠폰 거래 "+month.uses+"건"}).click();
    await store.getByRole("button", { name: "성장 자금 신청하기" }).click();
    const form = store.getByRole("dialog", { name: "가게 성장 계획" });
    await form.getByLabel("어디에 사용할 예정인가요?").fill(request.purpose);
    await form.getByLabel("필요 금액 (원)").fill(String(request.amount));
    await form.getByRole("button", { name: "성장 자금 신청서 제출" }).click();
    await store.getByRole("button", { name: "심사 진행 상황 보기" }).waitFor();
    const app = (await grill.request("/merchant/state")).funding[0];
    assert.equal(app.stage, "screening");
    assert.equal(app.confirmed_orders, state.totals.uses);
    assert.equal(app.confirmed_gross, state.totals.gross);
    const duplicates = await Promise.all(
      [1, 2].map(() => grill.request("/merchant/funding", request))
    );
    assert(duplicates.every((d) => d.funding[0].id === app.id));
    await grill.request(
      "/merchant/funding",
      { ...request, amount: 20000 },
      409
    );
    assert.equal((await other.request("/merchant/state")).funding.length, 0);
    const grant = (
      await db.query(`select has_function_privilege('itgo',
      'record_funding_decision(uuid,text,text,text)','EXECUTE') or
      has_column_privilege('itgo','merchant_funding','stage','UPDATE') or
      has_column_privilege('itgo','merchant_funding','stage','INSERT') as can_review`)
    ).rows[0];
    assert.equal(grant.can_review, false);
    const decide = (stage, ref) =>
      db.query("select record_funding_decision($1,$2,$3)", [
        app.id,
        stage,
        ref,
      ]);
    const published = async () =>
      (await traveler.request("/wallet")).tickets.find(
        (t) => t.course === 21 && t.shop === 1
      ).funding_target;
    assert.equal(await published(), null);
    await assert.rejects(
      decide("recruiting", "fixture-early"),
      (e) => e.code === "23514"
    );
    await decide("review", "fixture-institution");
    await stopApi();
    await startApi();
    await store.reload();
    await store.getByText("기관 심사 중", { exact: true }).waitFor();
    await store.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    const viewport = store.viewportSize();
    const [pageHeight, scale] = await store.evaluate(() => [
      document.documentElement.scrollHeight,
      window.devicePixelRatio,
    ]);
    assert(pageHeight > viewport.height);
    const shopName = store.getByRole("heading", { name: state.shop.name, exact: true });
    const titleBounds = await shopName.boundingBox();
    assert(titleBounds && titleBounds.y >= 0);
    assert(titleBounds.y + titleBounds.height <= viewport.height);
    const pageImage = await store.screenshot({
      path: path.join(run, "merchant-review.png"),
      fullPage: true,
    });
    // The PNG header carries the encoded width and height in device pixels.
    assert.equal(pageImage.readUInt32BE(16), viewport.width * scale);
    assert.equal(pageImage.readUInt32BE(20), pageHeight * scale);
    await store.getByRole("link", { name: "거래 실적·성장 자금 신청" }).click();
    const reviewButton = store.getByRole("button", { name: "심사 진행 상황 보기" });
    await reviewButton.scrollIntoViewIfNeeded();
    const phoneImage = await store.screenshot({ path: path.join(run, "merchant-review-phone.png") });
    assert.equal(phoneImage.readUInt32BE(16), viewport.width * scale);
    assert.equal(phoneImage.readUInt32BE(20), viewport.height * scale);
    await reviewButton.click();
    const detail = store.getByRole("dialog", { name: "심사 진행 상황" });
    await detail
      .getByText("접수 시 확인된 쿠폰 거래", { exact: true })
      .waitFor();
    assert.match(await detail.innerText(), /기관 심사 중/);
    assert.equal(await published(), null);
    await decide("structuring", "fixture-product");
    await assert.rejects(
      decide("recruiting", "fixture-no-url"),
      (e) => e.code === "23514"
    );
    const publication = "https://example.org/offers/fixture";
    await db.query(
      "select record_funding_decision($1,'recruiting','fixture-open',$2)",
      [app.id, publication]
    );
    await decide("review", "fixture-institution");
    assert.equal(await published(), request.amount);
    await trip.goto(site + "/?view=report&course=11");
    await trip
      .getByRole("heading", { name: "3곳 방문, 7,500원 아꼈어요" })
      .waitFor();
    await trip
      .locator(".trip-album img")
      .evaluateAll((images) =>
        Promise.all(images.map((image) => image.decode()))
      );
    await trip.evaluate(() => window.scrollTo(0,0));
    await trip.screenshot({ path: path.join(run, "traveler-report.png") });
    await trip.getByRole("button", { name: /성장 자금 모집 중/ }).click();
    const publicPlan = trip.getByRole("dialog", {
      name: "해운대 갈비집 A 성장 계획",
    });
    await publicPlan.getByText(request.purpose).waitFor();
    assert.equal(
      await publicPlan
        .getByRole("link", { name: /발행사에서/ })
        .getAttribute("href"),
      publication
    );
    assert.equal(
      await publicPlan.getByRole("button", { name: "투자 참여하기" }).count(),
      0
    );
    await publicPlan.getByRole("button", { name: "닫기" }).click();
    await trip
      .getByRole("button", { name: "광안리 카페 B 사용 영수증" })
      .click();
    await trip
      .getByRole("dialog", { name: "사용 내역" })
      .getByText("이 쿠폰의 사용 기록 보기")
      .waitFor();
    await trip.getByRole("button", { name: "닫기" }).click();
    await trip.getByLabel("리포트로 볼 패스").selectOption(secondCourse.id);
    await trip.getByText("첫 방문을 기다리고 있어요").waitFor();
    assert.equal(await trip.locator(".visit-entry").count(), 0);
    await trip.setViewportSize({ width: 1280, height: 800 });
    await trip.getByLabel("리포트로 볼 패스").selectOption(wallet.passes[0].id);
    await trip
      .getByRole("heading", { name: "3곳 방문, 7,500원 아꼈어요" })
      .waitFor();
    assert(
      await trip.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    );
    await store.setViewportSize({ width: 1280, height: 800 });
    await detail.getByRole("button", { name: "닫기" }).click();
    assert(
      await store.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    );
    await decide("closed", "fixture-closed");
    assert.equal(await published(), null);
    const reapply = await grill.request("/merchant/funding", {
      ...request,
      id: randomUUID(),
      purpose: "다음 공간 개선",
    });
    assert.notEqual(reapply.funding[0].id, app.id);
    await store.getByRole("button",{name:"매장 로그아웃"}).click();
    await store.getByRole("heading",{name:"매장에 로그인"}).waitFor();
    assert.equal(await store.getByText(request.purpose,{exact:true}).count(),0);
    return {
      visits: 3,
      saved: 7500,
      isolated_courses: 2,
      shop_scoped_months: 6,
      review_restored: true,
    };
  } finally {
    await browser.close();
  }
}
