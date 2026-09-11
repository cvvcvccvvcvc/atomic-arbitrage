import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

describe("AtomicIchiPancakeExecutor chain binding", function () {
  for (const contractName of [
    "AtomicIchiPancakeExecutor",
    "AtomicIchiPancakeMorphoExecutor",
  ]) {
    it(`rejects ${contractName} deployment outside Base`, async function () {
      const [owner, operator] = await ethers.getSigners();
      const factory = await ethers.getContractFactory(contractName, owner);

      await expect(factory.deploy(owner.address, operator.address))
        .to.be.revertedWithCustomError(factory, "WrongChain")
        .withArgs(8453n, 31337n);
    });
  }
});
