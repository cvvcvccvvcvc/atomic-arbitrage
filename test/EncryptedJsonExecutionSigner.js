import { expect } from "chai";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  loadEncryptedJsonExecutionSigner,
  readPrivateExecutionPassword,
} from "../src/adapters/evm/encryptedJsonExecutionSigner.js";

const operator = "0x4000000000000000000000000000000000000004";

describe("encrypted JSON execution signer", function () {
  let directory;
  let keystorePath;

  beforeEach(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "atomic-keystore-"));
    keystorePath = path.join(directory, "operator.json");
    await writeFile(keystorePath, '{"crypto":{}}', { mode: 0o600 });
  });

  afterEach(async function () {
    await rm(directory, { recursive: true, force: true });
  });

  it("loads a private keystore once and exposes only the expected signer", async function () {
    const calls = [];
    const signer = await loadEncryptedJsonExecutionSigner({
      keystorePath,
      password: "secret",
      expectedAddress: operator,
      async decrypt(encoded, password) {
        calls.push({ encoded, password });
        return {
          address: operator,
          async signTransaction(transaction) {
            return `signed:${transaction.nonce}`;
          },
        };
      },
    });
    expect(calls).to.deep.equal([
      { encoded: '{"crypto":{}}', password: "secret" },
    ]);
    expect(await signer.signTransaction({ nonce: 7 })).to.equal("signed:7");
    expect(Object.keys(signer)).to.deep.equal(["address", "signTransaction"]);
  });

  it("rejects exposed files and a keystore for another operator", async function () {
    await chmod(keystorePath, 0o644);
    await expectFailure(
      () =>
        loadEncryptedJsonExecutionSigner({
          keystorePath,
          password: "secret",
          expectedAddress: operator,
          decrypt: async () => ({ address: operator, signTransaction() {} }),
        }),
      "group/other",
    );
    await chmod(keystorePath, 0o600);
    await expectFailure(
      () =>
        loadEncryptedJsonExecutionSigner({
          keystorePath,
          password: "secret",
          expectedAddress: operator,
          decrypt: async () => ({
            address: "0x5000000000000000000000000000000000000005",
            signTransaction() {},
          }),
        }),
      "does not match",
    );
  });

  it("reads a private password file and removes only its final newline", async function () {
    const passwordPath = path.join(directory, "password");
    await writeFile(passwordPath, "secret value\n", { mode: 0o600 });
    expect(await readPrivateExecutionPassword({ passwordPath })).to.equal(
      "secret value",
    );
    await chmod(passwordPath, 0o640);
    await expectFailure(
      () => readPrivateExecutionPassword({ passwordPath }),
      "group/other",
    );
  });
});

async function expectFailure(action, message) {
  let failure = null;
  try {
    await action();
  } catch (error) {
    failure = error;
  }
  expect(failure?.message).to.include(message);
}
