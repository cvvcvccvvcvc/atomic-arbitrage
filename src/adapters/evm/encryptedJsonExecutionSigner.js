import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { Wallet, getAddress } from "ethers";

async function readPrivateFile(filePath, label) {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) {
    throw new TypeError(`${label} path must be absolute`);
  }
  const [metadata, encoded] = await Promise.all([
    stat(filePath),
    readFile(filePath, "utf8"),
  ]);
  if (!metadata.isFile()) throw new Error(`${label} path is not a file`);
  if ((metadata.mode & 0o077) !== 0) {
    throw new Error(`${label} must not be readable or writable by group/other`);
  }
  return encoded;
}

/** Reads a root/operator-owned password file without exposing it through env. */
export async function readPrivateExecutionPassword({ passwordPath }) {
  const encoded = await readPrivateFile(passwordPath, "execution password file");
  const password = encoded.replace(/\r?\n$/u, "");
  if (password.length === 0) throw new Error("execution password file is empty");
  return password;
}

/** Loads one private operator keystore once and exposes only transaction signing. */
export async function loadEncryptedJsonExecutionSigner({
  keystorePath,
  password,
  expectedAddress,
  decrypt = (encoded, secret) => Wallet.fromEncryptedJson(encoded, secret),
}) {
  if (typeof password !== "string" || password.length === 0) {
    throw new TypeError("keystore password is required");
  }
  if (typeof decrypt !== "function") throw new TypeError("decrypt is required");
  const expected = getAddress(expectedAddress);
  const encoded = await readPrivateFile(keystorePath, "execution keystore");
  const signer = await decrypt(encoded, password);
  if (!signer || typeof signer.signTransaction !== "function") {
    throw new Error("execution keystore did not produce a transaction signer");
  }
  if (getAddress(signer.address) !== expected) {
    throw new Error("execution keystore address does not match the configured operator");
  }
  return Object.freeze({
    address: expected,
    signTransaction: (transaction) => signer.signTransaction(transaction),
  });
}
