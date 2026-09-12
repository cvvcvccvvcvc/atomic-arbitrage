# E4d: локальная модель ICHI и выбор размера

Дата измерения: 12 сентября 2026 года. Все действия выполнены на локальных Base
fork; транзакции, deploy и подписи в публичную сеть не отправлялись.

## Что реализовано

`quoteIchiToken1ImmediateExit` повторяет verified Vault `0x0C9b…26c6`:

1. оценивает WETH Vault по максимуму spot, TWAP и aux TWAP;
2. рассчитывает token1-only shares с тем же integer floor;
3. считает долю liquidity base/limit positions после mint shares;
4. применяет Algebra LiquidityAmounts к текущему `sqrtPriceX96`;
5. добавляет долю свободных WETH и USDC, включая только что внесённый USDC.

`optimizeIchiToken1Deposit` подставляет этот выход в локальную Pancake-модель,
считает `withdrawUSDC + swapUSDC - depositUSDC - fixedCost` и ищет максимум на
сетке. Результат не разрешает сделку: полный executor simulation обязателен.

Read-only loader получает Vault descriptor, supply, deposit limit, totals,
free balances, обе positions, Hydrex `globalState`, plugin, три oracle
cumulative значения, raw oracle history и beacon implementation на одном
фиксированном block. Hash блока проверяется до и после чтения. Adapter требует
известные адреса, token1-only orientation, decimals `18/6`, периоды `1200/60`,
unlocked pool, закреплённую implementation и `communityFee = 1000`; raw history
обязана точно воспроизводить on-chain TWAP. Hydrex Integral `Swap/Burn` ABI с
дополнительными fee fields добавлен в общий decoder и проверен реальным fork
swap.

## Точность Vault

На каждом блоке три размера исполнялись из одного восстановленного fork-state.
Shares и оба withdraw amounts совпали с моделью до последней base unit:

| Fork | Deposit | WETH | USDC после withdraw | Ошибка shares/WETH/USDC |
|---|---:|---:|---:|---:|
| max `51,130,466` | $2k / $3k / $5k | 0.265487 / 0.391027 / 0.628957 | 1353.079981 / 2047.173100 / 3467.401286 | 0 / 0 / 0 ppm |
| p99 `51,129,509` | $2k / $3k / $5k | 0.266527 / 0.392551 / 0.631388 | 1352.491455 / 2046.323038 / 3466.085058 | 0 / 0 / 0 ppm |
| negative `51,147,726` | $2k / $3k / $5k | 0.223431 / 0.329088 / 0.529343 | 1454.850931 / 2197.057747 / 3708.455398 | 0 / 0 / 0 ppm |

Дополнительный fork-test сначала продал `0.01 WETH` в Hydrex, затем заново снял
view snapshot и выполнил deposit/withdraw. Совпадение снова было побитным на
всех трёх блоках. Это не доказывает общий случай accrued fees: на исследованных
состояниях `communityFee = 1000`, то есть по интерфейсу Algebra вся swap fee
направлялась community, а Vault base position составляла около 2.26% active
liquidity. Для другого пула или fee policy нужен отдельный тест.

## Выбор размера и latency

Поиск шёл от `$100` до `$5,000` с шагом `$1`; каждый прогон повторён 100 раз.
На каждом fork-блоке выбранный максимум дополнительно совпал с полным перебором
всех 4 901 значений сетки.

| Fork | Результат | Полный executor | Локальных точек | p50 / p99 |
|---|---:|---:|---:|---:|
| max | `$5,000`, +`$1.233856` | +`$1.233856` | 24 | 0.640 / 2.684 ms |
| p99 | `$5,000`, +`$0.643603` | +`$0.643603` | 24 | 0.640 / 3.574 ms |
| negative | optimum `$100`, −`$0.030688`; отклонён | route revert | 25 | 0.657 / 4.648 ms |

Таким образом, локальный перебор размера укладывается примерно в 5 ms p99 и
не требует RPC на каждую точку. Однако текущий E4 collector пока получает
`Q(D)` тремя полными simulations. Реальное сокращение latency появится только
после pending replica Vault/source oracle и замены трёх simulations одной.

Сам полный snapshot нельзя читать после каждого сигнала на критическом пути.
До добавления raw history 20 последовательных live-загрузок дали p50
`502.432 ms`. Полный вариант с history в десяти новых чтениях хранил 17 raw
timepoints и дал min/p50/p95/max `613.516/713.157/1361.442/1361.442 ms`.
Loader подходит для запуска и recovery, а нормальная работа применяет события
к уже загруженной локальной копии.

Canonical replica повторяет точную Algebra-интерполяцию cumulative tick,
пересчитывает principal двух Vault positions после Hydrex swap и обновляет
free balance/total supply после внешнего deposit. Fork-проверки применили к
старому snapshot реальный `0.01 WETH` Hydrex swap и отдельный `$100` Vault
deposit, затем сравнили результат со свежим snapshot того же блока. Spot, оба
TWAP, totals, free balances, supply и positions совпали до base unit.

## Pending hot path

Canonical Vault/Hydrex updater завершён. `IchiExitMarketReplicaSet` уже
публикует Vault и exit pools одним canonical block identity, сохраняет старый
read view при частичной ошибке и принимает готовый Flashblock header без
дополнительного чтения.

Full-transaction source и `PendingIchiMarketProjection` закрывают полноту
payload. Source отдаёт полный релевантный receipt до компактного marker каждой
транзакции. Overlay ждёт новую высоту после запуска/reconnect, требует все
индексы `0..transactionCount-1` и применяет накопленные logs только поверх
точного canonical parent. Gap, конфликт identity или неполный prefix удаляют
временный view.

12-секундный live smoke получил 1 296 transaction markers, 55 полных headers и
11 релевантных транзакций без gap. Дополнительных RPC не было; время от header
до доказанной полноты p50/p95/max составило `0.079/0.200/11.969 ms`.

Следующий gate — подключить view к локальному optimizer в collector, выполнить
одну exact simulation выбранного calldata и измерить pure/exact PnL вместе с
полной signal→plan→simulation latency.

Отдельный Base-fork smoke загрузил настоящий Vault, Pancake и Aerodrome на одном
локальном block hash через новый координатор; обе WETH→USDC quotes рассчитались
из опубликованного поколения. Модульные проверки отдельно закрывают частичный
сбой, несовпадение hash, стабильность старого view и сериализацию обновлений.

- Hydrex Integral `Swap` с дополнительными `uint24 overrideFee/pluginFee` уже
  имеет отдельный decoder;
- обычный внешний deposit и token balances уже обновляются локально;
- сложное изменение Vault/position, gap, reorg, смена plugin/beacon
  implementation или неизвестный event уже вызывают полную перезагрузку;
- локально выбранный размер сравнивается с полной simulation того же calldata;
- shadow измеряет total signal→plan→simulation latency и ошибку выбранного PnL.

## Воспроизведение

```text
npm run test:planner
REPORT_ICHI_MODEL=1 FORK_CASE=max npm run test:ichi:fork
REPORT_ICHI_MODEL=1 FORK_CASE=p99 npm run test:ichi:fork:p99
REPORT_ICHI_MODEL=1 FORK_CASE=negative npm run test:ichi:fork:negative
```

Источники механики: [verified ICHIVault](https://base.blockscout.com/address/0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6?tab=contract),
[verified Hydrex/Algebra plugin](https://base.blockscout.com/address/0xAF11628e68e8bD45375560E549Ab8411FA034D4F?tab=contract),
[Algebra Integral interfaces](https://github.com/cryptoalgebra/Algebra/tree/main/src/core/contracts/interfaces).
