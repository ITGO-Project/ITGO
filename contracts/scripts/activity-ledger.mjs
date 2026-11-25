import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import {
  AbiCoder,
  Contract,
  ContractFactory,
  Interface,
  JsonRpcProvider,
  Wallet,
  ZeroHash,
  id,
  keccak256,
} from "ethers";
import { confirmed } from "./confirmed.mjs";

const couponEvents = new Interface([
  "event TravelRedemption(bytes32 indexed requestRef,uint256 indexed tokenId,uint256 indexed merchantId,uint8 reason,uint256 orderAmount,uint256 discount)",
]);
const artifact = async () =>
  JSON.parse(
    await readFile(
      new URL(
        "../artifacts/contracts/updish/TravelActivityRegistry.sol/TravelActivityRegistry.json",
        import.meta.url
      )
    )
  );
const read = async (file) => JSON.parse(await readFile(file));
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const coder = AbiCoder.defaultAbiCoder();
export async function activityLedger(env, initialize = false) {
  const coupon = await read(env.ITGO_DEPLOYMENT),
    offering = await read(env.ITGO_GIWA_DEPLOYMENT);
  const local = coupon.chainId === 31337 && offering.chainId === 31338;
  if (local) {
    for (const url of [env.ITGO_RPC_URL, env.ITGO_GIWA_RPC])
      assert(["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname));
  } else {
    assert.equal(coupon.chainId, 56357);
    assert.equal(offering.chainId, 91342);
    assert(
      [env.ITGO_RPC_URL, env.ITGO_GIWA_RPC].every((url) => new URL(url).protocol === "https:")
    );
  }
  const kcp = new JsonRpcProvider(env.ITGO_RPC_URL),
    giwa = new JsonRpcProvider(env.ITGO_GIWA_RPC);
  const close = async () => {
    await Promise.all([kcp.destroy(), giwa.destroy()]);
  };
  try {
    assert.equal(Number((await kcp.getNetwork()).chainId), coupon.chainId);
    assert.equal(Number((await giwa.getNetwork()).chainId), offering.chainId);
    assert.equal(keccak256(await kcp.getCode(coupon.contract)), coupon.codeHash);
    const deployer = initialize
      ? local
        ? await giwa.getSigner(0)
        : new Wallet(env.ITGO_GIWA_OPERATOR_PRIVATE_KEY, giwa)
      : null;
    const publisher = local
      ? await giwa.getSigner(4)
      : new Wallet(env.ITGO_GIWA_PUBLISHER_PRIVATE_KEY, giwa);
    if (deployer) assert(!same(await deployer.getAddress(), await publisher.getAddress()));
    const data = await artifact();
    let manifest;
    try {
      manifest = await read(env.ITGO_ACTIVITY_FILE);
    } catch (e) {
      if (e.code !== "ENOENT" || !initialize) throw e;
    }
    if (!manifest) {
      if (!local && (await giwa.getBalance(publisher.address)) === 0n)
        await confirmed(deployer.sendTransaction({ to: publisher.address, value: 10n ** 15n }));
      const registry = await new ContractFactory(data.abi, data.bytecode, deployer).deploy(
        coupon.chainId,
        coupon.contract,
        offering.gateway,
        2,
        await publisher.getAddress()
      );
      const receipt = await confirmed(registry.deploymentTransaction());
      manifest = {
        chain: offering.chainId,
        registry: await registry.getAddress(),
        start: receipt.blockNumber,
        hash: receipt.blockHash,
        deployment: receipt.hash,
        publisher: await publisher.getAddress(),
        sourceChain: coupon.chainId,
        coupon: coupon.contract,
        offering: offering.gateway,
      };
      await writeFile(env.ITGO_ACTIVITY_FILE, JSON.stringify(manifest, null, 2) + "\n");
    }
    assert.equal((await giwa.getBlock(manifest.start)).hash, manifest.hash);
    const registry = new Contract(manifest.registry, data.abi, publisher);
    assert(
      same(await registry.owner(), await publisher.getAddress()) &&
        same(await registry.offering(), offering.gateway)
    );
    assert.equal(await registry.sourceChain(), BigInt(coupon.chainId));
    assert(same(await registry.coupon(), coupon.contract));
    assert.equal(await registry.shop(), 2n);
    async function publish(row) {
      const receipt = await kcp.getTransactionReceipt(row.tx);
      assert(receipt && receipt.status === 1 && same(receipt.to, coupon.contract));
      assert.equal(receipt.blockHash, row.block_hash);
      assert.equal((await kcp.getBlock(receipt.blockNumber)).hash, receipt.blockHash);
      const log = receipt.logs.find(
        (l) => l.index === row.log_index && same(l.address, coupon.contract)
      );
      const event = log && couponEvents.parseLog(log);
      assert(
        event?.name === "TravelRedemption" &&
          event.args.reason === 0n &&
          event.args.merchantId === 2n
      );
      assert.equal(event.args.requestRef, id("itgo:pos:v1:2:" + row.order_id));
      assert.equal(event.args.discount, BigInt(row.discount));
      assert.equal(event.args.orderAmount, BigInt(row.gross));
      const key = keccak256(coder.encode(["bytes32", "uint32"], [receipt.hash, log.index]));
      const args = [
        receipt.blockHash,
        receipt.blockNumber,
        event.args.orderAmount,
        event.args.discount,
      ];
      const digest = keccak256(coder.encode(["bytes32", "uint64", "uint256", "uint256"], args));
      const previous = await registry.records(key);
      if (previous === ZeroHash) await confirmed(registry.record(receipt.hash, log.index, ...args));
      assert.equal(await registry.records(key), digest);
      const recordedAt = Number(await registry.recordedAt(key));
      const indexed = await registry.queryFilter(
        registry.filters.Recorded(receipt.hash, log.index),
        recordedAt,
        recordedAt
      );
      assert.equal(indexed.length, 1);
      const anchor = indexed[0];
      assert.equal(anchor.args.sourceBlockHash, receipt.blockHash);
      assert.equal((await giwa.getBlock(anchor.blockNumber)).hash, anchor.blockHash);
      return { tx: anchor.transactionHash, block: anchor.blockNumber, hash: anchor.blockHash };
    }
    return { manifest, publish, close };
  } catch (e) {
    await close();
    throw e;
  }
}
