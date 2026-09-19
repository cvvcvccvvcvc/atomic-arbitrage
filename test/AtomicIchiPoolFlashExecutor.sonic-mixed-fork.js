import { expect } from "chai";
import { network } from "hardhat";

import {
  SONIC_REVIEW_MARKETS,
  sonicPoolFlashExecutorConfiguration,
} from "../src/config/markets/sonicReviewMarkets.js";

const { ethers } = await network.create();
const MIXED_MARKETS = SONIC_REVIEW_MARKETS.filter(
  ({ routes }) => routes[0].poolIds.length === 2,
);

describe("AtomicIchiPoolFlashExecutor mixed Sonic routes", function () {
  this.timeout(180_000);

  for (const market of MIXED_MARKETS) {
    it(`${market.id} reaches its economic boundary`, async function () {
      const [owner, operator] = await ethers.getSigners();
      const executor = await ethers.deployContract(
        "AtomicIchiPoolFlashExecutor",
        [
          owner.address,
          operator.address,
          sonicPoolFlashExecutorConfiguration(market),
        ],
        owner,
      );
      await executor.waitForDeployment();
      const block = await ethers.provider.getBlock("latest");
      const call = executor
        .connect(operator)
        .executeFlash.staticCall(
          market.sizing.minimumDeposit * 10n,
          1_000_000,
          1,
          BigInt(block.timestamp + 600),
        );
      try {
        expect(await call).to.be.greaterThan(0n);
      } catch (error) {
        let parsed;
        try {
          parsed = executor.interface.parseError(error.data);
        } catch {
          throw error;
        }
        expect(parsed?.name, error.message).to.equal("Unprofitable");
      }
    });
  }

  it("rejects a Shadow route whose reviewed pool deployer is missing", async function () {
    const [owner, operator] = await ethers.getSigners();
    const market = SONIC_REVIEW_MARKETS.find(
      ({ id }) => id === "sonic-swapx-weth-ws",
    );
    const configuration = {
      ...sonicPoolFlashExecutorConfiguration(market),
      primaryFirstPoolDeployer: ethers.ZeroAddress,
    };
    const factory = await ethers.getContractFactory(
      "AtomicIchiPoolFlashExecutor",
    );

    await expect(
      factory.deploy(owner.address, operator.address, configuration),
    ).to.be.revertedWithCustomError(factory, "InvalidPool");
  });
});
