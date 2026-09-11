# E2: результаты исторического Base fork

Дата проверки: 11.09.2026. Все вызовы выполнены локально на историческом fork;
контракт не развёртывался в Base, транзакции не подписывались и не отправлялись
в публичную сеть.

## Проверяемая версия

- Solidity 0.8.28, optimizer 200 runs;
- Hardhat 3.16.0 и EDR 0.20.0;
- OpenZeppelin Contracts 5.6.1;
- Base chain id 8453;
- фиксированный ICHI WETH/USDC Vault `0x0C9b…26c6`;
- фиксированный Hydrex source pool `0x82db…6B29`;
- фиксированный Pancake V3 WETH/USDC 0,01% pool `0x72AB…2D38` и router
  `0x1b81…eB14`.

Executor принимает в конструкторе только owner и operator. Chain id и все
адреса маршрута находятся в bytecode. Конструктор повторно проверяет token
orientation, разрешение token1-deposit, source pool и factory Pancake.

## Состояния

| Назначение | Block | Timestamp UTC | Источник |
|---|---:|---|---|
| дневной максимум восстановленного gross edge 9,5102 bps | 51 130 466 | 10.09.2026 14:24:39 | суточный replay research |
| ближайшее к p99 gross edge 5,6805 bps | 51 129 509 | 10.09.2026 13:52:45 | суточный replay research |
| отрицательное exact state | 51 147 726 | 10.09.2026 23:59:59 | полный executor call |

RPC использовался как архивный Base endpoint без сохранения URL или ключа.

## Точный результат цикла

Значения ниже являются surplus после реальных для fork состояния ICHI
`deposit → withdraw` и Pancake `exactInputSingle`, но до gas. Это не spot-модель
и не прогноз production PnL.

| Deposit USDC | Max-state surplus | P99-state surplus |
|---:|---:|---:|
| $2 000 | $0,537957 | $0,289797 |
| $3 000 | $0,783619 | $0,417611 |
| $5 000 | $1,233856 | $0,643603 |

После выделения общей route-реализации $5 000 успешная owned-capital транзакция
использовала 763 922 execution gas в max-state и 741 696 gas в p99-state.
High-`minProfit` call дошёл почти до конца маршрута и откатился после 937 717 и
911 294 gas соответственно. На отрицательном блоке даже `minProfit=0` откатился
после 892 586 gas.
Gas здесь измеряет EVM execution path; L1 data fee и актуальную стоимость ETH
planner обязан добавлять отдельно к `minProfit`.

## Проверенные инварианты

- итоговый USDC оператора увеличивается ровно на возвращённый `surplusUSDC`;
- executor после успеха сохраняет только существовавшую до вызова пыль USDC,
  WETH и Vault shares;
- allowance executor → Vault и executor → router возвращаются в ноль;
- `minProfit` на один base unit выше точного результата откатывает вызов;
- заведомо высокий `minProfit` создаёт mined failed transaction, но полностью
  сохраняет Vault totals, Pancake slot/liquidity и все token balances;
- отрицательное историческое состояние откатывается даже с `minProfit=0`;
- adverse внешний swap, меняющий Pancake tick после quote, заставляет stale
  сделку откатиться и не отменяет уже состоявшийся внешний swap;
- повтор с прежним `minProfit` после собственной успешной сделки не проходит;
- нулевой amount, просроченный deadline, отсутствующий allowance, paused state и
  неавторизованный caller отклоняются;
- operator меняется только owner; rescue доступен owner только при pause;
- успешный trace ограничен фиксированными Vault/router/pool/token адресами и их
  наблюдаемыми на этом блоке реализациями/plugins.

Trace дополнительно включает проверенные внутренние адреса протоколов:

| Компонент | Адрес |
|---|---|
| USDC `FiatTokenV2_2` implementation | `0x2Ce6…D779` |
| Hydrex `UpgradeableBeacon` | `0x1069…13a1` |
| Hydrex `SecurityRegistry` | `0x4Cb5…2cb6` |
| Hydrex security plugin implementation | `0x84B6…100B` |
| Algebra plugin implementation/proxy | `0xAF11…4D4F`, `0xf5cb…e0Dd` |
| ICHI `UV3Math` | `0x908f…a15f` |
| Pancake LM pool / MasterChef V3 | `0xBDf6…d597`, `0xC6A2…65A3` |

Тест сравнивает полный набор target-адресов с этим allowlist. Неожиданное
изменение proxy implementation или plugin ломает fork-тест и требует review.

## Статический анализ

Solhint 6.2.4 прошёл без warnings. Slither 0.11.6 выполнил 102 detector checks
для 13 contracts и не оставил findings. Для двух `reentrancy-balance` мест
зафиксировано точечное подавление: единственный вход `execute` держит
`nonReentrant`, а Vault, tokens и router жёстко заданы. Проверка timestamp также
подавлена точечно, потому что сравнение является требуемым deadline guard.

## Почему E2 ещё не закрыт

Hardhat EDR 0.20.0 поддерживает OP execution rules только до Isthmus. Исследуемые
блоки находятся после активации следующего Base hardfork; для локального fork
использованы последние поддерживаемые Isthmus semantics. Маршрут не обращается к
новым системным контрактам, поэтому результаты полезны как функциональное и
экономическое доказательство, но gas и полное совпадение execution semantics ещё
не являются release evidence.

До закрытия E2 нужны:

1. повтор трёх состояний на fork engine, поддерживающем актуальный Base hardfork;
2. fuzz границ amount/deadline/rounding и отдельная проверка минимально minted
   shares;
3. сравнение полного off-chain planner result с contract result;
4. сохранённые воспроизводимые traces с toolchain digest;
5. независимый review контракта.

До этого запрещены deployment, публичный calldata и реальный капитал.

Источники hardfork schedule: [OP Superchain Registry](https://github.com/ethereum-optimism/superchain-registry),
[Isthmus activation notice](https://docs.optimism.io/notices/archive/upgrade-15).
