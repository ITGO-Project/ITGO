import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Contract, ContractFactory, JsonRpcProvider, keccak256 } from "ethers";
import { ensureCampaigns } from "./travel-campaigns.mjs";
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
  const artifact = JSON.parse(await readFile(path.join(root,"contracts/artifacts/contracts/muruk/MurukCoupon.sol/MurukCoupon.json")));
  const contract = new Contract(previous.contract, artifact.abi, admin);
  // Preserve receipts on older immutable deployments; the new one-shop campaign requires the updated bytecode.
  const supportsSingleShop = code.includes(contract.interface.getFunction("createShopBenefit").selector.slice(2));
  await ensureCampaigns(contract, operator, (await provider.getBlock("latest")).timestamp,
    supportsSingleShop ? undefined : [11,12,13,21,22,23]);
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
  await ensureCampaigns(contract, operator, (await provider.getBlock("latest")).timestamp);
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
