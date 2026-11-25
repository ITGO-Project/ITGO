import assert from "node:assert/strict";
import { confirmed } from "./confirmed.mjs";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import {
  Contract,
  ContractFactory,
  Interface,
  JsonRpcProvider,
  Wallet,
  MaxUint256,
  keccak256,
} from "ethers";

const clearingAbi = [
  "function asset() view returns(address)",
  "function owner() view returns(address)",
  "function merchant(uint256) view returns(address)",
  "function setMerchant(uint256,address)",
  "function payments(bytes32) view returns(address recipient,uint64 due,uint8 status,uint256 amount)",
  "function accept(bytes32,uint256,uint256)",
  "function settle(bytes32)",
  "event Accepted(bytes32 indexed ref,uint256 indexed shop,address recipient,uint256 amount,uint64 due)",
  "event Paid(bytes32 indexed ref,address indexed recipient,uint256 amount)",
];
const tokenAbi = [
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function approve(address,uint256) returns(bool)",
  "event Transfer(address indexed from,address indexed to,uint256 value)",
];
const coupons = new Interface([
  "event TravelRedemption(bytes32 indexed requestRef,uint256 indexed tokenId,uint256 indexed merchantId,uint8 reason,uint256 orderAmount,uint256 discount)",
]);
const artifact = async (folder, name) =>
  JSON.parse(
    await readFile(
      new URL(
        "../artifacts/contracts/" + folder + "/" + name + ".sol/" + name + ".json",
        import.meta.url
      )
    )
  );
async function save(file, doc) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file + ".new", JSON.stringify(doc, null, 2) + "\n");
  await rename(file + ".new", file);
}

export async function connectClearing({
  rpc,
  network,
  file,
  couponFile,
  privateKey,
  testMerchant,
  initialize = false,
}) {
  const local =
    network === 31337 && ["127.0.0.1", "localhost", "[::1]"].includes(new URL(rpc).hostname);
  if (!local && !(network === 56357 && new URL(rpc).protocol === "https:"))
    throw Error("Expected a supported test network");
  const p = new JsonRpcProvider(rpc, undefined, { cacheTimeout: -1 });
  p.pollingInterval = 500;
  try {
    assert.equal((await p.getNetwork()).chainId, BigInt(network));
    const coupon = JSON.parse(await readFile(couponFile));
    assert.equal(coupon.chainId, network);
    assert.equal(keccak256(await p.getCode(coupon.contract)), coupon.codeHash);
    const signer = local ? await p.getSigner(3) : new Wallet(privateKey, p);
    const address = await signer.getAddress();
    let config;
    try {
      config = JSON.parse(await readFile(file));
    } catch (e) {
      if (e.code !== "ENOENT" || !initialize) throw e;
    }
    if (!config) {
      const data = await artifact("updish", "UpDishDemoCash");
      const cash = await new ContractFactory(data.abi, data.bytecode, signer).deploy(address);
      await confirmed(cash.deploymentTransaction());
      config = {
        chain: network,
        asset: await cash.getAddress(),
        operator: address,
        coupon: coupon.contract,
      };
      await save(file, config);
    }
    assert.equal(config.chain, network);
    assert.equal(config.operator.toLowerCase(), address.toLowerCase());
    assert.equal(config.coupon.toLowerCase(), coupon.contract.toLowerCase());
    if (!config.clearing) {
      assert(initialize);
      const data = await artifact("muruk", "ITGOMerchantClearing");
      const vault = await new ContractFactory(data.abi, data.bytecode, signer).deploy(
        config.asset,
        address
      );
      const receipt = await confirmed(vault.deploymentTransaction());
      config.clearing = await vault.getAddress();
      config.start = receipt.blockNumber;
      config.anchor = receipt.blockHash;
      await save(file, config);
    }
    assert.equal((await p.getBlock(config.start)).hash, config.anchor);
    const vault = new Contract(config.clearing, clearingAbi, signer),
      cash = new Contract(config.asset, tokenAbi, signer);
    assert.equal((await vault.asset()).toLowerCase(), config.asset.toLowerCase());
    if (initialize) {
      for (const shop of local ? [1, 2, 3] : [2]) {
        const receiver = local ? await (await p.getSigner(shop + 4)).getAddress() : testMerchant;
        assert(
          receiver && receiver.toLowerCase() !== address.toLowerCase(),
          "Merchant and clearing operator must be separate test accounts"
        );
        if (BigInt(await vault.merchant(shop)) === 0n)
          await confirmed(vault.setMerchant(shop, receiver));
      }
      if ((await cash.allowance(address, config.clearing)) === 0n)
        await confirmed(cash.approve(config.clearing, MaxUint256));
    }
    async function canonical(hash) {
      const r = await p.getTransactionReceipt(hash);
      if (!r || r.status !== 1 || (await p.getBlock(r.blockNumber)).hash !== r.blockHash)
        throw Error("Unconfirmed transaction");
      return r;
    }
    async function record(tx, expected = {}) {
      const r = await canonical(tx);
      assert.equal(r.to.toLowerCase(), coupon.contract.toLowerCase());
      const event = r.logs
        .filter((l) => l.address.toLowerCase() === coupon.contract.toLowerCase())
        .map((l) => coupons.parseLog(l))
        .find((e) => e?.name === "TravelRedemption");
      assert(event && event.args.reason === 0n, "Only a successful coupon order can settle");
      const ref = event.args.requestRef,
        shop = Number(event.args.merchantId),
        net = event.args.orderAmount - event.args.discount;
      if (expected.ref) assert.equal(ref, expected.ref);
      if (expected.shop) assert.equal(shop, expected.shop);
      assert(
        BigInt(await vault.merchant(shop)) !== 0n,
        "No settlement address registered for this shop"
      );
      if (expected.net !== undefined) assert.equal(net, BigInt(expected.net));
      let payment = await vault.payments(ref);
      if (payment.status === 0n) {
        await confirmed(vault.accept(ref, shop, net));
        payment = await vault.payments(ref);
      }
      assert.equal(payment.amount, net);
      const latest = await p.getBlock("latest");
      const due = Number(payment.due);
      // An idle Avalanche test subnet can leave the previous hour's block at its tip.
      const nextBlockDue = network === 56357 && Date.now() >= 1000 * (due + 3);
      if (payment.status === 1n && (latest.timestamp >= due || nextBlockDue)) {
        await confirmed(vault.settle(ref, { gasLimit: 150000 }));
      }
      const filter = async (topic) => {
        const logs = await vault.queryFilter(topic, config.start, "latest");
        if (!logs.length) return null;
        assert.equal(logs.length, 1);
        await canonical(logs[0].transactionHash);
        return logs[0].transactionHash;
      };
      const accepted = await filter(vault.filters.Accepted(ref)),
        paid = await filter(vault.filters.Paid(ref));
      assert(accepted);
      if (paid) {
        const receipt = await canonical(paid);
        const transfer = receipt.logs
          .filter((l) => l.address.toLowerCase() === config.asset.toLowerCase())
          .map((l) => cash.interface.parseLog(l))
          .find(
            (e) =>
              e?.name === "Transfer" &&
              e.args.from.toLowerCase() === config.clearing.toLowerCase() &&
              e.args.to.toLowerCase() === payment.recipient.toLowerCase() &&
              e.args.value === net
          );
        assert(transfer, "Missing test asset transfer");
      }
      return {
        ref,
        shop,
        net: Number(net),
        due: new Date(Number(payment.due) * 1000).toISOString(),
        accepted,
        paid,
        recipient: payment.recipient,
        chain: network,
        clearing: config.clearing,
        asset: config.asset,
      };
    }
    return { p, record, config, merchant: (shop) => vault.merchant(shop) };
  } catch (e) {
    await p.destroy();
    throw e;
  }
}
