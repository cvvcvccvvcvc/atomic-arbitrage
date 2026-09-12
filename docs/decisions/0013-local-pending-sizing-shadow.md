# 0013: локальный выбор размера в pending shadow

Статус: принято для read-only shadow; submit по локальной модели запрещён.

## Контекст

Полная симуляция каждого размера занимала отдельный RPC round trip. Локальная
модель Vault и Pancake уже выбирает оптимальный размер за несколько миллисекунд,
а полная pending-проекция доказывает, что все транзакции текущего Flashblock
получены. Оставалось связать эти части так, чтобы тяжёлая работа не блокировала
WebSocket и локальная оценка не считалась разрешением на сделку.

Base предупреждает, что `block.number`, `block.timestamp` и `block.basefee` в
Flashblocks `eth_call` могут отражать кэшированный более старый контекст. Поэтому
номер блока из результата симуляции полезен как диагностика, но не является
доказательством того, что market state отличается.

## Решение

1. WebSocket callback только принимает событие и планирует работу.
2. Отдельный latest-only runner синхронизирует canonical parent. Второй
   latest-only runner оценивает только новое сочетание `blockNumber` и
   `marketRevision`; нерелевантные partial headers не запускают повторный поиск.
3. Локальный optimizer выбирает один размер только для Pancake, потому что
   текущий executor не умеет исполнять Aerodrome или split.
4. Полная Morpho simulation вызывается один раз для локально прибыльного
   кандидата. Отрицательные кандидаты периодически проверяются для измерения
   false negatives.
5. Сравнимость local/exact определяется 17 полями фактического рынка: totals,
   limit и supply Vault, обе позиции, свободные балансы, spot Hydrex и состояние
   Pancake. Совпадение metadata контекста записывается отдельно.
6. Только exact result может в будущем пройти PnL gate. Локальный результат
   остаётся генератором кандидата.

## Evidence

На историческом блоке Base `51,221,460` локальная и полная модели выбрали
`$5,000`; все 17 полей состояния совпали, gross PnL совпал до micro-USDC
(`273587`), а Pancake output — до base unit. Разница withdraw WETH составила
`-6,051,186 wei` и не изменила USDC output; поэтому exact simulation остаётся
обязательной.

30-секундный live shadow обработал 22 локальных view на 15 высотах без gap и
ошибок. Planner дал p50/p95/max `1.465/2.490/9.174 ms`; две периодические exact
проверки отрицательного рынка обе совпали по всем 17 полям и по классификации.
Metadata контекста не совпала в обеих проверках, что соответствует
документированному поведению Base Flashblocks.

В отдельном 20-секундном run exact simulation выполнялась на каждом view:
14 проверок, p50/p95/max RPC `138.323/226.881/228.095 ms`, ошибок и очереди не
было. 13 состояний совпали и подтвердили отрицательную классификацию. В одном
Pancake успел перейти на соседний tick между локальным сигналом и simulation;
fingerprint это обнаружил и исключил результат из сравнения.

Первый положительный hot-path замер показал ещё один последовательный RPC round:
после simulation evaluator отдельно читал L1 fee и operator fee. Эти две
верхние границы теперь читаются внутри того же `eth_simulateV1` bundle для
максимальных `256` bytes unsigned transaction и `2,000,000` фактически
использованного gas. После
сериализации evaluator проверяет, что реальный размер и gas укладываются в эти
границы, иначе отклоняет результат. На пяти положительных повторах block
`51,221,460` полный evaluator ускорился с p50 `310.410 ms` до `201.825 ms`;
после simulation больше нет fee RPC.

Эксперимент с `eth_call` и code/state override не принят: на пяти одинаковых
исторических состояниях медиана была `152.820 ms` против `149.181 ms` у
`eth_simulateV1`, а худшее значение — `587.936 ms` против `180.378 ms`.
Второй exact-механизм добавил бы сложность без измеримого ускорения.

## Последствия

Collector теперь измеряет реальную схему `signal → local plan → one exact
simulation`, но не подписывает и не отправляет транзакции. Следующий gate —
длительный capture с распределением возможностей, latency и failed-gas, затем
отдельное решение о submit/reconciliation.

Источники: [Base `eth_call`](https://docs.base.org/base-chain/api-reference/ethereum-json-rpc-api/eth_call),
[Base Flashblocks overview](https://docs.base.org/base-chain/api-reference/flashblocks-api/flashblocks-api-overview),
[Alchemy Base Flashblocks quickstart](https://www.alchemy.com/docs/reference/base-flashblocks-api-quickstart),
[OP Stack GasPriceOracle specification](https://specs.optimism.io/protocol/fjord/predeploys.html).
