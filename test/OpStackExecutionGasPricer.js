import { expect } from "chai";
import { Interface } from "ethers";

import {
  priceOpStackExecutionGas,
  readOpStackAdditionalFeeUpperBounds,
  supportsOpStackExecutionGasPricing,
} from "../src/adapters/evm/priceOpStackExecutionGas.js";

const oracle = new Interface([
  "function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)",
  "function getOperatorFee(uint256 gasUsed) view returns (uint256)",
]);
const multicall = new Interface([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
]);

function rpcClient() {
  return {
    async request(method, params) {
      expect(method).to.equal("eth_call");
      expect(params[1]).to.equal("0x64");
      const [calls] = multicall.decodeFunctionData("aggregate3", params[0].data);
      expect(calls).to.have.length(2);
      expect(
        oracle.decodeFunctionData("getL1FeeUpperBound", calls[0].callData)[0],
      ).to.equal(512n);
      expect(
        oracle.decodeFunctionData("getOperatorFee", calls[1].callData)[0],
      ).to.equal(120n);
      return multicall.encodeFunctionResult("aggregate3", [
        [
          {
            success: true,
            returnData: oracle.encodeFunctionResult("getL1FeeUpperBound", [30n]),
          },
          {
            success: true,
            returnData: oracle.encodeFunctionResult("getOperatorFee", [20n]),
          },
        ],
      ]);
    },
  };
}

describe("OP Stack execution gas pricing", function () {
  it("admits a direct Vault pair or an explicit reviewed gas route", function () {
    const selected = { route: { poolIds: ["pancake-1bp"] } };
    const wethUsdc = {
      vaultSpec: {
        expectedDepositTokenIndex: 1,
        token0Address: "0x4200000000000000000000000000000000000006",
        token1Address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      },
    };
    expect(
      supportsOpStackExecutionGasPricing({ spec: wethUsdc, selected }),
    ).to.equal(true);
    expect(
      supportsOpStackExecutionGasPricing({
        spec: {
          vaultSpec: {
            expectedDepositTokenIndex: 1,
            token0Address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
            token1Address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          },
        },
        selected,
      }),
    ).to.equal(false);
    expect(
      supportsOpStackExecutionGasPricing({
        spec: {
          vaultSpec: {
            expectedDepositTokenIndex: 1,
            token0Address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
            token1Address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          },
          gasPriceRoute: {
            poolIds: ["gas"],
            tokenPath: [
              "0x4200000000000000000000000000000000000006",
              "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            ],
          },
        },
        selected,
      }),
    ).to.equal(true);
    expect(
      supportsOpStackExecutionGasPricing({
        spec: wethUsdc,
        selected: { route: { poolIds: ["first", "second"] } },
      }),
    ).to.equal(false);
  });

  it("reads L1 and operator upper bounds in one pinned multicall", async function () {
    expect(
      await readOpStackAdditionalFeeUpperBounds({
        rpcClient: rpcClient(),
        blockParameter: "0x64",
        gasLimit: 120n,
      }),
    ).to.deep.equal({
      unsignedTransactionSizeUpperBound: 512n,
      operatorFeeGasUpperBound: 120n,
      l1DataFeeUpperBoundWei: 30n,
      operatorFeeWei: 20n,
    });
  });

  it("quotes total native fees into USDC and applies the price reserve", async function () {
    const amount = await priceOpStackExecutionGas({
      nativeCostWei: 100n,
      gasLimit: 120n,
      rpcClient: rpcClient(),
      blockParameter: "0x64",
      spec: {
        id: "base-usdc-weth",
        vaultSpec: {
          expectedDepositTokenIndex: 1,
          token0Address: "0x4200000000000000000000000000000000000006",
          token1Address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        },
      },
      selected: {
        route: { id: "pancake-1bp", poolIds: ["pancake-1bp"] },
      },
      marketView: {
        async quoteExactInput(routeId, tokenIn, amountIn) {
          expect(routeId).to.equal("pancake-1bp");
          expect(tokenIn).to.equal(
            "0x4200000000000000000000000000000000000006",
          );
          expect(amountIn).to.equal(150n);
          return { amountOut: 300n };
        },
      },
    });
    expect(amount).to.deep.equal({
      depositTokenCost: 303n,
      additionalNativeCostWei: 50n,
      unsignedTransactionSizeUpperBound: 512n,
    });
  });

  it("prices OP Stack fees through a separate reviewed local route", async function () {
    const amount = await priceOpStackExecutionGas({
      nativeCostWei: 100n,
      gasLimit: 120n,
      rpcClient: rpcClient(),
      blockParameter: "0x64",
      spec: {
        id: "base-usdc-dai",
        vaultSpec: {
          expectedDepositTokenIndex: 1,
          token0Address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
          token1Address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        },
        gasPriceRoute: {
          id: "gas",
          poolIds: ["gas"],
          tokenPath: [
            "0x4200000000000000000000000000000000000006",
            "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          ],
        },
      },
      selected: { route: { id: "pancake-1bp", poolIds: ["pancake-1bp"] } },
      marketView: {
        pools: [
          {
            id: "gas",
            token0: { address: "0x4200000000000000000000000000000000000006" },
            token1: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
          },
        ],
        async quotePoolExactInput(poolId, tokenIn, amountIn) {
          expect(poolId).to.equal("gas");
          expect(tokenIn).to.equal(
            "0x4200000000000000000000000000000000000006",
          );
          expect(amountIn).to.equal(150n);
          return { amountOut: 300n };
        },
      },
    });
    expect(amount).to.deep.equal({
      depositTokenCost: 303n,
      additionalNativeCostWei: 50n,
      unsignedTransactionSizeUpperBound: 512n,
    });
  });
});
