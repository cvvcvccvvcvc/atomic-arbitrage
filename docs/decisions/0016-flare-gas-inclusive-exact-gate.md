# 0016: gas-inclusive exact gate для Flare

Статус: принят для read-only shadow; deploy и submit не разрешены.

## Контекст

Flare canonical shadow локально моделирует шесть направлений и не должен тратить
тяжёлый RPC на каждый block. Локально положительный surplus до gas недостаточен:
реальный pool-flash executor расходует около 1,4–2,1 млн gas, а микроскопическая
token profit может исчезнуть даже при дешёвой сети. Flare Ankr не поддерживает
`eth_simulateV1`, но поддерживает `eth_call` и `eth_estimateGas` с code/state
override. dRPC эти overrides не выполняет.

## Решение

1. Canonical WSS и локальные Vault/pool replicas остаются дешёвым hot path.
2. Только локально положительный кандидат готовит неизменяемый transient
   `AtomicIchiPoolFlashExecutor` на pinned block. Runtime и storage проверяются;
   signer и submit method отсутствуют.
3. Сначала выполняется `eth_estimateGas` с минимальным token profit в один base
   unit. Gas limit округляется вверх на 20%, затем умножается на текущий
   `eth_gasPrice`.
4. Native cost переводится в deposit token. WFLR оценивается непосредственно или
   локальной executable quote; FXRP/stXRP используют официальные FtsoV2
   FLR/USD и XRP/USD feeds, разрешённые через FlareContractRegistry.
5. Если local profit меньше gas budget плюс один base unit, exact profit call не
   выполняется. Иначе `eth_call` запускает полный flash→deposit→withdraw→exit с
   `minimumProfit = gas budget + 1`.
6. Любая RPC, block-hash, feed timestamp, runtime, storage или contract ошибка
   отменяет кандидат. Read-only shadow может переиспользовать результат только
   при неизменном market fingerprint и не более 60 blocks. Будущий submit обязан
   выполнить свежую проверку.

## Последствия

- У arbitrary `$0.05` threshold нет роли: gate требует только строго
  положительный результат после ограниченного gas budget.
- Отрицательные blocks не используют exact RPC; повторяющееся состояние не
  вызывает одинаковые тяжёлые simulations каждый block.
- Успешный call защищает token balance при заданных gas caps. Revert всё ещё
  способен потратить gas, поэтому production требует failed-gas budget,
  durable action guard и receipt reconciliation.
- Публично включённая транзакция раскроет стратегию после inclusion. Найденный
  механизм state override решает simulation, но не private submission.

## Источники

1. Flare, [Retrieving Contract Addresses](https://dev.flare.network/network/guides/flare-contracts-registry).
2. Flare, [FTSOv2 Reference](https://dev.flare.network/ftso/solidity-reference).
3. Flare, [Block-Latency Feeds](https://dev.flare.network/ftso/feeds).
