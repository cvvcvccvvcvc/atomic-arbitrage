# Execution safety

Read this when changing an executor ABI, callback, allowance, profit gate,
transient/full simulation, exact auditor, durable action state, or future
submission path.

## Final-balance invariant

Every allowed transaction must finish with a settlement-token balance at least
equal to principal plus integer `minimumProfit`, or revert the entire operation.
The settlement token is the deposit token for a direct route and the paired
token borrowed from Morpho for an entry-swap route. The route restores the
starting non-settlement-token and Vault-share balances before returning profit.

Gas is paid separately. The caller must include conservative gas cost and the
required net floor in `minimumProfit` while independently capping transaction
fee fields.

## Restricted executors

| Executor | Funding and route boundary |
|---|---|
| `AtomicIchiPancakeExecutor` | Operator principal; fixed Base Vault/Pancake route |
| `AtomicIchiPancakeMorphoExecutor` | Fixed Base Morpho callback; same route |
| `AtomicIchiMorphoV3Executor` | Typed immutable configuration; one Morpho and one immutable direct or reversible entry-swap route with at most two hops across reviewed V3, Router02, Slipstream/Ramses, Solidly-compatible, standard or fee-on-transfer Uniswap V2, and Algebra Integral venues |
| `AtomicIchiMorphoV3Hyper*Executor` | HyperEVM-only compact Morpho/ICHI executors split by reviewed router, Solidly, and Algebra route families so each deployment fits the chain's 3m gas limit; they retain the same callback, repayment, final-balance, pause, and recovery boundary |
| `AtomicIchiPoolFlashExecutor` | One immutable V3, Algebra, Aave V3, or zero-fee ERC-3156 lender, one Vault, and either at most two immutable direct exits or one reversible immutable two-hop Algebra Integral entry/exit path |

Chain, Vault, token, lender, pool, and router identities are bound in bytecode
or typed constructor configuration. Execution does not accept arbitrary target,
recipient, token path, callback, or router calldata.

Allowances are exact and limited to the expected counterparty, then cleared.
Callbacks verify caller, phase, context identity, principal, and fee. Aave also
binds the borrowed asset and initiator, checks the live configured premium, and
leaves an exact pull allowance that must return to zero. ERC-3156 additionally
requires the standard callback result, binds initiator/token/amount, and rejects
any nonzero live fee before and during execution. A new
venue, lender, callback family, or recovery mechanism requires a fresh review.

## Preflight and direct execution

Local quotes only select candidates. Every submitted route still executes the
restricted contract's funding callback, Vault deposit/withdrawal, swaps,
repayment, allowance cleanup, and final balance assertion. The launch policy
chooses one of two off-chain gates per market:

- `required`: perform one fresh `eth_call` over the exact calldata and reviewed
  gas limit before signing, after the local profit covers priced gas plus the
  market's positive `minimumNetProfitBaseUnits`;
- `disabled`: build the same calldata directly from reviewed static gas, fee,
  and token-profit bounds, without a route `eth_call`.

Preflight is the default. Direct mode must be named explicitly in the private
policy and must include a positive `minimumProfitBaseUnits`; on Base, Ink, and
Citrea it also requires a reviewed positive `additionalNativeFeeUpperBoundWei`
for the network fee outside execution gas. Changing the mode or either bound
invalidates an intent before signing. Both modes retain the executor's
atomic repayment and final-balance checks.
An armed required-preflight market needs its own reviewed net-profit floor.
Final authorization checks that the encoded contract floor still covers the
audited settlement-token gas bound plus the current policy's net floor, including
after a policy edit or queue restart. A missing bound fails closed. Direct mode
does not interpret `minimumNetProfitBaseUnits`; its static gross floor is a
separate policy that needs its own economic review before use.

The required call uses the reviewed gas limit as a spend ceiling. If a route
exhausts that explicit ceiling, its preflight is a rejected opportunity, so
other markets in the batch remain eligible. A provider rate limit, timeout, or
unrecognized RPC failure still aborts preparation; it is not silently treated
as an economic rejection. A ceiling below some profitable route states can
lose those opportunities and must be reviewed as an explicit coverage choice.

The adapter recognizes the bounded-call failures observed in a read-only
22,000-gas token-balance probe on 2026-09-23: BSC and Flare returned code `-32000`
`out of gas`; Base, HyperEVM, Citrea, Ethereum, and Ink returned code
`-32003` `out of gas: gas required exceeds: <limit>`; Sonic returned code
`-32000` `execution unsuccessful`. The numbered form is accepted only when
the reported limit equals the requested one. Unknown messages still fail as
RPC errors, and this bounded-call classification does not apply to gas
estimation.
Confirmed exhaustion is recorded as `exact-gas-limit-exceeded` so later
calibration can distinguish it from a contract revert. Sonic's generic reply
remains `exact-execution-reverted` because it does not identify the cause.

Before deployment, transient simulation may create the immutable executor with
state override and invoke it in one bundle. Deployment gas in that bundle is a
simulation cost, not execution gas for future economics. After deployment, the
same interface must bind the address to the reviewed runtime hash, owner, and
operator, then pass a fresh call without state overrides. A transient audit is
pre-deployment evidence; it is never submit-ready evidence.

In preflight mode, any change to calldata, state fingerprint, block context,
fee bounds, deadline, or gas policy invalidates the previous simulation.

A pinned canonical audit is reproducible economic evidence, but the canonical
assembler intentionally closes a block only after observing its child. It is
therefore never submit-ready by itself. A future sender must take the selected
candidate on a newly read latest or pending block. Required mode calls the
auditor with `forceFresh`; direct mode asks the same auditor to encode reviewed
deployed-executor calldata without executing the route in RPC. An intent may be
built only while that block identity is still current. If the head changes, the
caller must prepare again. The executor profit floor protects principal in both
modes; preflight additionally avoids failures the local model did not predict.

Any route with an on-chain dynamic pool fee also requires a fee read pinned to
the current canonical block before its local plan is published. The collector
batches those reads across the whole chain. Execution refuses a configuration
that permits carrying a dynamic fee across blocks, because a stale fee can turn
a local positive into an on-chain `Unprofitable` revert even when every other
part of the local model is exact.

## Exact-audit boundaries

The canonical Morpho/V3 auditor evaluates only an explicit immutable binding.
Current bindings cover all 57 Base descriptors, all 21 reviewed HyperEVM
routes, and all 10 Ethereum routes. Base has 44 direct-principal and 13
paired-principal entry-swap bindings; the latter reverse the same one- or
two-hop route after the Vault cycle and settle profit in the borrowed paired
token. HyperEVM includes two direct Algebra Integral directions and
one sequential Algebra Integral → Project X route; both hops are bytecode- and
token-pair-bound, while one final settlement-token profit floor protects the full
atomic cycle.
Base includes fee-keyed V3, Aerodrome Slipstream, direct Solidly-compatible,
Uniswap V2/Router02, direct Algebra Integral, and three two-hop bindings. The
VIRTUAL/CEO binding uses the router's fee-on-transfer entry point and verifies
the received balance rather than trusting a returned quote.
Four HyperEVM Solidly-compatible pairs are pinned by code, token pair, and stable
flag and execute directly without a router allowance. Three Ramses stablecoin
routes bind the official router runtime and live tick spacing, and price native
gas through already-modeled Project X pools. Gas pricing covers all 57 Base
bindings. Markets whose Vault pair lacks WETH use a separate reviewed direct or
two-hop WETH pricing route inside the same coherent local replica. This includes
the direct USDC exits, VVV through USDC, and cbBTC for the KIBBLE two-hop exit.
It also covers all 21 HyperEVM routes and all 10 Ethereum routes. Ethereum
includes direct and two-hop Uniswap V3, Router02, Sushi V2, Pancake V3
Router02, and Uniswap V2 exits. A locally superior unsupported route is
recorded but cannot trigger exact audit. Base and Ink price the OP Stack L1
data and operator fee upper bounds alongside execution gas through the pinned
gas-price oracle; token conversion uses the coherent local pool state.

The Flare auditor creates the immutable pool-flash executor through state
override. It converts native gas to the deposit token using a reviewed local
route or a fresh pinned FTSO price. Exact RPC is used only after a local
gas-inclusive gate.

The BSC pool-flash profile binds all seven reviewed portfolios to the reviewed
Aave V3 Pool. Six use the legacy deadline-style Pancake V3 router; THE/USDT
uses its bytecode- and token-bound Thena V2 Solidly-compatible pair directly.
Every route has local WBNB gas pricing. Aave's premium is rounded upward to
match the live Pool exactly. One pinned BSC fork completed the full Aave
callback, Vault cycle, Pancake swap, repayment, allowance cleanup, and positive
final-balance gate; a later fixed-state batch drove all seven routes through
their economic boundary.

The Sonic profile binds all 24 routes to their asset-specific zero-fee Silo
lenders. Direct exits cover the reviewed Shadow V3 tick-spacing router,
bytecode- and token-bound SwapX V2 Solidly-compatible pairs, and Balancer V2
weighted/Gyro pools through the reviewed Vault. Three sequential routes combine
a SwapX Algebra hop with a Shadow V3 or DeFive V2 hop and require the
intermediate balance and both allowances to return to their starting state.
Shadow's Ramses-derived router exposes a pool deployer rather than the
Aerodrome-style `factory()` method. Its immutable binding therefore pins the
router bytecode, official pool deployer, official factory, token pair and tick
spacing, and requires the factory lookup to return the configured pool.
Every route has local wS gas pricing. All 24 fixed-state calls reached execution
or the economic profit guard; the three mixed routes also passed a pinned fork.
A separate pinned fork completed the real Silo callback, ICHI cycle, Shadow
swap, repayment, allowance cleanup, and positive profit gate. A 27-block live
smoke had zero gaps or failures and one exact audit reused for 26 unchanged
blocks.

The Citrea profile binds five ordinary deposit-principal directions and two
paired-principal entry-swap directions to their one-bp Satsuma flash pool and
an immutable two-hop Algebra Integral route. The
executor stores both intermediate-token and custom-pool-deployer identities as
immutables and pins the router runtime hash. The reviewed router then derives
the two pools from those values; this avoids dynamic storage that a transient
state-override deployment cannot materialize. A pinned RPC test completed the
real flash callback, Vault cycle, repayment, and economic guard for all seven
routes. The exact-audit admission boundary uses the planner's canonical
`direct-deposit` and `entry-swap` strategy labels; an unknown label is rejected
before any RPC execution. One direct route produced positive token profit
before gas; the other direct routes reached `Unprofitable`, while the
unprofitable entry routes were
rejected by the router minimum-output bound derived from repayment and
`minimumProfit`. Gas is priced locally through the configured WCBTC route.
Citrea's `eth_estimateGas` and `eth_estimateDiffSize` binary searches can reach
the executor's economic guard at an artificially low gas limit and report a
false revert even though a block-capped call succeeds. Citrea exact audit uses
one block-capped `muxTracer` execution instead. Its call trace supplies gas and
return data; its prestate trace supplies all touched accounts and storage. The
fee calculation deliberately treats every touch as a state change, every
account as contract-sized and newly indexed, then applies Citrea's published
discount/compression formula and the block's `l1FeeRate`. This is an upper
bound for the separate L1 state-diff fee, which is added to EVM gas before the
deposit-token profit floor is derived. A reviewed production gas cap still
runs this trace because Citrea's L1 fee depends on the executed state diff.

The Ink profile binds all five directions to asset-specific Slipstream flash
pools and a single direct Uniswap V3 Router02 or Slipstream exit. Uniswap's
Router02 uses its no-deadline calldata shape. Slipstream bindings pin the
router runtime, tick spacing, token pair, and router factory; this prevents a
valid router for a different Slipstream factory from passing construction and
then reverting during the swap. WETH is the native-gas settlement asset, with
one reviewed auxiliary WETH/USD₮0 pool for the kBTC direction. The pinned
OP Stack fee-oracle call is part of both research and production-fresh exact
pricing; a reviewed direct-mode profit floor must also cover these fees.
Fixed-state calls and a pinned fork drove every path through flash, Vault,
exit, repayment, and the final economic guard.

Both profiles produce read-only evidence. A cached successful audit is never
authorization for a later transaction.

Research exact shadows estimate gas and then simulate the final calldata. The
estimate distribution is calibration evidence, not a required production
round trip. A production-fresh audit receives the armed market's reviewed gas
cap, prices that entire cap into `minimumProfit`, and performs one final
`eth_call` with the same gas limit and calldata that will be signed. An
out-of-gas result therefore fails before signing. The cap stays unset until the
long-run per-market distribution has been reviewed; ordinary shadows continue
to estimate rather than invent it. Direct mode uses that reviewed cap and its
policy token-profit floor but omits the final `eth_call`; compare both modes in
rehearsal and keep preflight where local/exact parity remains unexplained.

A deployed executor's verified runtime and immutable route binding are cached
inside one process. Runtime code cannot change, while a pause or operator
rotation is still enforced by the final executor call and therefore causes the
fresh simulation to revert. Transient state-override preparation is not reused
across a forced production-fresh check.

## Durable action and reconciliation

On-chain revert protects token principal but not gas or nonce state. A sender
must:

1. construct final calldata and fee bounds;
2. apply the market's configured gate: one fresh exact preflight or reviewed
   direct preparation;
3. sign exactly the resulting transaction;
4. durably store chain, sender, nonce, calldata identity, gas caps, and signed
   transaction hash before the first network effect;
5. submit through a reviewed transport;
6. block every later capital action until receipt or replacement is reconciled.

`FileActionGuard` implements only the durable identity boundary. It uses an
exclusive lease, temporary file, `fsync`, atomic rename, and directory `fsync`.
It fails closed on restart, corrupt state, unknown result, or occupied lease.
Age, timeout, or container PID is not proof that an unresolved action is safe to
clear. It never stores keys. The action record includes the exact signed bytes
so the same hash can make one bounded retry; the private state directory and
mode-`0600` file boundary are therefore part of key-adjacent operational
security.

`buildUnsignedExecutionIntent.js` owns the boundary between steps 2 and 3. It
accepts either a fresh, non-reused deployed-executor audit or direct evidence
prepared from reviewed policy on the current block. It freezes calldata and
gas and refuses fee caps above the amount protected by `minimumProfit`. It
creates no signature and performs no network effect.
`runCanonicalIchiExecutionRehearsal.js` reaches that same boundary with a
reviewed activation plan as its read-only policy. It performs the production
head, exact/direct, conflict, nonce, fee, policy, and worst-case native-balance
checks, then records only compact hashes and bounds. The process has no signer,
submitter, transaction queue, or signed bytes, and reports
`sendsTransactions=false`; it therefore cannot substitute for receipt and
restart reconciliation evidence.
`auditedTransactionFeePolicy.js` adds no RPC read:
legacy transactions use that protected gas price exactly; an EIP-1559 envelope
keeps it as `maxFeePerGas` and derives the affordable priority fee from the
same pinned block. A base fee above the audited budget fails closed.
Before signing, the operator-balance check reserves `gasLimit × maxFeePerGas`
plus the additional native network fee for every transaction in the nonce
batch. A fresh Base/Ink OP Stack audit carries the existing pinned oracle's L1
data/operator upper bound; Citrea carries its trace-derived state-diff bound.
Direct execution uses the reviewed static bound from the launch policy. The
OP Stack intent also refuses calldata whose serialized unsigned transaction
exceeds the size used for the L1 fee quote. The check adds no RPC calls beyond
the existing balance and audit reads. These fee bounds are estimates at the
audited state; subsequent base-fee or L1-fee changes still require an operator
balance margin.

`executionIntentActionService.js` owns the future steps 3–5. It verifies that a
signer changed only signature fields, recovers the reviewed operator, persists
the resulting transaction hash and exact signed bytes in private durable state
before calling the submitter, and requires the response to return that same
hash. If independent reads still show both the hash and nonce absent, the
runtime may resend those identical bytes once through the same submit endpoint;
it never rebuilds, reprices, or switches transport. A second timeout, an
advanced pending nonce, an unavailable pending nonce, invalid bytes, or a hash
mismatch remains durably unresolved for operator recovery. The canonical
collector can reach this boundary only through an explicitly injected handler;
all checked-in shadow entrypoints omit that handler and remain read-only.

`reconcileExecutionIntentAction.js` owns step 6. It checks chain identity and
the exact transaction hash first. If the account nonce was consumed by another
hash, it scans a bounded canonical range for that sender and nonce. Only the
original call, an identical-calldata fee replacement, or an explicit zero-value
self-cancellation can resolve automatically; any other replacement stays
blocked. A receipt must remain canonical for the configured confirmation depth.
A successful executor call must emit exactly one reviewed `Executed` event and
meet the persisted token-profit floor. Native gas cost and realized token profit
are stored separately because converting them later must use an explicit price
policy. On Base and Ink, finalization requires the receipt's L1 fee and reads
the actual operator fee from the OP Stack gas-price oracle at the included block;
both are added to execution gas for trade and deployment outcomes. A missing fee
or failed read leaves the durable action unresolved rather than understating
cost. This adds one RPC read per finalized action, not per shadow candidate.
On Citrea, the receipt's `l1DiffSize × l1FeeRate` is charged in native units;
both fields are required and recorded with the resulting L1 fee. Other chains
do not need an additional fee read. Missing or malformed receipt gas quantities
also leave the durable action unresolved; they are never interpreted as zero.
Required-preflight outcomes also retain predicted and realized token
profit, their delta, and gas-limit headroom; direct-mode outcomes leave the
prediction null. This measures whether preflight adds information without any
extra RPC call. `FileExecutionOutcomeStore` durably records the immutable result
before the action guard is cleared and is idempotent across a crash between
those two writes. Production reconciliation runs on every retained current-head
projection, including a block with no candidate, so a submitted action does not
depend on another profitable opportunity before its receipt is checked.
Confirmation depth is part of the persisted launch policy; first-wave values
still require operator approval.

The production entrypoint writes a private, append-only `prepared-intents.jsonl`
in its run output directory. Each prepared batch records the policy floor,
audited gas-token bound, local and exact token profit, audit and preparation
latency, selected route and funding, and compact skip reasons; a second event
records submitted hashes or the stopped tail. It excludes calldata, unsigned
bytes, and keys. Join submitted hashes to immutable `FileExecutionOutcomeStore`
receipts for realized profit and gas. The journal is analysis evidence, while
the durable queue and outcome store remain the recovery authority.

`executionOpportunityOrchestrator.js` defines the future effect order. It
reconciles the ordered queue before considering new work, reads the global
and market kill switches plus the durable failure count before spending
exact-RPC work, then prepares a compatible nonce batch. After signing, it
rechecks the current head and policy before each send under the queue lease;
a fresh disk read of outcomes closes the cross-process failure-circuit gap.
A changed head or authorization leaves the signed-only tail unsent while
keeping submitted identities durable for ordered reconciliation. Automatic
rebroadcast of an uncertain head also requires a currently armed market and
policy authorization. `FileExecutionLaunchPolicy` treats
a missing file as globally paused and rejects policy files accessible to group
or other users. An armed market is bound to chain, executor, runtime hash, gas
limit, fee cap, preflight mode, optional direct token-profit floor, and
consecutive-failure cap. `FileExecutionOutcomeStore`
derives that count from immutable finalized outcomes: success resets it,
revert increments it, and an explicit cancellation leaves it unchanged. The
same final policy read supplies the confirmation depth and bounded replacement
scan range that are persisted before submission; later configuration drift
cannot silently weaken reconciliation for an in-flight transaction. A changed
confirmation or replacement-scan setting between preparation and send stops
the unsent tail. The
required mode derives its floor from the gas-inclusive audit. Direct mode
requires an explicit fixed token-profit floor because it deliberately skips
that audit.

Policy activation is an explicit two-step boundary. `prepare:activation`
names the complete armed-market set and binds both the current policy and its
target into one review hash. `activate:execution` changes the policy only when
that exact hash is supplied and the source policy has not changed; replacement
is atomic and a retry after success is idempotent. This supports one-market
validation followed by the prepared launch wave without hand-editing a live
JSON policy. Applying an activation can enable real trades and therefore
requires the same explicit operator approval as a live submission.

`createExecutionOpportunityHandler` composes those owners into one callable
boundary. It still receives the signer, submitter, market auditor, and fee
policy as explicit dependencies; importing the runtime cannot discover a key
or enable execution. `collectCanonicalIchiShadow.js` accepts an execution
handler factory only as a programmatic argument. It evaluates one block's
markets in parallel. With that handler present, candidate search uses the
unsealed current canonical head while the ordinary child-sealed stream keeps
the replicas recoverable. Current-head candidates carry an explicit signal
mode and are rejected unless policy requires one fresh exact preflight; direct
mode remains available only to a future complete-state trigger. The handler
applies that gate once, avoiding a shadow audit followed by a duplicate
pre-sign audit. The handoff reconciles an unresolved queue even when the block
has no candidate. It submits nonconflicting candidates in nonce order, stops
the batch at the first unknown response or changed head/policy, and starts no
new batch until the earlier queue is reconciled.
Within a resource-conflict component, fresh preflight results denominated in
the same funding token choose the compatible set with the greatest combined
net profit after the reviewed gas bound. Different tokens or missing exact net
evidence retain the reviewed policy order and maximum-compatible-count rule;
the scheduler does not invent cross-token prices. Nonconflicting markets remain
eligible together, and the policy order still determines nonce order.
It runs in a separate latest-only lane: canonical state continues to advance
while fresh audit/submission is in progress, and at most the newest waiting
block replaces older unsent work. Every retained candidate is still re-audited
against the then-current head before signing. An execution-lane error disables
the handler and stops the runtime fail-closed.
`runCanonicalIchiExecution.js` is the separate production entrypoint that
supplies the factory. It requires a deployed manifest and absolute runtime
paths, and stores action state below a mode-`0700` directory scoped by chain.
A production process defaults to exactly the markets present in that manifest;
an explicit market list may narrow it but cannot introduce a descriptor with
no deployed executor. Full descriptor portfolios remain shadow-only, avoiding
production latency and RPC work for routes that cannot be submitted.
A missing launch-policy file remains a global pause. Shadow wrappers never
import this entrypoint. Fresh head/nonce reads, raw submission, receipt reads,
and replacement scanning do not share one failure domain. Reads and
reconciliation use the collector's provider-neutral retry/fallback client;
raw submission uses the single explicit `EXECUTION_SUBMIT_RPC_URL`.
Automatic submit fallback is absent because silently moving from a private
endpoint to a public one would disclose the transaction. The specialized exact
endpoint may fail without becoming the only reconciliation path.

The intended custody split is one cold owner and one dedicated hot operator.
The owner can pause, rotate the operator, and recover an accidental token only
while paused. The operator can call the restricted executor, pays native gas,
and receives successful token profit directly. `encryptedJsonExecutionSigner`
loads a mode-`0600` encrypted JSON keystore once, verifies its address against
the manifest operator, and exposes only transaction signing. The production
entrypoint reads its password from a separate absolute mode-`0600` file rather
than process environment. Both files stay outside Git.

Deployment manifests keep immutable constructor owner/operator addresses apart
from the currently expected owner/operator. This distinction is required after
a key rotation: constructor-data identity remains unchanged while the deployed
`operator()` value and signer move together. `prepare:owner-actions` produces a
wallet-neutral, unsigned call set for every executor in one chain manifest. Use
`pause` first for a compromised operator, then `set-operator` while execution
stays paused; that plan also carries the replacement manifest. `unpause` is a
separate reviewed action after every call and the replacement signer/manifest
have been verified. The tool never reads RPC, signs, batches through a specific
wallet, or submits.

`planExecutorDeploymentWave.js` applies the same rule to contract creation. It
pins the chain and block, reads the deployer's pending nonce, predicts every
sequential address, rejects occupied addresses, simulates each constructor,
adds a gas limit, and emits unsigned deployment data plus the exact manifest.
The plan must be regenerated if the nonce or launch state changes. Signed
deployment bytes are durable before the first send. After hash and nonce
reconciliation, one uncertain head may be resent once as the identical signed
transaction; a hash mismatch and every second unknown result stay blocked.

## Failure and disclosure boundary

Revert may lose gas, so gas caps and bounded failure policy are mandatory.
Unknown receipts and replacements are never cleared by timeout. Pause blocks
new executions; recovery outside an active action needs an explicit operator
boundary and review. `npm run pause:execution` atomically changes only the
global policy state to `paused`; a missing policy is already paused. It never
clears a pending action, so reconciliation continues after the stop. All
execution processes must mount the containing policy directory rather than a
single policy file: atomic replacement changes the inode, and a file-only bind
mount can otherwise keep a process on stale policy content.

Public deployment reveals bytecode and bindings, and inclusion reveals
calldata. Before the first public deployment, every intended launch market must
already have reviewed bindings, exact evidence, gas limits, monitoring,
reconciliation, and disabled-by-default activation. Any unexplained revert,
balance delta, or receipt stops the entire activation wave.

## Owners and checks

- Contracts: `contracts/AtomicIchiPancakeRoute.sol` and concrete executors.
- Simulation: `simulateTransientMorphoExecutor.js`,
  `simulateTransientMorphoV3Executor.js`, `transientRestrictedExecutor.js`,
  `prepareDeployedRestrictedExecutor.js`, and
  `simulateTransientPoolFlashExecutor.js`.
- Gas-inclusive exact gate: `evaluateGasInclusiveExactCandidate.js`.
- Fresh pre-sign gate: `prepareFreshUnsignedExecutionIntent.js` and
  `buildUnsignedExecutionIntent.js`; fee envelope:
  `auditedTransactionFeePolicy.js`.
- Auditors: `canonicalMorphoV3CandidateAuditor.js`,
  `canonicalPoolFlashCandidateAuditor.js`, the network-specific BSC/Flare
  bindings, and `baseMorphoCandidateAuditor.js`.
- Durable identity: `src/adapters/persistence/fileActionGuard.js`.
- Future sign/submit action: `executionIntentActionService.js`,
  `rawTransactionRpcSubmitter.js`, and `encryptedJsonExecutionSigner.js`
  (available only through the explicit production entrypoint).
- Receipt/replacement reconciliation: `reconcileExecutionIntentAction.js` and
  `fileExecutionOutcomeStore.js` (composed through the same handler).
- Arming and workflow order: `executionLaunchPolicy.js`,
  `fileExecutionLaunchPolicy.js`, and `executionOpportunityOrchestrator.js`.
- Runtime composition: `scripts/runCanonicalIchiExecution.js`; keyless
  production-boundary rehearsal:
  `scripts/runCanonicalIchiExecutionRehearsal.js`; ordinary
  `collectCanonical*Shadow.js` wrappers remain read-only.
- Immediate off-chain stop: `pauseCanonicalExecution.js` and
  `pauseFileExecutionLaunchPolicy`.

Run `npm run lint`, `npm run test:shadow`, `npm run test:chain`, and the exact
fork test for every affected executor. Passing them does not change the release
status in `readiness.md` automatically.
