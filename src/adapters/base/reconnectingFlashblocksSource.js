import { ReconnectingWebSocketSource } from "../evm/reconnectingWebSocketSource.js";
import { FlashblocksWebSocketSource } from "./flashblocksWebSocketSource.js";

/** Backward-compatible Base composition for the generic reconnect policy. */
export class ReconnectingFlashblocksSource extends ReconnectingWebSocketSource {
  constructor({
    url,
    addresses,
    connectionTimeoutMs,
    webSocketFactory,
    includeFullTransactions,
    isRelevantTransactionLog,
    sourceFactory,
    ...reconnect
  }) {
    super({
      ...reconnect,
      label: "Flashblocks",
      sourceFactory:
        sourceFactory ??
        (() =>
          new FlashblocksWebSocketSource({
            url,
            addresses,
            ...(connectionTimeoutMs === undefined
              ? {}
              : { connectionTimeoutMs }),
            ...(webSocketFactory === undefined ? {} : { webSocketFactory }),
            ...(includeFullTransactions === undefined
              ? {}
              : { includeFullTransactions }),
            ...(isRelevantTransactionLog === undefined
              ? {}
              : { isRelevantTransactionLog }),
            ...(reconnect.now === undefined ? {} : { now: reconnect.now }),
          })),
    });
  }
}
