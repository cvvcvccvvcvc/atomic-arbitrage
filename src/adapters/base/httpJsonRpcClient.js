export class JsonRpcError extends Error {
  constructor(message, { code, data } = {}) {
    super(message);
    this.name = "JsonRpcError";
    this.code = code;
    this.data = data;
  }
}

export class HttpJsonRpcClient {
  #url;
  #timeoutMs;
  #fetch;
  #nextId = 0;

  constructor({ url, timeoutMs = 10_000, fetchImpl = globalThis.fetch }) {
    if (typeof url !== "string" || url.length === 0) {
      throw new TypeError("JSON-RPC url must be a non-empty string");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
      throw new TypeError("JSON-RPC timeoutMs must be a positive integer");
    }
    if (typeof fetchImpl !== "function") {
      throw new TypeError("fetchImpl must be a function");
    }
    this.#url = url;
    this.#timeoutMs = timeoutMs;
    this.#fetch = fetchImpl;
  }

  async request(method, params = [], { signal } = {}) {
    if (typeof method !== "string" || method.length === 0) {
      throw new TypeError("JSON-RPC method must be a non-empty string");
    }
    const timeoutSignal = AbortSignal.timeout(this.#timeoutMs);
    const requestSignal = signal
      ? AbortSignal.any([timeoutSignal, signal])
      : timeoutSignal;
    const response = await this.#fetch(this.#url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "accept-encoding": "identity",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++this.#nextId,
        method,
        params,
      }),
      signal: requestSignal,
    });
    if (!response.ok) {
      throw new Error(`JSON-RPC HTTP status ${response.status}`);
    }
    const payload = await response.json();
    if (payload.error) {
      throw new JsonRpcError(payload.error.message ?? "JSON-RPC request failed", {
        code: payload.error.code,
        data: payload.error.data,
      });
    }
    if (!Object.hasOwn(payload, "result")) {
      throw new Error("JSON-RPC response has no result");
    }
    return payload.result;
  }
}
