import fs from "node:fs";

import { expect } from "chai";

import { HttpJsonRpcClient } from "../src/adapters/base/httpJsonRpcClient.js";
import {
  prepareTransientPoolFlashExecutor,
  simulateTransientPoolFlashExecution,
} from "../src/adapters/evm/simulateTransientPoolFlashExecutor.js";
import {
  CITREA_REVIEW_MARKETS,
  citreaPoolFlashExecutorConfiguration,
  supportsCitreaPoolFlashExecutor,
} from "../src/config/markets/citreaReviewMarkets.js";

const RPC_URL =
  process.env.CITREA_RPC_URL ?? "https://rpc.mainnet.citrea.xyz";
const BLOCK = BigInt(process.env.CITREA_EXECUTOR_TEST_BLOCK ?? "12755337");
const BLOCK_PARAMETER = `0x${BLOCK.toString(16)}`;
const artifact = JSON.parse(
  fs.readFileSync(
    "artifacts/contracts/AtomicIchiPoolFlashExecutor.sol/AtomicIchiPoolFlashExecutor.json",
  ),
);

function reachedEconomicBoundary(spec, exact) {
  if (exact.executable || exact.revert?.name === "Unprofitable") return true;
  return (
    spec.strategy?.kind === "entry-swap" &&
    exact.revert?.name === "Error" &&
    exact.revert?.args?.[0] === "Too little received"
  );
}

describe("Citrea restricted pool-flash executor at one fixed block", function () {
  this.timeout(180_000);

  it("runs all seven Satsuma paths through the real economic boundary", async function () {
    const rpcClient = new HttpJsonRpcClient({ url: RPC_URL, timeoutMs: 30_000 });
    const results = [];
    for (const spec of CITREA_REVIEW_MARKETS.filter(
      supportsCitreaPoolFlashExecutor,
    )) {
      const prepared = await prepareTransientPoolFlashExecutor({
        rpcClient,
        executorArtifact: artifact,
        configuration: citreaPoolFlashExecutorConfiguration(spec),
        blockParameter: BLOCK_PARAMETER,
      });
      const common = {
        rpcClient,
        prepared,
        amount:
          (spec.strategy?.kind === "entry-swap"
            ? spec.sizing.minimumPrincipal
            : spec.sizing.minimumDeposit) * 10n,
        primarySharePpm: 1_000_000,
        minimumProfit: 1n,
        deadline: 4_000_000_000n,
        blockParameter: BLOCK_PARAMETER,
      };
      const exact = await simulateTransientPoolFlashExecution(common);
      expect(
        reachedEconomicBoundary(spec, exact),
        `${spec.id} stopped before its final profit gate: ${JSON.stringify(exact.revert)}`,
      ).to.equal(true);
      results.push({ spec, exact });
    }

    const positive = results.find(
      ({ spec, exact }) => spec.id === "citrea-ctusd-suma" && exact.executable,
    );
    expect(positive).not.to.equal(undefined);
    expect(positive.exact).to.include({ executable: true, profit: 28_370n });
  });
});
