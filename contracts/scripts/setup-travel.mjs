import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ContractFactory, JsonRpcProvider, keccak256 } from "ethers";
const root = fileURLToPath(new URL("../../", import.meta.url));
const dest = process.env.ITGO_DEPLOYMENT || path.join(root, ".itgo", "deployment.json");
const rpc = process.env.ITGO_RPC_URL || "http://127.0.0.1:8558";
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(rpc).hostname))
  throw Error("Local signer requires a loopback RPC");
const provider = new JsonRpcProvider(rpc);
if ((await provider.getNetwork()).chainId !== 31337n) throw Error("Local chain 31337 required");
const admin = await provider.getSigner(0),
  operator = await provider.getSigner(1);
let previous;
try {
  previous = JSON.parse(await readFile(dest, "utf8"));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
if (previous) {
  const code = await provider.getCode(previous.contract);
  const block = await provider.getBlock(previous.deployedBlock);
  if (code === "0x" || keccak256(code) !== previous.codeHash || block?.hash !== previous.blockHash)
    throw Error(
      "The stored deployment and the running chain differ. Restore the matching local chain snapshot.",
    );
  console.log("Verified existing ITGO local deployment", previous.contract);
} else {
  const artifact = JSON.parse(
    await readFile(
      path.join(root, "contracts/artifacts/contracts/muruk/MurukCoupon.sol/MurukCoupon.json"),
    ),
  );
  const contract = await new ContractFactory(artifact.abi, artifact.bytecode, admin).deploy(
    await admin.getAddress(),
    await operator.getAddress(),
  );
  const deploy = await contract.deploymentTransaction().wait();
  const op = contract.connect(operator);
  for (const id of [1, 2, 3]) await (await contract.reviewMerchant(id, true)).wait();
  const latest = await provider.getBlock("latest");
  const terms = { 1: [2000, 20000], 2: [1000, 5000], 3: [1500, 10000] };
  for (const [course, stops] of [
    [11, [1, 2, 3]],
    [12, [2, 1]],
    [13, [3, 2]],
  ]) {
    await (
      await contract.createCampaign(course, stops, latest.timestamp - 1, latest.timestamp + 365 * 86400)
    ).wait();
    for (const id of stops)
      await (await op.registerTerms(course, id, ...terms[id], 0, terms[id][0] * 10000)).wait();
    await (await contract.setCampaignStatus(course, 2)).wait();
  }
  const address = await contract.getAddress();
  const result = {
    chainId: 31337,
    contract: address,
    operator: await operator.getAddress(),
    deployedBlock: deploy.blockNumber,
    blockHash: deploy.blockHash,
    codeHash: keccak256(await provider.getCode(address)),
  };
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest + ".tmp", JSON.stringify(result, null, 2));
  await rename(dest + ".tmp", dest);
  console.log("Deployed ITGO local coupon ledger", address, "at block", deploy.blockNumber);
}
await provider.destroy();
