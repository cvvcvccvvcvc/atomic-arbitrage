# Economics and sizing

Read this when changing ICHI valuation, route selection, deposit optimization,
funding policy, or net-profit accounting. Code owns the exact formulas; this
file owns the economic boundaries that are expensive to recover from isolated
functions.

## Atomic cycle

The baseline cycle receives a deposit token, deposits it single-sided into an
allowed ICHI Vault, immediately burns the shares, and sells the paired token
through an allowed exit route. Success is measured only in the original deposit
token.

ICHI values the Vault after synchronizing LP fees and applies an
orientation-dependent conservative oracle price. The local model must reproduce
the contract's order of integer floors across share minting, positions, free
balances, and withdrawal. A strict deposit limit is respected at least one base
unit below the boundary.

`src/domain/ichiImmediateExit.js` and `ichiVaultState.js` own the formulas and
rounding. All contract/RPC boundaries use integer base units.

## Source-pool boundary

The baseline must not swap in the source Hydrex pool before Vault pricing. For a
full-volume exit, selling the paired token back into the same source does not
create an independent edge: Vault valuation is not cheaper than the relevant
source price, while the reverse swap adds fees and impact.

The source pool may compete as an ordinary marginal exit after other venues are
already displaced. Oracle or valuation manipulation is a different strategy
and requires a new threat model and explicit approval.

## Exit routes

A route is an explicit sequence of reviewed pools and token hops. Each hop uses
the exact output of the previous hop as its input, and every quote comes from
one coherent market generation. The planner never accepts arbitrary router
calldata.

Each pool uses protocol-specific integer math. A two-exit optimizer compares
both single routes and a concave split. A venue is worth adding only when its
incremental result remains positive after extra gas, state, callback, and
security costs.

The Base USDC/WETH models compare Pancake and Aerodrome as independent direct
routes. A bounded live sample and fixed-block replays of the two strongest
observed opportunities found no incremental result from splitting between
them, so the production model does not spend planner time on that split. A
different split remains research until its incremental profit justifies a
reviewed contract and full simulation support.

## Deposit sizing

The planner maximizes final deposit-token result, not an isolated Vault or swap
leg. The search is bounded by all of:

- the strict Vault deposit limit;
- available owned or flash principal;
- loaded quote capacity for every route;
- the strategy's allowed size interval and integer resolution;
- gross and gas-inclusive net-profit gates.

The objective stays pure and deterministic. Unknown capacity, a missing fee, or
a quote outside the loaded tick window closes the candidate instead of
extrapolating.
Balancer Gyro can reject dust inputs when integer invariant rounding produces
no positive output. Such a local quote is marked unexecutable; sizing may
continue to larger deposits, but it cannot select that dust quote for a trade.

## Net profit

The economic result includes Vault output, route fees and price impact, flash
fees, execution gas, chain-specific data/operator fees, and the required safety
reserve. Native-token costs are converted into the deposit token through a
conservative executable price and rounded against the strategy.

Gas is paid outside the executor's token balance. Therefore the on-chain
`minimumProfit` must cover the required net floor plus the conservative gas
budget in deposit-token units. Required-preflight mode derives that bound from
the exact gas-inclusive gate. Direct mode uses a separately reviewed static
token floor and fee cap. Positive contract surplus alone is not an executable
opportunity.

The reviewed gas limit bounds units of execution; it is not the gas price or a
fixed gas payment. At each fresh production candidate, the current fee bound
and chain-specific additional fees are priced in the settlement token at a
conservative route price. The required-preflight policy supplies a separate
positive `minimumNetProfitBaseUnits`, so the contract floor is that token gas
budget plus the required net profit. Operators calibrate this value in each
market's settlement-token base units against a meaningful USD target; there is
no universal token-unit value or live exchange-price dependency in the hot
path. Changing fee conditions reprices gas without changing the reviewed unit
cap. Actual realized net, including failed gas, must be measured after launch.

## Funding

Direct principal in the deposit token is preferred because it adds no entry
swap. Owned capital is the control path; Base Morpho is a fee-free reviewed
candidate with a separate callback boundary. Other lenders require an explicit
adapter and review of repayment, callback, and accounting semantics.

If principal must be acquired through swaps, optimize the single combined path
`funding → entry → ICHI → exits → repayment`. Entry and exit cannot be optimized
independently because they consume shared state and pay interacting fees.

The paired-principal entry strategy borrows the Vault's non-deposit token,
swaps it into the allowed deposit token, performs the immediate ICHI cycle, and
swaps any returned deposit-token residue back for repayment. Both swaps use one
isolated sequential quote session. If a route reuses a pool in reverse, the
second quote therefore observes the first swap's reserve, price, liquidity, and
tick changes. Profit, lender cost, fixed cost, and the acceptance floor are all
denominated in the borrowed principal token. The optimizer is local after the
coherent market generation is published and adds no RPC call per candidate.

Live capacities belong to the capacity readers and market descriptors, never to
documentation.

## Owners and checks

- Vault math: `ichiImmediateExit.js`, `ichiVaultState.js`, fee-accrual modules.
- Sizing: `ichiDepositOptimizer.js`.
- Quotes: curve modules and `exactInputRoute.js` in `src/domain/`.
- Funding: `flashFundingSelector.js` and capacity adapters.
- Candidate composition: `planLocalIchiPancakeCandidate.js`.

Run `npm run test:planner`. Changes that alter contract economics also require
the affected historical fork/parity test and an updated gate in `readiness.md`.
