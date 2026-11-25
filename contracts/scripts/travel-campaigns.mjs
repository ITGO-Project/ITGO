import { confirmed } from "./confirmed.mjs";
const stores = new Map([
  [1, [2000, 20000]],
  [2, [1000, 5000]],
  [3, [1500, 10000]],
]);
const courses = [
  [11, [1, 2, 3]],
  [12, [2, 1]],
  [13, [3, 2]],
  [21, [1, 2, 3]],
  [22, [2, 1]],
  [23, [3, 2]],
  [31, [2]],
];

export async function ensureCampaigns(
  contract,
  operator,
  timestamp,
  selected = courses.map(([id]) => id)
) {
  for (const shop of stores.keys()) {
    if ((await contract.merchantOf(shop)) === 0n)
      await confirmed(contract.reviewMerchant(shop, true));
  }
  for (const [id, shops] of courses.filter(([id]) => selected.includes(id))) {
    let [status] = await contract.campaignOf(id);
    if (status === 2n) continue;
    if (status === 0n) {
      const ends = timestamp + 365 * 86400;
      if (id === 31) await confirmed(contract.createShopBenefit(id, shops[0], timestamp - 1, ends));
      else await confirmed(contract.createCampaign(id, shops, timestamp - 1, ends));
    } else if (status !== 1n) throw Error("Campaign is no longer available: " + id);
    for (const shop of shops) {
      const [base, min] = stores.get(shop);
      const discount = base + (id >= 21 && id <= 23 && shop !== 2 ? 1500 : 0);
      const term = await contract.termOf(id, shop);
      if (!term.registered)
        await confirmed(
          contract.connect(operator).registerTerms(id, shop, discount, min, 0, discount * 10000)
        );
    }
    await confirmed(contract.setCampaignStatus(id, 2));
  }
}
