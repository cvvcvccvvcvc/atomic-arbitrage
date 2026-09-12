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
free balances, обе positions, Hydrex `globalState`, plugin и три oracle
cumulative значения одним Multicall на фиксированном block. Hash блока
проверяется до и после чтения. Adapter требует известные адреса, token1-only
orientation, decimals `18/6`, периоды `1200/60`, unlocked pool и
`communityFee = 1000`; любое изменение завершает загрузку ошибкой. Hydrex
Integral `Swap/Burn` ABI с дополнительными fee fields добавлен в общий decoder
и проверен реальным fork swap.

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

| Fork | Результат | Полный executor | Локальных точек | p50 / p99 |
|---|---:|---:|---:|---:|
| max | `$5,000`, +`$1.233856` | +`$1.233856` | 24 | 0.640 / 2.684 ms |
| p99 | `$5,000`, +`$0.643603` | +`$0.643603` | 24 | 0.640 / 3.574 ms |
| negative | optimum `$100`, −`$0.030688`; отклонён | route revert | 25 | 0.657 / 4.648 ms |

Таким образом, локальный перебор размера укладывается примерно в 5 ms p99 и
не требует RPC на каждую точку. Однако текущий E4 collector пока получает
`Q(D)` тремя полными simulations. Реальное сокращение latency появится только
после pending replica Vault/source oracle и замены трёх simulations одной.

Сам полный snapshot нельзя читать после каждого сигнала на критическом пути:
20 последовательных live-загрузок через настроенный Base RPC дали p50
`502.432 ms`, p95 `685.526 ms`, max `979.566 ms`. В эту величину входят
получение block identity, Multicall и повторная проверка hash. Loader подходит
для запуска и recovery, а нормальная работа должна применять события к уже
загруженной локальной копии.

## Следующий gate

Нужно инициализировать согласованный snapshot Vault, Hydrex oracle и exit pools,
затем обновлять его по Flashblocks events. До публикации новой версии planner:

- Hydrex Integral `Swap` с дополнительными `uint24 overrideFee/pluginFee` уже
  имеет отдельный decoder;
- изменение Vault parameters, positions или token balances инвалидирует snapshot;
- gap, reorg, смена plugin/beacon implementation или неизвестный event вызывают
  полную перезагрузку;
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
