import assert from "node:assert/strict";
import { browserCookies, signedTraveler } from "./staging-regression.mjs";

// The rehearsal runs these edge cases on a separate order after the primary journey.
export async function checkCouponUx(browser, terminalContext, base) {
  const traveler = await browser.newContext({
    viewport: { width: 360, height: 740 },
    locale: "ko-KR",
  });
  const page = await traveler.newPage();
  const till = await terminalContext.newPage();
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  try {
    await traveler.addCookies(browserCookies(await signedTraveler(base), base));
    await Promise.all([page.goto(base), till.goto(base + "/merchant")]);
    await button(page, "이 코스의 패스 보기").click();
    assert.equal(await page.getByRole("button", {name: /무료 패스|유료 패스/}).count(), 0);
    await button(page, "3,000원에 패스 구매").click();
    await button(page, "결제하고 패스 받기").click();
    const show = button(page, "광안리 카페 B QR 보기");
    await show.waitFor();
    const target = await show.boundingBox();
    assert.ok(target.width >= 44 && target.height >= 44);
    const cafe = button(page, "광안리 카페 B 쿠폰 상세");
    await cafe.click();
    const ticket = page.locator("dialog .detail-ticket");
    const serial = await ticket.locator(".coupon-identity small").innerText();
    await button(page, "매장에서 QR 제시").click();
    await ticket.locator(".qr-panel svg").waitFor();
    assert.equal(await ticket.locator(".coupon-identity small").innerText(), serial);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.activeElement?.classList.contains("coupon-info"));

    // Shorten only the first displayed lifetime. Renewal still requests a real code.
    const qrPath = "**/api/tickets/*/qr";
    let firstCode;
    await page.route(
      qrPath,
      async (route) => {
        const response = await route.fetch();
        const issued = await response.json();
        firstCode = issued.code;
        await route.fulfill({
          response,
          json: { ...issued, expires: new Date(Date.now() + 1500).toISOString() },
        });
      },
      { times: 1 },
    );
    await show.click();
    await page.locator(".qr-panel svg").waitFor();
    await page.getByRole("heading", { name: "QR 표시 시간이 끝났어요" }).waitFor();
    assert.equal(await page.locator(".qr-panel svg, .manual-code").count(), 0);
    await button(page, "새 QR 받기").click();
    await page.locator(".qr-panel svg").waitFor();
    await page.getByText("직원용 입력 코드", { exact: true }).click();
    const code = await page.getByTestId("presentation-code").innerText();
    assert.notEqual(code, firstCode);

    await button(till, "쿠폰 QR 확인").click();
    assert.equal(await till.getByLabel("할인 전 주문 금액", { exact: true }).count(), 0);
    await till.getByText("쿠폰 코드 직접 입력", { exact: true }).click();
    const manual = till.getByLabel("쿠폰 코드", { exact: true });
    await manual.fill("ITGO1-X");
    await button(till, "입력 코드 확인").click();
    assert.equal(await manual.getAttribute("aria-invalid"), "true");
    await manual.fill(code);
    await manual.press("Enter");
    const amount = till.getByLabel("할인 전 주문 금액", { exact: true });
    assert.ok(await amount.evaluate((el) => el === document.activeElement));
    await amount.fill("4900");
    assert.ok(await button(till, "쿠폰 사용 확정").isDisabled());
    await till.getByText("이 가게 쿠폰은 5,000원 이상 주문할 때 쓸 수 있어요.").waitFor();
    await amount.fill("6000");
    let mined;
    await till.route(
      "**/api/merchant/orders",
      async (route) => {
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        mined = await response.json();
        await route.abort("failed");
      },
      { times: 1 },
    );
    await button(till, "쿠폰 사용 확정").click();
    await till
      .getByRole("alert")
      .getByText(/같은 주문으로 다시 확인/)
      .waitFor();
    const retry = till.waitForResponse((r) => r.url().endsWith("/api/merchant/orders"));
    await button(till, "같은 주문 다시 확인").click();
    const recovered = await (await retry).json();
    assert.ok(mined.tx);
    assert.equal(recovered.tx, mined.tx);
    assert.equal(recovered.order_id, mined.order_id);
    await till.getByRole("heading", { name: "쿠폰 사용 완료" }).waitFor();
    await page
      .getByRole("dialog", { name: "사용 내역" })
      .getByText("5,000원", { exact: true })
      .waitFor();
    assert.equal(await ticket.locator(".coupon-identity small").innerText(), serial);
    assert.ok(await ticket.locator("time").getAttribute("datetime"));
    await button(till, "이 주문의 거래 증빙 보기").click();
    await till.getByText("매장 주문과 블록체인 기록이 일치해요", { exact: true }).waitFor();
    await button(till, "뒤로 가기").click();
    await till.getByRole("heading", { name: "쿠폰 사용 완료" }).waitFor();

    await page.keyboard.press("Escape");
    const grill = button(page, "해운대 갈비집 A QR 보기");
    let release, pending;
    const hold = new Promise((resolve) => {
      release = resolve;
    });
    const arrived = new Promise((resolve) => {
      pending = resolve;
    });
    await page.route(
      qrPath,
      async (route) => {
        const response = await route.fetch();
        pending();
        await hold;
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await grill.click();
    await arrived;
    await page.keyboard.press("Escape");
    const done = page.waitForResponse((r) => /\/tickets\/\d+\/qr$/.test(r.url()));
    release();
    await done;
    await page.waitForFunction(
      () =>
        !document.querySelector("dialog[open]") &&
        !document.querySelector(".coupon-list button:disabled"),
    );
    assert.ok(await grill.evaluate((el) => el === document.activeElement));
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 780 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await button(page, "광안리 카페 B 사용 내역").click();
      const face = page.getByRole("dialog", { name: "사용 내역" }).locator(".ticket-face");
      await face.waitFor();
      const fits = await face.evaluate((el) => {
        const bounds = (selector) => el.querySelector(selector).getBoundingClientRect();
        const label = bounds(".coupon-denomination");
        const picture = bounds(".coupon-photo");
        return label.right <= picture.left && el.scrollWidth <= el.clientWidth;
      });
      assert.ok(fits, "Printed coupon should fit at " + width + "px");
      await page.keyboard.press("Escape");
    }
    console.log(
      "PASS: instant QR, expiry and renewal, minimum spend, manual entry, lost receipt recovery, keyboard return, 320/390/1280px.",
    );
  } finally {
    await traveler.close();
    await till.close();
  }
}
