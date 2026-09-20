import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { createGunzip } from "node:zlib";

import { CanonicalShadowAnalysis } from "../src/domain/canonicalShadowAnalysis.js";

function inputFiles(argv) {
  const values = argv.length > 0
    ? argv
    : (process.env.SHADOW_ANALYSIS_INPUTS ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
  if (values.length === 0) {
    throw new Error(
      "pass shadow.jsonl[.gz] paths or set SHADOW_ANALYSIS_INPUTS",
    );
  }
  return values.map((value) => path.resolve(value));
}

function inputStream(file) {
  const stream = createReadStream(file);
  return file.endsWith(".gz") ? stream.pipe(createGunzip()) : stream;
}

export async function analyzeCanonicalShadowFiles(files) {
  const analysis = new CanonicalShadowAnalysis();
  for (const file of files) {
    const lines = createInterface({
      input: inputStream(file),
      crlfDelay: Infinity,
    });
    let lineNumber = 0;
    for await (const line of lines) {
      lineNumber += 1;
      if (line.length === 0) continue;
      try {
        analysis.addObservation(JSON.parse(line), { source: file });
      } catch (error) {
        throw new Error(`invalid shadow observation ${file}:${lineNumber}`, {
          cause: error,
        });
      }
    }
  }
  return analysis.summary();
}

export async function main(argv = process.argv.slice(2)) {
  const files = inputFiles(argv);
  const result = {
    generatedAt: new Date().toISOString(),
    ...(await analyzeCanonicalShadowFiles(files)),
  };
  const encoded = `${JSON.stringify(result, null, 2)}\n`;
  const output = process.env.SHADOW_ANALYSIS_OUTPUT_FILE;
  if (output === undefined) {
    process.stdout.write(encoded);
    return;
  }
  const outputFile = path.resolve(output);
  await mkdir(path.dirname(outputFile), { recursive: true, mode: 0o700 });
  await writeFile(outputFile, encoded, { flag: "wx", mode: 0o600 });
  console.log(JSON.stringify({
    sendsTransactions: false,
    inputCount: files.length,
    marketCount: result.marketCount,
    observationCount: result.observationCount,
    outputFile,
  }));
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : null;
if (import.meta.url === invokedPath) await main();
