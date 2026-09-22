import { expect } from "chai";

import {
  exactInputRoutes,
  quoteExactInputRoute,
} from "../src/domain/exactInputRoute.js";

const A = "0x0000000000000000000000000000000000000001";
const B = "0x0000000000000000000000000000000000000002";
const C = "0x0000000000000000000000000000000000000003";

const pools = [
  { id: "a-b", token0: { address: B }, token1: { address: A } },
  { id: "b-c", token0: { address: B }, token1: { address: C } },
];

describe("exact-input routes", function () {
  it("quotes every hop from one validated token path", async function () {
    const [route] = exactInputRoutes({
      routes: [{ id: "a-b-c", poolIds: ["a-b", "b-c"], tokenPath: [A, B, C] }],
      pools,
      tokenInAddress: A,
      tokenOutAddress: C,
    });
    const calls = [];
    const result = await quoteExactInputRoute({
      route,
      tokenInAddress: A,
      amountIn: 100n,
      async quotePoolExactInput(poolId, tokenIn, amountIn) {
        calls.push({ poolId, tokenIn, amountIn });
        return { amountOut: amountIn - 10n };
      },
    });

    expect(result.amountOut).to.equal(80n);
    expect(calls).to.deep.equal([
      { poolId: "a-b", tokenIn: A.toLowerCase(), amountIn: 100n },
      { poolId: "b-c", tokenIn: B.toLowerCase(), amountIn: 90n },
    ]);
    expect(result.hops.map(({ amountOut }) => amountOut)).to.deep.equal([90n, 80n]);
  });

  it("builds backward-compatible direct routes", function () {
    const [route] = exactInputRoutes({
      pools: [pools[0]],
      tokenInAddress: A,
      tokenOutAddress: B,
    });
    const quote = { amountOut: 9n };

    expect(route).to.deep.equal({
      id: "a-b",
      poolIds: ["a-b"],
      tokenPath: [A.toLowerCase(), B.toLowerCase()],
    });
    expect(
      quoteExactInputRoute({
        route,
        tokenInAddress: A,
        amountIn: 10n,
        quotePoolExactInput: () => quote,
      }),
    ).to.equal(quote);
  });

  it("stops a multi-hop route when one pool cannot execute its dust input", async function () {
    const [route] = exactInputRoutes({
      routes: [{ id: "a-b-c", poolIds: ["a-b", "b-c"], tokenPath: [A, B, C] }],
      pools,
      tokenInAddress: A,
      tokenOutAddress: C,
    });
    const calls = [];
    const result = await quoteExactInputRoute({
      route,
      tokenInAddress: A,
      amountIn: 1n,
      quotePoolExactInput(poolId) {
        calls.push(poolId);
        return { amountOut: 0n, executable: false };
      },
    });

    expect(result).to.include({ amountOut: 0n, executable: false });
    expect(calls).to.deep.equal(["a-b"]);
  });

  it("rejects disconnected and state-reusing paths", function () {
    expect(() =>
      exactInputRoutes({
        routes: [{ id: "bad", poolIds: ["a-b"], tokenPath: [A, C] }],
        pools,
        tokenInAddress: A,
        tokenOutAddress: C,
      }),
    ).to.throw("route bad hop a-b has incompatible tokens");
    expect(() =>
      exactInputRoutes({
        routes: [{ id: "repeat", poolIds: ["a-b", "a-b"], tokenPath: [A, B, C] }],
        pools,
        tokenInAddress: A,
        tokenOutAddress: C,
      }),
    ).to.throw("route repeat reuses pool a-b");
  });
});
