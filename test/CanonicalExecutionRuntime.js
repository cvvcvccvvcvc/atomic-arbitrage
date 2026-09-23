import { expect } from "chai";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  configureCanonicalExecutionNetwork,
  createFileBackedExecutionHandler,
} from "../scripts/runCanonicalIchiExecution.js";
import {
  configureCanonicalExecutionRehearsal,
  createFileBackedExecutionRehearsalHandler,
} from "../scripts/runCanonicalIchiExecutionRehearsal.js";
import {
  jsonExecutionLaunchActivation,
  prepareExecutionLaunchActivation,
} from "../src/app/services/executionLaunchActivation.js";

describe("canonical execution runtime", function () {
  let directory;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-runtime-"));
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("defaults production work to the deployed manifest markets", async function () {
    const manifestPath = path.join(directory, "manifest.json");
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        chainId: 8_453,
        ownerAddress: "0x3000000000000000000000000000000000000003",
        operatorAddress: "0x4000000000000000000000000000000000000004",
        executors: [
          {
            marketId: "base-usdc-weth",
            artifactName: "AtomicIchiMorphoV3Executor",
            executorAddress: "0x5000000000000000000000000000000000000005",
            runtimeHash: `0x${"11".repeat(32)}`,
            deploymentDataHash: `0x${"22".repeat(32)}`,
          },
        ],
      }),
      { mode: 0o600 },
    );
    const environment = {
      EXECUTION_NETWORK: "base",
      BASE_CHAINSTACK_RPC: "https://base.example",
      BASE_CHAINSTACK_WSS: "wss://base.example",
      SHADOW_EXECUTOR_MANIFEST_FILE: manifestPath,
      SHADOW_OUTPUT_DIRECTORY: path.join(directory, "output"),
      EXECUTION_STATE_DIRECTORY: path.join(directory, "state"),
      EXECUTION_POLICY_FILE: path.join(directory, "policy.json"),
      EXECUTION_KEYSTORE_FILE: path.join(directory, "operator.json"),
      EXECUTION_KEYSTORE_PASSWORD_FILE: path.join(directory, "password"),
      EXECUTION_SUBMIT_RPC_URL: "https://submit.example",
    };
    const profile = configureCanonicalExecutionNetwork({ environment });
    expect(profile.chainId).to.equal(8_453);
    expect(environment).to.include({
      SHADOW_EXACT_AUDIT_PROFILE: "canonical-morpho-v3",
      SHADOW_EXACT_RPC_URL: "https://base.example",
      BASE_CANONICAL_RPC_URL: "https://base.example",
      BASE_CANONICAL_WSS_URL: "wss://base.example",
      SHADOW_DURATION_SECONDS: "0",
      SHADOW_CANONICAL_HEAD_DELAY_MS: "100",
    });
    expect(environment.SHADOW_MARKET_IDS).to.equal("base-usdc-weth");
  });

  it("rejects an explicit production market absent from the manifest", async function () {
    const manifestPath = path.join(directory, "manifest.json");
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        chainId: 8_453,
        ownerAddress: "0x3000000000000000000000000000000000000003",
        operatorAddress: "0x4000000000000000000000000000000000000004",
        executors: [
          {
            marketId: "base-usdc-weth",
            artifactName: "AtomicIchiMorphoV3Executor",
            executorAddress: "0x5000000000000000000000000000000000000005",
            runtimeHash: `0x${"11".repeat(32)}`,
            deploymentDataHash: `0x${"22".repeat(32)}`,
          },
        ],
      }),
      { mode: 0o600 },
    );
    let failure = null;
    try {
      configureCanonicalExecutionNetwork({
        environment: {
          EXECUTION_NETWORK: "base",
          BASE_CHAINSTACK_RPC: "https://base.example",
          BASE_CHAINSTACK_WSS: "wss://base.example",
          SHADOW_MARKET_IDS: "base-cbbtc-weth",
          SHADOW_EXECUTOR_MANIFEST_FILE: manifestPath,
          SHADOW_OUTPUT_DIRECTORY: path.join(directory, "output"),
          EXECUTION_STATE_DIRECTORY: path.join(directory, "state"),
          EXECUTION_POLICY_FILE: path.join(directory, "policy.json"),
          EXECUTION_KEYSTORE_FILE: path.join(directory, "operator.json"),
          EXECUTION_KEYSTORE_PASSWORD_FILE: path.join(directory, "password"),
          EXECUTION_SUBMIT_RPC_URL: "https://submit.example",
        },
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal(
      "execution market base-cbbtc-weth is absent from the manifest",
    );
  });

  it("configures the reviewed public Ink transport from its manifest", async function () {
    const manifestPath = path.join(directory, "ink-manifest.json");
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        chainId: 57_073,
        ownerAddress: "0x3000000000000000000000000000000000000003",
        operatorAddress: "0x4000000000000000000000000000000000000004",
        executors: [
          {
            marketId: "ink-usdce-weth-reservoir",
            artifactName: "AtomicIchiPoolFlashExecutor",
            executorAddress: "0x5000000000000000000000000000000000000005",
            runtimeHash: `0x${"11".repeat(32)}`,
            deploymentDataHash: `0x${"22".repeat(32)}`,
          },
        ],
      }),
      { mode: 0o600 },
    );
    const environment = {
      EXECUTION_NETWORK: "ink",
      SHADOW_EXECUTOR_MANIFEST_FILE: manifestPath,
      SHADOW_OUTPUT_DIRECTORY: path.join(directory, "output"),
      EXECUTION_STATE_DIRECTORY: path.join(directory, "state"),
      EXECUTION_POLICY_FILE: path.join(directory, "policy.json"),
      EXECUTION_KEYSTORE_FILE: path.join(directory, "operator.json"),
      EXECUTION_KEYSTORE_PASSWORD_FILE: path.join(directory, "password"),
      EXECUTION_SUBMIT_RPC_URL: "https://submit.example",
    };
    expect(configureCanonicalExecutionNetwork({ environment }).chainId).to.equal(
      57_073,
    );
    expect(environment).to.include({
      SHADOW_EXACT_AUDIT_PROFILE: "ink-pool-flash",
      SHADOW_EXACT_RPC_URL: "https://rpc-qnd.inkonchain.com",
      INK_RPC_URL: "https://rpc-qnd.inkonchain.com",
      INK_WSS_URL: "wss://rpc-qnd.inkonchain.com",
      SHADOW_MARKET_IDS: "ink-usdce-weth-reservoir",
      SHADOW_CANONICAL_HEAD_DELAY_MS: "100",
    });
  });

  it("creates a chain-scoped paused handler from private files", async function () {
    const keystorePath = path.join(directory, "operator.json");
    const passwordPath = path.join(directory, "password");
    await writeFile(keystorePath, "{}", { mode: 0o600 });
    await writeFile(passwordPath, "secret\n", { mode: 0o600 });
    const operatorAddress = "0x4000000000000000000000000000000000000004";
    const environment = {
      EXECUTION_STATE_DIRECTORY: path.join(directory, "state"),
      EXECUTION_POLICY_FILE: path.join(directory, "missing-paused-policy.json"),
      EXECUTION_KEYSTORE_FILE: keystorePath,
      EXECUTION_KEYSTORE_PASSWORD_FILE: passwordPath,
      EXECUTION_SUBMIT_RPC_URL: "https://submit.example",
      SHADOW_OUTPUT_DIRECTORY: directory,
    };
    const handler = await createFileBackedExecutionHandler({
      environment,
      context: {
        chainId: 8_453,
        executionRpcClient: {
          async request() { throw new Error("unexpected RPC"); },
        },
        exactCandidateAuditor: { async audit() { throw new Error("unexpected audit"); } },
        executorDeploymentManifest: { chainId: 8_453, operatorAddress },
      },
      async signerLoader(input) {
        expect(input).to.include({
          keystorePath,
          password: "secret",
          expectedAddress: operatorAddress,
        });
        return { address: operatorAddress, async signTransaction() {} };
      },
    });

    expect((await stat(path.join(directory, "state", "chain-8453"))).mode & 0o077).to.equal(0);
    expect(await handler.reconcilePending()).to.equal(null);
    expect(
      await handler.executeBatch([
        {
          marketId: "base-usdc-weth",
          spec: { id: "base-usdc-weth", chainId: 8_453 },
          marketView: {},
          selected: {},
        },
      ]),
    ).to.deep.equal([
      {
        marketId: "base-usdc-weth",
        result: { kind: "skipped", reason: "global-paused" },
      },
    ]);
    const productionLog = path.join(directory, "prepared-intents.jsonl");
    expect((await stat(productionLog)).mode & 0o077).to.equal(0);
    const [record] = (await readFile(productionLog, "utf8")).trim().split("\n").map(JSON.parse);
    expect(record).to.include({ kind: "prepared-execution-batch", chainId: "8453" });
    expect(record.skipped[0]).to.include({
      marketId: "base-usdc-weth",
      reason: "global-paused",
      conflictsWith: null,
      localProfitBaseUnits: null,
      routeId: null,
      fundingId: null,
      auditLatencyMs: null,
      reviewedGasLimit: null,
      maximumGasCostDepositToken: null,
      exactNetAfterMaximumGas: null,
    });
  });

  it("keeps fallback reads separate from the dedicated submit transport", async function () {
    const keystorePath = path.join(directory, "operator.json");
    const passwordPath = path.join(directory, "password");
    await writeFile(keystorePath, "{}", { mode: 0o600 });
    await writeFile(passwordPath, "secret\n", { mode: 0o600 });
    const operatorAddress = "0x4000000000000000000000000000000000000004";
    const executionRpcClient = { async request() {} };
    const expectedHandler = { executeBatch() {}, reconcilePending() {} };
    let composition = null;

    const handler = await createFileBackedExecutionHandler({
      environment: {
        EXECUTION_STATE_DIRECTORY: path.join(directory, "state"),
        EXECUTION_POLICY_FILE: path.join(directory, "policy.json"),
        EXECUTION_KEYSTORE_FILE: keystorePath,
        EXECUTION_KEYSTORE_PASSWORD_FILE: passwordPath,
        EXECUTION_SUBMIT_RPC_URL: "https://submit.example",
        SHADOW_OUTPUT_DIRECTORY: directory,
      },
      context: {
        chainId: 8_453,
        executionRpcClient,
        exactCandidateAuditor: { async audit() {} },
        executorDeploymentManifest: { chainId: 8_453, operatorAddress },
      },
      async signerLoader() {
        return { address: operatorAddress, async signTransaction() {} };
      },
      executionHandlerFactory(input) {
        composition = input;
        return expectedHandler;
      },
    });

    expect(handler).to.equal(expectedHandler);
    expect(composition.readRpcClient).to.equal(executionRpcClient);
    expect(composition.submitter).to.respondTo("submitRawTransaction");
    expect(composition).not.to.have.property("submitRpcClient");
  });

  it("rejects an exposed execution state directory", async function () {
    const stateDirectory = path.join(directory, "state");
    await writeFile(path.join(directory, "password"), "secret", { mode: 0o600 });
    await writeFile(path.join(directory, "operator.json"), "{}", { mode: 0o600 });
    await mkdir(path.join(stateDirectory, "chain-8453"), {
      recursive: true,
      mode: 0o755,
    });
    await chmod(path.join(stateDirectory, "chain-8453"), 0o755);
    let failure = null;
    try {
      await createFileBackedExecutionHandler({
        environment: {
          EXECUTION_STATE_DIRECTORY: stateDirectory,
          EXECUTION_POLICY_FILE: path.join(directory, "policy.json"),
          EXECUTION_KEYSTORE_FILE: path.join(directory, "operator.json"),
          EXECUTION_KEYSTORE_PASSWORD_FILE: path.join(directory, "password"),
          EXECUTION_SUBMIT_RPC_URL: "https://submit.example",
          SHADOW_OUTPUT_DIRECTORY: directory,
        },
        context: {
          chainId: 8_453,
          executionRpcClient: { async request() {} },
          exactCandidateAuditor: { async audit() {} },
          executorDeploymentManifest: {
            chainId: 8_453,
            operatorAddress: "0x4000000000000000000000000000000000000004",
          },
        },
        async signerLoader() { return {}; },
      });
    } catch (error) {
      failure = error;
    }
    expect(failure?.message).to.equal(
      "execution state directory must have mode 0700",
    );
  });

  it("composes a private unsigned rehearsal without key or submit access", async function () {
    const manifestPath = path.join(directory, "manifest.json");
    const outputDirectory = path.join(directory, "output");
    const activationPlanPath = path.join(directory, "activation.json");
    const marketId = "base-usdc-weth";
    const executorAddress = "0x5000000000000000000000000000000000000005";
    const operatorAddress = "0x4000000000000000000000000000000000000004";
    const runtimeHash = `0x${"11".repeat(32)}`;
    await mkdir(outputDirectory);
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        chainId: 8_453,
        ownerAddress: "0x3000000000000000000000000000000000000003",
        operatorAddress,
        executors: [
          {
            marketId,
            artifactName: "AtomicIchiMorphoV3Executor",
            executorAddress,
            runtimeHash,
            deploymentDataHash: `0x${"22".repeat(32)}`,
          },
        ],
      }),
      { mode: 0o600 },
    );
    const activation = prepareExecutionLaunchActivation({
      policy: {
        version: 1,
        globalState: "paused",
        markets: [
          {
            marketId,
            state: "paused",
            chainId: "8453",
            executorAddress,
            runtimeHash,
            maximumGasLimit: "500000",
            maximumFeePerGasWei: "1000000000",
            preflightMode: "required",
            minimumProfitBaseUnits: null,
            minimumNetProfitBaseUnits: "1",
            maximumConsecutiveFailures: 2,
            requiredConfirmations: 2,
            maximumReplacementScanBlocks: 20,
          },
        ],
      },
      armedMarketIds: [marketId],
    });
    await writeFile(
      activationPlanPath,
      JSON.stringify(jsonExecutionLaunchActivation(activation)),
      { mode: 0o600 },
    );
    const environment = {
      EXECUTION_NETWORK: "base",
      BASE_CHAINSTACK_RPC: "https://base.example",
      BASE_CHAINSTACK_WSS: "wss://base.example",
      SHADOW_EXECUTOR_MANIFEST_FILE: manifestPath,
      SHADOW_OUTPUT_DIRECTORY: outputDirectory,
      EXECUTION_REHEARSAL_STATE_DIRECTORY: path.join(directory, "state"),
      EXECUTION_ACTIVATION_PLAN_FILE: activationPlanPath,
    };
    expect(configureCanonicalExecutionRehearsal({ environment }).chainId).to.equal(
      8_453,
    );
    let composition = null;
    const expectedHandler = {
      sendsTransactions: false,
      async executeBatch() {},
      async reconcilePending() {},
    };
    const handler = await createFileBackedExecutionRehearsalHandler({
      environment,
      context: {
        chainId: 8_453,
        executionRpcClient: { async request() {} },
        exactCandidateAuditor: { async audit() {} },
        executorDeploymentManifest: { chainId: 8_453, operatorAddress },
      },
      executionHandlerFactory(input) {
        composition = input;
        return expectedHandler;
      },
    });

    expect(handler).to.equal(expectedHandler);
    expect(composition).not.to.have.any.keys("signer", "submitter", "queue");
    expect((await composition.policyReader.readPolicy()).globalState).to.equal(
      "armed",
    );
    await composition.recorder.recordPreparedBatch({
      chainId: 8_453n,
      prepared: {
        entries: [
          {
            opportunity: { marketId },
            intent: {
              marketId,
              nonce: 7,
              sender: operatorAddress,
              executorAddress,
              runtimeHash,
              exactBlockNumber: 12,
              exactBlockHash: `0x${"33".repeat(32)}`,
              gasLimit: 400_000n,
              auditedGasPriceWei: 2n,
              transactionMinimumProfit: 1n,
              exactProfit: 3n,
              preflightMode: "required",
              calldataHash: `0x${"44".repeat(32)}`,
              unsignedTransactionHash: `0x${"55".repeat(32)}`,
              unsignedSerialized: "0xsecret",
            },
          },
        ],
        skipped: [],
        exactBlock: { number: 12, hash: `0x${"33".repeat(32)}` },
        currentBlock: { number: 12, hash: `0x${"33".repeat(32)}` },
        availableNativeBalanceWei: 9n,
      },
    });
    const logPath = path.join(outputDirectory, "prepared-intents.jsonl");
    expect((await stat(logPath)).mode & 0o077).to.equal(0);
    const encoded = await readFile(logPath, "utf8");
    expect(encoded).to.include(`"unsignedTransactionHash":"0x${"55".repeat(32)}"`);
    expect(encoded).not.to.include("unsignedSerialized");
    await composition.recorder.recordExecutionResult({
      chainId: 8_453n,
      prepared: {
        entries: [{
          opportunity: { marketId },
          intent: { unsignedTransactionHash: `0x${"55".repeat(32)}` },
        }],
      },
      execution: {
        submitted: [{ transactionHash: `0x${"66".repeat(32)}` }],
        stoppedReason: null,
      },
    });
    const [, outcome] = (await readFile(logPath, "utf8")).trim().split("\n").map(JSON.parse);
    expect(outcome).to.include({ kind: "execution-batch-result", chainId: "8453" });
    expect(outcome.submitted).to.deep.equal([{
      marketId,
      transactionHash: `0x${"66".repeat(32)}`,
    }]);
  });
});
