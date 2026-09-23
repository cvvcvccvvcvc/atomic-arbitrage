# Readiness and read-only operations

Read this for current release blockers, bounded collectors, RPC roles, output
handling, or the Selectel shadow host. This is the only owner of readiness
status. Test success and historical evidence do not update a gate implicitly.

## Current status

Deployment, signing, submission, and movement of real capital are not
authorized.
The read-only long-run shadows were stopped on 2026-09-23 and their closed
archives retained. Do not restart continuous collection without a specific
unanswered question, a bounded duration, and an RPC budget. More repeated
market observations alone do not close a production gate.

| Area | Confirmed | Still required before capital use |
|---|---|---|
| Base owned/Morpho Pancake executors | Historical fork cycle, repayment, callback identity, final-balance and negative paths | Current security review, exact positive-state evidence, gas/failure caps, sender and reconciliation |
| Base filtered-receipt shadow | Atomic receipt hydration, local planning, exact simulation wiring, bounded reconnect | Targeted stale-context and failed-gas evidence where launch policy depends on it |
| Base canonical exact profile | All 57 descriptors have immutable bindings and local gas pricing: 44 direct-principal and 13 paired-principal entry-swap routes, including two-hop, Hydrex Classic, and fee-on-transfer Uniswap V2 families | Per-market gas/direct-mode policy, submission boundary, and adversarial review |
| Base canonical portfolio | The 57-market exact profile passed bounded direct, two-hop, entry-swap, and taxed-token execution evidence; a deposit-closed market remains a normal local skip | Production-pipeline rehearsal |
| BSC Aave/Pancake portfolio | All seven reviewed markets have immutable Aave/Pancake-or-Thena execution, local wrapped-native gas pricing, and fixed-state full-call evidence; six have positive primary-exit fork receipts and the seventh has a positive live exact estimate | Secondary/split-route gas evidence, reviewed gas caps across route states, sender/reconciliation, adversarial review |
| Sonic Silo/Shadow portfolio | All 24 markets have immutable Shadow, SwapX, Balancer, or mixed two-hop execution, local wrapped-native gas pricing, fixed-state full-call evidence, and deployment plans; the three mixed routes passed a pinned fork; positive full-cycle fork and live gas-inclusive smoke exist for the direct path | Production-path parity, sender/reconciliation, and adversarial review |
| Flare pool-flash | Fork route and gas-inclusive read-only exact audit | Fresh adversarial review, current exact evidence, sender/reconciliation, bounded live policy |
| HyperEVM canonical portfolio | 21 directions, about $3.204m structural TVL; all 21 have immutable Morpho bindings and local wrapped-native gas pricing across Project X, Ramses, Solidly-compatible, direct Algebra Integral, and one Algebra→Project X route; all constructors fit the network's 3m gas limit, and current full calls reached either profit or only an economic profit-floor rejection | Production parity evidence |
| Citrea pool-flash portfolio | 7 directions, about $118.6k structural TVL; all seven have immutable two-hop Satsuma bindings, local wrapped-native gas pricing, full-path pinned RPC evidence, and deployment-wave plans, including two reversible entry-swap routes | Production-grade low-latency transport |
| Ethereum Morpho portfolio | All 10 open directions, about $149.4k structural TVL, have immutable direct or two-hop Morpho execution, local WETH gas pricing, coherent fixed-state model evidence, full-call economic-boundary evidence, and deployment plans | Reviewed submission transport |
| Ink pool-flash portfolio | All 5 directions, about $24.1k structural TVL, have immutable Slipstream-funded execution, OP Stack execution/L1/operator fee pricing through local WETH routes and a pinned oracle, fixed-state full-call and fork evidence, deployment plans, and a 61-block public-WSS smoke with zero gaps or errors | Reviewed public submission/availability policy |
| Contract security | Restricted interfaces and targeted tests exist; a 2026-09-21 full-project Slither 0.11.6 run with Solidity 0.8.28 and dependencies/informational detectors excluded reports zero high/medium findings. Reviewed callback, exact-accounting, zero-initialization, and balance-delta suppressions stay local with their rationale | Current fork/negative evidence for every launch binding, fuzz/invariant coverage, and independent adversarial review |
| Launch path | Deployment-wave plan, deployed identity binding, policy-selected fresh preflight or reviewed direct intent with unchanged-head checks, bounded fee envelope, unsigned intent, keyless production-boundary rehearsal, encrypted hot-operator signer with private-file password delivery, durable sign/submit and reconciliation, fresh head/policy/failure authorization before each send, policy-gated automatic rebroadcast, latest-only sequential collector handoff, a separate fail-closed production entrypoint, hash-approved atomic policy activation, atomic off-chain global pause, and unsigned full-manifest on-chain pause/rotation/unpause plans | Complete multi-network rehearsal against actual deployed manifests, approved per-chain submit endpoints and available MEV toggles, reviewed per-market gas caps and direct profit floors, approved chain confirmation values, actual owner/operator material and policy/manifests, and the owner wallet/batching choice for emergency calls |

A canary is blocked until every relevant row is closed explicitly. Its success
metric is realized net PnL after gas and failed attempts, not call count.

The launch unit is the complete reviewed multi-chain wave. Prepare artifacts,
manifests, policies, keystore, gas, and paused runtimes offline. After one
profitable included transaction validates the live boundary, activate the
remaining approved markets in the same short operator window. A slow public
market-by-market rollout would disclose the strategy before coverage is live
and is not the intended operating procedure.

On the current 4 GiB host, eight read-only collectors previously occupied about
2.3 GiB of container memory (2026-09-23 sample). They are now stopped. Measure
memory and startup peaks as the complete paused production set is assembled;
move to a larger host only if that set does not fit with headroom.

The reviewed fee-envelope selection is EIP-1559 for Ethereum, Flare, Sonic,
HyperEVM, Citrea, Base, and Ink, and legacy for BSC. A read-only current-head
probe on 2026-09-17 found positive `baseFeePerGas` and accepted EIP-1559 call
fields on the first six networks; Ink was verified separately. BSC accepted
the fields but reported a zero base fee, so it keeps the simpler legacy
envelope. Neither path raises the price above
the value already included in exact PnL.

A 2026-09-20 Base production-path probe ran all 57 reviewed markets with a
read-only final adapter. It committed 59 buffered/live blocks and evaluated 20
current-head projections, yielding 180 local candidates with zero projection,
route, RPC, or process failures. The latest-only queue coalesced four
intermediate revisions and completed every retained projection; bootstrap took
75 seconds and the process used about 395 MiB on the loaded Selectel host. The
probe validates the local same-head handoff and bounded queue only: its final
adapter deliberately skipped candidates, so deployed preflight, signing, and
submission remain release gates.

The replacement Base exact shadow's first 1,000 blocks had 1,240 fresh
transient audits; their preparation, estimate, and call latency was about
0.69 seconds at p50 and 2.40 seconds at p95. This is a warning for the
same-head send window, not a deployed-executor latency measurement. Measure
fresh deployed preflight and the fraction of candidates rejected by the final
head check before approving a per-market direct-mode exception.

The eight closed network archives through 2026-09-23 14:56 UTC have at least
one fresh, successful full-route execution-gas estimate for 73 of 137 directions.
The final hours added Base USDC/WTCOIN, WETH/WOLF, WSTETH/WETH, and Citrea
CTR/SUMA. Earlier compatible archives add three historical-only directions
(Base USDC/MRDN,
Base WMTX/WETH, and Ink USDC.e/WETH), leaving 61 without an archival estimate.
Five of those 61 were skipped throughout the final window by deposit or quote
capacity limits; the other 56 had evaluated states but no locally positive
signal. A pinned BSC fork subsequently produced successful full-cycle receipts
for five of these previously unmeasured directions; two existing Base Morpho
fork cycles add the direct WETH/MCADE and paired-principal MCADE/WETH routes.
That leaves 54 without any successful full-route gas sample. The historical
Ink estimate predates its fee-pricing correction, so it is gas evidence only,
not current net-profit evidence. These observations are not approved production
caps: some directions have only one or a few samples, and repeated samples
can belong to one market episode.

The BSC fork used real local exit-pool swaps to make those five routes
profitable, without changing contract code. Four used about 0.99–1.37m gas;
BTCB/WBNB used 1.06m after a 200-WBNB price move and 4.51m after an 800-WBNB
move. This fourfold difference is a concrete tick-crossing warning against a
single-sample cap. WBNB/BTCB also completed the secondary and 50/50 split
branches at about 1.32m and 1.43m gas; BTCB/WBNB completed its secondary
branch at about 1.06m. USDT/ETH completed its secondary and 50/50 split
branches at about 1.37m and 1.48m gas. Other markets' secondary and split
branches remain unmeasured. Synthetic fork profit is not a live opportunity
or approved gas limit.

The two Base MCADE receipts used 666,399 and 712,024 gas respectively. Their
fork fixture removes liquidity from the Aerodrome Classic exit to create a
profitable state. These are full execution-path observations, not realistic
market-frequency evidence or reviewed limits.

A read-only economic pass over the eight non-overlapping closed archives
through 2026-09-23 14:56 UTC found 3,472 contiguous gas-positive episodes
across 57 of 137 directions. Base accounted for 2,293 episodes, HyperEVM 867,
Sonic 235, Citrea 60, Ethereum 15, and BSC 2; Flare and Ink had none in their
observed windows. This is a shadow opportunity count, not realized trades or
additive portfolio profit: repeated blocks and overlapping markets may describe
the same executable state. The observed peak was 12 gas-positive directions
on one Base block and six on one HyperEVM block; a launch rehearsal must
exercise at least that concurrent preflight load. It does not close the
submission or gas-cap gates.

An earlier 11:15 UTC sensitivity pass over fresh, gas-positive exact audits
retained
44,864/45,152 signals under hypothetical per-market limits of 120% of the
observed successful gas maximum. Its 288 rejected signals are approximate:
OP Stack extra fees and token conversion do not scale linearly with gas limit,
and future routes may use more gas than the archive observed. This does not
approve those limits. The same archive contains 23 fresh final-call reverts,
all Sonic `Unprofitable` at the required token-profit floor. Required preflight
would prevent that failed-gas exposure; direct-mode exceptions need route-level
evidence, not a network-wide assumption. The underlying calculation and
limitations are in the ignored research gas-calibration report.

Shadow audits only locally positive plans to conserve RPC. Repeating an
unprofitable state cannot obtain successful full-path gas; reverted gas is not
a cap. Calibrate missing directions with bounded fixed-state positive-path
experiments or explicitly review conservative per-market caps and their
opportunity loss. Do not borrow a neighboring market's maximum. A read-only
Ethereum `debug_traceCall` reached the exit on five missing routes but reverted
at `Too little received`; its 665k–826k failed-path gas cannot bound success.

A matching 2026-09-20 Citrea production-path probe covered all seven reviewed
markets through the HTTP-poll transport. It committed 18 blocks and evaluated
19 current-head projections with zero gaps, RPC errors, projection failures, or
queue replacements; bootstrap took 3.64 seconds. The provider client condensed
1,672 logical calls into 100 HTTP payloads. No local candidate appeared, so the
read-only final adapter again performed no exact call. This closes the local
current-head handoff check for the non-WebSocket transport, while deployed
preflight, signing, submission, and production availability remain open.

## Evidence policy

New evidence records the code revision, period/block range, chain, market IDs,
RPC class without credentials, parameters, successes, failures, and known
limitations. Generated JSONL, traces, charts, and dated reports belong in
`../research`, not this repository. Keep here only the conclusion that changes a
current gate and a stable research link when needed.

Analyze completed multi-network exact runs with
`../research/scripts/analyze_atomic_exact_shadow.py`. It groups consecutive
gas-positive blocks into one opportunity episode; summing every block would
count the same unexecuted state repeatedly. Per-episode first/peak sums remain
counterfactual because a real trade changes Vault and exit-pool state.

A descriptor-only market needs reviewed identities, available funding, an
executable exit, fixed-state Vault/quote parity, and a bounded canonical smoke.
A new protocol also needs its own snapshot, decoder, transition, quote, and
regression tests. None of this extends an executor allowlist by itself.

## Local verification

| Boundary | Command |
|---|---|
| Solidity style | `npm run lint` |
| Restricted-executor static analysis | With Slither 0.11.6 and Solidity 0.8.28 selected: `slither . --compile-force-framework hardhat --exclude-dependencies --exclude-informational`; reviewed suppressions must stay local and justified in code |
| Pure models and replicas | `npm run test:planner` |
| Transport, coordinators, simulation, auditors, action guard | `npm run test:shadow` |
| Base chain binding | `npm run test:chain` |
| Base executors and deployment-wave rehearsal on pinned fork | `npm run test:fork` and affected p99/negative variant |
| Quote parity on Base forks | `npm run test:quotes:fork` |
| BSC model against RPC | `npm run test:ichi:bsc-rpc` |
| BSC Aave/Pancake executor fork | `npm run test:bsc:fork` |
| BSC fixed-state executor batch | Configure `BSC_CHAINSTACK_RPC`, then run `npm run test:bsc:rpc` |
| Sonic fork batch | `npm run test:sonic:fork` |
| Sonic fixed-state executor batch | Configure `SONIC_CHAINSTACK_RPC`, then run `npm run test:sonic:rpc` |
| Flare executor fork | `npm run test:flare:fork` |
| HyperEVM fixed-state batch | Configure `HYPEREVM_CHAINSTACK_JSON_RPC_API_default_RPC`; set `HYPEREVM_TEST_BLOCK` only for a retained older block, then run `npm run test:hyperevm:rpc` |
| Citrea fixed-state batch | Optionally configure `CITREA_RPC_URL`; otherwise the official public endpoint is used. Set `CITREA_TEST_BLOCK` only for a retained older block, then run `npm run test:citrea:rpc` |
| Ethereum fixed-state batch | Configure `ETH_CHAINSTACK_RPC`; set `ETHEREUM_TEST_BLOCK` only for a retained older block, then run `npm run test:ethereum:rpc` |
| Ink fixed-state batch | Optionally configure `INK_RPC_URL`; otherwise the official QuickNode-backed public endpoint is used. Set `INK_TEST_BLOCK` only for a retained older block, then run `npm run test:ink:rpc`; use `npm run test:ink:fork` for the five real flash/Vault/exit paths |

`package.json` owns the exact composition of each command.

## Collector preparation

These commands are read-only: every checked-in wrapper calls the reusable
collector without an execution-handler factory, so it contains no signer or
submission path.

1. Use Node.js 22+, run `npm ci`, and run `npm run compile`; exact profiles read
   the compiled executor artifact.
2. Put RPC/WSS URLs only in ignored `.env` or process environment. Never print
   or commit them.
3. Set a bounded `SHADOW_DURATION_SECONDS` and a new output path for every run.
4. Run markets from one chain per process. Mixed-chain descriptors fail before
   bootstrap.

| Command | Purpose |
|---|---|
| `npm run prepare:deployment-wave` | Simulate one chain's reviewed executor deployments and write an exclusive unsigned plan plus deployed-mode manifest; requires `DEPLOYMENT_*`, never signs or sends |
| `npm run deploy:executors` | **Capital-moving:** after an exact `DEPLOYMENT_APPROVED_WAVE_HASH`, revalidate, sign, durably submit/reconcile one chain's wave, and release its manifest only after all deployments finalize |
| `npm run prepare:launch-policy` | Bind a chain manifest to one reviewed calibration entry per executor and write an exclusive mode-`0600` policy with the global and every market state paused; requires `LAUNCH_POLICY_*`, never reads RPC, signs, or sends |
| `npm run prepare:activation` | Build a mode-`0600` activation plan for an explicit market set (or `all`), binding the exact current and target policy hashes; never changes policy, signs, or sends |
| `npm run activate:execution` | **Capital-moving:** atomically replace the exact unchanged source policy only when `EXECUTION_APPROVED_ACTIVATION_HASH` matches the reviewed plan; retry after a successful replacement is idempotent |
| `npm run prepare:owner-actions` | Produce an exclusive mode-`0600`, wallet-neutral unsigned `pause`, `set-operator`, or `unpause` call set for every executor in one chain manifest; never reads RPC, signs, or sends |
| `npm run rehearse:execution:canonical` | Run one deployed-manifest chain through the production candidate-to-intent boundary using the reviewed activation target; records compact unsigned-intent evidence and has no key, signer, submitter, or transaction queue |
| `npm run analyze:shadow -- <shadow.jsonl[.gz]>...` | Stream one non-overlapping run per market into per-market fresh gas/latency distributions and contiguous gas-positive opportunity episodes; set `SHADOW_ANALYSIS_OUTPUT_FILE` for an exclusive mode-`0600` JSON artifact |
| `npm run probe:pending` | One Base transient Morpho simulation probe |
| `npm run probe:stream` | Short Base signal transport check |
| `npm run collect:shadow` | Base filtered receipt → local plan → exact Morpho audit |
| `npm run collect:shadow:canonical` | Selected descriptor markets on one chain |
| `npm run collect:shadow:base-portfolio` | Every Base descriptor currently present in the canonical registry |
| `npm run collect:shadow:bsc` | BSC review portfolio |
| `npm run collect:shadow:bsc:exact` | BSC portfolio plus reviewed Aave/Pancake exact routes |
| `npm run collect:shadow:sonic` | Sonic review portfolio |
| `npm run collect:shadow:sonic:exact` | Sonic portfolio plus direct zero-fee Silo/Shadow exact audit |
| `npm run collect:shadow:flare` | Flare review portfolio |
| `npm run collect:shadow:hyperevm` | HyperEVM descriptor portfolio through reviewed Chainstack HTTP/WSS roles |
| `npm run collect:shadow:hyperevm:exact` | HyperEVM portfolio plus direct Morpho/Project X exact audit |
| `npm run collect:shadow:citrea` | Citrea descriptor portfolio through free HTTP polling and batched calls |
| `npm run collect:shadow:citrea:exact` | Citrea portfolio plus all seven reviewed two-hop Satsuma exact routes |
| `npm run collect:shadow:ink` | Five-market Ink portfolio through the official public HTTP/WSS endpoints |
| `npm run collect:shadow:ink:exact` | Ink portfolio plus all five reviewed Slipstream-funded exact routes |
| `npm run collect:shadow:flare:exact` | Flare portfolio plus gas-inclusive exact audit |
| `npm run collect:shadow:base:exact` | Base portfolio plus reviewed direct Morpho/Pancake exact routes |
| `npm run collect:shadow:ethereum:exact` | Ethereum portfolio plus reviewed direct Morpho/Uniswap exact routes |
| `npm run run:execution:canonical` | Explicit live entrypoint for one `EXECUTION_NETWORK`; requires a deployed manifest, private signer files, private state, and policy. Do not run during shadow work |
| `npm run pause:execution` | Atomically set the shared launch policy to global `paused`; preserves all markets and any unresolved transaction identity |

Activation preparation reads `EXECUTION_POLICY_FILE`, takes either `all` or a
comma-separated exact list in `EXECUTION_ACTIVATION_MARKET_IDS`, and writes
`EXECUTION_ACTIVATION_PLAN_FILE`. Applying that private plan requires the same
policy and plan paths plus its printed `EXECUTION_APPROVED_ACTIVATION_HASH`.
The rehearsal entrypoint reads the plan's hash-validated target policy without
applying it. It additionally requires `EXECUTION_REHEARSAL_STATE_DIRECTORY`;
its private `prepared-intents.jsonl` is written below the new
`SHADOW_OUTPUT_DIRECTORY`. Reuse neither directory for the live execution
process.
Prepare a new plan after any policy change; do not reuse a stale hash.

`SHADOW_FULL_TRANSACTIONS=1` enables the expensive Base diagnostic reference
stream; it is not the default operating mode.

`SHADOW_DURATION_SECONDS=0` means an unbounded service lifetime and is selected
only by the production entrypoint. Bounded shadow wrappers retain their finite
default. Production state is stored beneath
`EXECUTION_STATE_DIRECTORY/chain-<chainId>` so an unresolved action can only be
reconciled through the RPC for its own chain.
The production entrypoint selects the deployed manifest's markets by default;
`SHADOW_MARKET_IDS` may select a strict subset but is rejected if it names a
market absent from the manifest. Research shadows can continue to cover the
larger descriptor portfolios without adding work to the live decision path.
Research audits retain gas estimation so the current per-market distribution
can be measured. Production uses the armed policy's reviewed
`maximumGasLimit` directly. `preflightMode: "required"` performs one final
protected simulation after the local gas-plus-net-floor gate; an armed market
requires a positive, separately reviewed `minimumNetProfitBaseUnits` in
settlement-token base units. Every calibration row names this field; a paused
uncalibrated market may explicitly use `null` for that floor and for either
gas cap. A policy can include such markets while paused, but arming one fails
closed until both gas and fee caps and the net floor are reviewed. Missing cap
fields remain invalid.
`preflightMode: "disabled"` omits the simulation and
instead requires `minimumProfitBaseUnits`. Before arming, justify each route's
cap and floor with bounded positive-path execution evidence and branch review;
waiting for an arbitrary longer shadow is not a substitute. A missing
positive-state gas sample is not filled with another route's cap. Production
writes a mode-`0600`
`prepared-intents.jsonl` in its fresh `SHADOW_OUTPUT_DIRECTORY` before signing,
then appends the batch submission result. Preserve it with the private outcome
store for later latency, rejection, failed-gas, and realized-net analysis.

Every execution process must see the policy through the same mounted
directory, not through separate single-file bind mounts. Pause replaces the
policy by atomic rename; a file-only bind mount may keep another container on
the old inode and delay the stop. Keep the policy directory private, mount that
directory into every execution container, and run `npm run pause:execution`
against the path inside it.

Before deployment, exact collectors use transient state overrides. After a
reviewed deployment, set `SHADOW_EXECUTOR_MANIFEST_FILE` to a chain-specific
version-1 manifest. The collector then checks each selected market's current
constructor-data hash, deployed runtime hash, owner, and operator and performs
the exact call without state overrides. A manifest mismatch is a hard failure;
there is no fallback to transient mode.

The current immutable, gas-priceable launch subset contains 137 executors:
Base 57, HyperEVM 21, Ethereum 10, BSC 7, Sonic 24, Flare 6, Citrea 7, and Ink 5. Generate each
chain's deployment wave immediately before signing because its pending nonce,
predicted addresses, constructor state, gas estimate, and manifest are one
coherent unit. The output contains strategy calldata and stays in ignored
operator storage with mode `0600`.

Read-only 2026-09-17 constructor probes cover all 137 current plans. Planned
limits normally include a 20% buffer; the planner caps that buffer at the
current network block gas limit and rejects an estimate that cannot fit at all.

| Chain | Executors | Estimated gas | Planned gas limit total |
|---|---:|---:|---:|
| Base | 57 | 219,327,301 | 263,192,782 |
| BSC | 7 | 34,560,873 | 41,473,051 |
| Sonic | 24 | 117,962,662 | 141,555,203 |
| Flare | 6 | 29,628,227 | 35,553,874 |
| HyperEVM | 21 | 55,762,525 | 63,000,000 |
| Ethereum | 10 | 38,518,283 | 46,221,943 |
| Citrea | 7 | 36,038,050 | 43,245,662 |
| Ink | 5 | 25,028,132 | 30,033,760 |

HyperEVM's 3m block limit cannot deploy the 3.39m-gas universal executor. Its
reviewed bindings therefore select four compact artifacts: router, Solidly,
direct Algebra, and Algebra with a Project X second hop. Their live constructor
estimates span 2.58m–2.90m gas. These are planning evidence, not funding
instructions. Regenerate the wave at the actual sender nonce and current fee
policy immediately before deployment.
Base and Ink preparation read the pinned OP Stack L1 data and operator fee
upper bounds for each unsigned deployment. Citrea preparation traces each
constructor at the pinned block and reserves a conservative L1 state-diff fee
from touched accounts and storage slots; a missing or inconsistent trace
blocks signing. Citrea does not count deployed code bytes in that diff.
The run script requires an explicit non-negative
`DEPLOYMENT_ADDITIONAL_NETWORK_FEE_RESERVE_WEI` for fee-rate changes before
later transactions in a wave; zero is allowed. These network fees are added to
the required deployer balance because the EVM gas limit alone does not cover them.

Before any deployment signature, the persisted wave is parsed back through its
derived invariants: contiguous nonce, CREATE address, creation-data hash,
runtime hash, gas totals, and manifest identity must agree. A fresh read-only
preparation then requires the same pending nonce, empty destination addresses,
the same constructor runtime and pinned-state gas estimate within the planned
limit, an explicit fee envelope, and enough deployer balance for the wave's
gas ceiling, the automatically priced OP Stack fees, and any explicit
chain-specific reserve. Checks use bounded parallelism. This preparation loads
no key and sends no transaction.

The operator must copy the printed canonical wave hash into
`DEPLOYMENT_APPROVED_WAVE_HASH`; a changed wave fails before loading the key.
The deployment action boundary signs the complete contiguous wave, atomically
persists every exact signed transaction in a private chain-and-wave-scoped
queue, and only then sends the first nonce. Submission remains sequential and
stops at the first unknown response, so a later deployment cannot cross an
unresolved nonce gap. A restart reconciles anything possibly observed by the
chain, may resend one uncertain head's identical bytes once, and may then send
only the untouched tail's identical signed bytes. It never rebuilds, reprices,
or changes submit endpoints during recovery. The
deployment queue is separate from trading state and must be reconciled before
its manifest can be used. A crash may leave its exclusive `.lock` directory;
remove that lock only after verifying the recorded process is gone, then rerun
the same approved wave rather than creating new transactions.

Deployment reconciliation resolves that queue strictly from canonical chain
evidence. It accepts the original transaction, an identical-data fee
replacement, or an explicit self-cancellation; another nonce replacement stays
blocked. A successful receipt is finalized only after the configured
confirmations, expected CREATE address, and deployed runtime hash all match.
The immutable outcome is written before the nonce is removed from the queue.
An empty queue alone does not release the manifest: every planned market must
also have exactly one matching successful deployment outcome. Any revert,
cancellation, missing market, extra market, or identity mismatch keeps the
manifest unavailable to production.

The shared pool-flash executor's deployed runtime is 21,632 bytes after adding
Balancer, mixed Sonic, and no-deadline Uniswap V3 routes, below the EIP-170
limit of 24,576 bytes.

The added Sonic bindings reuse the same direct Shadow execution contract. For
non-wS deposit assets, their descriptors price gas locally through a reviewed
wS route whose pools are already part of the coherent replica; this adds no
RPC call to candidate evaluation. A 45-second live read-only USDC/WETH smoke
covered 35 blocks with no gaps or failures. All 35 observations passed the
gas-inclusive exact gate; one fresh audit returned 305,199 USDC base units
before the conservative gas allowance and 302,698 after it.

## RPC roles

Base pending separates filtered signal WSS, canonical-head WSS, pending receipt
HTTP, pending block HTTP, exact simulation HTTP, and canonical bootstrap HTTP.
They may resolve to the same provider, but the roles remain independent so that
latency, failure, and cost are observable separately. The `BASE_*` variables and
fallback order are implemented in configuration; do not duplicate that mutable
list here.

Canonical collectors accept explicit `SHADOW_CANONICAL_RPC_URL` and
`SHADOW_CANONICAL_WSS_URL`, optional comma-separated fallback variables, and a
separate `SHADOW_EXACT_RPC_URL` with optional
`SHADOW_EXACT_RPC_FALLBACK_URLS`. A healthy primary serves traffic alone;
fallbacks are tried only after retryable errors, while deterministic contract
reverts are never replayed elsewhere. A provider that temporarily reports an
announced block as missing, behind its upstream, or unavailable is treated as
a transport/state-height race and advances through the bounded read fallback
plan. A canonical `eth_call` failure with no revert data is equally ambiguous
and uses that bounded plan; a revert carrying EVM data still fails immediately.
An upstream `missing trie node` response at a pinned block also advances to
the configured fallback because that provider cannot serve the historical
state. WebSocket reconnects allow at least eight bounded attempts regardless
of the number of configured endpoints; an explicit
`SHADOW_MAXIMUM_RECONNECT_ATTEMPTS` overrides the default.
Current network aliases belong to
`providerEnvironment` in market descriptors and to
`src/config/configuredRpcUrls.js`.

For Chainstack, count each WSS log/head notification as one request, not just
HTTP calls; see its [RU rules](https://docs.chainstack.com/docs/request-units).
An observed 2026-09-23 hour across Base, HyperEVM, Sonic, BSC, and Ethereum
projected about 99m requests/30 days at a constant rate, far above Growth's
20m included RU. BSC alone accounted for about 61k/hour and was stopped
cleanly after a three-day shadow: only two overlapping gas-positive episodes
appeared in 4.44m market-block observations. Before the other shadows stopped,
the remaining paid collectors projected about 55m requests/30 days at that
unusually busy hour's rate, or about 41m/30 days from their roughly 19-hour
run averages using Ethereum's latest hour. Both exceed Growth's allowance if
run continuously. These are historical traffic estimates, not Chainstack's
billing records or a production forecast; review the dashboard and measure the
production path before authorizing continuous subscriptions or additional spend.
A bounded full-Base HTTP polling probe fell behind live blocks under the
current host load, so do not switch transports solely to reduce RU without
freshness and event-parity evidence.

Network exact-shadow wrappers use the first configured reviewed HTTP alias only
when `SHADOW_EXACT_RPC_URL` is absent. If none exists, startup fails with the
missing exact-role name instead of converting an absent value into a URL.

The production runtime requires one explicit `EXECUTION_SUBMIT_RPC_URL` for
raw bytes. It never switches submission to a read fallback. After independent
hash and nonce reconciliation, it may resend the exact persisted bytes once
through that same submit endpoint; it never rebuilds or reprices the
transaction. Any second unknown result remains durably unresolved.

A non-mutating method probe on 2026-09-17 found no standard private-transaction
method across the configured Base, BSC, Sonic, Flare, HyperEVM, Ethereum, and
Citrea endpoints. Base Chainstack recognizes `eth_sendBundle` but its reviewed
schema and inclusion behavior are not established, so it is not an authorized
transport. [Chainstack documents account-side MEV protection](https://docs.chainstack.com/docs/mev-protection)
for Ethereum and BSC: when enabled on the node, the normal
`eth_sendRawTransaction` method routes privately to builders. Base's
[official Flashblocks submission endpoint](https://docs.base.org/base-chain/api-reference/ethereum-json-rpc-api/eth_sendRawTransaction)
targets the next roughly 200 ms preconfirmation batch, but Base does not claim
that endpoint is private. The other launch networks currently require ordinary
raw submission unless a separately reviewed transport is added. The shared
`RawTransactionRpcSubmitter` deliberately exposes only the standard method;
transport privacy remains an endpoint policy, not a hidden strategy branch.

The launch policy persists confirmation depth per submitted action. Preliminary
first-wave values are: Base `2`, BSC `3`, Sonic `1`, Flare `1`, HyperEVM `1`,
Citrea `2`, and Ethereum `2`. BSC's value covers the inclusion block through
`n+2`, matching its fast-finality design. Sonic, Flare, and HyperEVM document
one-block or single-slot finality. Base and Ethereum values are deliberate
trading-liveness choices, not L1 economic finality; full Ethereum and Base L1
finality would serialize this runtime for roughly fifteen minutes. Citrea uses
one descendant as a shallow L2 receipt check; Bitcoin-anchored settlement is a
different, much slower boundary. These values remain release inputs to approve,
and every in-flight action retains the exact value used when it was signed.

The BSC Chainstack stream can deliver a filtered log after the following raw
head. Both BSC wrappers therefore use a 150 ms head-emission grace while
forwarding logs immediately. Status output reports late-log count and maximum
observed delay; keep the smallest value supported by long-run evidence. This
setting consumes no additional RPC calls and must not be applied globally.

Flare uses dRPC for canonical transport, but pre-deployment exact simulation
uses Ankr because the tested dRPC endpoint rejects contract state overrides.
Re-evaluate ordinary dRPC calls after deployment rather than assuming the
transient limitation applies to deployed mode.

HyperEVM is a special provider case. Its official RPC supports contract-state
reads only at `latest` and has no WebSocket JSON-RPC, so it cannot back a
coherent pinned snapshot or canonical collector. Use Chainstack's default
`/evm` endpoint as HTTP primary, `/nanoreth` as a cold HTTP fallback, and its
`/evm` WSS endpoint for canonical heads and logs. The Info API is HyperCore-only
and is not part of this runtime. The 2026-09-17 probe confirmed coherent reads
at least 1,000 blocks behind head; the fixed-state 21-market batch passed.
The Chainstack endpoint may embed EVM revert bytes in its error message instead
of a structured data field. The shared exact adapter decodes either shape so a
reviewed contract rejection remains a negative quote rather than an RPC outage.

The following 120-second canonical smoke committed blocks 46,092,166 through
46,092,291 with zero gaps, errors, reloads, route failures, or HTTP failures.
It used 159 HTTP calls and 306,483 WSS bytes. A later 65-block exact smoke kept
USDC→WHYPE locally positive throughout and completed nine fresh transaction
estimates plus 56 cached observations. Every candidate became negative after
gas, so the final exact call was correctly skipped. The run used 30 exact RPC
calls, with zero errors, gaps, reloads, or transactions.

A later 6,542-block HyperEVM run produced 2,707 auditable locally positive
observations. Of those, 653 hit the Vault's temporary deposit guards. A pinned
trace proved that `DTL` originates from the Vault's same-block source-price
hysteresis check, and the local Vault model reproduces that state. The collector
now records the guard as a market-local skip before route or exact work. A
replacement 624-block, 21-market smoke recorded 317 such skips, 260 fresh exact
audits, zero exact failures, zero gaps, and no restart. Keep preflight enabled
until longer evidence covers the remaining local/exact failure classes; direct
mode is not approved from economic profitability alone.

Citrea has no Multicall3 deployment and neither tested free endpoint provides a
usable standard `newHeads` subscription. Its canonical source therefore polls
heads over HTTP and fetches four shared log filters per new block; direct pinned
calls use JSON-RPC batching. The official `rpc.mainnet.citrea.xyz` endpoint is
primary and `rpc.citreascan.com` is the cold fallback. Both passed the complete
seven-market fixed-state batch on block 12,747,187 and separate 60-second live
smokes on 2026-09-17. Each smoke committed 30 blocks and 210 market evaluations
with zero RPC errors, gaps, reloads, or route failures. Official RPC used 117
physical HTTP payloads for 1,615 logical calls with a 2.60-second bootstrap;
CitreaScan used 115 for 1,614 with a 3.06-second bootstrap. Neither interval had
a relevant market log or locally profitable state. This proves functional
short-run capacity, not production latency or availability. Citrea is included
in the planned first launch wave.

All seven Citrea directions now have restricted two-hop exact execution and
local WCBTC gas pricing, including two paired-principal entry-swap routes. A
fixed-state full-path test at block 12,755,337 drove all seven through the real
Satsuma flash and swap path to the executor's economic guard. One route had
positive token profit before gas, four direct routes reverted `Unprofitable`,
and both entry routes hit the router minimum-output bound derived from repayment
and `minimumProfit`. Those are valid economic rejections rather than RPC or
route failures. Longer gas-inclusive economics and the low-latency transport
policy remain open.

Ethereum uses Chainstack for bounded fixed-state and canonical exact evidence.
Ten open directions share six Morpho principal assets and passed one coherent
block test across their Vault fee ownership, 13 unique exit pools, and principal
balances. A four-block, ten-market canonical smoke completed with zero errors,
gaps, reloads, route failures, or transactions. The current significant
catalog has 25 directions from $1k: nine closed directions remain in the weekly
watcher, one open `oneFUSE→FUSE` route requires a third-asset entry pipeline,
and five smaller open directions have no independent executable route. Current
PnL was not used as a coverage filter. The live exact profile uses a 45-second
head-silence guard: the generic 15-second guard produced false reconnects during
normal Ethereum block intervals and reloaded the complete portfolio.

All 10 directions now have direct or two-hop immutable execution and local WETH
gas pricing. At block 25,997,900 the coherent source/exit/principal batch and all
10 full executor calls passed. Calls either executed or stopped at a router or
executor minimum-output/profit guard; none failed on route identity, callback,
repayment, or token compatibility. The Pancake V3 hop uses its Router02 ABI,
which this proof caught before deployment.

Ink's five directions passed a coherent fixed-state batch, full executor calls,
and a pinned fork through the official QuickNode-backed public HTTP endpoint.
The Slipstream exits use the router for the pools' legacy factory; constructor
validation now pins `router.factory()` to `pool.factory()` so a router from the
new factory fails before execution. A 61-block, five-market exact-profile smoke
over the official public WSS recorded zero gaps, errors, reloads, or route
failures. No locally profitable state appeared, so it exercised transport and
local modeling rather than a gas-inclusive exact candidate. The Gelato primary
returned HTTP 403 from the development environment. Public transport remains an
availability and disclosure tradeoff, but it is no longer a structural execution
gap.
Two additional XAUt0 directions, about $18.2k together, have only their source
XAUt0/USD₮0 pool and therefore no independent exit. They remain documented but
outside the executable descriptor batch.

Base paired-principal coverage uses one local optimizer and one restricted
executor for `principal → deposit token → ICHI → principal`. Two descriptor
smokes covered 14 new directions for 30 and 31 blocks with zero errors or route
failures. A later 312-block exact smoke exercised the first 53 bindings with
zero gaps, errors, or exact failures; the reversible WOLF route remained
gas-positive in all 312 observations. The 57-constructor read-only deployment
probe also completed at one pinned block without sending a transaction. Compact
earlier evidence is in
`../research/artifacts/experiments/atomic-vault-search/20260917-base-entry-swap-smoke-summary.json`.

## Bounded runs and output

Base pending output is exclusive and refuses to overwrite an existing file:

```bash
SHADOW_DURATION_SECONDS=300 \
SHADOW_OUTPUT_FILE=runtime/base-pending-smoke.jsonl \
npm run collect:shadow
```

Canonical collectors append inside a directory, so always choose a new one:

```bash
SHADOW_DURATION_SECONDS=3600 \
SHADOW_OUTPUT_DIRECTORY=runtime/sonic-hour-01 \
npm run collect:shadow:sonic
```

Pending JSONL ends with `kind=summary`. A canonical directory contains the main
`shadow.jsonl` or compressed equivalent, `status.jsonl`, and `errors.jsonl`.
Outputs redact RPC URLs and keep only endpoint roles/indexes. `runtime/` and
`runs/` stay ignored; evidence worth retaining moves to `../research`.
Exact observations retain preparation, gas-estimation, and final-call latency
already measured by the adapters; recording them adds no RPC work.

A closed Vault limit is a normal market-local skip. Gap, reorg, unknown event,
incomplete tick window, inconsistent block identity, model failure, or exhausted
reconnect policy requires recovery or a fail-closed stop. Positive local or
exact shadow output is evidence only.

## Selectel atomic-arbitrage host

Atomic-arbitrage shadows and future execution preparation use the dedicated
Selectel host `135.106.219.153`. The legacy shared host `135.106.167.202` runs
unrelated applications and must not receive atomic-arbitrage containers, files,
timers, or releases. The CEX–DEX bot uses a different host and runbook.

Connect with the workstation key explicitly:

```bash
ssh -i /Users/cvv/.ssh/vocabulary_selectel \
  -o BatchMode=yes -o ConnectTimeout=20 \
  root@135.106.219.153
```

The host accepts root administration by public key only. Password and keyboard-
interactive SSH authentication are disabled in
`/etc/ssh/sshd_config.d/10-atomic-key-only.conf`; validate a new key-authenticated
session after any SSH configuration change before closing the existing one.

The project root is `/opt/atomic-arbitrage-shadow`; secrets remain below its
`env/`, runs below `runs/`, and release material below `releases/`. The host has
2 vCPU, 4 GiB RAM, a 50 GiB local disk, Docker, and intentionally no host
Node/npm. A 2 GiB low-swappiness swap file is an emergency OOM barrier, not
normal collector capacity. Build, test, and run through the release image.
Discover current containers by the `atomic-` prefix instead of a remembered
mutable name.

Run long-lived collectors with `node` as the container command, not through an
`npm run` wrapper, so Docker stop signals reach the collector and it can write
its final status and close compressed output cleanly.

Treat each release as one coherent source snapshot. Do not copy a newer script
alone onto an older release when its imports may have changed; either stage the
complete current tree or apply only the reviewed local diff and run its focused
test in the image. Containers run as UID/GID `1000`; create a manual run
directory with mode `0700` and that ownership before starting the container.

`atomic-weekly-coverage-watch.timer` performs the cold coverage check every
Monday at `03:17 UTC`. One run checks Base, BSC, Hedera, Celo, Polygon, Linea,
Nibiru, Ethereum, Flare, and Flow Vault limits plus the Sonic Balancer dependency.
Each network uses one latest-block read and one Multicall, with no WSS or block
loop. Results live below `watch/`. A non-closed result requires manual review;
the watcher never enables a market automatically. Superseded per-network daily
timers remain disabled.

Start with bounded diagnostics and never print a container's full environment:

```bash
date -Is
docker ps -a --filter name=atomic- \
  --format 'table {{.Names}}\t{{.Status}}\t{{.Image}}' | head -n 30
docker system df
du -sh /opt/atomic-arbitrage-shadow/runs
```

A running container is not evidence of health; inspect bounded recent logs and
the last status/error records. Historical combined runs contain several network
subdirectories: select `runs/<run-id>/<network>/status.jsonl` explicitly and
check its `observedAt` and `kind`, not the first matching path. Before deleting
anything, verify that the exact container is stopped, its final status exists,
and retained evidence is already in `../research`. Remove only that named
stopped container. If no build is running, unused build cache older than seven
days may be pruned with:

```bash
docker builder prune --force --filter until=168h
```

Never run `docker system prune`, `docker image prune -a`, or any volume prune on
the shared host. Never remove non-atomic resources, images used by running
containers, database volumes, or unresolved runs merely to recover space.
