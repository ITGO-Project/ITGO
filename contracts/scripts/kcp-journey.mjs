import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  Contract,
  ContractFactory,
  JsonRpcProvider,
  NonceManager,
  Wallet,
  id,
  keccak256,
} from "ethers";
import { ensureCampaigns } from "./travel-campaigns.mjs";
import { confirmed } from "./confirmed.mjs";

const root = new URL("../../", import.meta.url);
const folder = new URL("contracts/deployments/", root);
const deploymentFile = new URL("kcp-travel.json", folder);
const receiptFile = new URL("evidence/kcp-travel-testnet.json", root);
const funding = "0xbc8ea88af0c59a3faf06367746fea8f20be4f2af07b85ffbc58a3dcdcc382beb";
const artifact = JSON.parse(
  await readFile(
    new URL("contracts/artifacts/contracts/muruk/MurukCoupon.sol/MurukCoupon.json", root)
  )
);
const provider = new JsonRpcProvider(process.env.ITGO_RPC_URL);
provider.pollingInterval = 650;
const readonly = !process.argv.includes("--write");
const read = async (path) => {
  try {
    return JSON.parse(await readFile(path));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return null;
  }
};
const persist = (path, data) => writeFile(path, JSON.stringify(data, null, 2) + "\n");
async function canonical(tx) {
  const receipt = await provider.getTransactionReceipt(tx);
  assert(
    receipt &&
      receipt.status === 1 &&
      (await provider.getBlock(receipt.blockNumber)).hash === receipt.blockHash
  );
  return receipt;
}
async function run() {
  assert.equal((await provider.getNetwork()).chainId, 56357n);
  const fundingReceipt = await canonical(funding);
  let manifest = await read(deploymentFile);
  let result = await read(receiptFile);
  let signer = provider;
  if (!readonly) {
    const wallet = new Wallet(process.env.ITGO_OPERATOR_PRIVATE_KEY, provider);
    assert.equal(wallet.address.toLowerCase(), fundingReceipt.to.toLowerCase());
    signer = new NonceManager(wallet);
  }
  if (!manifest) {
    assert(!readonly, "Deploy the test contract first.");
    const address = await signer.getAddress();
    const deployed = await new ContractFactory(artifact.abi, artifact.bytecode, signer).deploy(
      address,
      address
    );
    const receipt = await confirmed(deployed.deploymentTransaction());
    manifest = {
      chainId: 56357,
      contract: await deployed.getAddress(),
      operator: address,
      deployedBlock: receipt.blockNumber,
      blockHash: receipt.blockHash,
      codeHash: keccak256(await provider.getCode(await deployed.getAddress())),
    };
    await mkdir(folder, { recursive: true });
    await persist(deploymentFile, manifest);
  }
  assert.equal((await provider.getBlock(manifest.deployedBlock)).hash, manifest.blockHash);
  assert.equal(keccak256(await provider.getCode(manifest.contract)), manifest.codeHash);
  const contract = new Contract(manifest.contract, artifact.abi, signer);
  if (!readonly) {
    await ensureCampaigns(contract, signer, (await provider.getBlock("latest")).timestamp);
    result ||= {
      chainId: 56357,
      contract: manifest.contract,
      holder: Wallet.createRandom().address,
      funding,
      orders: {},
    };
    await persist(receiptFile, result);
    const ref = (key) => id("itgo:public-rehearsal:v1:" + result.holder + ":" + key);
    const save = async (name) => {
      await persist(receiptFile, result);
      console.log("Recorded", name);
    };
    for (const [name, campaign] of [
      ["paid", 21],
      ["holderBenefit", 31],
    ]) {
      if (!result[name]) {
        const receipt = await confirmed(
          contract.issueTravelPass(campaign, result.holder, ref(name))
        );
        const logs = receipt.logs.map((l) => {
          try {
            return contract.interface.parseLog(l);
          } catch {
            return null;
          }
        });
        const cafe = logs.find((l) => l?.name === "CouponIssued" && l.args[1] === 2n);
        assert(cafe);
        result[name] = {
          tx: receipt.hash,
          coupon: Number(cafe.args[0]),
          block: receipt.blockNumber,
        };
        await save(name);
      }
    }
    for (const [name, token] of [
      ["first", result.paid.coupon],
      ["reuse", result.paid.coupon],
      ["revisit", result.holderBenefit.coupon],
    ]) {
      if (!result.orders[name]) {
        const receipt = await confirmed(
          contract.redeemTravelOrder(token, result.holder, 2, 6000, ref(name))
        );
        result.orders[name] = { tx: receipt.hash, block: receipt.blockNumber };
        await save(name);
      }
    }
  }
  assert(result && result.paid.coupon !== result.holderBenefit.coupon);
  for (const [name, expected] of [
    ["first", [0, 1000]],
    ["reuse", [5, 0]],
    ["revisit", [0, 1000]],
  ]) {
    const receipt = await canonical(result.orders[name].tx);
    const ev = receipt.logs
      .filter((l) => l.address.toLowerCase() === manifest.contract.toLowerCase())
      .map((l) => {
        try {
          return contract.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((l) => l?.name === "TravelRedemption");
    assert(ev && ev.args[2] === 2n && ev.args[4] === 6000n);
    assert.deepEqual([Number(ev.args[3]), Number(ev.args[5])], expected);
    result.orders[name] = {
      tx: receipt.hash,
      block: receipt.blockNumber,
      reason: expected[0],
      discount: expected[1],
    };
  }
  if (process.env.ITGO_WS_URL) {
    const socket = new WebSocket(process.env.ITGO_WS_URL);
    try {
      const match = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Test WebSocket timed out")), 12000);
        socket.onopen = () =>
          socket.send(
            JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "eth_getTransactionReceipt",
              params: [result.orders.first.tx],
            })
          );
        socket.onerror = () => {
          clearTimeout(timer);
          reject(Error("Test WebSocket unavailable"));
        };
        socket.onmessage = (e) => {
          clearTimeout(timer);
          try {
            resolve(JSON.parse(e.data).result);
          } catch {
            reject(Error("Invalid receipt"));
          }
        };
      });
      const http = await canonical(result.orders.first.tx);
      assert(
        match &&
          match.status === "0x1" &&
          match.transactionHash === http.hash &&
          match.blockHash === http.blockHash
      );
      result.websocket = { tx: http.hash, blockHash: http.blockHash, matchesHttp: true };
    } finally {
      socket.close();
    }
  }
  result.verifiedAt = new Date().toISOString();
  result.scope =
    "Testnet operator issued both coupons to a test holder. These receipts prove coupon logic, not PAYCO approval or GIWA ownership.";
  await persist(receiptFile, result);
  console.log("Verified testnet 56357", manifest.contract, result.orders.first.tx);
}
try {
  await run();
} catch (error) {
  // RPC errors may contain tokenized URLs or signed payloads. Keep those out of shared logs.
  console.error(
    "KCP verification failed",
    error.code || error.name,
    error.shortMessage?.replace(/https?:\/\/\S+/g, "[rpc]")?.slice(0, 120) || ""
  );
  process.exitCode = 1;
} finally {
  await provider.destroy();
}
