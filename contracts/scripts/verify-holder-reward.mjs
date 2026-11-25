import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { Contract, JsonRpcProvider, Wallet, ZeroHash, id, keccak256 } from "ethers";
import { confirmed } from "./confirmed.mjs";

const root = new URL("../../", import.meta.url);
const read = async (name) => JSON.parse(await readFile(new URL(name, root)));
const fixture = await read("evidence/giwa-journey-testnet.json");
const destination = await read("contracts/deployments/kcp-travel.json");
const { abi } = await read("contracts/artifacts/contracts/muruk/MurukCoupon.sol/MurukCoupon.json");
const source = new JsonRpcProvider(
  process.env.ITGO_PUBLIC_GIWA_RPC || "https://sepolia-rpc.giwa.io"
);
const kcp = new JsonRpcProvider(process.env.ITGO_RPC_URL);
kcp.pollingInterval = 650;
const filename = new URL("evidence/giwa-kcp-revisit.json", root);
const write = process.argv.includes("--write");
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
try {
  assert.equal((await source.getNetwork()).chainId, 91342n);
  assert.equal((await kcp.getNetwork()).chainId, 56357n);
  // Preserve the source block used for a previously issued reward when rechecking it.
  let previous;
  try {
    previous = await read("evidence/giwa-kcp-revisit.json");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const safe = await source.getBlock("safe");
  const block = previous ? await source.getBlock(previous.giwa.block) : safe;
  assert(block && block.number <= safe.number && (!previous || block.hash === previous.giwa.hash));
  const at = { blockTag: block.number };
  const units = new Contract(
    fixture.units,
    [
      "function offeringTokenId() view returns(uint256)",
      "function scroll() view returns(address)",
      "function allowedAttester() view returns(bytes32)",
      "function balanceOf(address,uint256) view returns(uint256)",
    ],
    source
  );
  const scroll = new Contract(
    fixture.scroll,
    ["function isVerified(address,bytes32) view returns(bool)"],
    source
  );
  const [token, issuer, scrollAddress] = await Promise.all([
    units.offeringTokenId(at),
    units.allowedAttester(at),
    units.scroll(at),
  ]);
  assert.equal(issuer, fixture.attester);
  assert(same(scrollAddress, fixture.scroll));
  const [verified, owned] = await Promise.all([
    scroll.isVerified(fixture.holder, issuer, at),
    units.balanceOf(fixture.holder, token, at),
  ]);
  assert(verified && owned > 0n && (await source.getBlock(block.number)).hash === block.hash);
  const ref = id(
    [
      "itgo:holder:v1",
      91342,
      fixture.units.toLowerCase(),
      token.toString(),
      fixture.holder.toLowerCase(),
    ].join(":")
  );
  assert.equal(keccak256(await kcp.getCode(destination.contract)), destination.codeHash);
  const signer = write ? new Wallet(process.env.ITGO_OPERATOR_PRIVATE_KEY, kcp) : null;
  const coupon = new Contract(destination.contract, abi, signer || kcp);
  const prior = await coupon.travelPassOf(31, fixture.holder);
  if (prior === ZeroHash) {
    assert(
      signer && same(signer.address, destination.operator),
      "Run with an authorized testnet issuer."
    );
    await confirmed(coupon.issueTravelPass(31, fixture.holder, ref));
  } else assert.equal(prior, ref);
  assert.equal(await coupon.travelPassOf(31, fixture.holder), ref);
  const rows = await coupon.queryFilter(
    coupon.filters.TravelPassIssued(ref, fixture.holder, 31),
    destination.deployedBlock,
    "latest"
  );
  assert.equal(rows.length, 1);
  const receipt = await kcp.getTransactionReceipt(rows[0].transactionHash);
  assert(
    receipt?.status === 1 && (await kcp.getBlock(receipt.blockNumber)).hash === receipt.blockHash
  );
  const grants = receipt.logs
    .filter((l) => same(l.address, destination.contract))
    .map((l) => coupon.interface.parseLog(l))
    .filter((e) => e?.name === "CouponIssued");
  assert.equal(grants.length, 1);
  assert.equal(grants[0].args[1], 2n);
  assert(same(grants[0].args[2], fixture.holder));
  await coupon.issueTravelPass.staticCall(31, fixture.holder, ref, { from: destination.operator });
  const result = {
    mechanism:
      "ITGO issuer verifies GIWA ownership and the specified Dojang attestation at a safe block before issuing on KCP. This is an application relay.",
    holder: fixture.holder,
    giwa: {
      chain: 91342,
      block: block.number,
      hash: block.hash,
      units: fixture.units,
      token: token.toString(),
      quantity: owned.toString(),
      scroll: fixture.scroll,
      issuer,
      verified,
    },
    kcp: {
      chain: 56357,
      contract: destination.contract,
      campaign: 31,
      ref,
      tx: receipt.hash,
      block: receipt.blockNumber,
      blockHash: receipt.blockHash,
      coupon: grants[0].args[0].toString(),
      shop: 2,
    },
    repeat: { sameReference: true, issuanceEvents: rows.length },
  };
  assert(!previous || previous.kcp.tx === result.kcp.tx);
  await writeFile(filename, JSON.stringify(result, null, 2) + "\n");
  console.log("Verified GIWA holder → one KCP return coupon", result.kcp.coupon, receipt.hash);
} catch (e) {
  console.error(
    "Holder verification failed",
    e.code || e.name,
    e.shortMessage?.replace(/https?:\/\/\S+/g, "[rpc]")?.slice(0, 100) || ""
  );
  process.exitCode = 1;
} finally {
  await source.destroy();
  await kcp.destroy();
}
