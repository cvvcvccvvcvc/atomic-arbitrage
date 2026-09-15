import { expect } from "chai";

import {
  morphoPrincipal,
  readMorphoPrincipalCapacities,
} from "../src/adapters/evm/readMorphoPrincipalCapacities.js";

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WETH = "0x4200000000000000000000000000000000000006";

function market(id, depositTokenIndex, token0 = WETH, token1 = USDC) {
  return {
    id,
    chainId: 8453,
    funding: { protocol: "morpho" },
    vaultSpec: {
      token0Address: token0,
      token1Address: token1,
      expectedDepositTokenIndex: depositTokenIndex,
    },
  };
}

describe("Morpho principal capacities", function () {
  it("deduplicates deposit tokens into one coherent multicall", async function () {
    const specs = [market("a", 1), market("b", 1), market("c", 0)];
    let input;
    const result = await readMorphoPrincipalCapacities({
      provider: {},
      specs,
      blockTag: 123,
      from: "0x1000000000000000000000000000000000000001",
      async read(value) {
        input = value;
        return [[200n], [300n]];
      },
    });

    expect(input.blockTag).to.equal(123);
    expect(input.requests.map(({ target }) => target)).to.deep.equal([USDC, WETH]);
    expect(input.requests.every(({ functionName }) => functionName === "balanceOf")).to.equal(true);
    expect(result.get(morphoPrincipal(specs[0]).key)).to.equal(200n);
    expect(result.get(morphoPrincipal(specs[2]).key)).to.equal(300n);
  });

  it("ignores funding protocols whose capacity has a different model", async function () {
    let called = false;
    const result = await readMorphoPrincipalCapacities({
      provider: {},
      specs: [{ funding: { protocol: "aave-v3" } }],
      async read() {
        called = true;
      },
    });
    expect(result.size).to.equal(0);
    expect(called).to.equal(false);
  });

  it("fails closed on an unreviewed Morpho chain", function () {
    expect(() => morphoPrincipal({ ...market("x", 1), chainId: 1 })).to.throw(
      "no reviewed Morpho deployment for chain 1",
    );
  });
});
