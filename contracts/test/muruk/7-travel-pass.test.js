import { expect } from "chai";
import {
  withActiveCampaign,
  withTerms,
  TERMS,
  CAMPAIGN,
  SEA,
  FLOWER,
  ORCHARD,
  ref,
  Status,
  Reason,
  time,
  DAY,
} from "./helpers.js";
describe("ITGO travel pass and terminal order", function () {
  async function issued(terms = TERMS) {
    const ctx = await withActiveCampaign(terms);
    const op = ctx.coupon.connect(ctx.backend);
    await op.issueTravelPass(CAMPAIGN, ctx.alice.address, ref("first pass"));
    const ids = await ctx.coupon.issuedFor(ref("first pass"));
    return { ...ctx, op, ids };
  }
  it("issues all advertised benefits without requiring a purchase or investment", async function () {
    const { coupon, alice, ids } = await issued();
    expect(ids).to.have.length(3);
    for (const token of ids) {
      expect(await coupon.statusOf(token)).to.equal(Status.Available);
      expect(await coupon.balanceOf(alice.address, token)).to.equal(1n);
    }
  });
  it("retries the original issuance and rejects a different reference for the same wallet", async function () {
    const { op, coupon, alice, ids } = await issued();
    await expect(op.issueTravelPass(CAMPAIGN, alice.address, ref("first pass"))).not.to.emit(
      coupon,
      "TravelPassIssued",
    );
    await expect(
      op.issueTravelPass(CAMPAIGN, alice.address, ref("new reference")),
    ).to.be.revertedWithCustomError(coupon, "PassAlreadyIssued");
    expect(await coupon.issuedFor(ref("first pass"))).to.deep.equal(ids);
  });
  it("rolls the entire pass back when a single shop has exhausted its quota", async function () {
    const limited = { ...TERMS, [FLOWER]: { ...TERMS[FLOWER], cap: TERMS[FLOWER].amount } };
    const { op, coupon, bob } = await issued(limited);
    const before = (await coupon.termOf(CAMPAIGN, ORCHARD)).issuedCount;
    await expect(
      op.issueTravelPass(CAMPAIGN, bob.address, ref("second")),
    ).to.be.revertedWithCustomError(coupon, "ShopBudgetExhausted");
    expect((await coupon.termOf(CAMPAIGN, ORCHARD)).issuedCount).to.equal(before);
    expect(await coupon.issuedFor(ref("second"))).to.have.length(0);
  });
  it("accepts one order, replays identical intent and records a new order as AlreadyUsed", async function () {
    const { op, coupon, alice, ids } = await issued();
    const id = ids[1];
    const gross = 22000n;
    await expect(op.redeemTravelOrder(id, alice.address, FLOWER, gross, ref("order1"))).to.emit(
      coupon,
      "CouponRedeemed",
    );
    await expect(op.redeemTravelOrder(id, alice.address, FLOWER, gross, ref("order1"))).not.to.emit(
      coupon,
      "TravelRedemption",
    );
    await expect(
      op.redeemTravelOrder(id, alice.address, FLOWER, gross + 1n, ref("order1")),
    ).to.be.revertedWithCustomError(coupon, "RefConflict");
    await expect(op.redeemTravelOrder(id, alice.address, FLOWER, gross, ref("order2")))
      .to.emit(coupon, "TravelRedemption")
      .withArgs(ref("order2"), id, FLOWER, Reason.AlreadyUsed, gross, 0n);
    const term = await coupon.termOf(CAMPAIGN, FLOWER);
    expect(term.usedCount).to.equal(1n);
    expect(term.burden).to.equal(TERMS[FLOWER].amount);
  });
  it("checks merchant, owner, minimum amount and expiry without consuming the ticket", async function () {
    const { op, coupon, alice, bob, ids } = await issued();
    const id = ids[1];
    for (const [holder, shop, amount, reason] of [
      [bob.address, FLOWER, 20000n, Reason.NotOwner],
      [alice.address, SEA, 20000n, Reason.WrongMerchant],
      [alice.address, FLOWER, 1n, Reason.BelowMinOrder],
    ]) {
      const key = ref(String(reason));
      await expect(op.redeemTravelOrder(id, holder, shop, amount, key))
        .to.emit(coupon, "TravelRedemption")
        .withArgs(key, id, shop, reason, amount, 0n);
      expect(await coupon.statusOf(id)).to.equal(Status.Available);
    }
    await time.increase(32n * DAY);
    await expect(op.redeemTravelOrder(id, alice.address, FLOWER, 20000n, ref("expired"))).to.emit(
      coupon,
      "RedeemRejected",
    );
    expect(await coupon.statusOf(id)).to.equal(Status.Expired);
  });
  it("allows only the appointed operator and an active campaign", async function () {
    const { coupon, backend, alice } = await withTerms();
    await expect(
      coupon.connect(alice).issueTravelPass(CAMPAIGN, alice.address, ref("test")),
    ).to.be.revertedWithCustomError(coupon, "AccessControlUnauthorizedAccount");
    await expect(
      coupon.connect(backend).issueTravelPass(CAMPAIGN, alice.address, ref("test")),
    ).to.be.revertedWithCustomError(coupon, "InvalidStatus");
    await expect(
      coupon.connect(alice).redeemTravelOrder(1, alice.address, FLOWER, 20000, ref("test")),
    ).to.be.revertedWithCustomError(coupon, "AccessControlUnauthorizedAccount");
  });
});
