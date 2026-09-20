# Project map

Read this file when the owning module is unclear or a change crosses multiple
layers. It maps tasks to stable entry points and focused checks; it is not an
inventory of every file.

## Runtime shape

```text
market descriptor + RPC/WSS adapters
                 ↓
coherent Vault, source, exit, and funding snapshots
                 ↓
pure integer quote, sizing, and route selection
                 ↓
state fingerprint + candidate
                 ↓
policy-selected fresh preflight or reviewed direct intent
                 ↓
durable sign/submit/reconcile boundary
```

The dependency direction is deliberate:

- `src/domain/` performs deterministic integer math and state transitions. It
  does not read RPC, persist state, sign, or submit.
- `src/app/services/` coordinates replicas, planners, and exact auditors.
- `src/adapters/` owns RPC/WSS, EVM decoding, snapshot loading, simulation, and
  durable local persistence.
- `src/config/` owns current network and market identities.
- `scripts/` wires bounded probes, collectors, and checks.
- `contracts/` owns the on-chain final-balance boundary.

## Directory responsibilities

| Path | Responsibility |
|---|---|
| `contracts/` | Restricted executors and protocol interfaces |
| `src/domain/` | Curves, Vault math, sizing, funding selection, and pure transitions |
| `src/app/services/` | Coherent replica sets, candidate planning, coordinators, exact audits |
| `src/adapters/base/` | Base pending/Flashblocks transport and Morpho simulation |
| `src/adapters/evm/` | Shared loaders, decoders, canonical transport, fee reads, simulation |
| `src/adapters/flare/` | Flare FTSO pricing boundary |
| `src/adapters/persistence/` | Fail-closed durable action identity |
| `src/config/markets/` | Immutable market descriptors and provider roles |
| `scripts/` | Process entry points; no domain policy should originate here |
| `test/` | Unit, integration, historical-fork, and negative-path evidence |

Exact market inventories belong to `src/config/markets/index.js`, command
definitions to `package.json`, and network configuration to Hardhat/config
files. Do not copy those mutable lists into documentation.

## Task routes

| Task | Start in code | Focused tests |
|---|---|---|
| change final-balance or Vault/Pancake execution | `contracts/AtomicIchiPancakeRoute.sol`, then the concrete executor | `AtomicIchiPancakeExecutor.chain.js`, affected owned/Morpho fork tests |
| change pool-flash callback, direct split, or Algebra two-hop execution | `contracts/AtomicIchiPoolFlashExecutor.sol` | `AtomicIchiPoolFlashExecutor.fork.js`, `CitreaPoolFlashExecutor.rpc.js`, `PoolFlashSimulation.js` |
| change ICHI valuation or rounding | `src/domain/ichiImmediateExit.js`, `src/domain/ichiVaultState.js` | `IchiImmediateExit.js`, `IchiVaultState.js`, relevant fork parity test |
| change deposit sizing | `src/domain/ichiDepositOptimizer.js`, `src/app/services/planLocalIchiPancakeCandidate.js` | `IchiDepositOptimizer.js`, `LocalIchiPancakePlanner.js` |
| add or change an exit curve | matching module in `src/domain/`, then its snapshot/decoder adapter | matching state/quote test and a real-router or fork parity test |
| change funding selection or capacity | `src/domain/flashFundingSelector.js`, EVM capacity readers | `FlashFundingSelector.js`, `FlashFundingCapacities.js`, `MorphoPrincipalCapacities.js` |
| change Vault or exit replication | `ichiVaultReplica.js`, `ichiExitMarketReplicaSet.js`, matching `*ReplicaSet.js` | matching replica/state tests; `SharedSnapshotLoader.js` when loads are shared |
| change canonical assembly or recovery | `canonicalBlockAssembler.js`, `loadCanonicalGapBackfill.js`, canonical WSS adapters | `CanonicalBlockAssembler.js`, `CanonicalGapBackfill.js`, `CanonicalLogsWebSocketSource.js` |
| change Base pending projection | `scripts/collectPendingMorphoShadow.js`, `pendingReceiptIchiShadowCoordinator.js`, Base adapters | pending coordinator/projection and filtered receipt tests via `npm run test:shadow` |
| change multi-market canonical shadow | `scripts/collectCanonicalIchiShadow.js`, `exactAuditProfile.js`, replica factories, market descriptors | market batch tests plus `npm run test:planner` and `npm run test:shadow` |
| change shadow calibration analysis | `canonicalShadowAnalysis.js`, `scripts/analyzeCanonicalShadow.js` | `CanonicalShadowAnalysis.js` |
| change direct Morpho/V3 exact audit | `canonicalMorphoV3CandidateAuditor.js`, `morphoV3ExecutorBindings.js`, restricted-executor simulation and manifest binding | `CanonicalMorphoV3CandidateAuditor.js`, `MorphoV3Simulation.js`, `DeployedRestrictedExecutor.js`, `ManifestDeployedExecutor.js`, `MorphoV3ExecutorBindings.js` |
| change legacy Base exact audit | `src/app/services/baseMorphoCandidateAuditor.js`, transient Morpho simulation | `BaseMorphoCandidateAuditor.js`, `PendingMorphoSimulation.js` |
| change Flare exact audit | `flarePoolFlashCandidateAuditor.js`, pool-flash simulation, FTSO reader | Flare auditor/reader tests and `npm run test:flare:fork` |
| change Citrea exact audit | `citreaPoolFlashCandidateAuditor.js`, `citreaReviewMarkets.js`, wrapped-native gas pricer, pool-flash simulation | `CitreaPoolFlashCandidateAuditor.js`, `DirectWrappedNativeExecutionGasPricer.js`, `npm run test:citrea:rpc` |
| change Ink exact audit | `inkPoolFlashCandidateAuditor.js`, `inkReviewMarkets.js`, wrapped-native gas pricer, pool-flash simulation | `InkPoolFlashCandidateAuditor.js`, `npm run test:ink:rpc`, `npm run test:ink:fork` |
| change pre-sign, submission, or reconciliation safety | `prepareFreshUnsignedExecutionIntent.js`, `buildUnsignedExecutionIntent.js`, `executionIntentActionService.js`, `reconcileExecutionIntentAction.js`, persistence adapters | `FreshUnsignedExecutionIntent.js`, `UnsignedExecutionIntent.js`, `ExecutionIntentActionService.js`, `ExecutionIntentReconciliation.js`, `FileActionGuard.js` |
| change transaction fee envelope | `auditedTransactionFeePolicy.js`, `prepareFreshUnsignedExecutionIntent.js`, `buildUnsignedExecutionIntent.js` | `AuditedTransactionFeePolicy.js`, `FreshUnsignedExecutionIntent.js`, `UnsignedExecutionIntent.js` |
| change signing or raw transaction transport | `encryptedJsonExecutionSigner.js`, `rawTransactionRpcSubmitter.js`, then endpoint policy in `docs/readiness.md` | `EncryptedJsonExecutionSigner.js`, `RawTransactionRpcSubmitter.js`, `ExecutionIntentActionService.js` |
| change production execution composition | `scripts/runCanonicalIchiExecution.js`, then collector injection in `collectCanonicalIchiShadow.js` | `CanonicalExecutionRuntime.js`, `ExecutionOpportunityOrchestrator.js`, then `npm run test:shadow` |
| change immediate off-chain stop | `pauseCanonicalExecution.js`, `pauseFileExecutionLaunchPolicy` | `FileExecutionLaunchPolicy.js` |
| change arming, kill switch, failure circuit, or execution workflow order | `executionLaunchPolicy.js`, `executionOpportunityOrchestrator.js`, `fileExecutionLaunchPolicy.js`, `fileExecutionOutcomeStore.js` | `ExecutionLaunchPolicy.js`, `ExecutionOpportunityOrchestrator.js`, `FileExecutionLaunchPolicy.js`, `FileExecutionOutcomeStore.js` |
| change deployment preparation, submission, reconciliation, or manifest release | `reviewedExecutorDeploymentPlans.js`, `planExecutorDeploymentWave.js`, `executorDeploymentWave.js`, `prepareExecutorDeploymentBatch.js`, `executorDeploymentActionService.js`, `reconcileExecutorDeploymentAction.js`, `finalizeExecutorDeploymentManifest.js`, `executorDeploymentWaveOrchestrator.js`, deployment scripts | `ReviewedExecutorDeploymentPlans.js`, `ExecutorDeploymentWave.js`, `PrepareExecutorDeploymentBatch.js`, `ExecutorDeploymentActionService.js`, `ExecutorDeploymentReconciliation.js`, `FinalizeExecutorDeploymentManifest.js`, `ExecutorDeploymentWaveOrchestrator.js`, `RunExecutorDeploymentWave.js` |
| add a market descriptor | analogous files in `src/config/markets/` and `index.js` | network batch test, model parity, then bounded canonical smoke |
| change RPC role/fallback resolution | `src/config/configuredRpcUrls.js`, `rpcEndpointRetryPlan.js`, reconnect adapters | `RpcEndpointConfiguration.js`, reconnect/source tests |

Use the narrowest named tests while iterating. Before finishing a cross-layer
change, run the package script that owns the affected boundary.

## Entry-point flows

### Canonical shadow

`collectCanonicalIchiShadow.js` loads one network's descriptors, shares
snapshots for repeated pools/lenders, assembles canonical blocks, commits a
coherent market generation, plans candidates, and optionally invokes an exact
auditor. Network wrapper scripts select reviewed descriptor batches; they must
not introduce alternate domain semantics. The reusable runner has one explicit
execution-handler injection point; ordinary wrappers pass none. In execution
mode the handler sees locally profitable candidates after the whole block is
evaluated and owns the configured preflight/direct gate. It reconciles pending
identity first and serializes effects within the chain.

### Base pending shadow

`collectPendingMorphoShadow.js` receives a filtered market signal, hydrates the
full receipt and pending prefix, applies the receipt atomically to a canonical
parent, runs the local planner, and invokes exact Morpho simulation only when
policy requires it. The full-transaction stream is a diagnostic comparison,
not the default transport.

### Execution

Concrete contracts reuse a narrow route or pool-flash implementation. Off-chain
auditors must model only routes the selected contract can execute; a better
unsupported local route is not executable profit.

## Where not to add behavior

- Do not put address-specific branches in domain models or generic collectors.
- Do not make scripts a second implementation of curve, Vault, or safety logic.
- Do not infer an executable route from a descriptor alone. Contract bindings
  and the explicit preflight/direct launch policy are separate gates.
- Do not repair a gap, reorg, unknown event, or incomplete tick window by
  extrapolation. Reload or fail closed.
