# 0006: локальная модель ICHI для выбора размера

Статус: принято для fork и shadow; не разрешает deployment или submit.

## Контекст

E4 проверял `$2k/$3k/$5k` тремя полными `eth_simulateV1` запросами. Они шли
параллельно, но каждый повторял Morpho callback, ICHI deposit/withdraw и Pancake
swap. Расширять такой перебор до десятков размеров дорого для RPC, а сетевой
ответ занимает сотни миллисекунд. Exit pools уже имеют локальную exact
concentrated-liquidity модель; отсутствовала функция самого Vault `Q(D)`.

Verified ICHIVault сначала синхронизирует fees вызовом `burn(..., 0)`, оценивает
весь Vault через максимальную цену из spot, 1200-секундного TWAP и 60-секундного
aux TWAP, выпускает shares с integer floor, затем withdraw сжигает долю liquidity
и возвращает долю свободных token balances. Deposit limit является строгим:
`deposit1 < deposit1Max` для token1-only Vault и `deposit0 < deposit0Max` для
token0-only Vault.

## Решение

Domain-модель воспроизводит этот порядок на `bigint` с теми же floor-операциями,
TickMath и LiquidityAmounts. Специальный planner ищет единственный максимум
deposit на заданной сетке по знаку соседнего приращения PnL и проверяет границы
и семь точек около найденного максимума. Точные minimum/maximum также
проверяются, даже если они не кратны шагу. Максимум ограничивается значением
`deposit1Max - 1`.

Planner получает один согласованный Vault/source/exit snapshot и не делает RPC.
Его результат является только candidate plan. Перед отправкой неизменённый
executor calldata обязан пройти одну полную simulation на свежем состоянии,
проверку net PnL, gas cap и on-chain final-balance invariant.

## Последствия

- `$100…$5k` с шагом `$1` требует 24–25 локальных оценок вместо 4 901 полных
  точек или трёх заранее выбранных размеров.
- На трёх исторических состояниях Vault output совпал до base unit; на двух
  положительных состояниях локальный optimum совпал с полным executor. На всех
  трёх состояниях он также совпал с исчерпывающим перебором 4 901 размера.
- Расчёт занимает единицы миллисекунд и не определяет hot-path latency сам по
  себе: pending state replica должна обновляться до появления возможности.
- Position fee sync, новая версия Vault/plugin, неизвестный event, gap или reorg
  требуют invalidation/reload. Они не превращаются в допуск сделки.
- Модель поддерживает token0-only и token1-only ICHI Vault с двумя positions.
  Каждый новый тип Vault, implementation или нестандартная orientation требует
  отдельного доказательства совместимости.
