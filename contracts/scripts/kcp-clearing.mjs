import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { connectClearing } from "./merchant-clearing.mjs";
import { JsonRpcProvider, Wallet } from "ethers";
import { confirmed } from "./confirmed.mjs";
const root = new URL("../../", import.meta.url);
const filename = (p) => fileURLToPath(new URL(p, root));
let chain;
try {
  const proof = JSON.parse(await readFile(filename("evidence/kcp-travel-testnet.json")));
  const issuer = new Wallet(process.env.ITGO_OPERATOR_PRIVATE_KEY);
  const clearingSigner = new Wallet(process.env.ITGO_CLEARING_PRIVATE_KEY);
  if (issuer.address === clearingSigner.address)
    throw Error("Independent test clearing signer required");
  const provider = new JsonRpcProvider(process.env.ITGO_RPC_URL);
  try {
    if ((await provider.getNetwork()).chainId !== 56357n) throw Error("Expected KCP testnet");
    if ((await provider.getBalance(clearingSigner.address)) === 0n) {
      const price = (await provider.getFeeData()).gasPrice;
      const budget = price * 8000000n + 10n ** 16n;
      if (budget > 10n ** 18n) throw Error("Test gas budget exceeds one native test coin");
      await confirmed(
        issuer.connect(provider).sendTransaction({ to: clearingSigner.address, value: budget })
      );
    }
  } finally {
    await provider.destroy();
  }
  chain = await connectClearing({
    rpc: process.env.ITGO_RPC_URL,
    network: 56357,
    privateKey: process.env.ITGO_CLEARING_PRIVATE_KEY,
    testMerchant: issuer.address,
    file: filename("contracts/deployments/kcp-clearing.json"),
    couponFile: filename("contracts/deployments/kcp-travel.json"),
    initialize: true,
  });
  let result;
  do {
    result = await chain.record(proof.orders.first.tx, { shop: 2, net: 5000 });
    await writeFile(
      filename("evidence/kcp-clearing-testnet.json"),
      JSON.stringify(
        {
          source:
            "Simulated merchant approval, funded non-redeemable DEMO token. No PAYCO or production PG approval.",
          coupon_tx: proof.orders.first.tx,
          verifiedAt: new Date().toISOString(),
          ...result,
        },
        null,
        2
      ) + "\n"
    );
    console.log(
      result.paid ? "Test merchant paid" : "Test funds reserved until " + result.due,
      result.paid || result.accepted
    );
    if (!result.paid && process.argv.includes("--wait")) {
      await delay(Math.min(60000, Math.max(3500, Date.parse(result.due) - Date.now() + 12500)));
    } else break;
  } while (!result.paid);
} catch (e) {
  console.error("Test clearing verification failed", e.code || e.name);
  process.exitCode = 1;
} finally {
  if (chain) await chain.p.destroy();
}
