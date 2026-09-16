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
| E4 | Укладываются ли detect/simulate/submit в доступное preconfirmation window? | Дешёвый filtered-receipt collector реализован; длительный latency/economics gate открыт | [`e4-pending-probe-results.md`](e4-pending-probe-results.md) |
| E4d | Можно ли выбирать deposit локально и оставить одну exact simulation? | Collector integration подтверждена; длительный market gate открыт | [`e4d-local-sizing-results.md`](e4d-local-sizing-results.md) |
| E5 | Выполняются ли contract safety invariants? | Частично в работе | tests, static review, независимый review |
| E6 | Даёт ли canary положительный realised net PnL? | Заблокирован E2–E5 | receipts и reconciliation |
| E7 | Переносится ли локальная модель на BSC без постоянного RPC polling? | Fixed-state и короткий live smoke пройдены; длительный PnL gate открыт | `../research/docs/experiments/bsc-wbnb-btcb-atomic-routing.md` |
| E8 | Можно ли вести весь Sonic portfolio одним дешёвым canonical shadow? | 24 направления прошли fixed-block и live event-replica smoke; часовой read-only run готов к запуску | `../../research/docs/experiments/atomic-vault-search/sonic-20260916.md` |
| E9 | Можно ли безопасно моделировать Flare portfolio и полный pool-flash executor? | Шесть рынков и gas-inclusive exact shadow подтверждены; submit gate закрыт | [`decisions/0016-flare-gas-inclusive-exact-gate.md`](decisions/0016-flare-gas-inclusive-exact-gate.md) |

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

Дефолтный collector подписывается только на canonical `newHeads` и узкие
`pendingLogs` исполнимого single-Pancake route. Aerodrome не запускает E4, пока
не войдёт в planner и executor. Для первого события уникальной транзакции
collector параллельно читает полный preconfirmed receipt и pending header,
проверяет transaction index/prefix и передаёт весь релевантный receipt локальной
модели одной атомарной операцией. Receipt и block имеют отдельные URL-роли;
отставший block получает один условный retry. Canonical state продвигается
локальным block commit, а узкие logs сверяются при старте, после stale/gap и раз
в настроенное число блоков. Bounded reconnect выдаёт gap/connection epoch и
останавливает run после восьми неудачных повторов.

Sequence tracker уже нормализует официальный raw diff и фактический accumulated
block format провайдера, проверяет index/transaction prefix и выдаёт gap event.
Opt-in full-transaction stream остаётся контрольным режимом: он выдаёт один
атомарный набор релевантных logs и marker каждого transaction index. Pending
overlay ждёт полную границу после подписки/reconnect, проверяет все индексы до
`transactionCount` и проецирует накопленные receipts от canonical parent без
RPC. 12-секундный live smoke
получил 55 полных headers; задержка доказательства полноты была p50 `0.079 ms`,
p95 `0.200 ms`, max `11.969 ms`, без gap. Архитектура учитывает будущий Denim:
transport сменится на canonical `newHeads/logs`, когда Base назначит активацию.

Оба режима используют latest-only runner: текущая exact evaluation не
прерывается, но из всех пришедших за это время views сохраняется только последний.
Exact simulation обязательна для положительного локального кандидата.
Отрицательная классификация проверяется на свежем view не чаще одного раза в
`SHADOW_NEGATIVE_AUDIT_SECONDS` (по умолчанию 300 секунд), поэтому её стоимость
ограничена временем, а не активностью пула. Машинные результаты пишутся только в
новый JSONL artifact; URL и ключи в записи не попадают.

Минутный локальный smoke с Ankr на pending HTTP-ролях после условного block retry
дал 32 receipt и 36 block reads без RPC errors; hydration p50 `262 ms`, три
перешедших block были отброшены. Отдельный адресный probe показал 6 Aerodrome и 3
Pancake signal logs в одном 20-секундном окне: до multi-route executor первые
являются чистым расходом. Полная матрица провайдеров и ограничения короткой
выборки находятся в [`rpc-provider-evidence.md`](rpc-provider-evidence.md).

Минутный RUVDS smoke с dRPC `newHeads`, Ankr pending HTTP и server-proven
preconfirmation signal/simulation завершился самостоятельно, без errors и gaps.
Он получил 30 heads, 11 pending logs и потратил 10 receipt плюс 11 block reads;
hydration p50 составил `255 ms`, planner p50 `3.2 ms`, signal-to-evaluation p50
`318 ms`.

Первый длительный filtered-run остановлен после 2 часов 39 минут: 440 local
plans, 216 exact evaluations, 11 recorded errors и 50 connection epochs. Семь
ошибок были повторным нарушением V3 liquidity invariant после накопленного
расхождения replica; coordinator теперь выполняет полный canonical reload после
такого сбоя. Второе ограничение run — искусственный максимум `$5,000`: старый
baseline чаще всего выбирал именно его, поэтому он не находил экономический
оптимум.

Read-only проверка диапазона до `$50,000` нашла допустимый exact cycle с net
`$1.489741`; Morpho держал около `215.9m USDC`, а строгий Vault deposit limit
составлял `10m USDC`. Полный локальный поиск по 48–50 котировкам до этого лимита
занимал `2–11 ms`. Следующий shadow использует Vault limit как верхнюю границу и
local gross gate `$0.07`, покрывающий оценку газа и минимальный net `$0.05`.

Alchemy `pendingLogs/newHeads` на RUVDS закрывались через 1–3 минуты, но те же
потоки на Mac и Selectel жили полные 180 секунд. Поэтому следующий 72-часовой
read-only run запускается на Selectel после короткого smoke; это меняет хост, но
не provider-neutral конфигурацию runtime.

Пятиминутный Selectel smoke commit `64b6f3d` завершился с exit `0`: 54 local
plans, пять exact negative audits, `0` errors/gaps и один connection epoch.
Planner p50/p95/max составил `4.177/5.955/19.129 ms`; все 228 HTTP RPC вызовов
завершились успешно. Соседние контейнеры остались healthy. После smoke запущен
72-часовой read-only run `20260913T173129Z-shadow-72h-64b6f3d`, плановое
окончание — 16.09.2026 около `17:31 UTC`. Верхняя граница равна строгому Vault
limit `10m USDC`, local gross gate — `$0.07`, negative audit — раз в 300 секунд.
Runtime не содержит submit path и не отправляет транзакции.

Следующий E4 run должен сравнить за одинаковое окно filtered-receipt и полный
контрольный режим: число уникальных market transactions, совпадение model
fingerprint/classification, hydration latency, полученные байты и provider CU.
Filtered режим допустим дальше только при отсутствии пропущенных market
revisions и при существенно меньшей стоимости.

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

## E4e: двухсторонний cbBTC/WETH shadow

Приоритет выбран по потенциальной прибыли и исполнимости: cbBTC-deposit Vault
держал около `$752k`, имел source fee `5 bps`, прямой Morpho cbBTC principal и
Pancake V3 cbBTC/WETH exit с fee `1 bp`. После первого smoke descriptor расширен
двумя Aerodrome pools (low-fee и deep) и Uniswap 5 bp: исторический exact probe
показывал, что глубокий Aerodrome выигрывает у Pancake на 1 cbBTC. Обратный
WETH-deposit Vault меньше (около `$83k`), но является отдельной возможностью и
использует тот же market stream почти без дополнительного provider traffic.

Generic ICHI model теперь принимает `depositTokenIndex` 0 либо 1. Base fork на
блоке `51,130,466` подтвердил обе реальные последовательности
`deposit → withdraw`; локальный Pancake quote побитно совпал с quoter в обоих
направлениях. Локальный 60-секундный smoke обработал 30 последовательных блоков
для каждого Vault через один WebSocket stream: `0` gaps, reloads, stale views и
errors. После bootstrap было `0` HTTP RPC; planner p95 был `4.138 ms` для
cbBTC-deposit и `4.999 ms` для WETH-deposit.

Начальные shadow costs консервативны, но предварительны: `100 sat` cbBTC и
`0.00005 WETH` на полный маршрут. Они нужны для раздельной записи gross/net и не
являются production gas proof. Перед submit требуется точная симуляция полного
calldata с актуальным L2 gas и Base L1 data fee.

Aerodrome fees обновляются одним batch-вызовом в каждом блоке с событием
dynamic pool и контрольным batch раз в 60 блоков. Ускоренный 30-секундный smoke
с контрольным порогом 5 блоков выполнил 5 batches для 9 pool reads, обработал
16 блоков и завершился с `0` gaps/reloads/errors. Использованный fee записывается
в каждое наблюдение. Это чтение нельзя без потери точности заменить редким
таймером: текущий Aerodrome `DynamicSwapFeeModule` вычисляет fee из расстояния
между current tick и 10-минутным TWAP, поэтому swap способен изменить fee без
административного события. Exact production simulation остаётся последней
проверкой непосредственно перед submit.

Первый smoke с четырьмя cbBTC exits выявил два инфраструктурных ограничения и
не был принят: повторная загрузка одних pools двумя Vault-направлениями вызвала
30-секундный provider timeout, а недостаточное bitmap-окно тонкого WETH/USDC
Aerodrome route достигло незагруженного слова. Общий bounded snapshot cache
устранил повторные reads; нужный bitmap radius увеличен. Повторный live-smoke
обработал 17 блоков с `0` route failures/gaps/reloads/errors, bootstrap занял
`4.406 s`, всего было 43 HTTP requests. Все три рынка считались за p95 около
`22 ms`.

На этом коротком окне low-fee Aerodrome 0.85 bp выиграл все 17 cbBTC→WETH
оценок: оптимум `0.0665 cbBTC`, gross около `208–209 sat`, conservative net
`108–109 sat`. Это один непрерывный режим, а не 17 независимых возможностей.
Fork сверка подтвердила точное совпадение локального Aerodrome output с router в
обоих направлениях.

Четырёхчасовой восьмирынковый run позже показал, что более глубокий Aerodrome
cbBTC pool создал 18,123 log notifications, но ни разу не выиграл прибыльную
котировку ни в одном направлении. Low-fee Aerodrome выиграл 706 из 895
прибыльных block observations, остальные выиграл Pancake. Дорогой deep route
исключён из hot descriptor; Uniswap 5 bp оставлен как дешёвый наблюдаемый
кандидат.

Selectel smoke общего трёхрыночного процесса с bootstrap concurrency `2`
обработал 89 блоков: `0` gaps/errors/stale work, `0` stderr, planner p95 около
`30 ms`. Bootstrap занял `59.6 s` и пережил один повтор provider-вызова; 52
dynamic-fee batches обслужили 66 pool reads. cbBTC→WETH был положительным в 45
из 89 последовательных наблюдений, с локальным conservative net до `831 sat`.
Эти строки относятся к одному ценовому режиму и ещё не являются числом
независимых исполнимых сделок.

72-часовой server shadow должен подтвердить стабильность общей подписки,
распределение gross/net opportunities, оптимальный размер и фактическую
добавочную стоимость второго направления. Он read-only и не содержит пути
отправки транзакции.

## E4f: WETH → USDC как следующий profit-first рынок

После cbBTC/WETH выбран Base Vault `0x07e7…89ad`. В address-valued screen он был
четвёртым по TVL (около `$101k`), но первые два ещё не реализованных кандидата
хуже исполнимы: USDC→HYDX ограничен примерно `$4.6k` внешней ликвидности, а
MCADE→WETH сочетает примерно `$3.5k` выхода с отсутствием прямого Morpho MCADE
principal. WETH→USDC имеет до `4,000 WETH` разрешённого депозита, большой Morpho
WETH balance и глубокие прямые выходы.

Descriptor сравнивает Pancake V3 1 bp и Aerodrome Slipstream 0.8 bp на одном
coherent block. Первоначально также наблюдался Uniswap V3 30 bp, но за 7,152
блока он ни разу не выиграл прибыльную WETH→USDC или USDC→WETH котировку и создал
2,457 оплачиваемых log notifications. Он исключён из hot descriptor; повторная
проверка относится к ограниченному offline experiment после изменения fee или
ликвидности, а не к постоянному polling.

Fork на блоке `51,130,466` подтвердил реальный token0-only
`deposit → withdraw`; Pancake USDC→WETH output совпал с on-chain quoter. Перед
длительным запуском нужен server smoke общего Base portfolio. Начальная стоимость
`0.00005 WETH` является conservative shadow estimate, а не production gas proof.

## E4g: WETH → cbXRP

Следующий Base рынок выбран после live exact comparison с WETH→cbETH, а не
только по TVL. На контрольном состоянии WETH→cbXRP имел оптимум около `8.581
WETH` и conservative net около `0.000485 WETH`. WETH→cbETH дал около `0.000173
WETH` даже при расширении поиска до `1000 WETH`. У cbXRP Vault доступен прямой
Morpho WETH principal без premium; Vault разрешает только token0 WETH и держал
около `12,909.7 cbXRP` paired inventory.

Первый shadow route — Aerodrome Slipstream `0xb90f…03d6`: около `$0.83m`
индексированной ликвидности и live fee `5 bps`. Fee module динамический, поэтому
route участвует в общем event-driven fee refresh. Более мелкий Pancake 5 bps
на live состоянии был отрицателен после conservative cost и пока исключён: его
безопасное подключение требует route-specific sizing cap, чтобы глубокий route
не ограничивался узким bitmap-окном мелкого пула.

Обратный Vault `0xc351…aeee` разрешает только token1 cbXRP и является отдельным
источником прибыли. Он делит Hydrex source, plugin и Aerodrome exit с
WETH→cbXRP, поэтому историческое окно 7,152 блоков не добавило ни одного нового
регулярного WSS event: у нового Vault не было собственных logs или релевантных
transfers. Morpho держал около `99.0m cbXRP`, а live `deposit1Max` был `10m
cbXRP`; descriptor ограничен на один шаг ниже строгой границы Vault.

Fork на блоке `51,130,466` подтвердил реальный `1,000 cbXRP deposit → withdraw`
и точное совпадение локальной WETH→cbXRP котировки с Aerodrome router. Первый
двухминутный девятирынковый Chainstack smoke обработал 62 блока: `0`
gaps/reloads/errors/route failures, `0/106` failed HTTP calls, bootstrap `5.90
s`. cbXRP→WETH был локально положительным в 24 строках; это одно короткое ценовое
состояние, а не 24 независимые сделки.

Финальный двухминутный Selectel smoke release `76fadd8` обработал 63 блока для
каждого из девяти рынков: `0` gaps, reloads, RPC failures, fallbacks и route
failures; `errors.jsonl` и stderr пусты. После него запущен единственный активный
72-часовой read-only run
`20260914T172159Z-base9-chainstack-72h-76fadd8` (окончание около
17.09.2026 17:22 UTC). На первом статусе все рынки имели 33/33 observations;
`cbXRP→WETH` считал каждый блок без собственной добавочной подписки. Предыдущий
run `20260914T170800Z-base9-chainstack-72h-da910d3`, в котором Aerodrome
WETH→USDC не покрывал полный размерный поиск, штатно остановлен и оставлен только
как диагностический dataset.

Локальный 30-секундный portfolio smoke обработал 16 блоков без
gaps/reloads/errors; WETH→cbXRP был положительным во всех строках, размер менялся
от `10.343` до `33.198 WETH`, conservative net — от `0.000675` до `0.001433
WETH`, evaluation p95 `20.8 ms`. Selectel smoke на Ankr HTTP обработал 62 блока
с `0` RPC failures/gaps/errors, bootstrap `6.46 s`, evaluation p95 около `40
ms` для четырёх рынков. Публичный Base preconf HTTP в предыдущей попытке дал
30-секундный timeout на dynamic-fee read и исключён из этого длительного run.

72-часовой read-only portfolio
`20260913T205106Z-base-profit-portfolio4-72h-76b61d5` запущен на Selectel с
Ankr canonical HTTP и общей Alchemy canonical-подпиской. Первый статус содержал
один обнаруженный head gap; fail-closed reload всех четырёх рынков завершился,
после чего наблюдения продолжились. Старый трёхрыночный процесс остановлен, его
данные сохранены.

## E4h: USDC → WETH как обратное направление

USDC-deposit Vault `0x0C9b…26c6` использует тот же Hydrex source и те же
Pancake/Aerodrome exits, что WETH→USDC. Morpho предоставляет прямой USDC
principal без premium. Live exact local screen выбрал Pancake 1 bp около
`25,195.9 USDC`: gross `0.060495 USDC`, conservative net `0.010495 USDC` после
фиксированного shadow cost `$0.05`. Это слишком тонко для production-решения,
но достаточно для shadow: полный gas и exact calldata simulation должны
отфильтровать ложную прибыль перед любым будущим submit.

Пятирынковый локальный smoke обработал 16 блоков с `0` gaps/errors/reloads;
USDC→WETH был положительным в 5 состояниях, с net до `0.272968 USDC`, а общий
evaluation p95 остался в диапазоне `23–28 ms`. Selectel smoke на Ankr HTTP
обработал 48 блоков с `0` RPC failures/gaps/errors, bootstrap `7.27 s` и p95
около `56–60 ms`. Затем запущен 72-часовой read-only portfolio
`20260913T210052Z-base-profit-portfolio5-72h-fbcd566`; прежний четырёхрыночный
процесс остановлен. На первой минуте long-run один head gap был обнаружен и
полностью восстановлен до продолжения оценок.

На блоке `51288278` крупная пробная точка WETH→USDC вышла из первоначального
окна Aerodrome `wordRadius=4`: модель могла покрыть депозит до `3973.065 WETH`
при настроенном максимуме `4000 WETH`. Исторический replay подтвердил, что
`wordRadius=5` покрывает весь диапазон (`3999.999 WETH`) и требует только два
дополнительных bitmap word на snapshot. Descriptor расширен до этой измеренной
границы; неполный snapshot по-прежнему считается ошибкой маршрута.

На блоке `51,295,229` сдвиг цены и ликвидности снова вывел максимальную
WETH→USDC точку за окно: Aerodrome требовал word `-768`, поэтому route корректно
отключался, хотя меньшие размеры оставались исполнимыми. Live probe на одном
block показал: `wordRadius=5` воспроизводит ошибку, `wordRadius=6` обсчитывает
все три exit route по полному диапазону с 45 local quotes каждый. Окно расширено
на один word в обе стороны; это увеличивает только bootstrap snapshot и не
добавляет RPC в block hot path. Минутный восьмирыночный Selectel smoke обработал
34 блока с `0` route failures/reloads/gaps/errors, `0/97` failed HTTP requests и
пустым stderr.

После добавления девятого рынка новый Selectel smoke обнаружил следующую
реальную границу на блоке `51,308,168`: при `wordRadius=6` максимальная пробная
точка WETH→USDC достигала незагруженного word `-767`. Сравнение на одном и том
же snapshot показало, что `wordRadius=7` и `8` оба завершают все 45 вызовов
optimizer и выбирают одинаковый минимум `0.01 WETH`; радиус `7` поэтому является
минимальным измеренным исправлением. Regression fork закреплён на этом блоке.
Два дополнительных bitmap word читаются только в общем bootstrap/recovery
snapshot этого pool и не расширяют постоянную WebSocket-подписку.

Первый smoke с радиусом `7` был отклонён: уже на блоке `51,308,398` полный
поиск требовал word `-764`; радиусы `7`, `8` и `9` fail-closed, а `10` завершал
те же 45 котировок. Финальный descriptor использует радиус `16`, то есть шесть
слов запаса сверх измеренного минимума. На контрольном snapshot увеличение с
`10` до `16` добавило 12 bitmap words и 27 initialized ticks (`110 → 137`),
но оба набора по-прежнему загружаются двумя batch `eth_call`; steady-state
число запросов и WebSocket events не меняется. Regression перенесён на этот
более тяжёлый блок.

## E4i: WETH → cbETH

Шестой Base descriptor покрывает token1-only Vault `0x8a81…f05a`. На live
снимке он держал около `10.23 cbETH` paired inventory; Morpho имел более `18k
cbETH` и `77k WETH`, поэтому прямой WETH principal не ограничивает разрешённый
Vault диапазон. Выход `0x47ca…7348` использует Aerodrome Slipstream с
динамической fee около `0.65 bp` и индексированной ликвидностью около `$2.6m`.

Live screen был положительным, но слабее cbXRP: conservative net около
`0.000173 WETH` даже при диапазоне до `1000 WETH`. Рынок остаётся полезным для
длительной статистики из-за дешёвого глубокого выхода. Source plugin этого
Vault не beacon proxy, поэтому descriptor фиксирует и проверяет полный runtime
code hash.

Exact fork подтвердил реальный token1 `deposit → withdraw` и точное совпадение
локального cbETH→WETH quote с Aerodrome router. Полный suite завершился с 160
passing tests. Selectel smoke commit `3080486` обработал 49 блоков по шести
рынкам с `0` gaps/reloads/RPC/route errors; bootstrap занял `8.23 s`. После smoke
запущен 72-часовой read-only run
`20260914T074649Z-base-profit-portfolio6-72h-3080486`, а предыдущий
пятирынковый процесс остановлен.

## E4j: USDC → cbBTC

Седьмым Base descriptor выбран Vault `0x5feb…dd27`. Среди ещё не подключённых
рынков это наиболее простой profit-first кандидат: снимок screening оценивал
Vault примерно в `$47.5k`, Morpho предоставляет прямой USDC principal без
premium, а paired cbBTC имеет несколько глубоких прямых выходов. Более крупный
`USDC→HYDX` пока отложен: его индексированный внешний выход составлял лишь около
`$4.6k` и требует отдельной модели Hydrex exit pool.

На блоке `51,292,276` Vault разрешал только token0 USDC deposit, держал
`32,619.812712 USDC` и `0.19290993 cbBTC`, а `deposit0Max` превышал `$10m`.
Descriptor ограничивает исследовательский поиск `$1m`, сравнивает Pancake V3
`1 bp`, Aerodrome Slipstream с live dynamic fee около `3.36 bp` и Uniswap V3
`5 bp`, и вычитает консервативные `$0.05` fixed costs. Прямой source plugin
зафиксирован runtime code hash, поэтому его незаметная замена закрывает рынок.

Fork на блоке `51,130,466` подтвердил реальный `USDC deposit → withdraw`,
совпадение локальной ICHI-модели с событиями Vault в пределах `1,000 ppm` и
побитовое совпадение локального cbBTC→USDC quote с Pancake Quoter. Локальный
семирынковый smoke обработал 17 последовательных блоков с `0`
gaps/reloads/RPC/route errors, bootstrap `6.32 s` и общим evaluation p95 не выше
`41.9 ms`. В этом коротком режиме новый рынок был отрицательным примерно на
`$0.052` после fixed cost и выбирал минимальный `$1` deposit; это текущий
ценовой режим, а не основание исключать рынок из длительного shadow.

Selectel smoke commit `3267496` обработал 50 блоков для семи рынков с `0`
gaps/RPC/route errors и пустым stderr; bootstrap занял `10.28 s`, общий
evaluation p95 остался ниже `84.6 ms`. Затем запущен 72-часовой read-only run
`20260914T083133Z-base-profit-portfolio7-72h-3267496`. На первых 64 блоках
ошибок или stale work не было; новый активный Pancake exit трижды пересёк
центральное bitmap word, поэтому replica выполнила fail-closed reload и каждый
раз продолжила наблюдения. Предыдущий шестирынковый run остановлен после
проверки нового процесса, его данные сохранены.

## E4k: cbETH → WETH

Обратный Vault `0x5057…9060` добавлен сразу после USDC→cbBTC, потому что это
отдельный источник прибыли с собственными inventory и deposit limit, но он
разделяет уже загруженные Hydrex cbETH/WETH source, direct plugin и Aerodrome
exit с WETH→cbETH. Morpho предоставляет прямой cbETH principal без premium.
Добавление рынка поэтому требует только второй Vault replica и локальный
optimizer, без нового exit snapshot или WebSocket потока.

Fork на блоке `51,130,466` подтвердил реальный token0 `cbETH deposit → withdraw`
и точное совпадение локального WETH→cbETH output с Aerodrome router. Локальный
восьмирынковый smoke обработал 17 блоков с `0` gaps/reloads/RPC/route errors,
bootstrap `5.82 s` и portfolio evaluation p95 `34.7 ms`. В этом коротком режиме
оптимум оставался на минимуме `0.01 cbETH`, net был около `-0.00005084 cbETH`
после fixed cost; длительный shadow нужен для других ценовых режимов.

Selectel smoke commit `f548c73` обработал 50 блоков для восьми рынков с `0`
gaps/reloads/RPC/route errors и пустым stderr; bootstrap занял `10.12 s`, p95
двух новых рынков остался около `85 ms`. Затем запущен 72-часовой read-only run
`20260914T084256Z-base-profit-portfolio8-72h-f548c73`. Первый статус после 34
блоков был полностью чистым для всех восьми рынков. Семирынковый run остановлен
только после этой проверки, его наблюдения сохранены.

Длительный run обнаружил частые reload USDC→cbBTC около границы bitmap word.
На блоке `51,293,972` Uniswap tick перешёл из word `-27` в `-26`, но при
`wordRadius=2` в памяти всё ещё оставались как минимум по одному полному word с
обеих сторон текущей цены. Причиной reload была слишком строгая проверка
равенства начальному центральному word. Replica теперь сохраняет такое
безопасное внутреннее смещение и перечитывается только при достижении внешнего
word окна; `wordRadius=1` по-прежнему перечитывается при первом пересечении.
Пятнадцатиминутный Selectel smoke через Chainstack после исправления обработал
453 блока с `0` reload/gaps/errors/stale work, одним соединением, `0/411` failed
HTTP requests и пустым stderr.

Release `0014bf3` развёрнут после полного test suite. Старый run `f548c73`
остановлен после 2,044 блоков: его 12 reload относились только к исправленной
границе USDC→cbBTC, а gaps/errors остальных рынков были нулевыми; dataset
сохранён. Проверка lifecycle показала, что container command должна начинаться
с `exec node`: без `exec` PID 1 shell не передавал SIGTERM, с `exec` отдельный
шестиблочный smoke записал финальный `kind=stopped`, `signal=SIGTERM`, закрыл
потоки и завершился с exit `0`. Текущий 72-часовой read-only run
`20260914T095254Z-base-profit-portfolio8-72h-0014bf3` запущен именно так; первые
34 блока дали `0` reload/gaps/errors/RPC failures и пустой stderr.

## E4l: cbBTC → USDC

Десятым Base descriptor выбран обратный Vault `0x2515…1b6a`. Он является
отдельным источником прибыли с собственным inventory, но разделяет Hydrex
USDC/cbBTC source и все три exit pools с USDC→cbBTC. Поэтому рынок расширяет
существующий адресный фильтр только адресом Vault и не добавляет нового DEX
snapshot или отдельной WebSocket-подписки.

На live block `51,308,916` Vault разрешал token1 cbBTC deposit до `99 cbBTC`,
держал `0.08684265 cbBTC` и `1,726.555695 USDC`; deposit ratio в cbBTC-оценке
составлял около `79.86%`. Source fee был `5 bp`, а основной Pancake exit —
`1 bp`. В текущем выровненном состоянии локальный поиск выбирал минимум
`0.00001 cbBTC` с gross `-1 sat` и conservative net `-101 sat`; отрицательный
одиночный снимок не заменяет длительный shadow.

Fixed fork на block `51,130,466` подтвердил реальный token1
`cbBTC deposit → withdraw`, ошибку локальной ICHI-модели менее `1,000 ppm` и
побитовое совпадение обратной USDC→cbBTC котировки с Pancake Quoter. Диапазон
исследовательского поиска составляет `0.00001–1 cbBTC`, шаг — `0.000001 cbBTC`,
conservative fixed cost — `100 sat`.

Локальный 45-секундный Chainstack smoke обработал 25 последовательных блоков для
всех десяти рынков: `0` gaps, reloads, RPC failures, fallbacks и route errors,
`250` observations и пустой `errors.jsonl`. На весь процесс пришлось `81` HTTP
call; новый рынок не добавил exit snapshot или dynamic-fee pool read. Его
evaluation p95 составил `33.387 ms`, максимум — `34.612 ms`.

Двухминутный Selectel smoke release `5ce6e62` обработал 63 блока для всех десяти
рынков: `0` gaps/reloads/errors/stale work/route failures, `0/101` failed HTTP
calls, один WSS connection и пустые stderr/`errors.jsonl`. Новый рынок получил
63 observations, его evaluation p95 составил `78.319 ms`, максимум — `85.033
ms`. После smoke запущен единственный активный 72-часовой read-only run
`20260914T175907Z-base10-chainstack-72h-5ce6e62` с плановым окончанием около
17.09.2026 17:59 UTC. Предыдущий девятирынковый run штатно остановлен с exit `0`
после 1,145 блоков без gaps, errors или RPC failures; его dataset сохранён.

Первые 4,023 блока нового run выявили отдельную границу WETH→USDC Aerodrome:
глобальный диапазон Vault до `4,000 WETH` превышает исполнимую глубину этого
конкретного exit и создавал ожидаемый `IncompleteTickSnapshot`, хотя Pancake
оставался рабочим. Это не исправляется неограниченным чтением bitmap: на live
состоянии радиусы `16/32/64` покрывали только примерно `134/341/357 WETH`.

Статический cap `100 WETH` с radius `24` был отклонён серверным smoke: при
изменении liquidity он снова достиг края на 39 из 63 блоков. Вместо угадывания
cap optimizer теперь по opt-in descriptor находит двоичным локальным поиском
наибольший deposit, который покрывает загруженный snapshot, и затем ищет PnL
только внутри доказанного диапазона. Не классифицированная ошибка по-прежнему
закрывает route. Radius увеличен до `32`: на контрольном блоке он покрывал
`127.862 WETH` из фактически доступных примерно `130.767 WETH`, тогда как
Pancake сохраняет полный диапазон `4,000 WETH`. Дополнительная работа не делает
RPC-вызовов. Двухминутный локальный Chainstack smoke обработал 63 блока без
route failures: доказанный предел Aerodrome менялся от `111.638` до `130.045
WETH`, evaluation p95 WETH→USDC составил `41.454 ms`. Все 910 отклонённых проб
были локальными шагами двоичного поиска и не попали в error stream.

Повторный двоичный DEX-поиск оказался излишне дорогим на Selectel. Финальный
вариант переносит из V3 quote точный paired-token input, обработанный до края
snapshot, и находит соответствующий deposit только локальной математикой
Vault. Серверный 120-second smoke `20260914T204523Z-base10-fast-capacity-smoke`
обработал 63 блока без gaps, errors или route failures; верхняя граница
Aerodrome менялась от `140.270` до `153.513 WETH`, на каждый блок приходилась
ровно одна классифицированная граничная проба. Planner p95 WETH→USDC снизился
с `212.101 ms` у двоичного варианта до `169.511 ms`. Горячий путь по-прежнему
не добавляет RPC-вызовов.

После полного прогона 180 тестов и этого smoke запущен активный 72-часовой
read-only run `20260914T204953Z-base10-chainstack-72h-672e03a`, плановое
окончание — около 17.09.2026 20:50 UTC. На первых 41 блоках у него были `0`
gaps/errors/stale work/route failures и `0/91` failed HTTP calls; WETH→USDC
planner median составила `142.304 ms`. Предыдущий run `5ce6e62` штатно
остановлен с exit `0`, его накопленный dataset сохранён.

## E4m: USDC → HYDX и constant-product exit

Одиннадцатым Base descriptor добавлен USDC-only Vault
`0xff8b…73f7`. На блоке `51,314,957` он держал около `201,041.48 USDC` и
`3.884m HYDX`; direct Morpho USDC даёт principal без premium. Единственный
проверенный внешний выход — Hydrex Classic `0x605a…2E1d` — заметно мельче:
резервы составляли около `92.86k HYDX` и `2,213.12 USDC`. Поэтому этот рынок
полезен как отдельная возможность, но его исполнимый и оптимальный размер
ограничивает внешний pool impact, а не Vault TVL.

Hydrex Classic не использует V3 ticks. Для него добавлена отдельная volatile
constant-product replica под тем же exit interface: coherent snapshot при
bootstrap, локальное применение только `Sync(uint256,uint256)` и quote без RPC.
Runtime code hash пула зафиксирован; `stable=false` проверяется. Прямой
`getFee()` на контрольном блоке вернул `180`: для этого deployment это единицы
по `0,001 bp`, то есть `18 bp` или `1,800` millionths. Локальная формула с
точным integer rounding побитно совпала с `getAmountOut` для HYDX→USDC и
USDC→HYDX на размерах от одной базовой единицы до крупных долей reserves.

Fixed Base fork на блоке `51,130,466` подтвердил реальный
`USDC deposit → withdraw`, ICHI amount/share prediction в пределах `1,000 ppm`
и побитовое совпадение HYDX→USDC выхода с контрактом. Fee перечитывается одним
Multicall раз в 60 блоков, но обычный `Sync` не вызывает HTTP read; свежая exact
transaction simulation остаётся обязательной перед будущим исполнением.

Финальный 180-секундный Selectel smoke через Chainstack обработал 94 блока по
всем одиннадцати Base markets: `0` gaps/reloads/errors/stale work/route failures,
`0/138` failed HTTP attempts, пустые `errors.jsonl` и stderr. USDC→HYDX получил
94 observations с неизменной fee `1,800 pips`; текущий optimum был `$20.82`,
gross `$0.019194` и conservative net `-$0.030806`. Самостоятельный повторный
planner benchmark занимал около `2.1 ms`; portfolio wall-time p95 `88.611 ms`
включает конкурентное выполнение всех рынков. Полный suite завершился с `187`
passing tests, включая реальный fork-cycle нового Vault и exact exit parity.

После smoke запущен активный 72-часовой read-only run
`20260914T220702Z-base11-chainstack-72h-e662261`, плановое окончание — около
17.09.2026 22:07 UTC. Первые 31 блок × 11 рынков дали `0` error lines и пустой
stderr. Прежний 10-рынковый `20260914T204953Z-base10-chainstack-72h-672e03a`
после проверки нового процесса штатно остановлен с exit `0`; его dataset
сохранён. Heartbeat monitoring переведён на новый run.

Первый 11-рынковый smoke одновременно подтвердил накопившуюся проблему старого
WETH/USDC route: Pancake snapshot с radius `1` перезагружался при колебании tick
между соседними bitmap words. В активном 10-рынковом run это дало по `28`
reload для WETH→USDC и USDC→WETH за `2,004` блока. Radius увеличен до `2`:
добавляются только два bitmap reads при редком bootstrap, block hot path и число
подписок не меняются, а один word движения сохраняет необходимый запас с обеих
сторон.

## E4n: WETH → MCADE и внешний Aerodrome Classic fee source

Двенадцатым Base descriptor выбран WETH-only Vault `0x07d3…9fc5`. На блоке
`51,317,242` он держал около `13.46 WETH` и `10.40m MCADE`; source fee был `5
bps`, а Morpho держал более `78k WETH` прямого principal без premium. Обратный
MCADE-deposit Vault крупнее, но Morpho MCADE balance равен нулю, поэтому он не
исполним в принятом flash-loan-only контуре. WETH→MCADE является отдельной
возможностью с доступным funding.

Выход Aerodrome Classic `0x2b4a…26b5` мелкий: около `0.695 WETH` и `1.73m
MCADE` reserves на контрольном блоке. Его `stable=false`; factory
`0x420d…40Da` возвращал fee `30 bp`. Pool и factory runtime code hashes, token
orientation и связь `pool.factory()` с descriptor проверяются при bootstrap.
Factory fee читается общим Multicall раз в 60 блоков, а `Sync` обновляет reserves
локально без HTTP.

Fixed Base fork на блоке `51,130,466` подтвердил реальный `1 WETH deposit →
withdraw`, ICHI prediction в пределах `1,000 ppm` и побитовое совпадение
MCADE→WETH local quote с `getAmountOut`. Размер shadow ограничен impact мелкого
exit pool; крупный Vault TVL сам по себе не делает большой trade исполнимым.

Финальный 180-секундный 12-рынковый Selectel smoke обработал 87 блоков по
каждому рынку. Новый рынок не имел route failures и после одного общего
fail-closed recovery продолжил считать каждый блок; `errors.jsonl` и stderr
пусты. Recovery потребовался, когда primary Chainstack WSS не присылал heads 15
секунд: соединение было закрыто, все replicas перечитаны, новый epoch продолжил
работу. За run было 211 HTTP attempts, одна primary-ошибка успешно повторилась
на том же endpoint без fallback.

В текущем состоянии WETH→MCADE выбирал минимальные `0.01 WETH`: gross
`-0.000015292729415192 WETH`, после fixed cost net
`-0.000065292729415192 WETH`. Это отрицательное ценовое состояние, а не причина
отключать рынок до long-run. Planner сделал 32 локальные котировки; его p95 был
`100.471 ms`, общий evaluation p95 рынка — `100.533 ms`. При расширении до 12
параллельных результатов JSONL writer был сериализован через один
backpressure-aware tail на stream: это устранило Node listener warnings без
изменения planner или RPC hot path. Полный suite завершился с `189` passing
tests, включая 25 Base quote/fork checks.

Первый 12-рынковый long-run позднее выявил provider-neutral recovery gap: после
ошибки canonical WSS все replicas начали fail-closed bootstrap, но Node socket
вернул `ECONNRESET`. Низкоуровневый код не входил в классификацию retryable
ошибок, поэтому HTTP fallback plan не выполнил даже вторую попытку primary и
процесс завершился. `ECONNRESET` и остальные стандартные временные socket/DNS
коды теперь классифицируются так же, как ethers `NETWORK_ERROR`: primary
повторяется один раз, затем проверяются cold fallbacks. Execution revert и
malformed contract output по-прежнему не повторяются.

## E4o: пакет из пяти Base Vault

Чтобы не передеплоивать shadow после каждого descriptor, следующий цикл
объединяет USDC→DAI, WETH→weETH, WETH→WOLF, WETH→BNKR и WETH→FACY. Пять Vault
добавляют шесть уникальных exit pools: DAI использует два выхода, остальные —
по одному. Все source pools на фиксированном блоке `51,130,466` были unlocked,
разрешали только ожидаемый deposit token, имели TWAP `1200/60` и
`communityFee=1000`; Morpho держал прямой USDC/WETH principal без premium.

Один batch fork test выполнил реальные `deposit → withdraw` для всех пяти
Vault, сохранил ошибку локальной ICHI-модели ниже `1,000 ppm` и побитово сравнил
локальный exact-input выход с соответствующим Uniswap QuoterV2, Pancake
QuoterV2 или Aerodrome SwapRouter. После сокращения bitmap window для BNKR и
FACY до одного center word весь test занял около `0.7 s` на прогретом fixed
fork; оба route остаются fail-closed bounded при выходе за загруженную
ликвидность.

Два временно отложенных варианта были зафиксированы отдельно. На этом этапе
Treble WETH/USDC source с `communityFee=100` нельзя было подключать без
fee-growth модели либо дорогого reload после каждого source swap; точное
расширение позднее реализовано и проверено в E4u. Aerodrome BNKR→WETH `~26 bp`
сначала дал расхождение
между локальным quote и router output, поэтому BNKR временно использовал
статический Uniswap `100 bp`. Причина и последующее подключение дешёвого
маршрута описаны в E4s.

Произвольные Base fixed costs (`$0.05`, `0.00005 WETH`, `100 sat`) удалены из
market descriptor. Shadow теперь классифицирует строго положительный gross от
одной base unit и сохраняет cost/net отдельными полями. Это расширяет
наблюдаемость слабых возможностей, но не меняет production gate: исполнение
требует точной полной simulation и вычитания gas плюс OP Stack L1 fee.

Финальный 180-секундный Selectel smoke обработал 94 последовательных блока по
всем 17 Base markets: `0` gaps/reloads/errors/stale work/route failures,
одна WSS connection epoch, пустые `errors.jsonl` и stderr. Bootstrap занял
`11.48 s`; весь run использовал 169 HTTP attempts без failures или fallback,
из них 140 batched `eth_call`. Новые рынки добавили state только при bootstrap
и через общий filtered-log поток; отдельных polling loops нет.

WETH→weETH имел положительный gross во всех 94 наблюдениях, но максимум текущего
поиска `100 WETH` давал всего `0.000000077398312163 WETH`: это ниже реального
transaction cost и показывает, зачем shadow хранит слабый gross независимо от
production fee gate. USDC→DAI, WETH→WOLF, WETH→BNKR и WETH→FACY в этом окне
были gross-negative. Результат не исключает их будущие ценовые режимы.

После smoke commit `fa7defa` запущен 72-часовой read-only run
`20260915T035124Z-base17-chainstack-72h-fa7defa`; плановое завершение — около
18.09.2026 03:51 UTC. Первые 32 блока × 17 рынков дали `0` errors и пустой
stderr. Предыдущий 12-рыночный run остановлен штатно с exit `0`; второй случайно
запущенный его дубликат также был остановлен, чтобы не удваивать provider usage.
Heartbeat monitoring переведён на новый run.

## E4p: второй пакет из пяти Base Vault

Следующий пакет расширяет один Base collector с 17 до 22 рынков:
USDC→KIBBLE, USDC→wtCOIN, WETH→VIRTUAL, WETH→TIBBIR и WETH→cbLTC. Выбор
ограничен Vault с активным deposit limit, прямым USDC/WETH principal в Morpho,
unlocked Hydrex source и `communityFee=1000`. Поэтому batch не требует нового
funding adapter, сети или ветки в planner.

Fixed Base fork `51,130,466` выполнил реальный `deposit → withdraw` для всех
пяти Vault. Ошибка ICHI prediction осталась ниже `1,000 ppm`; exact-input local
quote побитово совпал с Uniswap QuoterV2, тремя вариантами Aerodrome SwapRouter
и `getAmountOut` Aerodrome Classic. Один общий fork test теперь проверяет все
десять рынков двух expansion batches и каждый объявленный exit descriptor.

У wtCOIN проверены два возможных выхода. Aerodrome CL `30 bp` с индексированной
ликвидностью около `$129k` прошёл exact parity. Uniswap `100 bp` имел около
`$27k`, требовал непропорционально широкого bitmap window и не мог улучшить
результат относительно более дешёвого глубокого пула; он удалён до runtime
smoke, чтобы не оплачивать лишние state и events.

120-секундный Selectel smoke обработал 66 последовательных блоков × 22 рынка:
`0` gaps/reloads/errors/stale work/route failures, одна WSS connection и пустой
stderr. Bootstrap занял `12.84 s`; run использовал 182 HTTP-вызова без failure
или fallback и получил 379 KB по WSS. Контрольный Base17 на 65 блоках использовал
152 HTTP-вызова, 307 KB и `11.78 s` bootstrap. Пять новых рынков добавили около
20% HTTP и 23% wire traffic вместо отдельного сетевого потока или пяти polling
loops.

WETH→cbLTC показал положительный gross во всех 66 блоках: на верхней границе
поиска `100 WETH` он составил `0.000258318120579394 WETH` до gas. Это только
shadow-сигнал, а не разрешение execution: результат упирается в границу и
требует long-run плюс точный gas полной транзакции. KIBBLE, wtCOIN, VIRTUAL и
TIBBIR в этом окне были gross-negative. Следующая граница evidence — Base22
long-run; Base17 остаётся контрольным до чистого запуска нового процесса.

После smoke commit `ef59148` запущен 72-часовой read-only run
`20260915T041426Z-base22-chainstack-72h-ef59148`; плановое завершение —
18.09.2026 около `04:14 UTC`. Первые 22 блока × 22 рынка дали `0` errors и
пустой stderr. Base17 после этого остановлен штатно с exit `0`, без errors или
stderr, чтобы не оплачивать два одинаковых сетевых потока. Heartbeat monitoring
переведён на Base22.

## E4q: третий Base batch

Третий пакет добавляет WETH→DEXTF, WETH→cbADA и USDC→MRDN. DEXTF сочетает Vault
около `$52.5k` с единственным очень мелким Aerodrome exit около `$48`; его
назначение в shadow — получить фактическую capacity-limited оценку. cbADA и
MRDN имеют Vault около `$341/$325`, но выходы около `$71k/$127k`. Более мелкие
совместимые Vault не включены, чтобы не добавлять оплачиваемые active-pool events
до доказательства пользы.

Fixed Base fork `51,130,466` подтвердил для всех трёх реальный `deposit →
withdraw`, ошибку ICHI prediction ниже `1,000 ppm` и побитовое совпадение
локального exact-input quote с соответствующим Aerodrome SwapRouter. Все source
pool unlocked, принимают только ожидаемый USDC/WETH и имеют
`communityFee=1000`; exit fee читается динамически (`30/25/100 bp`). Следующая
граница — полный suite и один общий 25-рыночный Selectel smoke перед заменой
текущего Base22 long-run.

Полный suite завершился с `203` passing tests, включая `38` Base quote/fork
checks. 120-секундный Selectel smoke обработал 65 блоков × 25 рынков: `0`
gaps/reloads/errors/stale work/route failures, одна WSS connection и пустой
stderr. Bootstrap занял `13.69 s`; run использовал 204 HTTP-вызова без failure
или fallback и получил 421 KB по WSS.

DEXTF на всех 65 блоках корректно помечался `quoteCapacityLimited`: мелкий exit
не дал planner принять недоступную ликвидность Vault. На минимальных размерах
все три новых рынка были gross-negative; это состояние цены, а не ошибка
маршрута. Фактическая следующая граница — чистый старт Base25 long-run, после
которого Base22 можно остановить без параллельного provider расхода.

После smoke commit `1cb39af` запущен 72-часовой read-only run
`20260915T092838Z-base25-chainstack-72h-1cb39af`; плановое завершение —
18.09.2026 около `09:28 UTC`. Первые 26 блоков × 25 рынков дали `0` errors и
пустой stderr. Base22 остановлен штатно с exit `0` после 9,459 блоков: transport
имел `0` gaps/errors/fallback, а 28 записей `canonical-reload` были ожидаемыми
fail-closed перечитываниями отдельных Vault после `Burn`/`Collect` и не
останавливали общий поток. Heartbeat monitoring переведён на Base25.

## E4r: полный Base33 batch и funding capacity

Четвёртый пакет добавляет восемь доступных направлений без новой сети или
отдельного collector: VVV→USDC, VIRTUAL→WETH, WMTX→WETH, EURC→WETH,
KTA→WETH, wstETH→WETH, cbDOGE→WETH и cbLTC→WETH. Один descriptor-driven
portfolio теперь содержит 33 рынка. Текущий Morpho balance каждого уникального
deposit token читается одним Multicall3 при bootstrap и раз в 60 блоков;
planner ограничивает размер этим balance и не добавляет RPC-вызов на рынок в
block hot path. Подробная карта Vault, lenders и entry-multihop находится в
[`base-market-funding.md`](base-market-funding.md).

Fixed Base fork подтвердил для новых направлений реальный `deposit → withdraw`
и exact exit quote. Проверка EURC выявила две параллельные версии Aerodrome
Slipstream: pool создан новым CLFactory, поэтому старый router молча давал quote
другого пула с расхождением около `6.66 bps`. Descriptor использует router
новой factory; его результат совпал с локальной моделью до base unit. Полный
suite после исправления содержит `214` passing tests: 58 planner, 86 shadow,
24 executor fork и 46 quote/fork.

Локальный Base33 smoke обработал 41 блок × 33 рынка: 1,353 observations, `0`
gaps/errors/reloads/route failures/stale work и один funding-capacity batch для
13 уникальных токенов. Несжатый JSONL показал, что 72-часовой run потребует
несколько гигабайт. Опциональный `SHADOW_COMPRESS_OBSERVATIONS=1` сохраняет тот
же lossless JSONL в streaming gzip и в локальном smoke уменьшил файл примерно
в `14.8×`, не меняя расчёт или RPC hot path.

120-секундный Selectel smoke release `11d3a0a` обработал 70 блоков × 33 рынка:
2,310 observations, строго 33 строки на блок и по 70 строк на рынок. Получено
`0` вычислительных, transport и route errors, `0` gaps/capacity skips и пустой
stderr. Две записи `canonical-reload` относятся к одному реальному Hydrex Burn
и штатно восстановили обе стороны Vault. Gzip прошёл integrity check и занял
205 KB.

Base25 после этого остановлен штатно с exit `0` на 9,453 блоках и 236,325
observations. Единственный WSS gap вызвал fail-closed перечитывание всех 25
рынков; три неудачные RPC-попытки восстановились на primary, без fallback и
финальной ошибки. Остальные 34 reload относятся к Hydrex Burn/ExcessTokens и
выходу локальной модели за загруженное tick window. Его закрытый 280-МБ JSONL
сжат до 8.9 МБ.

72-часовой read-only Base33 run
`20260915T144354Z-base33-chainstack-72h-11d3a0a` запущен на Selectel; плановое
завершение — 18.09.2026 около `14:44 UTC`. Первый periodic interval дал 40
блоков × 33 рынка, `0` gaps/reloads/errors/route failures/capacity skips,
`0` failed RPC и `0` fallback. Run позднее остановлен штатно для установки
mixed-route release; его продолжение описано в E4s.

## E4s: mixed exits и временно закрытый Vault

Полный direct-pool audit по paired tokens Base33 нашёл дополнительные выходы
для VIRTUAL/WETH, KTA/WETH, cbDOGE/WETH и cbBTC/USDC. Release `d618e78`
добавляет один mixed replica set для совместного выбора V3-like и Aerodrome
Classic routes на одном canonical block/hash. Последующая проверка
BNKR/WETH dynamic-fee Slipstream `0xCDD442e2…9aa4` установила, что прежний fork
майнил approval между snapshot и router quote. Из-за нового block timestamp
модуль успевал пересчитать fee. Approval перенесён до snapshot; quote на одном
block совпадает до base unit, и pool добавлен через существующий generic
`feeMode=dynamic`. Прогноз fee будущего блока не делается: production gate всё
равно использует полную transaction simulation.

После изменения весь suite снова содержит `219` passing tests. Отдельный
30-секундный Base33 smoke обработал 22 блока × 33 рынка с `0` errors и route
failures; BNKR во всех 22 блоках выбрал Aerodrome при fee `2732` pips вместо
Uniswap 100 bps. Текущий серверный long-run `b28daae` оставлен без
перезапуска: BNKR route войдёт в следующий накопленный shadow release.

Полный suite mixed-route release содержит `219` passing tests. Локальный
16-блочный smoke имел `0` ошибок; серверный smoke
`20260915T151140Z-base33-mixed-routes-smoke-d618e78` обработал 70 блоков × 33
рынка, строго 33 observations на block, с `0` gaps/errors/reloads/route failures
и пустым stderr. Новый VIRTUAL/WETH 5-bps route был выбран в 67 из 70 блоков,
а новый cbBTC/USDC route — в 26 из 70.

Первый long-run mixed release
`20260915T151536Z-base33-mixed-routes-72h-d618e78` остановился fail-closed после
35 обработанных блоков: USDC/HYDX Vault штатно сменил `deposit1Max` на ноль, но
collector трактовал это как повреждение quote всего portfolio. Release
`b28daae` исправляет границу ответственности: `depositMax <= minimumDeposit`
даёт наблюдение `vault-deposit-limit-below-minimum` только этому рынку;
отрицательный/нецелый limit и ошибки модели остаются fatal.

После `219` passing tests серверный smoke
`20260915T-vault-limit-smoke-b28daae` обработал 71 блок × 33 рынка: 2,343
observations, строго 33 на block и 71 на рынок, `0` gaps/errors/reloads/route
failures, валидный gzip и пустой stderr. Все 71 USDC/HYDX observations получили
ожидаемый skip при нулевом limit; Chainstack primary обслужил все 303 HTTP
вызова без fallback.

Исправленный 72-часовой read-only run
`20260915T1747Z-base33-mixed-routes-72h-b28daae` запущен на Selectel; плановое
завершение — 18.09.2026 около `17:47 UTC`. Первый periodic interval дал 43
блока × 33 рынка, `0` gaps/errors/reloads/route failures/RPC failures и `0`
fallback; HYDX получил 43 ожидаемых deposit-limit skips. Heartbeat monitoring
переведён на этот run.

## E4t: Base34 и первый multihop exit

Base34 добавляет cbBTC→KIBBLE Vault `0x11455f9F…B32`. Deposit token — cbBTC,
доступный напрямую в Morpho без premium; paired KIBBLE не имеет подходящего
прямого выхода в cbBTC. Generic route layer описывает один exact-input путь
KIBBLE→WETH→cbBTC через Uniswap V3 `0x8c686cfA…78eB` (`30 bp`) и Aerodrome
Slipstream `0x70aCDF2A…bAE1` (dynamic fee около `25 bp`). Прежняя оценка `32,5
bps` была арифметической ошибкой; корректная номинальная сумма — около `55 bps`
до price impact и gas.

Route descriptor проверяет endpoints и token pair каждого hop против
загруженного состояния. Quote последовательно передаёт полный integer output
следующему pool и не делает дополнительных RPC-вызовов во время оптимизации.
Все hops входят в одну immutable market generation; повтор pool внутри одного
пути запрещён, потому что потребовал бы мутации состояния между swaps. Прямые
routes сохраняют прежний одношаговый интерфейс.

Узкая planner-проверка содержит `66` passing tests. Fixed Base fork выполнил
реальный `cbBTC deposit → KIBBLE withdraw`, затем сравнил оба локальных hops с
Uniswap Quoter и Aerodrome Router на одном состоянии; финальный cbBTC совпал до
base unit. Полный expansion batch содержит `22` passing fork cases, весь suite
— `223` passing tests.

45-секундный Base34 smoke обработал 29 последовательных блоков × 34 рынка:
986 observations, строго 34 на block и 29 на рынок, `0` gaps/errors/reloads/
route failures/stale work, валидный gzip и пустой errors file. Chainstack
primary выполнил 268 HTTP attempts без ошибки и fallback. cbBTC→KIBBLE выбрал
маршрут с fee `[3000,2500]` pips во всех 29 блоках и во всех был gross-positive:
оптимум достиг descriptor cap `0.5 cbBTC`, gross составил `0.02879927 cbBTC` до
gas. Локальный двухшаговый поиск занял до `73.7 ms`; это приемлемо для
canonical shadow, но является отдельной latency-границей до pending execution.

Серверный 120-секундный smoke
`20260915T1825Z-base34-multihop-smoke-92f457c` обработал 78 блоков × 34 рынка:
2,652 observations, строго 34 на block, `0` gaps/errors/reloads/route failures,
`0/321` failed HTTP attempts, без fallback и с валидным gzip. Новый маршрут был
gross-positive 78/78 с тем же результатом `0.02879927 cbBTC`; server maximum
evaluation latency составил `278.92 ms`. BNKR 78/78 выбрал dynamic Aerodrome.

После smoke запущен 72-часовой read-only run
`20260915T1830Z-base34-multihop-72h-92f457c`, плановое завершение — 18.09.2026
около `18:30 UTC`. Первый periodic interval дал 43 блока × 34 рынка, `0`
gaps/errors/stale work/route failures/RPC failures/fallback и 43/43 наблюдения
cbBTC→KIBBLE. Две точечные reload WETH/USDC соответствовали одному реальному
Hydrex `ExcessTokens`, обе ориентации восстановились и продолжили наблюдения.
Предыдущий Base33 run `b28daae` штатно остановлен с `SIGTERM` и exit `0` после
1,353 блоков; его dataset сохранён. Heartbeat monitoring переведён на Base34.

## E4u: Trebleswap LP fee accrual и Base36

Следующий batch добавляет обе стороны Trebleswap WETH/USDC: USDC→WETH Vault
`0xa0cabee4…d4fb4` и WETH→USDC Vault `0x669505c9…d244`. Их общий Algebra Integral
source `0x82E4c6Da…961A` имеет `communityFee=100`, поэтому прежняя модель
principal + stored `tokensOwed` была недостаточна: 90% source swap fee
продолжает накапливаться между Vault actions и влияет на цену следующего
deposit/withdraw цикла.

Новая fee-accrual граница проверяет Vault factory `0xbA096706…c187E`, NFT
manager `0x457225b7…976e`, нулевой farming contract, оба NFT id, tokens, deployer,
ranges, liquidity и stored owed fees. Она воспроизводит Algebra
`getInnerFeeGrowth` с uint256 wrap, Q128 floors и ICHI distribution с
`ammFee=65%`, `baseFee=15%`. После каждого canonical source swap достаточно
одного Multicall3 из шести чтений: pool state, два total fee growth и три
уникальных boundary ticks. Любая котировка до refresh запрещена; Vault action
или factory fee event запускает полный reload.

Unit boundary дала `34` passing tests. На fixed Base блоках `51,130,465 →
51,130,466` инкрементальная модель после реального source Swap полностью
совпала со свежей загрузкой, включая totals, free balances, NFT fee accrual и
oracle ticks. Реальные `deposit → withdraw → exit` обеих ориентаций совпали с
локальной моделью и router outputs; Pancake output совпал до base unit.
Полный planner/shadow/contract/fork suite завершился с `232` passing tests.

Эта проверка выявила существующую ошибку evidence у общего Aerodrome
WETH/USDC exit. Pool `0x4e392f…16dd` принадлежит новому factory
`0xf8f2eB…61Ef`, а generic fork использовал router старого factory и фактически
исполнял через `0xdbc699…30f1`. Descriptor теперь фиксирует официальный router
нового deployment `0x698Cb2…A92F`; после исправления локальный output снова
совпадает до base unit.

150-секундный локальный smoke обработал 75 блоков × 2 рынка: 150 observations,
два реальных source Swap, `0` gaps/errors/reloads/route failures и `0/61`
failed HTTP attempts. Source-fee refresh добавил только два HTTP multicall за
весь прогон; всего было 56 `eth_call`, включая 36 общих dynamic-exit-fee batch.
WETH→USDC был gross-positive в 2 из 75 блоков, максимум
`0.00005306679431345 WETH` до gas; USDC→WETH на этом окне положительных
состояний не дал.

Финальный 180-секундный Selectel smoke release `3176a4f` обработал 99
последовательных блоков × 36 рынков: 3,564 observations, строго 99 на каждый
рынок, два Trebleswap source Swap, `0` gaps/errors/reloads/stale work/route
failures, пустой errors file и валидный gzip. Chainstack primary выполнил 349
HTTP attempts без ошибки или fallback; bootstrap занял `20.03 s`. В этом окне
USDC→WETH был gross-positive 34/99 с максимумом `2.582574 USDC`, обратная
ориентация положительных состояний не дала.

72-часовой read-only run
`20260915T194437Z-base36-treble-72h-3176a4f` запущен на Selectel; плановое
завершение — 18.09.2026 около `19:45 UTC`. Первые 68 блоков дали ровно 68
observations обоим новым рынкам, `0` gaps/errors/reloads/route failures и
`0/314` failed HTTP attempts. Предыдущий Base34 run остановлен штатно с exit
`0` после 2,327 блоков; его dataset сохранён. Heartbeat monitoring переведён на
Base36.

## E4v: reverse Vaults и taxed Uniswap V2 exit

Накопленный Base batch добавляет BNKR→WETH и FACY→WETH через уже загруженные
source/exit pools и VIRTUAL→CEO как новый рынок. Обратные Vault не создают новых
pool subscriptions. VIRTUAL→CEO использует legacy ICHI address positions,
Thirdfy Algebra Integral source и фиксированный Uniswap V2 CEO/VIRTUAL pair.
Exit берёт `30 bp`, а CEO дополнительно удерживает текущий `1%` sell tax при
переводе в зарегистрированный liquidity pool.

На зафиксированном Base блоке `51,357,774` реальная последовательность
`deposit → withdraw → transfer CEO → Uniswap V2 swap` дала прибыль в VIRTUAL:
`0.00518199` на размере `1`, `0.473438` на `100`, `1.02431` на `250`,
`1.56754` на `500`, `1.712308` на `750` и `1.52681` на `1,000`. На более
свежем согласованном состоянии локальный optimizer выбрал около `726.9 VIRTUAL`
и `1.7137292367 VIRTUAL` gross surplus за 38 локальных quote calls. Ни один из
этих quote calls не обращался к RPC.

Exact fork подтверждает реальные обе обратные Vault сделки и VIRTUAL→CEO до
base unit с фактическим transfer tax. Общий planner/shadow/contract/fork suite
завершился с `239` passing tests. Закрытые сейчас PEPE→WETH, USDC→ZRO,
WETH→UP и USDC→GURU не добавлены в активный portfolio: их live deposit max был
равен нулю. Их состояние должно отслеживаться одним редким batched watcher, а не
постоянной полной market replica.

120-секундный общий Chainstack smoke
`atomic-base39-smoke-20260915T210145Z` обработал 66 последовательных блоков ×
39 рынков: 2,574 observations, `0` gaps/errors/reloads/route failures и пустой
errors file. Все 330 HTTP attempts прошли через primary без fallback; bootstrap
занял `15.52 s`. Median evaluation всего portfolio составила `73.09 ms`, p95 —
`78.95 ms`. VIRTUAL→CEO был gross-positive 66/66 и каждый раз выбирал
`726.9 VIRTUAL` с `1.713729236672517326 VIRTUAL` gross; FACY→WETH был
gross-positive 66/66, BNKR→WETH положительного состояния не дал.

Long-run остаётся исследовательским: этот batch не добавляет executor, ключ,
submit path или capital-moving конфигурацию. После одного общего Base39 smoke
отдельные smoke каждого рынка не требуются.

При подготовке серверного запуска выяснилось, что предыдущий Base36 завершился
fail-closed после 1,107 блоков: максимальная WETH→cbXRP котировка дошла до
bitmap word за пределами загруженного `wordRadius=3`, единственный route был
помечен failed и остановил portfolio. Повтор на точном блоке `51,357,174`
показал, что увеличение окна даже до шести слов всё равно не покрывает
искусственный максимум `100 WETH`, а минимальные `0.01 WETH` на этом состоянии
были убыточны. Для cbXRP включён общий `boundToLoadedLiquidity`: optimizer
переводит доступную paired-token capacity обратно в deposit grid и продолжает
искать внутри точной локальной области. Это сохраняет fail-closed семантику для
неизвестных ошибок и не увеличивает bootstrap или block RPC.

Финальный 180-секундный Selectel smoke release `e5c785a` обработал 98 блоков ×
39 рынков: 3,822 observations, `0` gaps/errors/reloads/route failures и пустой
errors file. Все 363 HTTP attempts завершились на Chainstack primary без
fallback. Исправленный WETH→cbXRP дал 98/98 observations без capacity failure;
VIRTUAL→CEO и FACY→WETH были gross-positive 98/98.

72-часовой read-only run
`20260915T211651Z-base39-taxed-72h-e5c785a` запущен на Selectel; плановое
завершение — 18.09.2026 около `21:17 UTC`. Первая контрольная точка после 38
блоков содержала ровно 38 observations для каждого нового рынка,
`0` gaps/errors/reloads/route failures и `0/299` failed HTTP attempts. Процесс
не содержит ключа, executor или submit path.

## E4w: завершающий direct Base batch

Следующий общий batch добавляет четыре Vault, отобранные по структурным, а не
моментальным признакам: address-valued TVL не меньше `$1k`, прямой Morpho
principal и исполнимый независимый exit. В него вошли WETH→AIXBT Thirdfy,
WETH→USDC QuickSwap, WETH→DEGEN Pancake и USDC→wtCOIN AerodromeV2. Текущий PnL,
deposit ratio и paired inventory использовались только для проверки модели:
они меняются вместе с рынком и не являются причиной исключать Vault.

Batch добавил общий standard-V3 ICHI source adapter для Pancake address
positions и Aerodrome Slipstream NFT positions, а также Hydrex Algebra exit
adapter для wtCOIN. На fixed fork локальная Hydrex quote совпала с официальным
router до base unit. Общий Base expansion fork проверил `31` market cases, а
полный planner/shadow/executor/quote suite завершился с `246` passing tests.

Закрытые Vault вынесены из hot path в отдельный observational registry. Общий
network-profile watcher читает `allowToken0/1` и оба deposit limits всех
кандидатов одним Multicall3 на сеть. Команда `npm run check:base-vault-limits`
проверяет семь Base Vault, а `npm run check:bsc-vault-limits` — 25 BSC Vault.
Live-проверка Base на блоке `51,360,932` получила семь статусов `closed` и ноль
сигналов, требующих внимания. Переход в
`open-review-required` не активирует рынок автоматически: сначала обязательны
проверка descriptor, route, funding и fixed-fork цикла.

На Selectel watcher запускается persistent systemd timer
`atomic-base-vault-limit-watch.timer` ежедневно в `03:17 UTC`. Каждый запуск
сохраняет отдельный JSON в
`/opt/atomic-arbitrage-shadow/watch/base-vault-limits/`; ненулевой
`attentionRequiredCount` завершает one-shot service ошибкой, но не меняет
portfolio. Первый серверный запуск на блоке `51,361,466` снова получил семь
закрытых Vault и ноль сигналов через primary endpoint.

Финальный 180-секундный Selectel smoke
`20260915T223356Z-base43-smoke-81d6e63` обработал 100 последовательных блоков ×
43 рынка: 4,300 observations, `0` gaps/errors/reloads/route failures и пустой
errors file. Все 392 HTTP attempts завершились через Chainstack primary без
fallback; bootstrap занял `21.35 s`. Каждый из четырёх новых рынков дал ровно
100 observations. Нулевой PnL новых рынков в этом коротком окне не меняет
решение об их наблюдении.

После чистого smoke прежний Base39 был остановлен на последней сохранённой
контрольной точке в 2,468 блоков; его dataset не удалён. Новый read-only run
`20260915T223950Z-base43-72h-81d6e63` запущен на Selectel до 18.09.2026 около
`22:40 UTC`. Первая контрольная точка после 38 блоков содержала 1,634
observations, `0` gaps/errors/reloads/route failures и `0/331` failed HTTP
attempts. В процессе по-прежнему нет ключа, executor или submit path.

Этим покрыт текущий direct Base-каталог с Morpho principal, TVL от `$1k` и
найденным выходом. Следующие Base-направления требуют отдельной экономики:
entry multihop, альтернативный flash principal, поиск отсутствующего exit или
снятие текущего TVL-порога. Закрытые Vault остаются в дешёвой очереди повторной
проверки, а не считаются навсегда непригодными.

Первый длинный Base43 checkpoint выявил два безопасных reload одного нового
маршрута `base-usdc-wtcoin-aerodrome-v2`: на блоках `51,361,531` и
`51,361,921` локальная Hydrex replica получила отрицательную
`liquidityGross`. Историческое воспроизведение локализовало причину в loader:
Algebra Integral хранит `tickTable` по raw tick с разрешением 1, а прежняя
нормализация ошибочно делила индексы на текущий `tickSpacing=60`. Поэтому
snapshot не содержал реальные границы и первый `Burn` вычитал ликвидность из
нуля. Исправление отделяет `bitmapTickSpacing` от position `tickSpacing`;
исторический regression обязан продвинуть snapshot через блок `51,361,531` и
побитово совпасть со свежим снимком следующего блока.

Исправление release `ffee0c6` прошло общий planner/shadow suite (`166` passing),
полный Base quote/fork suite (`58` passing), contract fork suite (`24` passing)
и отдельный historical regression проблемного Burn. Финальный Selectel smoke
`20260915T2336Z-base43-algebra-smoke-ffee0c6` обработал 99 блоков × 43 рынка:
4,257 observations, `0` gaps/errors/reloads/route failures. Проблемный
`base-usdc-wtcoin-aerodrome-v2` дал все 99 наблюдений без reload.

После чистого smoke прежний run остановлен с сохранением dataset. Новый
read-only run `20260915T234418Z-base43-72h-ffee0c6` запущен на Selectel до
18.09.2026 около `23:44 UTC`. Контрольная точка после 129 блоков содержала
5,547 ожидаемых market observations, `0` gaps, вычислительных ошибок,
route failures, failed RPC и fallback. Один `canonical-reload` у
`base-weth-tibbir` вызван реальным Hydrex Burn, изменившим позицию Vault, и
штатно восстановил coherent snapshot. `base-usdc-wtcoin-aerodrome-v2` прошёл
эту точку без повторения ошибки bitmap.

## E5: безопасность

До canary нужны:

- durable action boundary реализована и проверена отдельно от signer/submit:
  transaction hash сохраняется до внешнего эффекта, unknown result и restart
  блокируют новую action, corrupt state fail-closed; production wiring всё ещё
  отсутствует;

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

Первый Slither-run и точечная triage всех 14 результатов записаны в
[`e5-static-analysis.md`](e5-static-analysis.md). Глобальные detectors не
отключены; повторный run должен оставаться пустым. Это объясняет автоматические
findings, но не заменяет независимый review.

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

## E7: BSC WBNB/BTCB canonical shadow

Второй read-only market descriptor фиксирует ICHI Vault/source plugin,
Pancake V3 exit pool, token orientation/decimals, Aave Pool и ожидаемый premium.
Loader принимает прямой Algebra plugin только при совпадении полного runtime
code hash; Base beacon route остаётся прежним вариантом той же проверки.

На BSC block `121688032` общая модель загрузила Vault с decimals `18/18`, direct
plugin и Pancake fee `500`, после чего выбрала минимальный размер как наилучший в
отрицательном состоянии. Независимый exact fork experiment подтвердил
`deposit → withdraw → Pancake swap → Aave repay` и premium `5 bps` для размеров
`0.05–5 WBNB`.

20-секундный live smoke канонического transport обработал 49 последовательных
блоков и один market log без gap, reload или error. После начального snapshot
больше не было HTTP-вызовов: весь run использовал 11 calls (`6 eth_call`, четыре
block reads и один code read). Локальная evaluation имела median `2.071 ms`, max
`5.821 ms`; прибыльных состояний не было. Полный длительный shadow должен
измерить независимые положительные режимы и подтвердить редкость late logs/reload,
а full-transaction BSC simulation остаётся обязательным gate до любого executor.

Финальный двухминутный Selectel smoke commit `b4ec64a` обработал 140
последовательных блоков и два market logs: `0` gaps/reloads/errors, один
connection epoch и `0` stderr. После bootstrap было всего 11 HTTP calls; 140
котировок рассчитаны локально. Затем запущен 72-часовой read-only run
`20260913T184541Z-bsc-pnl-72h-b4ec64a`, плановое окончание — 16.09.2026 около
`18:45 UTC`. Диапазон равен `0.05–5 WBNB`, funding cost — `5 bps`, gas bound —
`1.4m × 0.05 gwei`. Этот run не содержит ключа, executor и submit path.

Длительный run выявил дефект transport, который двухминутный smoke не мог
показать: бесплатный PublicNode WSS закрывал соединение с code `1006` примерно
каждые 20 минут и временами пропускал отдельные heads внутри живого соединения.
Полная reload на каждый такой пропуск сохраняла корректность, но теряла блоки и
создавала лишний HTTP расход. Канонический collector теперь оставляет будущие
heads в bounded buffer и дочитывает разрыв до 16 блоков через настроенный HTTP
RPC. Header chain, каждый log block hash и связь с будущим head проверяются до
применения. При любой неоднозначности остаётся прежняя полная reload.

Следующий длительный run показал ещё один независимый источник лишних reload:
Hydrex pool часто публикует `Fee(uint16)` вместе со `Swap`. За первые `14,790`
блоков replica перечиталась 22 раза, хотя RPC ошибок и backfill failures не
было. Историческая проверка блоков `121811618` и `121817678` применила все
события кроме `Fee`, затем сравнила результат со свежим on-chain snapshot:
совпали 18 полей Vault/source state, позиции, totals, spot и оба TWAP.
`Fee` теперь игнорируется только в source Vault replica; `CommunityFee`,
plugin/config, flash/excess и события позиции по-прежнему вызывают reload.

16 сентября BSC descriptor расширен одним общим batch до семи открытых
направлений с прямым Aave principal и структурным TVL около `$45,118.41`:
WBNB→BTCB, обе WBNB→USDT Vault, USDT→ETH, BTCB→WBNB, USDT→THE и ETH→WBNB.
Они используют пять уникальных source pools и десять уникальных exits; общие
pool snapshots загружаются один раз. Для четырёх concentrated-liquidity pair
groups одновременно моделируются реальные Pancake V3 1/5 bp exits, а USDT→THE
сравнивает Thena V2 20 bp и Uniswap V3 30 bp. Текущий PnL не использовался как
фильтр рынка.

Локальный двухминутный portfolio smoke на блоках `122212880–122213164`
обработал `284 × 7 = 1,988` observations: `0` gaps, reloads, errors и route
failures. Bootstrap занял `8.38 s`; весь run использовал `81` HTTP RPC attempt,
обычные блоки считались локально. Бесплатный dRPC WSS в предыдущей попытке
достиг free-plan limit после 57 блоков, тогда как PublicNode завершил полный
smoke одной connection. Следующий gate — один час read-only shadow всего batch;
он решает, оправдан ли постоянный BSC network stream. Ни executor, ни ключ, ни
submit path в профиль не добавлены.

Промежуточный batch checkpoint встретил farming-версию ICHI Vault: перед
`Rebalance` она дважды испустила `RewardsCollected(uint256,uint256)`. Event
добавлен в общий Vault ABI и остаётся консервативной причиной reload; игнорировать
его отдельно небезопасно. Rebalance той же транзакции всё равно требует свежий
coherent snapshot, поэтому это не добавляет отдельную торговую ветку.

Параллельный десятиминутный transport check через BSC Chainstack обработал
`1,344 × 7 = 9,408` observations: `0` model/route errors, `0` прибыльных
состояний, два безопасных stream gap, один одноблочный backfill и `209` HTTP
attempt. В этом окне не было late-log reload, наблюдавшихся через PublicNode;
добавлять искусственную block-задержку в общий assembler поэтому не потребовалось.
Самым близким был USDT→THE: `11.24 bps` gross на размере `17.64 USDT`, но
после `0.0088 USDT` Aave premium оставалось лишь `$0.011` до gas. Референсный
BSC full-cycle fork использовал `1.291m gas`, или около `$0.046` при измеренных
`0.05 gwei`; даже без дополнительного резерва состояние отрицательно. Это cost
estimate, а не минимальный profit threshold: итоговый gate остаётся строго
`netProfit > 0`.

Полный часовой control run `20260916T114257Z-bsc7-1h-b0ba484` завершился с
exit `0`: `7,975` observations на каждый из семи рынков (`55,825` всего),
`0` прибыльных состояний, `0` RPC/model/route failures. PublicNode создал `32`
transport gap, три одноблочных backfill и около `29` общих reload на рынок;
всего потребовалось `2,318` HTTP attempt. Три «unknown event» в старом release
являлись уже классифицированным `RewardsCollected`; текущий decoder обрабатывает
их как безопасную причину reload. Десятиминутный Chainstack check использовал
примерно вдвое меньше HTTP в пересчёте на час и не встретил late logs, но
экономического результата не изменил.

При текущих `$45.1k` direct-principal TVL и Aave premium `5 bps` постоянный BSC
shadow не запускается. Он не окупает отдельный network stream по этому окну;
остаются суточный watcher закрытых Vault и воспроизводимые descriptors. Решение
пересматривается после открытия крупного Vault, появления более дешёвого flash
principal либо отдельного нового измерения, а не через постоянный платный idle
monitoring.

Отдельный cold-path registry содержит 25 BSC Vault с нулевым deposit limit и
последним известным суммарным TVL около `$468,960`. Live-проверка на блоке
`122,215,113` получила `25 closed / 0 attention` через primary RPC. Вся сеть
потребовала один block read и один Multicall3; WSS, pool replicas и постоянный
shadow для закрытых Vault не запускаются. При открытии limit рынок переходит
только в ручной route/funding review.

Общий watcher release `09fee17` развёрнут на Selectel двумя суточными timers:
Base в `03:17 UTC`, BSC в `03:19 UTC`. Контрольные запуски на блоках Base
`51,385,154` и BSC `122,217,038` завершились через primary endpoint со статусами
`7 closed / 0 attention` и `25 closed / 0 attention`. Оба используют один
block read и один Multicall на сеть.

Тот же cold-path формат подготовлен для значимых закрытых Vault из глобального
снимка: Hedera `33 / ~$3,005m`, Celo `34 / ~$209k`, Polygon `16 / ~$46.9k`,
Linea `11 / ~$94k`, Nibiru `4 / ~$40.8k`, Ethereum `9 / ~$161.7k` и Flare
`7 / ~$232.8k`. Порог строки равен `$1k`; дубликаты нескольких Polygon factory
сведены по Vault address. Эти profiles пока не запускаются: сначала нужен
явный RPC каждой сети и live-подтверждение одного batched чтения.

Hot runtime новой сети запускается только при суммарном deposit-open TVL не
меньше `$20k`; меньший открытый слой не окупает отдельные WSS, bootstrap и
replicas и остаётся в daily Multicall watch. Это network-level gate: небольшой
Vault внутри уже оплаченного потока не исключается автоматически. Для Ethereum
до gas-inclusive доказательства применяется более строгий research floor
`$50k` на один Vault; `eth_call` остаётся бесплатным preflight, но отправленный
revert тратит gas.

## E8: Sonic review batch и canonical shadow

Sonic batch фиксирует `24` направления с TVL от `$1k`, найденным независимым
выходом и flash principal. Каталог содержит конкретные Vault/source identities,
маршруты, code hashes и порядок lenders Silo → Balancer → Aave. Весь batch
подключён к `CANONICAL_SHADOW_MARKETS` одним chain-level процессом; collector
никогда не отправляет транзакции.

Единый fixed-block suite на Sonic block `79,286,023` через
`SONIC_CHAINSTACK_RPC` загрузил все `24` Vault, проверил `13` независимо
моделируемых non-Balancer exits и Beets USDC/stS weighted pool. Локальный
weighted quote совпал с Balancer V2 `queryBatchSwap` в обе стороны. Отдельная
проверка обнаружила, что Beets WBTC/WETH и wS/stS являются Gyro ECLP, хотя
первичный каталог называл их 50/50 weighted. Их code hash, pool id, Vault, fee,
token order, balances, token rates, rate providers и ECLP params подтверждены.
Отдельная BigInt-модель совпала с `queryBatchSwap` в обоих направлениях обоих
Gyro pools; weighted approximation для них запрещена.

После уточнения все `24/24` primary направления имеют поддержанную fixed-state
модель. Для `stS↔wS` Gyro также сохранён как альтернатива уже поддержанному
Shadow CL выходу. Добавлены Balancer V2 event replica, live Silo/Balancer/Aave
capacity, редкий batched Gyro rate refresh и общий локальный sizing при
ограничениях выходной кривой.

Финальный локальный 60-секундный live smoke обработал 27 последовательных блоков
по всем 24 направлениям: `0` gaps/errors/reloads/route failures, одна WSS-сессия
и `189` HTTP calls, из которых `144` — общий bootstrap. После bootstrap на
каждом новом блоке сделки считаются локально; flash capacities обновились одним
batch, а отсутствие Gyro rate events не создало дополнительных reads. Два
рынка дошли до положительной локальной экономики, что подтверждает полный путь
от event state до optimizer, но короткое окно не оценивает месячную прибыль.

Первый серверный checkpoint выявил `22` безопасных reload за `321` блок:
несколько Sonic sources с Algebra state испускают стандартный семипольный V3
`Swap`, а decoder принимал только девятипольную Integral форму. Обе сигнатуры
теперь нормализуются одинаково. Повторный 90-секундный live smoke обработал
`51` блок и `9` market logs по всем `24` направлениям с `0`
gaps/errors/reloads/route failures и `0/192` failed HTTP calls. Редкий
`CollectFees` остаётся корректной причиной reload, пока точный переход fee
checkpoints не доказан отдельно.

Часовой серверный run затем обнаружил вторую форму того же ABI-смешения:
SwapX source USDC/wS испустил стандартный `Burn` без Integral-поля
`pluginFee`. Topic и payload проверены на реальном блоке; decoder теперь
принимает обе формы и сохраняет прежнее правило: чужой Burn не меняет Vault
replica, Burn принадлежащей Vault позиции вызывает fail-closed reload.

Пять дополнительных wrapper-направлений с последним известным суммарным TVL
около `$105,439` зависят от одного Balancer V3 Stable pool
`0x54Ca…884A`. Они не входят в hot shadow, пока pool paused или recovery mode.
Команда `npm run check:sonic-route-dependencies` читает полный dynamic state
этого pool одним fixed-block Multicall и создаёт только
`open-review-required`: автоматическая активация запрещена. Это сохраняет
видимость scUSD/wstkscUSD/bUSDC/aSonUSDC очереди без отдельного WSS или пяти
полноценных market replicas.

Суточный Selectel timer выполняет эту проверку в `03:21 UTC`. Первый запуск
release `09fee17` на Sonic block `79,294,660` подтвердил `initialized=true`,
`paused=true`, `recoveryMode=true`, поэтому пять направлений остались в cold
path и сигналов на review не возникло.

## E9: Flare fixed-state batch и pool-flash executor

Flare batch собран на block `69,914,622`, hash
`0x1baca7f32015715063f1b4ddc77113d52a9baadaf47032109ebb13aa2884ff13`.
Шесть направлений stFLR↔WFLR, stXRP↔FXRP и WFLR↔USD₮0 имеют суммарный
структурный TVL около `$2.163m`. Один fixed-block suite через
`FLARE_EVM_ANCR_RPC` загрузил все шесть Vault, четыре уникальных exit pool и
все asset-specific flash capacities.
Он подтвердил `lastFee=5 bps` у обоих SparkDEX V4 sources и ICHI factory
`baseFee=20%`. Проверка верифицированного legacy Vault показала более важную
границу: deposit делает `burn(0)`, но не collect, поэтому 100% accrued LP fees
остаются в `tokensOwed` и входят в mint denominator. Будущие collect/rebalance
распределят 20%, однако немедленный deposit→withdraw старые fees не получает.
Отдельный fork-тест сопоставил локальную котировку с реальными Deposit/Withdraw
для WFLR→USD₮0 с ошибкой менее `1000 ppm` по shares и обоим token amounts.

Оба Enosys exits являются EIP-1967 proxy. Snapshot требует proxy code hash,
implementation `0x23F0…A88E` и implementation code hash
`0x02d3…e18d`. Продажа выполняется через фиксированный Enosys standard-V3
router; угадывать pool callback ABI не требуется. Низкокомиссионный SparkDEX
V3 exit и Enosys могут использоваться одновременно через split в millionths.
Локальный split planner проверяет обе одиночные продажи и совместный optimum,
после чего повторно котирует фактически округлённые executor amounts. Это чистое
вычисление по репликам и не добавляет RPC. Arbitrary minimum-improvement порога
в shadow нет: сохраняется любой положительный прирост, а gas остаётся
обязательной частью будущей exact simulation.

Для stFLR principal найден независимый SparkDEX V4 stFLR/SPRK pool с balance
около `10,6m stFLR`. Его Algebra Integral flash проверен по code hash, plugin и
фиксированной комиссии `1 bp`; source pool не используется lender из-за его
reentrancy lock. Прямой независимый stFLR/WFLR exit имеет небольшую текущую
ликвидность около `$2,5k`, поэтому ограничивает объём, но не исключает крупный
Vault структурно.

Fork suite выполнил ненулевой полный цикл
`Spark V3 flash → ICHI deposit → withdraw → 50/50 Spark+Enosys exit → repay`.
Перед этим он развернул immutable executor из descriptor каждого из шести
направлений и тем самым проверил реальные Vault, lender, token order, router
code hash, Algebra plugin и fee bindings обеих сторон каждой пары. Второй
полный fork-цикл использовал Algebra flash с `1 bp` и вернул principal+fee без
остаточных balances или allowances.
Для детерминированного положительного случая тест предварительно сдвинул цену
Spark exit на fork; это проверка исполнения, а не свидетельство live-profit.
Principal `100,000 WFLR`, flash fee `50 WFLR`, индуцированный surplus
`17,990.403361585998127036 WFLR`, gas `2,095,194`. После сделки executor имел
нулевые WFLR/USD₮0/share balances и нулевые Vault/router allowances, lender
получил principal плюс fee. Отдельный случай с недостижимым minimum profit
reverted всю цепочку.

Команда воспроизведения:

```text
npm run test:flare:fork
```

Flare descriptors добавлены в `CANONICAL_SHADOW_MARKETS`, но запускаются
отдельной командой `npm run collect:shadow:flare`; это не добавляет Flare RPC к
Base/Sonic процессам. Первый 90-секундный smoke обнаружил отдельные Algebra
`SwapFee`/`BurnFee` события: они являются fee evidence перед обычным `Swap`, а
не неизвестным изменением состояния. После явного decoder fix повторный smoke
обработал `79` blocks и `474` market observations с нулём gaps, errors, reloads,
route failures и failed RPC. Он использовал `77` HTTP calls (`53 eth_call`,
`13 getCode`, `6 getBlock`, `5 getStorage`) и около `148 kB` WSS. За этот
короткий интервал положительных текущих состояний не было; это не является
оценкой структурной прибыльности рынков.

Flare HTTP capability probe уточнил путь к exact gate без публичного deploy.
Ankr и dRPC вернули `-32601` на `eth_simulateV1`. Ankr при этом поддержал
`eth_call` и `eth_estimateGas` с code/state override (`436/684 ms` на
минимальном probe); dRPC такие запросы не маршрутизировал. Обычный Ankr
`eth_call` выполнил реальный constructor stFLR executor за `967 ms` и вернул
`11 315` bytes immutable runtime code. Второй вызов временно подставил этот code
и operator storage в несуществующий адрес и за `135 ms` прошёл полный
`flash → deposit → withdraw → exit`; текущее отрицательное состояние завершилось
ожидаемым `Unprofitable(1000.100000000000000001,
998.760772570794019892)` без deploy или изменения chain state.

Такой execution gate не требует постоянной RPC-нагрузки: локальная модель
отбрасывает отрицательные blocks, а только положительный кандидат получает
pinned-block state-override `eth_estimateGas`. Exact `eth_call` нужен лишь после
проверки стоимости gas. Официальная Flare документация описывает стандартный
Ethereum RPC и обычную отправку raw transaction; документированного
private-transaction метода не найдено, поэтому конфиденциальная submission
остаётся отдельной незакрытой границей.

Gas-inclusive gate реализован после capability probe. Transient preparation
проверяет пустой synthetic address, воспроизводит operator и ReentrancyGuard
storage и сохраняет runtime hash. На кандидате первым выполняется
`eth_estimateGas` с `minimumProfit=1`; 20% gas reserve оценивается по текущему
`eth_gasPrice`. Если локальный surplus не покрывает cost, profit-call не
запускается. Иначе второй `eth_call` использует `minimumProfit = gas cost + 1`.
WFLR оценивается напрямую или локальной exit quote; XRP-направления получают
FLR/USD и XRP/USD из FtsoV2 через официальный FlareContractRegistry с проверкой
timestamp на том же block.

90-секундный exact smoke 16 сентября 2026 обработал `85` blocks и `510` market
observations без gaps, model errors, route errors или exact failures. Рынок
USD₮0→WFLR дал `23` локально положительных observations: `4` изменившихся
состояния потребовали gas estimate, ещё `19` переиспользовали тот же fingerprint.
Два уникальных состояния прошли gas gate. В первом local и exact profit совпали
на `8 624` base units, максимальный gas cost составил `7 175`, net floor —
`1 449` base units. Во втором совпали `16 533`, `6 919` и `9 614` base units.
Произвольного profit floor нет. Это подтверждает executable positive state после
20% gas reserve, но не разрешает deploy или submit: отсутствуют fresh-before-send
coordination, durable action guard, receipt reconciliation и private transport.

## E10: Base canonical exact audit готового маршрута

Canonical portfolio показывает локальную экономику 43 Base markets, но
реализованный `AtomicIchiPancakeMorphoExecutor` исполняет только
`base-usdc-weth` через Pancake 1 bp. Режим
`npm run collect:shadow:base:exact` сохраняет эту границу: лучший Aerodrome
кандидат не подменяет Pancake plan, и отрицательный Pancake plan не создаёт
exact RPC.

Положительный Pancake plan проверяется transient `eth_simulateV1` на pinned
canonical block через `https://mainnet-preconf.base.org`. Simulated context
должен иметь canonical block своим parent, а 17 полей Vault/source/exit
fingerprint должны совпасть с локальной replica. Первая симуляция использует
`minimumSurplusUSDC=1`, измеряет execution gas и читает upper bounds L1 data и
operator fee в том же bundle. После 20% gas-limit reserve и 1% WETH/USDC price
reserve вторая симуляция получает `minimumSurplusUSDC = gas cost + 1`.

30-секундный wiring smoke 16 сентября 2026 обработал `16` blocks с нулём gaps,
errors и route failures. Все состояния были локально отрицательными, поэтому
exact endpoint получил `0` вызовов. Это подтверждает дешёвый negative path и
корректный запуск профиля; положительное gas-inclusive evidence требует более
длинного ограниченного прогона.

Первый Selectel запуск обнаружил межпровайдерную гонку: Chainstack WSS уже
публиковал canonical block, когда официальный Base `eth_simulateV1` ещё не видел
Morpho code в pinned state, и transient constructor отклонялся. Тот же block
позже успешно симулировался из того же контейнера. Официальный Base WSS не стал
заменой, потому что закрывал стандартную filtered-log подписку. Исправление
оставляет Chainstack transport, ждёт возраст block 5 секунд и повторяет только
этот readiness failure один раз через 1 секунду.

## Артефакты research

Тема эксперимента зарегистрирована в
`../research/docs/experiments/base-weth-usdc-atomic-routing.md`. Generated runs:

```text
../research/artifacts/experiments/base-weth-usdc-atomic/<run-id>/
```

Каждый завершённый run содержит `README.md`, `manifest.json`, нормализованные
данные, summary и при необходимости traces. Секреты, raw RPC URLs, private
submission payloads и ключи в artifact не сохраняются.
