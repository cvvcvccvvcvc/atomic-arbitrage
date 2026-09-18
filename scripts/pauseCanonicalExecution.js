import path from "node:path";
import { pathToFileURL } from "node:url";

import { pauseFileExecutionLaunchPolicy } from "../src/adapters/persistence/fileExecutionLaunchPolicy.js";

export async function main(environment = process.env) {
  const policyPath = environment.EXECUTION_POLICY_FILE;
  if (typeof policyPath !== "string" || !path.isAbsolute(policyPath)) {
    throw new Error("EXECUTION_POLICY_FILE must be an absolute path");
  }
  const result = await pauseFileExecutionLaunchPolicy({ policyPath });
  console.log(JSON.stringify(result));
  return result;
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : null;
if (import.meta.url === invokedPath) await main();
