import fs from "node:fs";

import { expect } from "chai";

import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  prepareTransientPoolFlashExecutor,
  simulateTransientPoolFlashExecution,
} from "../src/adapters/evm/simulateTransientPoolFlashExecutor.js";
import {
  BSC_REVIEW_MARKETS,
  bscPoolFlashExecutorConfiguration,
  supportsBscPoolFlashExecutor,
} from "../src/config/markets/bscReviewMarkets.js";

const RPC_URL = process.env.BSC_CHAINSTACK_RPC;
const BLOCK = BigInt(process.env.BSC_EXECUTOR_TEST_BLOCK ?? "122319600");
const BLOCK_PARAMETER = `0x${BLOCK.toString(16)}`;
const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiPoolFlashExecutor.sol/AtomicIchiPoolFlashExecutor.json",
  ),
);

describe("BSC restricted pool-flash executor at one fixed block", function () {
  this.timeout(180_000);

  it("runs every immutable Pancake route through its economic boundary", async function () {
    if (!RPC_URL) throw new Error("BSC_CHAINSTACK_RPC is required");
    const rpcClient = new HttpJsonRpcClient({ url: RPC_URL, timeoutMs: 30_000 });
    const results = [];
    for (const spec of BSC_REVIEW_MARKETS.filter(supportsBscPoolFlashExecutor)) {
      const prepared = await prepareTransientPoolFlashExecutor({
        rpcClient,
        executorArtifact: artifact,
        configuration: bscPoolFlashExecutorConfiguration(spec),
        blockParameter: BLOCK_PARAMETER,
      });
      const exact = await simulateTransientPoolFlashExecution({
        rpcClient,
        prepared,
        amount: spec.sizing.minimumDeposit * 10n,
        primarySharePpm: 1_000_000,
        minimumProfit: 1n,
        deadline: 4_000_000_000n,
        blockParameter: BLOCK_PARAMETER,
      });
      expect(
        exact.executable || exact.revert?.name === "Unprofitable",
        `${spec.id} stopped before its economic boundary: ${JSON.stringify(exact.revert)}`,
      ).to.equal(true);
      results.push({ spec, exact });
    }
    expect(results).to.have.length(7);
  });
});
