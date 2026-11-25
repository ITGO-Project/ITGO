import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Contract, ContractFactory, JsonRpcProvider, Wallet, NonceManager, id } from "ethers";
import { confirmed } from "./confirmed.mjs";
const remote = process.argv.includes("--giwa");
const rpc = process.env.ITGO_GIWA_RPC || "http://127.0.0.1:8559";
const manifest = process.env.ITGO_GIWA_DEPLOYMENT;
if (!manifest) throw Error("Set ITGO_GIWA_DEPLOYMENT for the investment network.");
if (!remote && !["127.0.0.1", "localhost", "[::1]"].includes(new URL(rpc).hostname))
  throw Error("Expected local rehearsal RPC");
const provider = new JsonRpcProvider(rpc);
provider.pollingInterval = 350;
const chain = remote ? 91342 : 31338;
const artifact = async (name, group) =>
  JSON.parse(
    await readFile(
      new URL(
        "../artifacts/contracts/" + group + "/" + name + ".sol/" + name + ".json",
        import.meta.url
      )
    )
  );
try {
  assert.equal((await provider.getNetwork()).chainId, BigInt(chain));
  let profile;
  try {
    profile = JSON.parse(await readFile(manifest));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  if (profile) {
    assert.equal(profile.chainId, chain);
    for (const key of ["gateway", "units", "scroll"])
      assert.notEqual(await provider.getCode(profile[key]), "0x");
  } else {
    const signer = remote
      ? new NonceManager(new Wallet(process.env.ITGO_GIWA_OPERATOR_PRIVATE_KEY, provider))
      : await provider.getSigner(0);
    let scroll = "0xd5077b67dcb56cac8b270c7788fc3e6ee03f17b9";
    const attester = remote
      ? "0xaa92f8c143657dde575de430aecaea6ca91f2e6072339b16932d426895d8d678"
      : id("ITGO local test issuer");
    if (!remote) {
      const mock = await artifact("TravelTestAttester", "dev");
      const issuer = await new ContractFactory(mock.abi, mock.bytecode, signer).deploy();
      await issuer.waitForDeployment();
      scroll = await issuer.getAddress();
    }
    assert.notEqual(await provider.getCode(scroll), "0x");
    const data = await artifact("ITGOParticipation", "updish");
    const gateway = await new ContractFactory(data.abi, data.bytecode, signer).deploy(
      scroll,
      attester,
      2,
      10000
    );
    const receipt = await confirmed(gateway.deploymentTransaction());
    profile = {
      chainId: chain,
      units: await gateway.units(),
      scroll,
      attester,
      gateway: await gateway.getAddress(),
    };
    await mkdir(path.dirname(manifest), { recursive: true });
    await writeFile(manifest, JSON.stringify(profile, null, 2) + "\n");
    if (remote)
      await writeFile(
        new URL("../../evidence/giwa-offering-deployment.json", import.meta.url),
        JSON.stringify(
          {
            chain,
            tx: receipt.hash,
            block: receipt.blockNumber,
            hash: receipt.blockHash,
            deployer: await signer.getAddress(),
            ...profile,
            cap: 10000,
            token: 2,
          },
          null,
          2
        ) + "\n"
      );
  }
  if (!remote) {
    const admin = await provider.getSigner(0),
      visitor =
        process.env.ITGO_LOCAL_VISITOR || (await (await provider.getSigner(2)).getAddress());
    const scroll = new Contract(
      profile.scroll,
      [
        "function isVerified(address,bytes32) view returns(bool)",
        "function attest(address,bytes32)",
      ],
      admin
    );
    if (!(await scroll.isVerified(visitor, profile.attester)))
      await (await scroll.attest(visitor, profile.attester)).wait();
    if ((await provider.getBalance(visitor)) === 0n)
      await (await admin.sendTransaction({ to: visitor, value: 10n ** 16n })).wait();
  }
  console.log("Investment test offering ready", chain, profile.gateway);
} finally {
  await provider.destroy();
}
