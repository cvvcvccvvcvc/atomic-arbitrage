# Эксперименты и ворота запуска

## Правило доказательств

Исследовательские collectors, модели и generated outputs принадлежат соседнему
`research`. Этот репозиторий хранит гипотезу, контракт эксперимента, решение и
последовательность ворот. Артефакт эксперимента обязан содержать период, block
range, chain id, адреса, RPC class без ключа, параметры, версию модели,
успехи/ошибки и ограничения.

Успешный unit test или один прибыльный `eth_call` не разрешает следующий
капитальный этап. Каждый gate закрывается отдельным документированным решением.

## Реестр

| ID | Вопрос | Статус | Выход |
|---|---|---|---|
| E0 | Разделять ли CEX–DEX и DEX–DEX runtime? | Завершён | ADR 0001 |
| E1 | Может ли продажа обратно в Hydrex быть прибыльной? | Аналитически завершён | `system-design.md` |
| E2 | Проходит ли полный атомарный цикл на историческом Base state? | Функционально подтверждён, gate открыт | [`e2-fork-results.md`](e2-fork-results.md) |
| E2b | Окупает ли бесплатный Morpho flash loan свою сложность? | Функционально подтверждён; production gate закрыт | [`e2b-morpho-fork-results.md`](e2b-morpho-fork-results.md) |
| E3 | Когда split Pancake/Aerodrome/Hydrex улучшает single-Pancake? | Локальная модель подтверждена; market gate открыт | [`e3-local-routing-results.md`](e3-local-routing-results.md) |
| E4 | Укладываются ли detect/simulate/submit в доступное preconfirmation window? | Функциональный pending probe подтверждён; latency/economics gate открыт | [`e4-pending-probe-results.md`](e4-pending-probe-results.md) |
| E4d | Можно ли выбирать deposit локально и оставить одну exact simulation? | Collector integration подтверждена; длительный market gate открыт | [`e4d-local-sizing-results.md`](e4d-local-sizing-results.md) |
| E5 | Выполняются ли contract safety invariants? | Частично в работе | tests, static review, независимый review |
| E6 | Даёт ли canary положительный realised net PnL? | Заблокирован E2–E5 | receipts и reconciliation |

## E1: исходный Hydrex как выход

Гипотеза «купить через Vault и продать обратно в тот же Hydrex» отвергнута для
полного объёма. При USDC deposit стоимость существующего Vault использует
`Pᵥ = max(spot, TWAP, aux TWAP)`. Полученный WETH экономически стоит `Pᵥ`, а
Hydrex платит не больше spot минус fee и impact. Отдельный Hydrex-leg всегда
отрицателен.

Hydrex сохраняется только как candidate venue глобального split: при очень
большом объёме он может дать лучшую предельную цену, чем уже продавленный другой
pool. Текущие quote snapshots этого не показывают; первая версия route его не
реализует.

## E2: атомарный Base fork

Текущий воспроизводимый результат, exact PnL, gas, trace allowlist и ограничения
зафиксированы в [`e2-fork-results.md`](e2-fork-results.md). Gate остаётся
открытым из-за отставания EDR от актуальных Base execution rules, незавершённого
fuzz и отсутствия независимого review.

### Цель

Доказать на реальном историческом state, что одна транзакция корректно выполняет
USDC transfer, ICHI deposit, immediate withdraw, WETH sale и final-balance check.

### Сценарии

- исторический блок с максимальным модельным edge;
- блок около p99 edge;
- отрицательное состояние;
- state, где между quote и execution меняется Pancake tick;
- deposit на $2k, $3k и $5k;
- `minProfit` ровно ниже и ровно выше фактического результата;
- insufficient allowance/balance, paused executor, неверный deadline;
- минимальный остаток Vault shares и integer rounding boundary.

### Обязательные проверки

- successful case возвращает исходный USDC плюс прибыль;
- у executor нет material WETH или Vault shares;
- high `minProfit` полностью откатывает Vault и DEX state;
- неизвестный token/router/recipient невозможен по интерфейсу;
- trace содержит только ожидаемые contracts;
- measured gas разделён на success и revert;
- повтор в post-trade state не проходит с тем же `minProfit`.

### Gate

E2 проходит, если не найдено частичного состояния, exact realised PnL совпадает с
simulator в пределах integer rounding, а максимальный success/revert gas помещён
в заранее заданные caps. Любое необъяснимое token delta блокирует продолжение.

## E2b: Morpho flash funding

Owned-capital и Morpho варианты повторены на тех же max, p99 и negative блоках.
Точный результат, callback проверки и gas находятся в
[`e2b-morpho-fork-results.md`](e2b-morpho-fork-results.md).

E2b принимает Morpho как funding candidate для Base: premium равен нулю,
экономический surplus совпал с owned вариантом, а measured incremental gas не
перекрывает исследуемый edge. Это не разрешает deployment. Общие E2 ограничения
актуальности EDR, E5 review, shadow и canary остаются обязательными.

## E3: оптимальный split

Первый Base fork этап завершён: локальная модель побитно совпала с Pancake
QuoterV2 и Aerodrome SwapRouter в обе стороны на max/p99/negative блоках. Для
точных `$2k/$3k/$5k` Vault-выходов Aerodrome не дал gross improvement; на max
block split появился только около `5 WETH`. Поэтому новый venue в executor не
добавлен. Числа и latency находятся в
[`e3-local-routing-results.md`](e3-local-routing-results.md).

### Данные

Для каждого общего `Q` WETH собрать exact sequential quotes из одного block
state после моделируемого Vault withdraw. Source-pool swap до deposit в этот
эксперимент не входит:

- Pancake only;
- Aerodrome only;
- Hydrex only;
- попарные split с шагом для первичной поверхности;
- лучшие найденные splits, повторённые полным executor `eth_call`.

Периоды должны включать минимум спокойный рынок, быстрый рост, быстрое падение и
смену активного tick. Сырые quotes и block identities сохраняются в ignored
artifact; документ решения содержит только агрегаты и воспроизводимый manifest.

### Метрики

- `net_output_usdc` и `net_pnl_usdc`;
- marginal output около выбранного split;
- дополнительный gas каждого venue;
- improvement против single-Pancake;
- доля состояний выше $0,01/$0,05/$0,10 improvement;
- ошибка локального solver против полного `eth_call`;
- время расчёта p50/p95/p99.

### Gate

Новый venue добавляется в executor только если он улучшает exact PnL минимум на
утверждённый route increment в достаточной доле реальных возможностей и не
ломает latency budget. Отдельный прибыльный snapshot недостаточен. До этого
single-Pancake остаётся единственным production candidate.

## E4: Flashblocks shadow

### Поток

Shadow подписывается на Base Flashblocks WSS, на каждом релевантном изменении
считает дешёвый signal, затем полный executor `eth_call` для candidate sizes.
Транзакции не подписываются и не отправляются.

Первый read-only probe не требует заранее развёрнутого контракта: он временно
создаёт текущий Morpho executor и вызывает его в одном `eth_simulateV1` bundle на
`pending`. Candidate sizes симулируются независимыми параллельными запросами.
Публичный Base WSS оказался недоступен из текущего окружения, поэтому HTTP
используется только для polling smoke. Настроенный Alchemy Base endpoint уже
поддерживает `newFlashblocks` и фильтрованный `pendingLogs` с примерно 200-мс
частотой. Источник событий не должен менять evaluator и формат метрик.

В каждом bundle перед deployment читаются totals/limit/supply Vault, обе
позиции, свободные balances, Hydrex spot и Pancake price/liquidity. Отдельный
reader не меняет nonce deployer, а 17-полевой fingerprint не позволяет
сравнивать локальный размер и exact result из разных market states. Metadata
контекста блока хранится отдельно: Base документирует, что эти поля Flashblocks
могут быть кэшированными и отставать. L1 data fee upper bound и operator fee
читаются в том же bundle для консервативных transaction-size/gas caps; evaluator
проверяет, что финальная транзакция укладывается в них. Поэтому после exact
simulation нет дополнительного fee RPC round.
Результат короткого smoke и его ограничения зафиксированы в
[`e4-pending-probe-results.md`](e4-pending-probe-results.md).

WSS signal adapter подписывается на `newFlashblocks` и одну `pendingLogs` с
массивом адресов Vault/Hydrex/Pancake/Aerodrome. В callback запрещена тяжёлая
работа: он только передаёт state marker планировщику. Bounded reconnect уже
переподписывается после outage, выдаёт gap/connection epoch и останавливает run
после восьми неудачных повторов.

Sequence tracker уже нормализует официальный raw diff и фактический accumulated
block format провайдера, проверяет index/transaction prefix и выдаёт gap event.
Opt-in full-transaction stream выдаёт один атомарный набор релевантных logs и
marker каждого transaction index. Pending overlay ждёт полную границу после
подписки/reconnect, проверяет все индексы до `transactionCount` и проецирует
накопленные receipts от canonical parent без RPC. 12-секундный live smoke
получил 55 полных headers; задержка доказательства полноты была p50 `0.079 ms`,
p95 `0.200 ms`, max `11.969 ms`, без gap. Архитектура учитывает будущий Denim:
transport сменится на canonical `newHeads/logs`, когда Base назначит активацию.

Первый event-driven smoke использует latest-only runner: текущая exact evaluation
не прерывается, но из всех пришедших за это время signals сохраняется только
последний. Это ограничивает очередь одним элементом и измеряет
`signal_to_evaluation_start` для реально обработанных states. Машинные результаты
пишутся только в новый JSONL artifact; URL и ключи в записи не попадают.

### Метрики

- `state_seen_at`, `filter_finished_at`, `eth_call_finished_at`;
- network, node execution и planner latency отдельно;
- размер и exact expected PnL;
- сколько следующих Flashblocks opportunity оставалась положительной;
- результат на следующем sealed canonical block;
- false positives дешёвого фильтра;
- theoretical capture при submit budgets 100/200/400/800 ms;
- expected revert gas при каждом budget;
- изменение opportunity distribution после моделируемой собственной сделки.

### Период

Минимум 72 непрерывных часа; предпочтительно семь дней с разными режимами
волатильности. RPC outage и пропуски явно исключаются из denominator, а не
считаются отсутствием возможностей.

### Gate

Продолжение возможно, если exact-size opportunities дают положительный ожидаемый
net PnL после conservative gas, достаточная доля живёт дольше measured
simulate-to-preconfirmation latency, а forecast failed-gas не уничтожает прибыль.

## E4d: локальный размер депозита

Pure-модель повторяет фактический порядок ICHI: консервативную оценку Vault,
mint shares, пропорциональный burn обеих positions и возврат свободных balances.
Локальный оптимизатор ищет максимум полного PnL на сетке логарифмически и затем
проверяет соседние точки. На max/p99/negative fork-блоках `$2k/$3k/$5k`
совпали с реальным `deposit → withdraw` до base unit. На положительных блоках
выбранные `$5k` совпали с полным executor; отрицательный блок был отклонён.

Fork gate для математики пройден. Canonical replica также побитно совпала со
свежим snapshot после настоящего Hydrex swap и внешнего Vault deposit. Hot-path
координатор теперь публикует Vault и exit pools только как одно поколение с
общим canonical block hash; Base-fork smoke загрузил реальные Vault, Pancake и
Aerodrome через этот барьер, а частичный update не становится видимым planner.
Pending/Flashblock identity barrier и recovery при неполном payload завершены.
Collector берёт размер из локального view и выполняет одну полную simulation
неизменённого calldata; отрицательные состояния проверяются периодически. Live
shadow подтвердил bounded latest-only обработку и совпадение расширенного
market fingerprint. Открытым остаётся длительный market gate, а не wiring:
[`e4d-local-sizing-results.md`](e4d-local-sizing-results.md).

## E5: безопасность

До canary нужны:

- тесты каждого final-balance и access-control invariant;
- fork-тесты всех разрешённых contract addresses и token orientation;
- fuzz границ amount, decimals, rounding, split sum и deadline;
- reentrancy/callback review каждого router path;
- проверка allowance и rescue;
- static analyzer без необъяснимых high findings;
- независимый ручной review contract diff;
- rehearsal deploy/pause/ownership transfer/monitoring без капитала.

Executor остаётся non-upgradeable. Любое изменение адресов или новый venue —
новая версия и повтор E2/E5, а не скрытая конфигурационная замена.

## E6: canary

Canary начинается только после E2–E5 и отдельного решения о production. Первый
capital cap — $2 000, но каждая сделка должна иметь положительный on-chain
`minProfit`; cap не означает обязательную торговлю.

Первые сделки выполняются по одной. Следующая разрешается после receipt,
сверки balances и очистки durable action guard. Наблюдаются:

- expected и realised PnL;
- success/revert gas;
- simulate-to-submit и submit-to-preconfirmation;
- WETH/shares/dust;
- изменение Vault inventory и deposit ratio;
- последующий DEX-arbitrage и признаки конкурента;
- повторяемость opportunity после публичного раскрытия первой сделки.

Переход к $3k–$5k требует положительного cumulative net PnL и отсутствия
необъяснимых deltas. Рост капитала не выполняется только потому, что контракт не
ревертился.

## Артефакты research

Тема эксперимента зарегистрирована в
`../research/docs/experiments/base-weth-usdc-atomic-routing.md`. Generated runs:

```text
../research/artifacts/experiments/base-weth-usdc-atomic/<run-id>/
```

Каждый завершённый run содержит `README.md`, `manifest.json`, нормализованные
данные, summary и при необходимости traces. Секреты, raw RPC URLs, private
submission payloads и ключи в artifact не сохраняются.
