import fs from "node:fs";

import { expect } from "chai";

import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  prepareTransientPoolFlashExecutor,
  simulateTransientPoolFlashExecution,
} from "../src/adapters/evm/simulateTransientPoolFlashExecutor.js";
import {
  INK_REVIEW_MARKETS,
  inkPoolFlashExecutorConfiguration,
  supportsInkPoolFlashExecutor,
} from "../src/config/markets/inkReviewMarkets.js";

const RPC_URL = process.env.INK_RPC_URL ?? "https://rpc-qnd.inkonchain.com";
const BLOCK = BigInt(process.env.INK_EXECUTOR_TEST_BLOCK ?? "56160500");
const BLOCK_PARAMETER = `0x${BLOCK.toString(16)}`;
const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiPoolFlashExecutor.sol/AtomicIchiPoolFlashExecutor.json",
  ),
);

describe("Ink restricted pool-flash executor at one fixed block", function () {
  this.timeout(180_000);

  it("runs all five routes through their economic boundary", async function () {
    const rpcClient = new HttpJsonRpcClient({ url: RPC_URL, timeoutMs: 30_000 });
    const results = [];
    for (const spec of INK_REVIEW_MARKETS.filter(supportsInkPoolFlashExecutor)) {
      let exact;
      try {
        const prepared = await prepareTransientPoolFlashExecutor({
          rpcClient,
          executorArtifact: artifact,
          configuration: inkPoolFlashExecutorConfiguration(spec),
          blockParameter: BLOCK_PARAMETER,
        });
        exact = await simulateTransientPoolFlashExecution({
          rpcClient,
          prepared,
          amount: spec.sizing.minimumDeposit * 10n,
          primarySharePpm: 1_000_000,
          minimumProfit: 1n,
          deadline: 4_000_000_000n,
          blockParameter: BLOCK_PARAMETER,
        });
      } catch (error) {
        throw new Error(`${spec.id}: ${error.message}`, { cause: error });
      }
      expect(
        exact.executable || exact.revert?.name === "Unprofitable",
        `${spec.id} stopped before its economic boundary: ${JSON.stringify(exact.revert)}`,
      ).to.equal(true);
      results.push({ spec, exact });
    }
    expect(results).to.have.length(5);
  });
});
