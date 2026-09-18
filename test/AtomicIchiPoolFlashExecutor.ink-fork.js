import { expect } from "chai";
import { network } from "hardhat";

import {
  INK_REVIEW_MARKETS,
  inkPoolFlashExecutorConfiguration,
} from "../src/config/markets/inkReviewMarkets.js";

const { ethers } = await network.create();

describe("AtomicIchiPoolFlashExecutor Ink routes", function () {
  this.timeout(180_000);

  for (const market of INK_REVIEW_MARKETS) {
    it(`${market.id} reaches its economic boundary`, async function () {
      const [owner, operator] = await ethers.getSigners();
      const executor = await ethers.deployContract(
        "AtomicIchiPoolFlashExecutor",
        [owner.address, operator.address, inkPoolFlashExecutorConfiguration(market)],
        owner,
      );
      await executor.waitForDeployment();
      const block = await ethers.provider.getBlock("latest");
      try {
        expect(
          await executor.connect(operator).executeFlash.staticCall(
            market.sizing.minimumDeposit * 10n,
            1_000_000,
            1,
            BigInt(block.timestamp + 600),
          ),
        ).to.be.greaterThan(0n);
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
});
