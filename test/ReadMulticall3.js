import { expect } from "chai";
import { Interface } from "ethers";

import { readMulticall3 } from "../src/adapters/evm/readMulticall3.js";

const interface_ = new Interface([
  "function balanceOf(address account) view returns(uint256)",
]);

describe("contract call batch reader", function () {
  it("uses pinned direct RPC calls when a chain has no Multicall3", async function () {
    const calls = [];
    const provider = {
      async send(method, params) {
        calls.push({ method, params });
        return interface_.encodeFunctionResult("balanceOf", [42n]);
      },
    };
    const from = "0x0000000000000000000000000000000000000001";
    const target = "0x0000000000000000000000000000000000000002";

    const result = await readMulticall3({
      provider,
      multicallAddress: null,
      blockTag: 4_114,
      from,
      requests: [
        {
          target,
          interface: interface_,
          functionName: "balanceOf",
          args: [from],
        },
      ],
    });

    expect(result[0][0]).to.equal(42n);
    expect(calls).to.deep.equal([
      {
        method: "eth_call",
        params: [
          {
            to: target,
            from,
            data: interface_.encodeFunctionData("balanceOf", [from]),
          },
          "0x1012",
        ],
      },
    ]);
  });

  it("identifies the failed request without returning a partial batch", async function () {
    let count = 0;
    const provider = {
      async send() {
        count += 1;
        if (count === 2) throw new Error("archive unavailable");
        return interface_.encodeFunctionResult("balanceOf", [1n]);
      },
    };
    let caught;
    try {
      await readMulticall3({
        provider,
        multicallAddress: null,
        blockTag: 10,
        requests: [0, 1].map((suffix) => ({
          target: `0x${String(suffix + 1).padStart(40, "0")}`,
          interface: interface_,
          functionName: "balanceOf",
          args: ["0x0000000000000000000000000000000000000001"],
        })),
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).to.be.instanceOf(Error);
    expect(caught.message).to.equal(
      "direct RPC request 1 failed: archive unavailable",
    );
  });
});
