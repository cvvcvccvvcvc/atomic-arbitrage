# Repository guidance for coding agents

## Scope

This repository owns an atomic ICHI Vault DEX–DEX arbitrage prototype. The
current phase permits restricted owned-capital, Morpho, and pool-flash
executors; pure local market models; historical fork tests; and bounded
read-only pending/canonical shadow on Base, BSC, Sonic, and Flare.

Do not deploy, submit a transaction, add keys or capital-moving configuration,
or implement Hydrex manipulation or unrestricted multi-venue execution without
an explicit later decision. Every local plan is only a candidate until the
execution policy authorizes either one fresh exact preflight or the reviewed
direct path with static gas, fee, and token-profit bounds.

## Safety invariants

- A submitted transaction must return at least the starting settlement-token
  balance plus integer `minimumProfit`, or revert atomically. The settlement
  token is the borrowed deposit token for direct routes and the borrowed paired
  token for entry-swap routes.
- Treat reverted gas, unknown receipts, nonce replacement, approvals,
  addresses, decimals, callbacks, and router calldata as safety-critical.
- Use integer base units at every contract and chain boundary.
- Keep planning deterministic and off-chain. Executors accept typed parameters
  for fixed or allowlisted Vaults, tokens, lenders, pools, and routers.
- Do not add arbitrary external calls, `delegatecall`, arbitrary recipients,
  upgradeable proxies, silent rescue paths, or uncapped approvals.
- Keep fresh exact preflight enabled by default. Direct execution is allowed
  only through explicit per-market policy with reviewed gas and fee caps plus
  a positive on-chain token-profit floor; never add an implicit bypass.
- A compatible nonce batch may submit several independent transactions only
  after each preceding send is acknowledged. An unknown queue head blocks the
  remaining batch and every new capital action until ordered reconciliation.
- Private submission limits pre-inclusion leakage; deployment or inclusion
  still discloses the strategy.
- The baseline strategy must not trade in the source Hydrex pool before Vault
  pricing. Oracle or valuation manipulation is a separate design requiring
  explicit adversarial review.

## Repository boundaries

- Runtime, contracts, local models, and read-only collectors belong here.
- Reproducible market research, historical replay, datasets, charts, and run
  reports belong in `../research`; runtime may link to them but may not import
  them.
- The CEX–DEX bot in `../code` remains independent. Extract a shared protocol
  only after a concrete second consumer proves it useful.
- Capital Manager integration is future scope and requires an explicit
  contract.
- Keep secrets, private RPC URLs, mutable state, receipts, traces, generated
  reports, deployments, and run output out of Git.

## Engineering method

1. Start in the owning code and focused tests. Read one topic document only
   when the task crosses a non-obvious contract; use `docs/project-map.md` when
   the owner is unclear.
2. Choose the smallest complete mechanism that preserves the final-balance
   invariant. Prefer a fixed direct route before an aggregator or generic call
   surface.
3. Put quote, sizing, and routing decisions in pure domain/planner code. Keep
   RPC, WebSocket, persistence, signing, and submission behind adapters.
4. A green unit or fork test does not authorize deployment or capital. Current
   release blockers live only in `docs/readiness.md`.
5. Update the single owning document with a behavior change. Let code own
   implementation details, configuration own current values, and tests own
   executable examples.
6. Stage only one finished purpose and review status before committing.

## Documentation routing

| Work | Read | Focused check |
|---|---|---|
| unknown owner or cross-cutting change | `docs/project-map.md` | check named by the selected row |
| quote, sizing, routes, funding, net PnL | `docs/economics.md` | `npm run test:planner` |
| snapshots, replicas, canonical/pending transport | `docs/state-and-shadow.md` | `npm run test:planner`; `npm run test:shadow` |
| contracts, callbacks, simulation, action identity | `docs/execution-safety.md` | `npm run lint`; affected chain/fork tests |
| collectors, RPC roles, host operation, release gates | `docs/readiness.md` | bounded read-only run or named gate check |

## Documentation policy

- Keep documentation as current operational truth, not a project diary.
- Do not add ADR series, experiment-number reports, historical snapshots,
  redirect stubs, or a root README unless a real external reader requires one.
- Git is the archive. Preserve historical evidence in `../research` only when a
  current decision depends on it; keep the conclusion and link in the owner.
- Do not create a directory for one file or per-folder READMEs. Add a nested
  `AGENTS.md` only when that subtree has materially different rules.
- A new document must remove a real selection problem. Otherwise update an
  existing owner or route directly to code and tests.
