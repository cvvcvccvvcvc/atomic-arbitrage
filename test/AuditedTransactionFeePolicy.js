import { expect } from "chai";

import {
  auditedEip1559TransactionFees,
  auditedLegacyTransactionFees,
  auditedTransactionFeePolicyForChain,
} from "../src/app/services/auditedTransactionFeePolicy.js";

describe("audited transaction fee policy", function () {
  it("uses the exact-audit budget for a legacy transaction", function () {
    expect(
      auditedLegacyTransactionFees({ audit: { gasPriceWei: 17n } }),
    ).to.deep.equal({ gasPriceWei: 17n });
  });

  it("derives an EIP-1559 tip without raising the audited maximum fee", function () {
    expect(
      auditedEip1559TransactionFees({
        audit: { gasPriceWei: 17n },
        block: { baseFeePerGas: 12n },
      }),
    ).to.deep.equal({
      maxFeePerGasWei: 17n,
      maxPriorityFeePerGasWei: 5n,
    });
  });

  it("fails closed when the current base fee no longer fits the audit", function () {
    expect(() =>
      auditedEip1559TransactionFees({
        audit: { gasPriceWei: 11n },
        block: { baseFeePerGas: 12n },
      }),
    ).to.throw("base fee exceeds");
  });

  it("selects reviewed launch-network envelopes and rejects unknown chains", function () {
    for (const chainId of [1n, 14n, 146n, 999n, 4_114n, 8_453n, 57_073n]) {
      expect(auditedTransactionFeePolicyForChain(chainId)).to.equal(
        auditedEip1559TransactionFees,
      );
    }
    expect(auditedTransactionFeePolicyForChain(56n)).to.equal(
      auditedLegacyTransactionFees,
    );
    expect(() => auditedTransactionFeePolicyForChain(10n)).to.throw(
      "no reviewed transaction fee policy",
    );
  });
});
