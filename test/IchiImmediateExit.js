import { expect } from "chai";

import {
  quoteAtTick,
  isIchiDepositTemporarilyBlocked,
  quoteIchiToken0ImmediateExit,
  quoteIchiToken1ImmediateExit,
} from "../src/domain/ichiImmediateExit.js";

const TOKEN0 = "0x0000000000000000000000000000000000000001";
const TOKEN1 = "0x0000000000000000000000000000000000000002";

function snapshot(overrides = {}) {
  return {
    token0: TOKEN0,
    token1: TOKEN1,
    deposit1Max: 10_000n,
    totalSupply: 10_000n,
    total0: 0n,
    total1: 10_000n,
    free0: 0n,
    free1: 10_000n,
    sqrtPriceX96: 1n << 96n,
    spotTick: 0,
    twapTick: 0,
    auxTwapTick: 0,
    basePosition: { tickLower: -100, tickUpper: 100, liquidity: 0n },
    limitPosition: { tickLower: -200, tickUpper: -100, liquidity: 0n },
    ...overrides,
  };
}

describe("ICHI immediate token1 exit model", function () {
  it("fails closed while LP fee evidence is stale", function () {
    expect(() =>
      quoteIchiToken1ImmediateExit(
        snapshot({ feeAccrualDirty: true }),
        1_000n,
      ),
    ).to.throw("LP fee accrual must be refreshed");
  });

  it("matches the Vault share and unused-balance rounding order", function () {
    const quote = quoteIchiToken1ImmediateExit(snapshot(), 1_000n);

    expect(quote.priceForPool).to.equal(10n ** 18n);
    expect(quote.shares).to.equal(1_000n);
    expect(quote.amount0).to.equal(0n);
    expect(quote.amount1).to.equal(1_000n);
  });

  it("uses the maximum of spot and both TWAP prices for Vault value", function () {
    const quote = quoteIchiToken1ImmediateExit(
      snapshot({
        total0: 10_000n,
        total1: 0n,
        free1: 0n,
        spotTick: 0,
        twapTick: 100,
        auxTwapTick: -100,
      }),
      1_000n,
    );

    expect(quote.priceForPool).to.equal(
      quoteAtTick(100, 10n ** 18n, TOKEN0, TOKEN1),
    );
    expect(quote.shares).to.be.lessThan(1_000n);
  });

  it("rejects the Vault's strict deposit limit and unsupported empty state", function () {
    expect(() => quoteIchiToken1ImmediateExit(snapshot(), 10_000n)).to.throw(
      "strictly below",
    );
    expect(() =>
      quoteIchiToken1ImmediateExit(snapshot({ totalSupply: 0n }), 1_000n),
    ).to.throw("empty ICHI Vault");
  });

  it("reproduces the same-block ICHI hysteresis deposit guard", function () {
    const blocked = snapshot({
      blockTimestamp: 1_200,
      sourcePriceTimestamp: 1_200,
      hysteresis: 10n ** 15n,
      auxTwapPeriod: 60,
      spotTick: 100,
      twapTick: 0,
      auxTwapTick: 0,
    });
    expect(isIchiDepositTemporarilyBlocked(blocked)).to.equal(true);
    expect(() => quoteIchiToken1ImmediateExit(blocked, 1_000n)).to.throw(
      "temporarily blocks deposits",
    );
    expect(
      isIchiDepositTemporarilyBlocked({
        ...blocked,
        sourcePriceTimestamp: 1_199,
      }),
    ).to.equal(false);
  });
});

describe("ICHI immediate token0 exit model", function () {
  it("values the deposit at the lowest oracle price and returns both tokens", function () {
    const state = snapshot({
      deposit0Max: 10_000n,
      total0: 10_000n,
      total1: 0n,
      free0: 10_000n,
      free1: 0n,
      spotTick: 0,
      twapTick: 100,
      auxTwapTick: -100,
    });
    const quote = quoteIchiToken0ImmediateExit(state, 1_000n);

    expect(quote.depositTokenIndex).to.equal(0);
    expect(quote.priceForDeposit).to.equal(
      quoteAtTick(-100, 10n ** 18n, TOKEN0, TOKEN1),
    );
    expect(quote.priceForPool).to.equal(
      quoteAtTick(100, 10n ** 18n, TOKEN0, TOKEN1),
    );
    expect(quote.deposit0).to.equal(1_000n);
    expect(quote.deposit1).to.equal(0n);
    expect(quote.amount0).to.be.greaterThan(0n);
  });

  it("uses the strict token0 limit", function () {
    expect(() =>
      quoteIchiToken0ImmediateExit(
        snapshot({ deposit0Max: 1_000n }),
        1_000n,
      ),
    ).to.throw("strictly below deposit0Max");
  });
});
