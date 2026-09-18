import { expect } from "chai";
import { id, zeroPadValue } from "ethers";

import { canonicalMarketLogFilters } from "../src/adapters/evm/canonicalMarketLogFilters.js";
import { CONCENTRATED_LIQUIDITY_EVENT_TOPICS } from "../src/adapters/evm/concentratedLiquidityLogDecoder.js";
import {
  CONSTANT_PRODUCT_EVENT_TOPICS,
  CONSTANT_PRODUCT_TRANSFER_FEE_TOPICS,
} from "../src/adapters/evm/constantProductLogDecoder.js";
import {
  BALANCER_V2_POOL_EVENT_TOPICS,
  BALANCER_V2_VAULT_EVENT_TOPICS,
} from "../src/adapters/evm/balancerV2LogDecoder.js";

const address = (value) => `0x${value.toString(16).padStart(40, "0")}`;

function market(idValue, overrides = {}) {
  return {
    id: `market-${idValue}`,
    vaultSpec: {
      vaultAddress: address(idValue),
      sourcePoolAddress: address(100 + idValue),
      sourcePluginAddress: address(200 + idValue),
      sourcePluginBeaconAddress: address(300 + idValue),
      token0Address: address(400),
      token1Address: address(401),
      ...overrides.vaultSpec,
    },
    exitPools: overrides.exitPools ?? [
      { id: "exit", poolAddress: address(500 + idValue) },
    ],
  };
}

describe("canonical market log filters", function () {
  it("keeps critical contracts broad and narrows exit-only pools", function () {
    const feeFactory = address(601);
    const spec = market(1, {
      vaultSpec: {
        feeAccrualModel: { vaultFactoryAddress: feeFactory },
      },
    });
    const filters = canonicalMarketLogFilters([spec]);

    expect(filters[0]).to.deep.equal({
      address: [
        spec.vaultSpec.vaultAddress,
        spec.vaultSpec.sourcePoolAddress,
        spec.vaultSpec.sourcePluginAddress,
        spec.vaultSpec.sourcePluginBeaconAddress,
        feeFactory,
      ],
    });
    expect(filters[1]).to.deep.equal({
      address: [spec.exitPools[0].poolAddress],
      topics: [[...CONCENTRATED_LIQUIDITY_EVENT_TOPICS]],
    });
    expect(filters.slice(2)).to.deep.equal([
      {
        address: [spec.vaultSpec.token0Address, spec.vaultSpec.token1Address],
        topics: [
          id("Transfer(address,address,uint256)"),
          zeroPadValue(spec.vaultSpec.vaultAddress, 32),
        ],
      },
      {
        address: [spec.vaultSpec.token0Address, spec.vaultSpec.token1Address],
        topics: [
          id("Transfer(address,address,uint256)"),
          null,
          zeroPadValue(spec.vaultSpec.vaultAddress, 32),
        ],
      },
    ]);
  });

  it("does not narrow an exit pool that is also state-critical", function () {
    const shared = address(777);
    const spec = market(2, {
      vaultSpec: { sourcePoolAddress: shared },
      exitPools: [{ id: "shared", poolAddress: shared }],
    });
    const filters = canonicalMarketLogFilters([spec]);

    expect(filters).to.have.length(3);
    expect(filters[0].address).to.include(shared);
    expect(
      filters.some((filter) => Array.isArray(filter.topics?.[0])),
    ).to.equal(false);
  });

  it("tracks auxiliary pricing pools without duplicating an exit", function () {
    const spec = market(9);
    spec.auxiliaryPools = [
      spec.exitPools[0],
      { id: "gas", poolAddress: address(609) },
    ];
    const filters = canonicalMarketLogFilters([spec]);

    expect(filters[1].address).to.deep.equal([
      spec.exitPools[0].poolAddress,
      address(609),
    ]);
  });

  it("shares two token-transfer filters across a market portfolio", function () {
    const specs = [market(10), market(11)];
    const filters = canonicalMarketLogFilters(specs);
    const transfers = filters.slice(-2);

    expect(filters).to.have.length(4);
    expect(transfers[0].address).to.deep.equal([
      specs[0].vaultSpec.token0Address,
      specs[0].vaultSpec.token1Address,
    ]);
    expect(transfers[0].topics[1]).to.deep.equal([
      zeroPadValue(specs[0].vaultSpec.vaultAddress, 32),
      zeroPadValue(specs[1].vaultSpec.vaultAddress, 32),
    ]);
    expect(transfers[1].topics[2]).to.deep.equal(transfers[0].topics[1]);
  });

  it("subscribes a constant-product exit only to Sync", function () {
    const spec = market(3, {
      exitPools: [
        {
          id: "hydrex",
          poolAddress: address(503),
          model: "volatile-constant-product",
        },
      ],
    });
    const filters = canonicalMarketLogFilters([spec]);

    expect(filters[1]).to.deep.equal({
      address: [spec.exitPools[0].poolAddress],
      topics: [[...CONSTANT_PRODUCT_EVENT_TOPICS]],
    });
  });

  it("subscribes a taxed input token only to its fee-configuration events", function () {
    const feeToken = address(603);
    const spec = market(4, {
      exitPools: [
        {
          id: "uniswap-v2",
          poolAddress: address(504),
          model: "volatile-constant-product",
          inputTransferFee: {
            mode: "project-sell-tax-bps",
            tokenAddress: feeToken,
          },
        },
      ],
    });
    const filters = canonicalMarketLogFilters([spec]);

    expect(filters[2]).to.deep.equal({
      address: [feeToken],
      topics: [[...CONSTANT_PRODUCT_TRANSFER_FEE_TOPICS]],
    });
  });

  it("narrows a Balancer Vault subscription to reviewed pool ids", function () {
    const vault = address(700);
    const poolId = `0x${"12".repeat(32)}`;
    const spec = market(5, {
      exitPools: [
        {
          id: "beets",
          model: "balancer-weighted",
          poolAddress: address(505),
          vaultAddress: vault,
          poolId,
        },
      ],
    });
    const filters = canonicalMarketLogFilters([spec]);

    expect(filters[1]).to.deep.equal({
      address: [vault],
      topics: [[...BALANCER_V2_VAULT_EVENT_TOPICS], [poolId]],
    });
    expect(filters[2]).to.deep.equal({
      address: [spec.exitPools[0].poolAddress],
      topics: [[...BALANCER_V2_POOL_EVENT_TOPICS]],
    });
  });
});
