// 선택적 금융 실험에 사용할 바이트코드와 ABI를 별도 출력하도록 한다.
// 실행: npx hardhat compile && node scripts/export-updish.js
import { readFile, writeFile, mkdir } from "node:fs/promises";

const names = ["UpDishDemoUnits", "SettlementRegistry", "UpDishDemoCash", "UpDishDistribution"];
const browserDir = "exports";

const runtime = {};
const browser = {};
for (const name of names) {
  const artifact = JSON.parse(
    await readFile(`artifacts/contracts/updish/${name}.sol/${name}.json`, "utf8"),
  );
  browser[name] = { abi: artifact.abi, bytecode: artifact.bytecode };
  runtime[name] = {
    runtime: artifact.deployedBytecode,
    immutableRanges: Object.values(artifact.immutableReferences ?? {}).flatMap((ranges) =>
      ranges.map((range) => [range.start, range.length]),
    ),
  };
}

await mkdir(browserDir, { recursive: true });
await writeFile(`${browserDir}/runtime-manifest.json`, JSON.stringify(runtime, null, 2) + "\n");
await writeFile(`${browserDir}/updish-contract-build.json`, JSON.stringify(browser) + "\n");
console.log("Exported UpDish browser deployments and server runtime verification manifest.");
