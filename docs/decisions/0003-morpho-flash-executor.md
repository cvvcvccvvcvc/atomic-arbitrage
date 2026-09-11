# 0003: отдельный Morpho executor для Base

Статус: принято для fork-прототипа; production deployment не разрешён.

## Контекст

E2 подтвердил атомарный ICHI `deposit → withdraw → Pancake` с USDC оператора.
Для масштабирования на несколько Vault основной капитал не должен постоянно
распределяться между executors. Официальный Morpho Blue singleton на Base даёт
USDC flash loan без premium, но добавляет callback, внешнюю зависимость и gas.

Смешивание owned и произвольных flash providers в одном entry point увеличило
бы интерфейс и позволило бы ошибиться lender-адресом. Копирование всей торговой
логики в отдельный контракт создало бы двух владельцев одного safety-critical
маршрута.

## Решение

- `AtomicIchiPancakeRoute` единолично владеет фиксированными адресами,
  `deposit → withdraw → Pancake` и balance invariants.
- `AtomicIchiPancakeExecutor` остаётся owned-capital контрольной реализацией.
- `AtomicIchiPancakeMorphoExecutor` использует только официальный Base Morpho
  `0xBBBB…FFCb` и только USDC.
- Flash callback допускается только от Morpho в фазе `Requested` и только с
  hash контекста, созданного текущим `executeFlash`.
- Executor выдаёт Morpho allowance ровно на principal. После возврата
  `flashLoan` проверяются нулевой allowance и точное восстановление USDC balance
  Morpho.
- Прибыль переводится оператору только после того, как Morpho забрал principal.
- Arbitrary lender, router calldata, proxy и `delegatecall` не добавляются.

Будущая поддержка другой сети или lender реализуется отдельным funding executor
поверх общей route-логики только после появления конкретного маршрута. Это не
делает Morpho частью универсального интерфейса всех сетей.

## Последствия

- Base DEX–DEX маршрут не требует USDC principal оператора.
- Owned и flash экономика сравниваются на одной реализации route.
- Ошибка flash route откатывает principal и рыночное состояние, но тратит gas.
- Уязвимость или недоступность Morpho блокирует flash-вариант; автоматического
  переключения на owned capital внутри контракта нет.
- Успешные исторические fork-тесты не разрешают deployment: остаются ограничения
  fork engine, независимый review, shadow и canary.
