import { expect } from "chai";
import { JsonRpcProvider } from "ethers";

import { loadConcentratedLiquiditySnapshot } from "../src/adapters/evm/loadConcentratedLiquiditySnapshot.js";
import { loadIchiVaultSnapshot } from "../src/adapters/evm/loadIchiVaultSnapshot.js";
import {
  readFlashFundingCapacities,
  resolveFlashFundingCandidates,
} from "../src/adapters/evm/readFlashFundingCapacities.js";
import { FLARE_REVIEW_MARKETS } from "../src/config/markets/flareReviewMarkets.js";

const FIXED_BLOCK = 69_914_622;
const FIXED_HASH =
  "0x1baca7f32015715063f1b4ddc77113d52a9baadaf47032109ebb13aa2884ff13";

function uniqueExitPools() {
  return [
    ...new Map(
      FLARE_REVIEW_MARKETS.flatMap(({ exitPools }) => exitPools).map((pool) => [
        pool.id,
        pool,
      ]),
    ).values(),
  ];
}

describe("Flare review batch at one fixed block", function () {
  this.timeout(240_000);

  const provider = new JsonRpcProvider(process.env.FLARE_EVM_ANCR_RPC, 14, {
    batchMaxCount: 1,
    staticNetwork: true,
  });

  it("loads all six ICHI directions and factory fee policy", async function () {
    const snapshots = [];
    for (const market of FLARE_REVIEW_MARKETS) {
      try {
        snapshots.push(
          await loadIchiVaultSnapshot({
            provider,
            ...market.vaultSpec,
            blockTag: FIXED_BLOCK,
          }),
        );
      } catch (error) {
        throw new Error(`${market.id}: ${error.message}`, { cause: error });
      }
    }

    expect(snapshots).to.have.length(6);
    snapshots.forEach((snapshot, index) => {
      const market = FLARE_REVIEW_MARKETS[index];
      expect(snapshot).to.include({
        blockNumber: FIXED_BLOCK,
        blockHash: FIXED_HASH,
        depositTokenIndex: market.vaultSpec.expectedDepositTokenIndex,
      });
      expect(snapshot.feeAccrual).to.include({
        type: "algebra-integral-address",
        ammFee: 0n,
        baseFee: 200_000_000_000_000_000n,
        hasAmmFeeRecipient: false,
      });
      expect(snapshot.totalSupply).to.be.greaterThan(0n);
    });
  });

  it("loads every exit and binds Enosys proxies to their implementation", async function () {
    const pools = uniqueExitPools();
    const snapshots = [];
    for (const pool of pools) {
      snapshots.push(
        await loadConcentratedLiquiditySnapshot({
          provider,
          ...pool,
          blockTag: FIXED_BLOCK,
        }),
      );
    }

    expect(snapshots).to.have.length(4);
    snapshots.forEach((snapshot, index) => {
      expect(snapshot.blockHash).to.equal(FIXED_HASH);
      expect(snapshot.token0.address.toLowerCase()).to.equal(
        pools[index].token0.address.toLowerCase(),
      );
      expect(snapshot.token1.address.toLowerCase()).to.equal(
        pools[index].token1.address.toLowerCase(),
      );
      expect(snapshot.feePips).to.equal(pools[index].expectedFeePips);
      if (pools[index].protocol === "enosys-v3") {
        expect(snapshot.poolImplementationAddress).to.equal(
          pools[index].expectedPoolImplementationAddress,
        );
      }
    });
  });

  it("resolves all pool-flash identities and live fixed-block capacities", async function () {
    const candidates = await resolveFlashFundingCandidates({
      provider,
      specs: FLARE_REVIEW_MARKETS,
      blockTag: FIXED_BLOCK,
    });
    const capacities = await readFlashFundingCapacities({
      provider,
      candidatesByMarket: candidates,
      blockTag: FIXED_BLOCK,
    });

    expect(candidates).to.have.length(6);
    for (const market of FLARE_REVIEW_MARKETS) {
      const [candidate] = candidates.get(market.id);
      expect(candidate.protocol).to.equal(
        market.funding.candidates[0].protocol,
      );
      expect(capacities.get(candidate.capacityKey)).to.be.greaterThan(0n);
    }
  });
});
