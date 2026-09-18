import { expect } from "chai";

import {
  morphoPrincipal,
  readMorphoPrincipalCapacities,
} from "../src/adapters/evm/readMorphoPrincipalCapacities.js";

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WETH = "0x4200000000000000000000000000000000000006";
const HYPEREVM_MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const ETHEREUM_MORPHO = "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb";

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

  it("uses the reviewed Ethereum Morpho deployment", function () {
    const principal = morphoPrincipal({ ...market("ethereum", 1), chainId: 1 });

    expect(principal.holder).to.equal(ETHEREUM_MORPHO);
    expect(principal.token).to.equal(USDC);
  });

  it("fails closed on an unreviewed Morpho chain", function () {
    expect(() => morphoPrincipal({ ...market("x", 1), chainId: 10 })).to.throw(
      "no reviewed Morpho deployment for chain 10",
    );
  });

  it("uses the reviewed HyperEVM Morpho deployment", function () {
    const principal = morphoPrincipal({ ...market("hyper", 1), chainId: 999 });

    expect(principal.holder).to.equal(HYPEREVM_MORPHO);
    expect(principal.token).to.equal(USDC);
  });

  it("can fund the paired token for an entry-swap strategy", function () {
    const principal = morphoPrincipal({
      ...market("entry", 1),
      funding: { protocol: "morpho", tokenIndex: 0 },
    });

    expect(principal.token).to.equal(WETH);
  });
});
