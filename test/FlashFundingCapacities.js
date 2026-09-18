import { expect } from "chai";
import { Interface, keccak256 } from "ethers";

import {
  readFlashFundingCapacities,
  resolveFlashFundingCandidates,
} from "../src/adapters/evm/readFlashFundingCapacities.js";

describe("flash funding capacities", function () {
  it("deduplicates shared lender capacity reads across markets", async function () {
    const request = Object.freeze({
      target: "0x0000000000000000000000000000000000000001",
      interface: new Interface([
        "function maxFlashLoan(address) view returns(uint256)",
      ]),
      functionName: "maxFlashLoan",
      args: Object.freeze(["0x0000000000000000000000000000000000000002"]),
    });
    const candidate = Object.freeze({
      capacityKey: "shared",
      capacityRequest: request,
    });
    let observed;
    const result = await readFlashFundingCapacities({
      provider: {},
      candidatesByMarket: new Map([
        ["a", [candidate]],
        ["b", [candidate]],
      ]),
      blockTag: 101,
      from: "0x0000000000000000000000000000000000000003",
      multicallAddress: null,
      async read(input) {
        observed = input;
        return [[123n]];
      },
    });

    expect(observed.blockTag).to.equal(101);
    expect(observed.multicallAddress).to.equal(null);
    expect(observed.requests).to.deep.equal([request]);
    expect(result.get("shared")).to.equal(123n);
  });

  it("validates a reviewed V3 flash pool and reads its token balance", async function () {
    const asset = "0x0000000000000000000000000000000000000011";
    const other = "0x0000000000000000000000000000000000000022";
    const pool = "0x0000000000000000000000000000000000000033";
    const code = "0x60006000";
    const calls = [];
    const iface = new Interface([
      "function token0() view returns(address)",
      "function token1() view returns(address)",
      "function fee() view returns(uint24)",
    ]);
    const provider = {
      async call(transaction) {
        calls.push(transaction);
        const selector = transaction.data.slice(0, 10);
        if (selector === iface.getFunction("token0").selector) {
          return iface.encodeFunctionResult("token0", [asset]);
        }
        if (selector === iface.getFunction("token1").selector) {
          return iface.encodeFunctionResult("token1", [other]);
        }
        return iface.encodeFunctionResult("fee", [500]);
      },
      async getCode(address, blockTag) {
        expect(address).to.equal(pool);
        expect(blockTag).to.equal(123);
        return code;
      },
    };
    const candidates = await resolveFlashFundingCandidates({
      provider,
      blockTag: 123,
      specs: [
        {
          id: "market",
          vaultSpec: {
            expectedDepositTokenIndex: 0,
            token0Address: asset,
            token1Address: other,
          },
          funding: {
            protocol: "selector",
            candidates: [
              {
                id: "pool-flash",
                protocol: "uniswap-v3-pool",
                lenderAddress: pool,
                assetAddress: asset,
                expectedFeePips: 500,
                expectedPoolCodeHash: keccak256(code),
              },
            ],
          },
        },
      ],
    });

    expect(calls).to.have.length(3);
    expect(candidates.get("market")[0]).to.include({
      id: "pool-flash",
      protocol: "uniswap-v3-pool",
      lenderAddress: pool,
      assetAddress: asset,
      feeBps: 5,
    });
    expect(candidates.get("market")[0].capacityRequest).to.include({
      target: asset,
      functionName: "balanceOf",
    });
    expect(candidates.get("market")[0].capacityRequest.args).to.deep.equal([
      pool,
    ]);
  });

  it("validates an Algebra Integral flash pool without confusing swap and flash fees", async function () {
    const asset = "0x0000000000000000000000000000000000000011";
    const other = "0x0000000000000000000000000000000000000022";
    const pool = "0x0000000000000000000000000000000000000033";
    const plugin = "0x0000000000000000000000000000000000000044";
    const code = "0x60016001";
    const iface = new Interface([
      "function token0() view returns(address)",
      "function token1() view returns(address)",
      "function plugin() view returns(address)",
    ]);
    const provider = {
      async call(transaction) {
        const selector = transaction.data.slice(0, 10);
        if (selector === iface.getFunction("token0").selector) {
          return iface.encodeFunctionResult("token0", [asset]);
        }
        if (selector === iface.getFunction("token1").selector) {
          return iface.encodeFunctionResult("token1", [other]);
        }
        return iface.encodeFunctionResult("plugin", [plugin]);
      },
      async getCode() {
        return code;
      },
    };
    const candidates = await resolveFlashFundingCandidates({
      provider,
      blockTag: 123,
      specs: [
        {
          id: "market",
          vaultSpec: {
            expectedDepositTokenIndex: 0,
            token0Address: asset,
            token1Address: other,
          },
          funding: {
            protocol: "selector",
            candidates: [
              {
                id: "algebra-flash",
                protocol: "algebra-integral-pool",
                lenderAddress: pool,
                assetAddress: asset,
                expectedFeePips: 100,
                expectedPluginAddress: plugin,
                expectedPoolCodeHash: keccak256(code),
              },
            ],
          },
        },
      ],
    });

    expect(candidates.get("market")[0]).to.include({
      id: "algebra-flash",
      protocol: "algebra-integral-pool",
      lenderAddress: pool,
      assetAddress: asset,
      feeBps: 1,
    });
  });
});
