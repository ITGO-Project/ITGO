import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { Contract, JsonRpcProvider, Wallet, ZeroHash, parseEther } from "ethers";
import { confirmed } from "./confirmed.mjs";

const p = new JsonRpcProvider(process.env.ITGO_GIWA_RPC || "https://sepolia-rpc.giwa.io");
const file = process.env.ITGO_ATTESTATION_RESULT || new URL("../../evidence/giwa-traveler-attestation.json", import.meta.url);
const offering = JSON.parse(
  await readFile(new URL("../deployments/giwa-investment.json", import.meta.url))
);
const faucetAddress = "0x63CCe2b569A7bC35895ee24306c1512fefc06121";
const traveler = new Wallet(process.env.ITGO_TEST_TRAVELER_PRIVATE_KEY, p);
let doc = { chain: 91342, traveler: traveler.address, issuer: faucetAddress };
try {
  assert.equal((await p.getNetwork()).chainId, 91342n);
  try {
    doc = JSON.parse(await readFile(file));
    assert.equal(doc.traveler, traveler.address);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const save = () => writeFile(file, JSON.stringify(doc, null, 2) + "\n");
  const faucet = new Contract(
    faucetAddress,
    [
      "function attesterId() view returns(bytes32)",
      "function dojangScroll() view returns(address)",
      "function fee() view returns(uint256)",
      "function payAndIssueEAS() payable returns(bytes32)",
    ],
    traveler
  );
  const scroll = new Contract(
    offering.scroll,
    [
      "function isVerified(address,bytes32) view returns(bool)",
      "function getVerifiedAddressAttestationUid(address,bytes32) view returns(bytes32)",
    ],
    p
  );
  const fee = await faucet.fee();
  assert(fee <= parseEther("0.001"));
  assert.equal(await faucet.attesterId(), offering.attester);
  assert.equal((await faucet.dojangScroll()).toLowerCase(), offering.scroll.toLowerCase());
  if ((await p.getBalance(traveler.address)) < fee && !doc.funding) {
    const sponsor = new Wallet(process.env.ITGO_GIWA_OPERATOR_PRIVATE_KEY, p);
    assert.notEqual(sponsor.address, traveler.address);
    doc.funding = (
      await confirmed(sponsor.sendTransaction({ to: traveler.address, value: parseEther("0.003") }))
    ).hash;
    await save();
  }
  if (!(await scroll.isVerified(traveler.address, offering.attester))) {
    if (doc.issuance) throw Error("Attestation has expired or was revoked");
    const receipt = await confirmed(faucet.payAndIssueEAS({ value: fee }));
    doc.issuance = receipt.hash;
    doc.block = receipt.blockNumber;
    doc.blockHash = receipt.blockHash;
    await save();
  }
  assert(await scroll.isVerified(traveler.address, offering.attester));
  doc.uid = await scroll.getVerifiedAddressAttestationUid(traveler.address, offering.attester);
  assert.notEqual(doc.uid, ZeroHash);
  doc.feeWei = fee.toString();
  doc.attesterId = offering.attester;
  doc.scroll = offering.scroll;
  await save();
  console.log("GIWA test traveler attested", doc.issuance, doc.traveler);
} catch (e) {
  console.error("GIWA test attestation failed", e.code || e.name);
  process.exitCode = 1;
} finally {
  await p.destroy();
}
