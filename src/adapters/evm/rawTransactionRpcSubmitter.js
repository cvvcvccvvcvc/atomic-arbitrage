const SIGNED_TRANSACTION = /^0x[0-9a-f]+$/iu;
const HASH = /^0x[0-9a-f]{64}$/iu;

/** Sends one already-signed transaction through the configured transport. */
export class RawTransactionRpcSubmitter {
  #rpcClient;

  constructor({ rpcClient }) {
    if (!rpcClient || typeof rpcClient.request !== "function") {
      throw new TypeError("rpcClient must implement request");
    }
    this.#rpcClient = rpcClient;
  }

  async submitRawTransaction(signedSerialized) {
    if (
      typeof signedSerialized !== "string" ||
      !SIGNED_TRANSACTION.test(signedSerialized) ||
      signedSerialized.length % 2 !== 0
    ) {
      throw new TypeError("signed transaction must be hex bytes");
    }
    const result = await this.#rpcClient.request("eth_sendRawTransaction", [
      signedSerialized,
    ]);
    if (typeof result !== "string" || !HASH.test(result)) {
      throw new Error("eth_sendRawTransaction returned an invalid transaction hash");
    }
    return result.toLowerCase();
  }
}
