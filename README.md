# Atomic arbitrage

Отдельный проект для атомарного DEX–DEX арбитража через ICHI Vault. Первый
исследуемый маршрут находится на Base:

```text
USDC → ICHI WETH/USDC Vault deposit → withdraw → DEX sale → USDC
```

Проект находится на стадии приватного fork-прототипа. Два ограниченных executor
реализуют один фиксированный маршрут через Pancake V3: контрольный вариант с
USDC оператора и экспериментальный вариант с fee-free Morpho flash loan.
Off-chain модель локально сопровождает V3 ticks Pancake/Aerodrome/Uniswap и
резервы volatile classic pools Hydrex/Aerodrome без RPC на каждую точку. Exit
может быть прямым или явным exact-input маршрутом через несколько pools; все
его hops публикуются planner одним canonical snapshot. Gap, reorg и уход
V3-цены из загруженного tick-окна приводят к точной перезагрузке.
E4d добавил точную integer-модель ICHI `deposit → withdraw` и логарифмический
поиск размера; на трёх fork-состояниях результат совпал с Vault и полным
executor до base unit. Read-only adapter загружает descriptor, balances,
positions, Hydrex spot, raw oracle history и оба TWAP в одном block identity,
проверяя также beacon implementation. Каноническая реплика применяет Hydrex
swap и внешний Vault deposit локально; сложное событие, gap или reorg вызывают
полный reload. Pending watcher по умолчанию получает только фильтрованные market
logs, загружает полный receipt затронутой транзакции и локально выбирает размер
только при новом market revision. Одна полная executor simulation выбранного
calldata остаётся обязательным разрешением на сделку. Full-transaction поток
сохранён как дорогой диагностический режим.
Multi-venue контракт пока не реализован.
Публичный deploy и движение реального капитала не разрешены. До canary нужны
актуальный fork engine, shadow-наблюдение на Base Flashblocks, полный E5 review и
отдельное решение о production.

Первый production-safety компонент уже отделён от sender:
`FileActionGuard` атомарно сохраняет hash подписанной транзакции до отправки и
fail-closed блокирует следующую action при неизвестном результате, restart или
повреждённом состоянии. Он не содержит ключа, signer или submit path и сам по
себе не разрешает live execution.

## Локальная проверка

Требуются Node.js 22+ и архивный Base RPC. URL передаётся только локально через
`BASE_RPC_URL` и не сохраняется в Git.

```text
npm ci
npm run compile
npm run test:chain
npm test
npm run test:fork:p99
npm run test:fork:negative
npm run probe:pending
npm run probe:stream
npm run collect:shadow
```

`probe:pending` выполняет только чтение: временно разворачивает executor внутри
`eth_simulateV1`, параллельно проверяет `$2k/$3k/$5k` на pre-confirmed
`pending` state и печатает PnL/revert/gas/latency в stdout. По умолчанию
используется публичный Base HTTP endpoint; собственный endpoint задаётся через
`BASE_PRECONF_RPC_URL`. Скрипт не содержит метода отправки транзакций.

`probe:stream` за ограниченное время измеряет `newFlashblocks` и считает только
логи Vault/Hydrex/Pancake/Aerodrome через одну фильтрованную `pendingLogs`
подписку. Он использует `BASE_PRECONF_WSS_URL` либо безопасно выводит WSS endpoint
из `BASE_RPC_URL`; URL никогда не попадает в результат. Для проверки атомарных
наборов receipt logs задайте `SHADOW_FULL_TRANSACTIONS=1`; этот режим получает
весь transaction stream и должен использоваться только как измеряемый shadow.

`collect:shadow` связывает дешёвый сигнал с локальной моделью и exact Morpho
evaluator. По умолчанию он подписывается только на canonical `newHeads` и три
адресно-тематических `pendingLogs` фильтра текущего исполнимого маршрута через
Pancake. Aerodrome вернётся в hot path одновременно с поддерживающим его planner
и executor; до этого его события не вызывают бесполезные RPC и симуляции. Для
уникальной релевантной транзакции collector параллельно читает один полный
preconfirmed receipt и pending block, применяет receipt атомарно и запускает
локальный planner. Если первый block ещё отстаёт от receipt, повторяется только
block-read; обычный путь дополнительной задержки не получает. Exact simulation
обязательна для каждого положительного кандидата; отрицательная классификация
проверяется не чаще одного раза в 300 секунд. Интервал задаётся
`SHADOW_NEGATIVE_AUDIT_SECONDS`, значение `0` отключает audit.

RPC-роли настраиваются независимо: `BASE_SIGNAL_WSS_URL` принимает только
фильтрованный поток, `BASE_CANONICAL_WSS_URL` — дешёвые `newHeads`,
`BASE_PENDING_RECEIPT_RPC_URL` и `BASE_PENDING_BLOCK_RPC_URL` параллельно читают
две части pending-контекста, `BASE_SIMULATION_RPC_URL` выполняет exact pending
simulation, а `BASE_CANONICAL_RPC_URL` обслуживает bootstrap и редкую сверку.
`BASE_PENDING_RPC_URL` остаётся общим fallback для двух pending HTTP-ролей;
дальше действуют старые `BASE_PRECONF_*`/`BASE_RPC_URL`. Максимум одновременных
гидратаций задаёт `SHADOW_MAX_CONCURRENT_HYDRATIONS` (по умолчанию `2`), период
canonical-сверки — `SHADOW_CANONICAL_AUDIT_BLOCKS` (по умолчанию `30`). Адреса и
ключи в output не попадают. Hot-path timeout задаёт `SHADOW_RPC_TIMEOUT_MS`, а
отдельный cold-start/audit timeout — `SHADOW_CANONICAL_RPC_TIMEOUT_MS` (по
умолчанию 30 секунд). `SHADOW_FULL_TRANSACTIONS=1` включает прежний полный
поток только для ограниченной диагностики. Для сохранения очищенного JSONL
задайте новый путь в `SHADOW_OUTPUT_FILE`; существующий файл не
перезаписывается. JSONL завершается строкой `kind=summary`, run остаётся
read-only.

Для canonical portfolio primary HTTP/WSS задаются `BASE_CANONICAL_RPC_URL` и
`BASE_CANONICAL_WSS_URL`; следующие имена из market descriptor становятся
холодными fallback. Явный запуск может задать comma-separated
`SHADOW_CANONICAL_RPC_FALLBACK_URLS` и
`SHADOW_CANONICAL_WSS_FALLBACK_URLS` рядом с соответствующим
`SHADOW_CANONICAL_*_URL`. Здоровый primary обслуживает весь поток один: fallback
не получает дублирующих запросов. `SHADOW_MAXIMUM_HEAD_SILENCE_MS` задаёт
watchdog canonical heads (по умолчанию 15 секунд). Morpho principal для всех
рынков читается одним Multicall3 при bootstrap и затем через
`SHADOW_FUNDING_CAPACITY_REFRESH_BLOCKS` (по умолчанию 60 блоков); это
ограничивает shadow sizing текущим balance без отдельного hot-path вызова на
рынок. Для длительного portfolio run `SHADOW_COMPRESS_OBSERVATIONS=1` пишет
lossless `shadow.jsonl.gz`; небольшие `status.jsonl` и `errors.jsonl` остаются
текстовыми для оперативного мониторинга.

Sonic использует тот же canonical collector для всех 24 проверенных рынков:
`npm run collect:shadow:sonic`. Его HTTP/WSS задаются
`SONIC_CHAINSTACK_RPC` и `SONIC_CHAINSTACK_WSS`; обязательный ограниченный
запуск задаёт `SHADOW_DURATION_SECONDS` и новую `SHADOW_OUTPUT_DIRECTORY`.
Sonic profile остаётся read-only и не подключает executor или ключ.

Flare использует тот же collector для шести направлений stFLR↔WFLR,
stXRP↔FXRP и WFLR↔USD₮0: `npm run collect:shadow:flare`. Canonical HTTP
берётся из `FLARE_EVM_ANCR_RPC`, fallback — из `FLARE_DRPC_RPC`, heads — из
`FLARE_DRPC_WSS`. Здоровый primary не дублируется на fallback. Два выхода
WFLR/USD₮0 оптимизируются локально как одиночные маршруты и как split, поэтому
эта дополнительная проверка не создаёт hot-path RPC. Shadow остаётся read-only;
положительное локальное значение до gas не разрешает публичную транзакцию.

Отдельный read-only режим `npm run collect:shadow:flare:exact` добавляет редкий
gas-inclusive audit локально положительных кандидатов. Он использует Ankr state
override, но не содержит signer и не отправляет транзакции. Неизменившийся
market fingerprint переиспользует audit не более 60 blocks; затем gas price и
полный executor повторно проверяются. Для WFLR gas оценивается напрямую или по
локальной исполнимой exit quote, для XRP-направлений — через официальный FtsoV2,
разрешённый из FlareContractRegistry на том же pinned block. Поле
`exactAudit.gasProfitable=true` является shadow evidence, а не разрешением на
submit.

Base имеет отдельный read-only режим `npm run collect:shadow:base:exact` для
единственного уже реализованного executor-маршрута `base-usdc-weth` через
Pancake. Общий canonical collector по-прежнему выбирает лучший локальный exit,
но exact auditor оценивает именно Pancake-кандидат и не приписывает контракту
прибыль Aerodrome. Только локально положительное состояние вызывает
`eth_simulateV1` на pinned canonical block через официальный Base Flashblocks
HTTP. Первая симуляция измеряет gas и upper bounds L1/operator fee; вторая
использует `minimumProfit = полный gas budget в USDC + 1`. Режим не содержит
signer и не отправляет транзакции.

Transient simulation задаёт constructor и execution разные gas limits.
Уменьшенный execution limit из gas gate нельзя применять к временному deploy:
deployment не входит в будущую транзакцию и служит только state-override
механикой `eth_simulateV1`.

Временное отключение deposit во Vault (`depositMax <= minimumDeposit`) является
обычным недоступным состоянием одного рынка: collector пишет skip observation и
продолжает остальные рынки. Некорректный тип/отрицательное значение limit и
ошибка модели по-прежнему останавливают run fail-closed.

## Границы проектов

| Репозиторий | Ответственность |
|---|---|
| `atomic-arbitrage` | будущий executor, поиск атомарных возможностей, DEX-routing, отправка и reconciliation |
| `research` | исторические данные, модели, эксперименты и сравнительная аналитика |
| `arbitrage-bot` | действующий CEX–DEX бот; атомарный прототип не импортирует его runtime |
| `capital-manager` | общая политика капитала после отдельного решения об интеграции |

Разделение принято потому, что DEX–DEX операция имеет одно атомарное состояние и
теряет при отказе только gas, а CEX–DEX workflow пересекает блокчейн, CEX,
переводы, резервы и recovery. Совместный runtime смешал бы разные модели
безопасности и отказа.

## Документация

- [`docs/system-design.md`](docs/system-design.md) — экономика, оптимальный split,
  атомарность, архитектура и риски раскрытия стратегии.
- [`docs/experiments.md`](docs/experiments.md) — последовательность fork, shadow и
  canary, измерения и критерии продолжения.
- [`docs/rpc-provider-evidence.md`](docs/rpc-provider-evidence.md) — реальные
  pending/canonical замеры провайдеров и назначение конфигурационных ролей.
- [`docs/base-market-funding.md`](docs/base-market-funding.md) — Base lenders,
  Morpho balances, прямые Vault и будущий funding через предварительный swap.
- [`docs/e2-fork-results.md`](docs/e2-fork-results.md) — точный fork PnL, gas,
  balance invariants, trace allowlist и незакрытые ограничения E2.
- [`docs/e2b-morpho-fork-results.md`](docs/e2b-morpho-fork-results.md) — точное
  сравнение owned-capital и Morpho funding на тех же fork-состояниях.
- [`docs/e3-local-routing-results.md`](docs/e3-local-routing-results.md) — точность
  локальной V3-модели, split-результат и latency.
- [`docs/e5-static-analysis.md`](docs/e5-static-analysis.md) — полный Slither
  результат и узкая triage каждого предупреждения pool-flash executor.
- [`docs/decisions/0001-separate-repository.md`](docs/decisions/0001-separate-repository.md)
  — почему проект отделён от CEX–DEX бота.
- [`docs/decisions/0002-restricted-executor.md`](docs/decisions/0002-restricted-executor.md)
  — почему план строится off-chain, а контракт остаётся ограниченным.
- [`docs/decisions/0003-morpho-flash-executor.md`](docs/decisions/0003-morpho-flash-executor.md)
  — почему Morpho funding реализован отдельным executor.
- [`docs/decisions/0004-local-concentrated-liquidity-model.md`](docs/decisions/0004-local-concentrated-liquidity-model.md)
  — как локально поддерживается состояние Pancake/Aerodrome.
- [`docs/decisions/0005-transient-pending-simulation.md`](docs/decisions/0005-transient-pending-simulation.md)
  — как выполнять полный live pending probe без публичного deploy.
- [`docs/e4-pending-probe-results.md`](docs/e4-pending-probe-results.md)
  — что подтвердил первый live smoke и почему длительный capture run ещё нужен.
- [`docs/e4d-local-sizing-results.md`](docs/e4d-local-sizing-results.md) — точность
  локальной модели Vault, выбранные размеры и стоимость расчёта.
- [`docs/decisions/0006-local-ichi-sizing.md`](docs/decisions/0006-local-ichi-sizing.md)
  — почему локальная модель выбирает кандидата, но не разрешает отправку.
- [`docs/decisions/0007-canonical-ichi-vault-replica.md`](docs/decisions/0007-canonical-ichi-vault-replica.md)
  — как события обновляют Vault/Hydrex snapshot и когда требуется reload.
- [`docs/decisions/0008-coherent-market-generation.md`](docs/decisions/0008-coherent-market-generation.md)
  — как Vault и все exit pools публикуются planner только на одном block identity.
- [`docs/decisions/0009-base-state-stream.md`](docs/decisions/0009-base-state-stream.md)
  — как проверяется последовательность Flashblocks и сохраняется путь к Denim.
- [`docs/decisions/0010-bounded-stream-reconnect.md`](docs/decisions/0010-bounded-stream-reconnect.md)
  — как reconnect отмечает потерю состояния и ограничивает повторные подписки.
- [`docs/decisions/0011-atomic-pending-transaction-events.md`](docs/decisions/0011-atomic-pending-transaction-events.md)
  — как pending logs группируются по настоящей границе EVM-транзакции.
- [`docs/decisions/0012-complete-pending-market-projection.md`](docs/decisions/0012-complete-pending-market-projection.md)
  — как overlay доказывает полноту каждого pending block.
- [`docs/decisions/0013-local-pending-sizing-shadow.md`](docs/decisions/0013-local-pending-sizing-shadow.md)
  — как локальный размер соединён с одной exact simulation без блокировки WSS.
- [`docs/decisions/0014-filtered-receipt-shadow.md`](docs/decisions/0014-filtered-receipt-shadow.md)
  — как атомарность receipt сохраняется без глобального transaction stream.
- [`docs/decisions/0015-descriptor-driven-multi-market-shadow.md`](docs/decisions/0015-descriptor-driven-multi-market-shadow.md)
  — как один chain process обслуживает batch рынков без per-market RPC.
- [`docs/decisions/0016-flare-gas-inclusive-exact-gate.md`](docs/decisions/0016-flare-gas-inclusive-exact-gate.md)
  — gas-inclusive exact simulation Flare без deploy и подписи.
- [`docs/decisions/0017-durable-transaction-boundary.md`](docs/decisions/0017-durable-transaction-boundary.md)
  — durable transaction identity и fail-closed restart до будущего sender.
- [`docs/decisions/0018-base-morpho-exact-audit.md`](docs/decisions/0018-base-morpho-exact-audit.md)
  — pinned-block gas-inclusive проверка готового Base Morpho/Pancake маршрута.

Исходное исследование Vault и CEX/DEX-выходов находится в соседнем
`research/docs/vaults/base-weth-usdc-exit-routes-20260911.md`.
