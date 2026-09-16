# 0018 — Base Morpho/Pancake canonical exact audit

**Статус:** принят, read-only shadow

## Контекст

Base canonical collector моделирует несколько выходов для одного Vault, а
первый restricted executor умеет продать WETH только через Pancake V3 1 bp.
Локально лучший Aerodrome plan поэтому не доказывает прибыль или исполнимость
существующего контракта. Отдельный pending probe проверял контракт вручную, но
не давал длительной canonical статистики после полного gas budget.

## Решение

Добавить opt-in профиль `base-morpho-pancake` к общему canonical collector.
Профиль разрешён только для единственного рынка `base-usdc-weth` и выбирает из
всех локальных plans только Morpho/Pancake. Отрицательный plan не вызывает exact
RPC. Положительный plan запускает transient executor через `eth_simulateV1` на
зафиксированном canonical block и требует совпадения block parent и полного
market fingerprint.

Gas gate включает execution gas с 20% reserve, upper bounds L1 data и Base
operator fee. Native cost оценивается по pinned Pancake spot с 1% price reserve
и округлением вверх. Вторая exact simulation получает эту сумму плюс один USDC
base unit как on-chain minimum profit. Официальный Base Flashblocks HTTP
используется отдельно от оплаченного canonical RPC.

В transient bundle constructor и execute call имеют разные gas limits.
Constructor сохраняет `12m`, потому что это simulation-only подготовка; execute
получает измеренный limit с 20% reserve. Deployment gas не включается в gas cost
сделки и не может быть ограничен execution estimate.

## Последствия

- Длительный shadow измеряет реальную экономику готового контракта, не смешивая
  её с ещё не реализованными routes.
- Отрицательные blocks не расходуют exact RPC.
- Результат остаётся read-only evidence: signer, deploy и submit отсутствуют.
- Cached canonical audit нельзя использовать для сделки. Перед будущим submit
  обязательны fresh pending simulation, durable signed identity и receipt
  reconciliation.
- Поддержка Aerodrome или других Base markets потребует нового immutable
  executor binding и отдельного fork/static review, а не снятия проверки route.
