import { existsSync } from "node:fs";
import hardhatToolboxMochaEthers from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable } from "hardhat/config";

// .env가 있으면 읽는다. 없어도 로컬 테스트는 그대로 동작한다.
if (existsSync(".env")) process.loadEnvFile(".env");

/** @type {import("hardhat/config").HardhatUserConfig} */
export default {
  plugins: [hardhatToolboxMochaEthers],
  solidity: {
    // 무럭무럭(^0.8.24)과 UpDish(^0.8.30, 원래 Foundry 0.8.38·cancun)를 함께 컴파일한다.
    version: "0.8.38",
    settings: {
      evmVersion: "cancun",
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    // 로컬 데모 체인: 터미널에서 `npx hardhat node` 로 띄운 노드 (계정은 노드가 서명)
    localhost: {
      type: "http",
      chainType: "l1",
      url: "http://127.0.0.1:8545",
    },
    // NHN KCP 테스트넷 (Avalanche L1 monthlygol). 값은 .env에서만 읽는다.
    kcp: {
      type: "http",
      chainType: "l1",
      chainId: 56357,
      url: configVariable("RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
};
