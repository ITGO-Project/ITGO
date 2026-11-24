import http from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";
import assert from "node:assert/strict";

export async function gateway(port, api, next) {
  // Mirrors the same-origin deployment without changing the compiled Next.js rewrite or public pages.
  const server = http.createServer((req, res) => {
    const target = req.url.startsWith("/api/") ? api : next;
    const upstream = http.request(
      {
        hostname: "127.0.0.1",
        port: target,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: "127.0.0.1:" + target },
      },
      (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      }
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.once("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return server;
}

export async function verifyScreens(url, result) {
  const browser = await chromium.launch({ headless: true });
  try {
    const traveler = await browser.newContext({
      viewport: { width: 420, height: 885 },
      locale: "ko-KR",
    });
    const merchant = await browser.newContext({
      viewport: { width: 420, height: 885 },
      locale: "ko-KR",
    });
    async function page(context, session, path) {
      const source = session.cookie(),
        separator = source.indexOf("=");
      await context.addCookies([
        {
          name: source.slice(0, separator),
          value: source.slice(separator + 1),
          url,
        },
      ]);
      const tab = await context.newPage();
      await tab.goto(url + path);
      return tab;
    }
    const guest = await page(traveler, result.traveler, "/");
    await guest.getByRole("button", { name: "내 패스", exact: true }).click();
    await guest.locator("#wallet-ticket-" + result.ticket).click();
    const detail = guest.getByRole("dialog", { name: "사용 내역" });
    await detail.getByText("이 쿠폰의 사용 기록 보기", { exact: true }).click();
    await detail.getByText("블록체인 기록 보기", { exact: true }).click();
    const store = await page(merchant, result.merchant, "/merchant");
    await store
      .getByRole("button", {
        name: new RegExp(
          "쿠폰 사용 완료 .*쿠폰 #" + result.ticket + " .*1,000원 할인"
        ),
      })
      .click();
    await store.getByText("블록체인 기록 보기", { exact: true }).click();
    for (const field of ["tx", "block_hash"]) {
      const value = result.receipt[field];
      await detail
        .getByText(value, { exact: true })
        .waitFor({ state: "visible" });
      await store
        .getByText(value, { exact: true })
        .waitFor({ state: "visible" });
    }
    const history = store.getByRole("region", {
      name: "같은 쿠폰의 사용 기록",
    });
    await history.getByText("재사용 거절", { exact: true }).waitFor();
    assert.equal(
      await history.locator(".history-total strong").innerText(),
      "1건"
    );
    console.log(
      "PASS: both rendered screens show the identical transaction and block hashes after restart"
    );
  } finally {
    await browser.close();
  }
}
