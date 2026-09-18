import fs from "node:fs";

import { expect } from "chai";

import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  prepareTransientMorphoV3Executor,
  simulateTransientMorphoV3Execution,
} from "../src/adapters/evm/simulateTransientMorphoV3Executor.js";
import { canonicalShadowMarket } from "../src/config/markets/index.js";
import {
  MORPHO_V3_EXECUTOR_BINDINGS,
  morphoV3ExecutorConfiguration,
} from "../src/config/morphoV3ExecutorBindings.js";

const RPC_URL = process.env.ETH_CHAINSTACK_RPC;
const REQUESTED_BLOCK = process.env.ETHEREUM_EXECUTOR_TEST_BLOCK;
const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiMorphoV3Executor.sol/AtomicIchiMorphoV3Executor.json",
  ),
);

function selectedFor(binding) {
  return Object.freeze({
    funding: Object.freeze({
      id: "morpho",
      protocol: "morpho",
      lenderAddress: binding.morphoAddress,
      feeBps: 0,
    }),
    route: Object.freeze({ id: binding.routeId, poolIds: binding.poolIds }),
  });
}

describe("Ethereum restricted Morpho/V3 executor at one fixed block", function () {
  this.timeout(300_000);

  it("runs every immutable Ethereum route through its economic boundary", async function () {
    if (!RPC_URL) throw new Error("ETH_CHAINSTACK_RPC is required");
    const rpcClient = new HttpJsonRpcClient({ url: RPC_URL, timeoutMs: 45_000 });
    const head = BigInt(await rpcClient.request("eth_blockNumber", []));
    const block =
      REQUESTED_BLOCK === undefined ? head - 32n : BigInt(REQUESTED_BLOCK);
    if (block < 0n) throw new Error("Ethereum fixed block must be non-negative");
    const blockParameter = `0x${block.toString(16)}`;
    const bindings = MORPHO_V3_EXECUTOR_BINDINGS.filter(
      ({ chainId }) => chainId === 1,
    );

    for (const binding of bindings) {
      const spec = canonicalShadowMarket(binding.marketId);
      const selected = selectedFor(binding);
      const prepared = await prepareTransientMorphoV3Executor({
        rpcClient,
        executorArtifact: artifact,
        configuration: morphoV3ExecutorConfiguration({ spec, selected }),
        blockParameter,
      });
      const exact = await simulateTransientMorphoV3Execution({
        rpcClient,
        prepared,
        amount: spec.sizing.minimumDeposit * 10n,
        minimumProfit: 1n,
        deadline: 4_000_000_000n,
        gasLimit: 30_000_000n,
        blockParameter,
      });
      expect(
        exact.executable ||
          exact.revert?.name === "Unprofitable" ||
          (exact.revert?.name === "Error" &&
            [
              "Too little received",
              "UniswapV2Router: INSUFFICIENT_OUTPUT_AMOUNT",
            ].includes(exact.revert?.args?.[0])),
        `${binding.marketId}/${binding.routeId} stopped before its economic boundary: ${JSON.stringify(exact.revert)}`,
      ).to.equal(true);
    }
    expect(bindings).to.have.length(10);
  });
});
