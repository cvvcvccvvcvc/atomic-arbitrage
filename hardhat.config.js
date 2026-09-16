import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatEthersChaiMatchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import hardhatMocha from "@nomicfoundation/hardhat-mocha";
import hardhatNetworkHelpers from "@nomicfoundation/hardhat-network-helpers";
import { configVariable, defineConfig } from "hardhat/config";

export default defineConfig({
  chainDescriptors: {
    8453: {
      name: "Base",
      chainType: "op",
      hardforkHistory: {
        isthmus: { timestamp: 1_746_806_401 },
      },
    },
  },
  plugins: [
    hardhatEthers,
    hardhatEthersChaiMatchers,
    hardhatMocha,
    hardhatNetworkHelpers,
  ],
  solidity: {
    profiles: {
      default: {
        version: "0.8.28",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },
  networks: {
    hardhatOp: {
      type: "edr-simulated",
      chainType: "op",
    },
    flareFork: {
      type: "edr-simulated",
      chainType: "l1",
      chainId: 14,
      throwOnTransactionFailures: false,
      forking: {
        url: configVariable("FLARE_EVM_ANCR_RPC"),
        blockNumber: 69_914_622,
      },
    },
    baseFork: {
      type: "edr-simulated",
      chainType: "op",
      chainId: 8453,
      throwOnTransactionFailures: false,
      forking: {
        url: configVariable("BASE_RPC_URL"),
        blockNumber: 51_130_466,
      },
    },
    baseForkNegative: {
      type: "edr-simulated",
      chainType: "op",
      chainId: 8453,
      throwOnTransactionFailures: false,
      forking: {
        url: configVariable("BASE_RPC_URL"),
        blockNumber: 51_147_726,
      },
    },
    baseForkP99: {
      type: "edr-simulated",
      chainType: "op",
      chainId: 8453,
      throwOnTransactionFailures: false,
      forking: {
        url: configVariable("BASE_RPC_URL"),
        blockNumber: 51_129_509,
      },
    },
  },
  test: {
    mocha: {
      timeout: 120_000,
    },
  },
});
