import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { parseExecutionLaunchActivation } from "../../app/services/executionLaunchActivation.js";

/** Exposes a reviewed activation target as an immutable rehearsal policy. */
export class FileExecutionActivationPolicy {
  #planPath;
  #expectedChainId;

  constructor({ planPath, expectedChainId }) {
    if (typeof planPath !== "string" || !path.isAbsolute(planPath)) {
      throw new TypeError("activation plan path must be absolute");
    }
    if (!Number.isSafeInteger(expectedChainId) || expectedChainId <= 0) {
      throw new TypeError("expectedChainId must be a positive safe integer");
    }
    this.#planPath = planPath;
    this.#expectedChainId = expectedChainId;
  }

  async readPolicy() {
    const [metadata, encoded] = await Promise.all([
      stat(this.#planPath),
      readFile(this.#planPath, "utf8"),
    ]);
    if (!metadata.isFile()) throw new Error("activation plan path is not a file");
    if ((metadata.mode & 0o077) !== 0) {
      throw new Error(
        "activation plan must not be readable or writable by group/other",
      );
    }
    let value;
    try {
      value = JSON.parse(encoded);
    } catch (error) {
      throw new Error("activation plan contains invalid JSON", { cause: error });
    }
    const plan = parseExecutionLaunchActivation(value);
    if (plan.chainId !== this.#expectedChainId) {
      throw new Error("activation plan belongs to another chain");
    }
    return plan.targetPolicy;
  }
}
