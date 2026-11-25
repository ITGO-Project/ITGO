import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { Contract, Interface, JsonRpcProvider } from "ethers";

const endpoint = process.env.ITGO_PUBLIC_GIWA_RPC || "https://sepolia-rpc.giwa.io";
const p = new JsonRpcProvider(endpoint);
const holder = "0x26473024a9118E8F39b1A0ce01AC726C36Dd0976";
const units = "0x7608f3a34a751f41de0929a6062832f3b7b97fbd";
const scroll = "0xd5077b67dcb56cac8b270c7788fc3e6ee03f17b9";
const attester = "0xaa92f8c143657dde575de430aecaea6ca91f2e6072339b16932d426895d8d678";
const hashes = {
  allocation: "0x69b092256b63289c6491ab46774d28944a3e74b82aae7145f77f725868f73975",
  settlement: "0x4e80d426af33bc944a624509c69d495958ba7db2d4c7c78cfbe757ab4195bc29",
  funding: "0x7f437116f5013883c34b7c9c6fb8c3361298c8f21ebe7ae055639dd31e8da193",
  payout: "0x13b2aeb2855f25cf7e8d6638f0b774d9c0f3d94f870d15623d52f2789c5e5da0",
};
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
try {
  assert.equal((await p.getNetwork()).chainId, 91342n);
  const block = await p.getBlock("safe");
  const results = {};
  for (const [name, hash] of Object.entries(hashes)) {
    const r = await p.getTransactionReceipt(hash);
    assert(
      r &&
        r.status === 1 &&
        r.blockNumber <= block.number &&
        (await p.getBlock(r.blockNumber)).hash === r.blockHash
    );
    results[name] = { tx: hash, block: r.blockNumber, block_hash: r.blockHash, to: r.to };
  }
  assert(same(results.allocation.to, units));
  assert(same(results.settlement.to, "0xbbc1a7c1df3f63052960ec38e2e578cf3bf28934"));
  assert(
    same(results.funding.to, results.payout.to) &&
      same(results.payout.to, "0x4709cc3862280597855a6986b13f1f1ccb309ff9")
  );
  const u = new Contract(
    units,
    [
      "function offeringTokenId() view returns(uint256)",
      "function scroll() view returns(address)",
      "function allowedAttester() view returns(bytes32)",
      "function balanceOf(address,uint256) view returns(uint256)",
    ],
    p
  );
  const at = { blockTag: block.number },
    token = await u.offeringTokenId(at);
  assert(same(await u.scroll(at), scroll) && same(await u.allowedAttester(at), attester));
  const proof = new Contract(
    scroll,
    ["function isVerified(address,bytes32) view returns(bool)"],
    p
  );
  const [verified, quantity] = await Promise.all([
    proof.isVerified(holder, attester, at),
    u.balanceOf(holder, token, at),
  ]);
  const paid = await p.getTransactionReceipt(hashes.payout);
  const transfer = new Interface([
    "event Transfer(address indexed from,address indexed to,uint256 value)",
  ]);
  const payment = paid.logs
    .filter((l) => same(l.address, "0xf06743d72c67bd5e7af653eb2500df290fa55812"))
    .map((l) => transfer.parseLog(l))
    .find((e) => e && same(e.args.from, paid.to) && same(e.args.to, holder));
  assert(payment && payment.args.value === 30000n);
  const issued = await p.getTransactionReceipt(hashes.allocation);
  const allocate = new Interface([
    "event AllocationMinted(bytes32 indexed allocationId,address indexed recipient,uint256 indexed tokenId,uint256 quantity)",
  ]);
  assert(
    issued.logs
      .filter((l) => same(l.address, units))
      .map((l) => allocate.parseLog(l))
      .some((e) => e && same(e.args.recipient, holder) && e.args.quantity === 100n)
  );
  const data = {
    network: "GIWA Sepolia",
    chainId: 91342,
    scope: "Read-only earlier test offering, faucet attestation and test asset payout",
    verifiedAt: new Date().toISOString(),
    safeBlock: block.number,
    safeHash: block.hash,
    holder,
    units,
    scroll,
    attester,
    verified,
    tokenId: token.toString(),
    held: quantity.toString(),
    testPayout: payment.args.value.toString(),
    transactions: results,
  };
  await writeFile(
    new URL("../../evidence/giwa-journey-testnet.json", import.meta.url),
    JSON.stringify(data, null, 2) + "\n"
  );
  console.log(
    "GIWA safe block",
    block.number,
    "Dojang",
    verified,
    "held",
    quantity.toString(),
    "payout",
    data.testPayout
  );
} finally {
  await p.destroy();
}
