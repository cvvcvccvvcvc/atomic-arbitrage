# State replication and shadow planning

Read this when changing snapshots, log decoding, canonical or pending
transport, market descriptors, or publication of planner views.

## Coherent generations

The planner never combines sequential independent reads of a Vault and its exit
pools. `IchiExitMarketReplicaSet` publishes an immutable read view only after
the Vault and every required exit agree on block number/hash and token identity.
An evaluation already in progress retains its captured generation.

A partial child update is never published. Batch bootstrap resolves one header
and passes that exact number/hash to every market. A gap, reorg, changed parent,
unknown transition, or mismatched identity invalidates the generation and
requires a reload anchored to one block. A changed header may restart the whole
bootstrap batch within a strict bound. A provider that has announced a block
but cannot yet serve its state is retried with a bounded linear backoff and the
configured fallback endpoints. Deterministic market, address, ABI, and
implementation failures still fail immediately rather than consuming repeated
RPC reads.

## Canonical pipeline

Canonical sources receive heads and filtered logs. `CanonicalBlockAssembler`
orders and deduplicates events, closes a block only after its head, and requests
bounded backfill for an admissible gap. It must not guess missing logs or repair
a changed chain locally.
Backfill reads a header and every configured log filter for each missing block.
Beyond the bound, reload a coherent current snapshot and leave the historical
interval marked as uncovered; raising the bound can multiply RPC work without
recovering trading opportunities that have already passed.

The production entrypoint also reads the assembler's unsealed direct child as
a low-latency candidate. It projects that child without publishing it and
coalesces repeated head/log revisions so execution cannot build a backlog.
Sealed blocks remain the only source of durable replica state and recovery.
Because a provider may still deliver another log for the current head, this
candidate is accepted only by fresh-preflight policy; direct mode is rejected
before any RPC, signature, or submission. Ordinary shadow entrypoints never use
the unsealed path.

When a chain has no usable subscription endpoint, the HTTP polling source reads
the latest head, catches up every intermediate block within a strict bound, and
loads all configured log filters at each block. It emits the same typed log/head
events as WSS, so assembly and replica behavior do not branch by transport.
Repeated token-transfer filters are combined across the portfolio before the
source starts. JSON-RPC batching reduces physical HTTP requests but does not
weaken per-call validation or fallback policy.

After bootstrap, ordinary blocks apply known local state transitions. RPC
refresh is reserved for state that events do not reveal, such as dynamic fees,
funding capacity, rate providers, or LP fee growth. Every required refresh
finishes before publication of the new generation.

Dynamic concentrated-liquidity fees are execution state even when the pool
emits no log: a fee module may change its answer with time or external state.
The canonical collector therefore pins one Multicall fee batch to every block
that it publishes, shared across every market on the chain. This is one RPC
request per block rather than one request per market. A shadow-only experiment
may explicitly use a slower `SHADOW_DYNAMIC_FEE_REFRESH_BLOCKS`, accepting
stale PnL, but execution handoff rejects that setting unless it is `1`.

Reconnect is bounded. A disconnect emits a gap before a new connection epoch;
the consumer must recover canonical state before planning again. A consumer
callback failure is a process error, not a reason to reconnect forever.
Some providers deliver a block's filtered logs shortly after the following
head. Their network profile may delay only head emission by a small bounded
grace period while forwarding logs immediately. This costs no RPC calls and
prevents false late-log recovery; the default remains zero because the grace
also delays observation by the configured duration. The canonical status
records the count and maximum observed delay of logs that arrived during this
grace so the value can be reduced from evidence rather than guesswork.
Production WSS profiles use a 100–250 ms grace before projecting the current
head; HTTP polling already emits a block's complete filtered logs before its
head.
The head-silence guard must cover several normal block intervals. The Ethereum
profile uses 45 seconds so an ordinary long slot does not trigger a portfolio
reload; faster networks keep the 15-second default.

## Vault and exit replicas

A Vault snapshot binds balances, supply, positions, source price, oracle
history, deposit limits, and verified contract/plugin identity at one block.
Known transfers, swaps, and fee events may advance it locally. Deposit,
withdrawal, rebalance, collection, upgrade, configuration change, or an unknown
event reloads the snapshot whenever exact post-state cannot be derived from the
complete block.

Protocol-specific fee and position reads end at the adapter boundary. Domain
and planner code receive one normalized snapshot rather than branching on
market addresses.

Chains without a Multicall3 deployment use the same snapshot boundary through
direct `eth_call` requests pinned to one block. A batching JSON-RPC provider may
transport those calls in a small number of HTTP requests; a failed member
invalidates the complete logical batch. This transport fallback changes
neither identity checks nor coherent-generation rules.

A concentrated-liquidity replica stores price, active liquidity, bitmap, and
initialized ticks within a bounded window. Crossing that window is a classified
capacity failure and may trigger recenter/reload; it never extrapolates. Other
curve families keep their own snapshot/decoder/math but expose the same
exact-input boundary. Pool fees are normalized at the adapter boundary.
When the optimizer proves that a route cannot quote even its configured minimum,
the collector records a capacity skip rather than an active route error. Provider,
decoder, and model failures remain route errors and fail the market when every
route fails.
Protocol event variants are normalized there as well. In particular, Ramses V3
adds a position index to `Mint`; omitting that topic silently loses liquidity
additions and makes later standard `Burn` events corrupt local tick state.

Published pool generations are immutable. A multi-swap candidate obtains an
isolated quote session that copies only the touched local curve state and
applies its swaps in order. This is required for entry-swap and reversible
multi-hop cycles: quoting both legs independently against the published state
would overstate profit. Discarding a session cannot alter the next candidate or
the canonical replica.

## Base pending projection

The default pending path uses a cheap filtered log as a signal, then hydrates
the full transaction receipt and pending transaction prefix. The receipt is the
atomic unit: an individual log is never published as an intermediate EVM state.

The coordinator deduplicates transaction identity, bounds concurrent hydration,
checks that the receipt belongs to the advertised pending prefix, and publishes
only against a compatible canonical parent. A shortened or changed prefix,
connection epoch change, stale block, gap, or invariant failure discards the
pending view. Recovery starts from canonical state.

The full transaction stream remains an opt-in diagnostic reference because it
is substantially more expensive. It is not the normal collector input.

## Market descriptors and sharing

A descriptor defines immutable chain, Vault orientation, tokens, source,
exits, funding candidates, provider roles, and sizing boundaries. A process
accepts markets from one chain only.

Markets sharing a pool, source, or lender share bootstrap loads and RPC reads,
but retain independent immutable replica state. A descriptor-only market must
not add an address branch to a domain model or collector. A new protocol needs
its own reviewed snapshot loader, decoder, transitions, quote math, and parity
evidence.

The current inventory belongs to `src/config/markets/index.js`. Temporary Vault
closure and a reviewed route whose minimum size exceeds the locally loaded
liquidity are market-local skips. Unexpected planner failures and malformed
shared state remain fail-closed.

## Planning boundary

The planner consumes one immutable market view, performs integer computation,
and returns a candidate plus the fingerprint of all execution-relevant state.
It performs no RPC, persistence, signing, or submission. Exact audit compares
that fingerprint with simulation state before accepting the result as evidence.

## Owners and checks

- Canonical assembly/backfill: `canonicalBlockAssembler.js`,
  `loadCanonicalGapBackfill.js`.
- Vault and exits: `ichiVaultReplica.js`, `ichiExitMarketReplicaSet.js`, other
  `*ReplicaSet.js`, and `src/adapters/evm/`.
- Base pending: `pendingReceiptIchiShadowCoordinator.js`,
  `pendingIchiMarketProjection.js`, and `src/adapters/base/`.
- Descriptors and filters: `src/config/markets/`,
  `canonicalMarketLogFilters.js`.

Use `npm run test:planner` for state/replica math and `npm run test:shadow` for
transport, projection, reconnect, and coordinator behavior.
