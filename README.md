# Atomic arbitrage

Отдельный проект для атомарного DEX–DEX арбитража через ICHI Vault. Первый
исследуемый маршрут находится на Base:

```text
USDC → ICHI WETH/USDC Vault deposit → withdraw → DEX sale → USDC
```

Проект находится на стадии приватного fork-прототипа. Два ограниченных executor
реализуют один фиксированный маршрут через Pancake V3: контрольный вариант с
USDC оператора и экспериментальный вариант с fee-free Morpho flash loan.
Off-chain E3-модель локально сопровождает тики Pancake и Aerodrome и ищет split
без RPC на каждую точку. Оба пула публикуются planner одним canonical snapshot;
gap, reorg и уход цены из центра tick-окна приводят к точной перезагрузке.
E4d добавил точную integer-модель ICHI `deposit → withdraw` и логарифмический
поиск размера; на трёх fork-состояниях результат совпал с Vault и полным
executor до base unit. Read-only adapter загружает descriptor, balances,
positions, Hydrex spot, raw oracle history и оба TWAP в одном block identity,
проверяя также beacon implementation. Каноническая реплика применяет Hydrex
swap и внешний Vault deposit локально; сложное событие, gap или reorg вызывают
полный reload. Full-transaction pending watcher локально выбирает размер только
при новом market revision и выполняет одну полную executor simulation выбранного
calldata. Эта simulation остаётся обязательным разрешением на сделку.
Multi-venue контракт пока не реализован.
Публичный deploy и движение реального капитала не разрешены. До canary нужны
актуальный fork engine, shadow-наблюдение на Base Flashblocks, полный E5 review и
отдельное решение о production.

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

`collect:shadow` связывает этот поток с exact Morpho evaluator. По умолчанию run
длится 60 секунд, проверяет `$2k/$3k/$5k`, реагирует на уникальную релевантную
транзакцию и раз в десять новых block numbers. Пока одна evaluation выполняется,
в очереди хранится только самый свежий trigger. Для сохранения очищенного JSONL
задайте новый путь в `SHADOW_OUTPUT_FILE`; существующий файл не перезаписывается.
В full-transaction режиме локальная модель выбирает размер `$100–$5,000`, exact
simulation запускается для положительного кандидата и периодически проверяет
отрицательную классификацию. JSONL завершается строкой `kind=summary`. Run
остаётся read-only.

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
- [`docs/e2-fork-results.md`](docs/e2-fork-results.md) — точный fork PnL, gas,
  balance invariants, trace allowlist и незакрытые ограничения E2.
- [`docs/e2b-morpho-fork-results.md`](docs/e2b-morpho-fork-results.md) — точное
  сравнение owned-capital и Morpho funding на тех же fork-состояниях.
- [`docs/e3-local-routing-results.md`](docs/e3-local-routing-results.md) — точность
  локальной V3-модели, split-результат и latency.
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

Исходное исследование Vault и CEX/DEX-выходов находится в соседнем
`research/docs/vaults/base-weth-usdc-exit-routes-20260911.md`.
