# Atomic arbitrage

Отдельный проект для атомарного DEX–DEX арбитража через ICHI Vault. Первый
исследуемый маршрут находится на Base:

```text
USDC → ICHI WETH/USDC Vault deposit → withdraw → DEX sale → USDC
```

Проект пока находится на стадии архитектуры. Здесь нет исполняемого контракта,
бота, deployment-конфигурации или разрешения двигать капитал. До реализации
нужны воспроизводимый fork-тест, shadow-наблюдение на Base Flashblocks, review
контракта и отдельный canary.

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
- [`docs/decisions/0001-separate-repository.md`](docs/decisions/0001-separate-repository.md)
  — почему проект отделён от CEX–DEX бота.
- [`docs/decisions/0002-restricted-executor.md`](docs/decisions/0002-restricted-executor.md)
  — почему план строится off-chain, а контракт остаётся ограниченным.

Исходное исследование Vault и CEX/DEX-выходов находится в соседнем
`research/docs/vaults/base-weth-usdc-exit-routes-20260911.md`.
