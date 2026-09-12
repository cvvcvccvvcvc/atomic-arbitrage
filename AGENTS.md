# Repository guidance for coding agents

## Purpose and current phase

This repository owns an atomic ICHI Vault DEX–DEX arbitrage prototype. The
current phase permits the restricted owned-capital and Morpho-funded
single-Pancake executors, the off-chain E3 concentrated-liquidity model,
read-only historical Base-fork tests, and read-only pending simulation through
`eth_simulateV1` without persistent deployment, including bounded WSS-triggered
shadow collection. It also permits the pure local ICHI immediate-exit model and
deposit-size planner; these remain candidate generators behind a mandatory full
transaction simulation.
Do not deploy, submit a public transaction, add keys or capital-moving
configuration, or implement Hydrex manipulation or multi-venue routing without
a later explicit decision.

## Safety invariants

- A submitted transaction must either return at least the starting deposit token
  balance plus an integer `minProfit`, or revert atomically.
- Treat reverted gas, unknown receipts, nonce replacement, token approvals,
  addresses, decimals, and router calldata as safety-critical.
- Keep planning deterministic and off-chain. The eventual executor accepts only
  typed parameters for an allowlisted Vault, tokens, pools, and routers.
- No arbitrary external call, `delegatecall`, arbitrary recipient, upgradeable
  proxy, silent rescue path, or uncapped approval belongs in the first executor.
- Use integer base units at every contract and chain boundary.
- Never assume a quote is executable after state changes. Simulate the complete
  intended transaction against one `pending` state and preserve the on-chain
  final-balance invariant.
- A reverted opportunity may spend gas; cap gas and stop after bounded failures.
- One unresolved transaction identity blocks another capital action until its
  receipt or replacement is reconciled.
- Private submission reduces pre-inclusion leakage; it does not keep the strategy
  secret after inclusion.
- The baseline strategy must not swap in the source Hydrex pool before Vault
  pricing. Any oracle/valuation manipulation is a separate design requiring an
  explicit decision and adversarial review.

## Repository boundaries

- Runtime and contract design belong here.
- Reproducible market collection, historical replay, charts, and generated
  datasets belong in `../research`; this repository may link to evidence but may
  not import research scripts or generated artifacts at runtime.
- The CEX–DEX bot in `../code` remains independent. Share protocols only after a
  concrete second consumer proves the abstraction useful.
- Capital Manager integration is future scope and requires an explicit contract.

## Engineering method

1. Read `docs/system-design.md`, the relevant decision record, and the owning
   experiment before changing design or code.
2. Choose the smallest complete mechanism that preserves the final-balance
   invariant. Prefer a fixed direct pool route before an aggregator.
3. Put deterministic opportunity and routing decisions in pure planners; keep RPC,
   signing, persistence, and submission behind ports; keep the executor minimal.
4. Every implementation phase needs evidence named in `docs/experiments.md`.
   Passing unit tests alone never approves a capital-moving deployment.
5. Update the owning document in the same change. Record superseded decisions
   instead of silently rewriting their rationale.
6. Keep secrets, mutable state, receipts, traces, datasets, generated reports,
   deployments, and private RPC URLs out of Git.
7. Stage only files for one finished purpose and review status before committing.

## Documentation map

| Work | Owner |
|---|---|
| economics, route split, source-pool question | `docs/system-design.md` |
| experiment sequence and release gates | `docs/experiments.md` |
| repository boundary | `docs/decisions/0001-separate-repository.md` |
| contract/planner boundary | `docs/decisions/0002-restricted-executor.md` |
