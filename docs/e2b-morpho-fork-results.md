# E2b: Morpho flash funding на историческом Base fork

Дата проверки: 12.09.2026. Все вызовы выполнены локально на историческом fork;
контракты не развёртывались в Base, реальные транзакции не подписывались и не
отправлялись.

## Проверяемая версия

- тот же фиксированный ICHI WETH/USDC → Pancake V3 маршрут, что в E2;
- официальный Base Morpho Blue `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb`;
- `AtomicIchiPancakeRoute` как единый владелец route-логики;
- owned-capital `AtomicIchiPancakeExecutor` как контроль;
- flash-funded `AtomicIchiPancakeMorphoExecutor` как эксперимент.

RPC использовался как архивный Base endpoint без сохранения URL или ключа.

## Экономический результат

Morpho и owned executor вернули побитно одинаковый pre-gas surplus для всех
размеров на max-state block `51 130 466` и p99-state block `51 129 509`:

| Deposit USDC | Max-state | P99-state |
|---:|---:|---:|
| $2 000 | $0,537957 | $0,289797 |
| $3 000 | $0,783619 | $0,417611 |
| $5 000 | $1,233856 | $0,643603 |

Равенство подтверждает отсутствие Morpho premium. Дополнительно тест сравнивает
USDC balance Morpho до и после успешной транзакции: он восстанавливается точно.

## Gas

Для фактически выполненной успешной транзакции $5 000:

| Fork state | Owned receipt gas | Morpho receipt gas | Разница |
|---|---:|---:|---:|
| Max | 763 922 | 836 920 | 72 998 |
| P99 | 741 696 | 815 261 | 73 565 |

Одинаковые `debug_traceCall` показали прирост success execution path `60 415`
gas на обоих состояниях и прирост позднего high-minProfit revert path `31 085`
gas. На отрицательном block `51 147 726` полный zero-profit откат использовал
`892 586` gas у owned и `929 891` gas у Morpho, разница `37 305`.

Receipt и trace считают разные части transaction overhead, поэтому planner
должен использовать полный receipt-compatible estimate. L1 data fee, цена ETH и
private inclusion tip в этих execution gas числах отсутствуют.

## Проверенные инварианты

- оператор начинает без USDC principal и получает только surplus;
- Morpho получает ровно flash principal без premium;
- executor после успеха не оставляет новый USDC, WETH или Vault shares;
- allowance на Vault, Pancake router и Morpho возвращается в ноль;
- существовавшие до вызова USDC, WETH и Vault shares не субсидируют сделку;
- прямой callback от постороннего адреса и callback Morpho вне активной фазы
  отклоняются;
- callback связан hash с amount, minProfit, deadline, operator и начальными
  balances текущего запроса;
- нехватка USDC у Morpho откатывает вызов до изменения Vault/Pancake;
- высокий minProfit и отрицательный state полностью восстанавливают lender,
  Vault, Pancake и token balances;
- successful trace содержит только прежний E2 allowlist, Morpho и callback в
  текущий executor;
- zero amount, expired deadline, unauthorized operator и pause отклоняются.

## Решение E2b

Morpho принимается как предпочтительный Base funding candidate для текущего
атомарного маршрута. Он освобождает весь USDC principal ценой примерно 73 тыс.
дополнительного receipt gas на успешной $5 000 сделке и не уменьшает pre-gas
surplus протокольной комиссией.

Production gate остаётся закрыт: Hardhat EDR использует Isthmus semantics для
блоков после следующего Base hardfork, нет независимого review, full planner,
private submission/reconciliation, shadow и canary evidence.

## Статический анализ callback

Slither закономерно распознаёт Morpho callback как reentrancy: внешний
`flashLoan` обязан вернуться в executor до завершения entry point. Эти места
подавлены точечно после проверки механизма: внешний `executeFlash` держит
`nonReentrant`, callback принимает только фиксированный Morpho, фаза до callback
равна `Requested`, при входе сразу меняется на `Executing`, а calldata связан
сохранённым hash. Vault, tokens и Pancake router фиксированы в bytecode. Прямой
и out-of-phase callback покрыты fork-тестами. После точечных подавлений этих
обязательных callback-переходов Slither выполнил 102 detector checks для 17
contracts без оставшихся findings.
