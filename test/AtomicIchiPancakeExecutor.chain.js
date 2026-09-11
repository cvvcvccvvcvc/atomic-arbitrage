import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

describe("AtomicIchiPancakeExecutor chain binding", function () {
  it("rejects deployment outside Base before reading protocol addresses", async function () {
    const [owner, operator] = await ethers.getSigners();
    const factory = await ethers.getContractFactory(
      "AtomicIchiPancakeExecutor",
      owner,
    );

    await expect(factory.deploy(owner.address, operator.address))
      .to.be.revertedWithCustomError(factory, "WrongChain")
      .withArgs(8453n, 31337n);
  });
});
