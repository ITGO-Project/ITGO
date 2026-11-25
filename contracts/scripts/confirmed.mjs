import { setTimeout as delay } from "node:timers/promises";

// Avalanche subnets may be idle after our transaction. Poll its receipt directly.
export async function confirmed(submission) {
  const tx = await submission;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const receipt = await tx.provider.getTransactionReceipt(tx.hash);
    if (receipt && (await tx.provider.getBlock(receipt.blockNumber))?.hash === receipt.blockHash) {
      if (receipt.status !== 1) throw new Error("Test transaction reverted: " + tx.hash);
      return receipt;
    }
    await delay(500);
  }
  throw new Error("Test transaction still pending: " + tx.hash);
}
