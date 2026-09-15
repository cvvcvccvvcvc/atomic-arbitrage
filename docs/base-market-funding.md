# Base: funding и очередь ICHI-рынков

Документ фиксирует проверенные источники атомарного principal, текущую прямую
очередь рынков и будущие маршруты, где deposit token сначала нужно купить.
Числа являются снимком состояния, а не постоянной конфигурацией. Перед любой
production-транзакцией доступные суммы, fee и весь calldata проверяются на том
же state, на котором принимается решение.

## Правила отбора Base-рынков

Структурный приоритет задают address-valued TVL Vault и source fee. Новый Vault
с TVL меньше `$1k` пока остаётся в реестре, но не получает отдельную runtime
replica. При прочих равных больший source fee полезен: обычный DEX–DEX
арбитражёр платит fee обоих swap-pools, а путь через ICHI не делает source swap
и платит только внешние entry/exit legs. Более широкая source no-trade область
поэтому создаёт больше потенциального расхождения, а не является нашим
дополнительным расходом.

Текущий PnL, deposit ratio и paired inventory не являются фильтрами. Они
описывают один изменчивый block state. Текущая положительная сделка подтверждает
работоспособность модели, но отрицательная котировка не доказывает, что рынок
структурно неприбылен. После TVL/source fee проверяются доступный flash
principal, независимый исполнимый выход, его capacity и поддерживаемая локальная
модель. Full-transaction simulation остаётся последним gate каждой сделки.

Текущий direct batch ограничен Vault с прямым Morpho principal. Vault, для
которых deposit token сначала нужно купить за WETH/USDC/cbBTC, сохраняются как
entry-multihop backlog и будут подключаться через общий optimizer, а не через
разовые ветки для каждого токена.

## Morpho Blue

Base Morpho singleton
`0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` предоставляет
`flashLoan(token, assets, data)` без protocol premium и без закрытого списка
reserves. Максимальный principal для токена равен его фактическому ERC-20
балансу на singleton.

Срез блоков `51 337 835–51 338 783`:

| Asset | Баланс Morpho |
|---|---:|
| USDC | 217,9 млн |
| WETH | 78 044,7 |
| cbBTC | 37 607,5 |
| cbETH | 18 419,6 |
| cbXRP | 100,3 млн |
| EURC | 1,314 млн |
| wstETH | 5 104,997 |
| weETH | 764,47 |
| VVV | 20 757,59 |
| VIRTUAL | 25 850,74 |
| WMTX | 183 074,39 |
| KTA | 132 332,62 |
| cbDOGE | 77,5 млн |
| cbLTC | 40 217,16 |
| USDbC | только dust |
| tBTC | 0 |

USDC/WETH/cbBTC и другие глубокие balances пригодны как основной Base funding.
VVV/VIRTUAL/WMTX/KTA/cbDOGE/cbLTC считаются opportunistic: они достаточны для
текущих небольших Vault, но могут исчезнуть обычным переводом токена, не меняя
код или конфигурацию Morpho.

Canonical shadow читает все уникальные Morpho balances одним Multicall3 при
bootstrap и затем раз в 60 блоков. Размер каждого рынка ограничивается меньшим
из Vault limit, descriptor maximum и последнего principal balance. Периодический
read добавляет один дешёвый `eth_call` на весь portfolio, а не запрос на рынок.
Уменьшение между refresh может временно породить только ложный shadow candidate:
production обязан выполнить exact full-transaction simulation и on-chain
проверку возврата principal. Увеличение balance начинает использоваться не
позже следующего refresh.

Длительный Base portfolio run сохраняет полный набор наблюдений в потоковый gzip. Это
меняет только представление файла (`shadow.jsonl.gz`): все строки и поля JSONL
остаются доступными после `gzip -dc`, а расчёт и RPC hot path не меняются.

## Другие Base lenders

Эти источники нужны как fallback и для токенов без Morpho balance. Они не
подключены к текущему executor.

| Источник | Адрес / множество | Цена principal | Проверенная доступность |
|---|---|---:|---|
| Aave V3 | Pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | 5 bps | Глубокие USDC/WETH/cbBTC/cbETH/EURC/wstETH/weETH; около 44,7k USDbC и 5,10 tBTC |
| Balancer V2 | Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | 0 bps на снимке | Около 70,4k USDC, 33 WETH и 1,94k USDbC |
| Balancer V3 | Vault `0xbA1333333333a1BA1108E8412f11850A5C319bA9` | отдельного premium нет | `unlock → sendTo → settle`; около 101,1k USDC, 3,78k EURC и 1,41 cbBTC |
| Euler EVK | factory `0x7F321498A801A191a93C840750ed637149dDf8D0`, 415 Vault | 0 у Vault без flash hook | Лучший отдельный unhooked Vault: 428,9 WETH, 3 752 cbETH, 53,2k USDC, 112,3 weETH, 13,69 wstETH, 5,55 cbBTC, 4,83k EURC |

У Aave premium входит в PnL с округлением вверх. Balancer V2 fee может быть
изменён governance и поэтому читается перед использованием. Balancer V3 даёт
временный долг через transient accounting, а не через привычный `flashLoan`;
все token deltas должны быть закрыты до завершения `unlock`. У Euler нулевая
цена допустима только для Vault, где `OP_FLASHLOAN` не передан внешнему hook.
Несколько Euler Vault требуют нескольких вызовов и не образуют автоматически
один общий loan.

Собственный stable/bluechip capital остаётся резервным funding adapter. На Base
он не открыл крупного уникального прямого рынка: лучший найденный frxUSD→BRZ
Vault был около `$2,9k`, USDbC→WETH — около `$0,7k`, ICHI USDT Vault — `$1–66`.
При наличии бесплатного Morpho собственный principal экономит в основном около
73 тыс. callback gas и сам по себе не оправдывает отдельную аллокацию капитала.

## Прямое расширение Base33

Следующие направления прошли live structural probe и fixed-fork
`deposit → withdraw → exit` проверку. У всех source fee равен 5 bps и
`communityFee=1000`. TVL взят из discovery-снимка 14 сентября 2026; runtime
размер использует on-chain Vault limit и Morpho balance.

| Direction | Vault | TVL | Direct exit | Exit fee | Morpho principal |
|---|---|---:|---|---:|---:|
| VVV→USDC | `0x79314c…1D2d` | ~$17,9k | Uniswap V3 `0x67a110…6530` | 30 bps | 20 757,59 VVV |
| VIRTUAL→WETH | `0x64ED1E…d4E8` | ~$14,0k | Aerodrome Slipstream `0x9520E1…358F`, `0xC200F2…3065`; Classic fallback `0x21594b…27c7` | ~5 / ~6 / 100 bps | 25 850,74 VIRTUAL |
| WMTX→WETH | `0xAC309f…5DE1` | ~$8,2k | Aerodrome Classic `0x1dda8b…8722` | 30 bps | 183 074,39 WMTX |
| EURC→WETH | `0xE72258…3B2d` | ~$5,6k | Aerodrome Slipstream V3 `0xaa5fe7…b50b` | 5 bps | 1,314 млн EURC |
| KTA→WETH | `0x3D1ca7…1AE7` | ~$2,9k | Aerodrome Slipstream `0x46D710…5256`; Classic `0xd9edc7…edee` | ~25 / 30 bps | 132 332,62 KTA |
| wstETH→WETH | `0x8eaE89…C278` | ~$1,5k | Aerodrome Slipstream `0x861a29…1b5f` | 0,9 bps | 5 100,46 wstETH |
| cbDOGE→WETH | `0x187708…64Ee` | ~$2,4k | Pancake V3 `0x28138b…A7E1`; Aerodrome `0xfb338c…ed47` | 25 / 100 bps | 77,5 млн cbDOGE |
| cbLTC→WETH | `0xC903a3…3cDe` | ~$1,2k | Aerodrome Slipstream `0x200681…c88a` | 25 bps | 40 217,16 cbLTC |

EURC exit создан новым Aerodrome CLFactory
`0xf8f2eB4940CFE7d13603DDDD87f123820Fc061Ef` и требует соответствующий
SwapRouter `0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F`. Старый Slipstream router
с factory `0x5e7B…809A` не исполняет этот pool. Остальные перечисленные
Slipstream exits относятся к прежнему factory/router поколению.

## Аудит дополнительных прямых routes

Три batched Base RPC-вызова проверили существование прямых WETH/USDC pools для
всех paired tokens Base33 в Uniswap V3, Pancake V3, трёх поколениях Aerodrome
Slipstream и Aerodrome Classic. В runtime добавлены только routes, которые
прошли exact fork quote и способны изменить выбор: два VIRTUAL/WETH pool около
5/6 bps, KTA/WETH около 25 bps, малый Pancake cbDOGE/WETH 25 bps и новый
глубокий cbBTC/USDC Aerodrome pool около 3 bps.

16-блочный shadow этих рынков завершился с `0` gaps/reloads/errors/route
failures. WETH→VIRTUAL выбирал новый 5-bps pool во всех блоках и на размере
100 WETH показывал gross `0.000129857 WETH`; прежний Classic route в том же
состоянии не находил положительного размера. KTA→WETH и cbDOGE→WETH всегда
выбирали новые routes. Новый cbBTC/USDC pool выиграл один из 16 USDC→cbBTC
снимков, поэтому остаётся полезной альтернативой, а не отдельным market.

BNKR/WETH pool `0xCDD442e2…9aa4` около 26–29 bps включён как dynamic-fee
альтернатива Uniswap 100 bps. Прежний fork загружал snapshot, затем майнил
отдельный `approve` и сравнивал quote уже на следующем timestamp; Slipstream
успевал пересчитать fee, поэтому тест сравнивал разные block states. После
переноса approval перед snapshot локальная модель и router совпадают до base
unit на одном block. Collector читает `fee()` для canonical state через общий
dynamic-fee batch. Это не предсказывает fee следующего блока, поэтому
production по-прежнему требует full-transaction simulation на целевом state.

## Остаток прямого Base-аудита

Повторная live-проверка 16 сентября не требует заново моделировать весь каталог:
большая часть совместимых Vault уже входит в Base portfolio. Из оставшегося
прямого набора в активный shadow добавлены только три осмысленных направления.

| Direction | Vault | Что переиспользуется | Новая граница |
|---|---|---|---|
| BNKR→WETH | `0xed14cc…acce` | общий BNKR/WETH source и оба exits | только обратная Vault orientation |
| FACY→WETH | `0x7dc7c6…14e5` | общий FACY/WETH source и Pancake exit | только обратная Vault orientation |
| VIRTUAL→CEO | `0x26d48a…aeaf` | прямой Morpho VIRTUAL, около `25.85k` на снимке | legacy ICHI positions, Uniswap V2 и `1%` CEO sell tax |

У VIRTUAL→CEO live `deposit0Max` был `6.6m VIRTUAL`. Exact fork показал
положительную, но ограниченную кривую: максимум на проверенном состоянии был
около `1.71 VIRTUAL gross` при размере около `727–750 VIRTUAL`. Большой deposit
limit не означает, что весь объём выгоден: Uniswap V2 impact разворачивает PnL
после локального максимума.

Четыре структурно подходящих Vault пока закрыты для депозитов:

| Direction | Vault | Live limit |
|---|---|---:|
| PEPE→WETH | `0xcdc…7793` | `deposit1Max = 0` |
| USDC→ZRO | `0xd921…8f9a` | `deposit1Max = 0` |
| WETH→UP | `0xf349…5764` | `deposit0Max = 0` |
| USDC→GURU | `0x4f57…0044` | `deposit1Max = 0` |

Полная replica такого рынка всё равно читала бы Vault/source/exit state, чтобы
снова узнать нулевой limit. Поэтому эти четыре направления не входят в active
shadow. Правильная граница — одно редкое batched чтение лимитов, например раз в
сутки; только ненулевой переход запускает повторный structural probe.

Эта граница реализована командой `npm run check:base-vault-limits`. Один запуск
читает `allowToken0/1` и оба deposit limits семи кандидатов одним Multicall3.
Реестр включает WETH→TREB, USDC→GURU, WETH→UP, USDC→TREB, PEPE→WETH,
WETH→BETR и малый USDC→ZRO. Результат `open-review-required` означает только
сигнал оператору: discovered Vault нельзя автоматически перенести в active
shadow до проверки source model, route, funding и exact fork. Проверенный
active market при временном нулевом limit остаётся в portfolio и безопасно
возвращается из обычного `vault-deposit-limit-below-minimum` skip.

## Завершающий direct Base batch

Последний прямой Morpho batch добавляет четыре Vault с TVL не меньше `$1k`:

| Direction | Vault | TVL snapshot | Source fee | Exit |
|---|---|---:|---:|---|
| WETH→AIXBT | `0x0313…E126` | ~$1.35k | 30 bps | Aerodrome dynamic, около 26 bps |
| WETH→USDC (QuickSwap source) | `0x1367…4EfB` | ~$1.67k | dynamic, около 5–7.5 bps | общие WETH/USDC Pancake/Aerodrome exits |
| WETH→DEGEN | `0x5308…25BF` | ~$1.91k | 5 bps | Uniswap V3, 100 bps |
| USDC→wtCOIN (AerodromeV2 source) | `0x7e90…FB2C` | ~$3.1k | 30 bps | Hydrex Algebra dynamic, около 30 bps |

Pancake и AerodromeV2 ICHI Vault потребовали общий standard-V3 source adapter:
Pancake хранит позиции по packed owner/tick key, а Aerodrome — в NFT manager и
очищает fees перед deposit. Hydrex wtCOIN exit моделируется через `globalState`,
`tickTable` и Algebra ticks; официальный router и локальная модель совпали до
base unit. Прежний Uniswap wtCOIN pool исключён из active route из-за
практического terminal output около `0.4 USDC`, а не из-за его fee.

После этого direct Base-каталог с Morpho principal, TVL от `$1k` и найденным
выходом покрыт. Остаток Base состоит из закрытых Vault, entry-multihop рынков,
Vault без найденного выхода и TVL ниже текущего порога. Это зафиксированная
очередь развития, а не вывод об их вечной неприбыльности.

Рынки без прямого flash principal не являются технически невозможными. MCADE,
LFI, KIBBLE и BRZ можно финансировать через предварительную покупку deposit
token за WETH, USDC, cbBTC или другой ликвидный principal. Это отдельная
экономическая задача: она добавляет entry fee, impact, gas и иногда второй hop.
Текущие примеры слабее VIRTUAL→CEO: MCADE/WETH exit около `$3.5k`, LFI/USDC
брал около `95 bp`, KIBBLE требует два hops, а прямой BRZ principal был около
`1,004 BRZ`. Они остаются в очереди для общего entry-route optimizer, а не для
одноразовых market-specific веток.

## Funding через предварительный swap

Если ICHI принимает токен, которого нет у lender, можно занять ликвидный
stable/bluechip asset и купить deposit token внутри той же атомарной
транзакции. Пример для VIRTUAL:

1. взять WETH flash loan;
2. выполнить WETH→VIRTUAL во внешнем pool;
3. внести VIRTUAL в ICHI и сразу вывести shares;
4. продать возвращённый VIRTUAL→WETH, сложить результат с WETH из Vault;
5. вернуть flash principal; остаток WETH является прибылью.

Один внешний pool технически можно использовать на шагах 2 и 4, если первый
swap уже завершился, а flash callback пришёл от отдельного lender. Свопы идут в
противоположных направлениях и частично отменяют price impact, но fee платится
на обоих gross legs. Итоговый сдвиг pool определяется net количеством deposit
token, которое осталось в ICHI, а rounding и промежуточная цена тоже влияют на
PnL. Если сам первый swap остаётся незавершённым в callback этого же pool,
reentrancy lock обычно не позволит повторно войти в него.

Общий вариант допускает несколько hops и split между venues как на покупке
deposit token, так и на продаже paired/residual tokens. Planner должен
максимизировать итог всей функции
`flash → entry routes → ICHI → exit routes → repayment`, а не выбирать лучший
leg независимо. Обязательные ограничения: exact route capacities, fee каждого
hop, gas, единый block state, allowlist routers/tokens, final balance invariant
и прибыль после возврата principal. Прямой flash deposit token предпочтительнее,
когда доступен: он убирает оба entry-conversion legs и их fees.

Первый такой рынок — cbBTC→KIBBLE Vault около `$42,9k`. Прямой Morpho cbBTC
убирает необходимость entry-конверсии, а KIBBLE выходит через явный маршрут
KIBBLE→WETH→cbBTC: Uniswap V3 `30 bps` и Aerodrome dynamic fee около `25 bps`,
то есть около `55 bps` до impact и gas. Оба hops считаются на одной canonical
generation; fixed fork подтвердил финальный результат до base unit. Trebleswap
USDC→WETH около `$17,4k` и обратный WETH→USDC около `$2,7k` теперь
поддерживаются отдельной Algebra NFT fee-accrual моделью. Она учитывает
`communityFee=100`, накопление LP fees и ICHI factory cuts; direct Morpho
USDC/WETH principal доступен без premium.

cbBTC→wtMSTR Vault не включён, несмотря на прямой Morpho cbBTC. Его единственный
найденный Hydrex wtMSTR→USDC exit имеет всего три initialized ticks. До
terminal liquidity он принимает примерно `856,418,299,848,967` wtMSTR base
units, тогда как уже депозит `1,000 sat` cbBTC возвращает около
`1,847,323,371,341,728` wtMSTR. Практическая source capacity меньше `500 sat`
cbBTC и не покрывает gas; большой TVL Vault не исправляет отсутствие выхода.

## Первичные источники

- [Morpho Blue core и `flashLoan`](https://github.com/morpho-org/morpho-blue)
- [Aave Base address book](https://github.com/aave-dao/aave-address-book/blob/main/src/AaveV3Base.sol)
- [Balancer deployments](https://github.com/balancer/balancer-deployments) и [Balancer V3 Vault](https://github.com/balancer/balancer-v3-monorepo/blob/main/pkg/vault/contracts/Vault.sol)
- [Euler interfaces](https://github.com/euler-xyz/euler-interfaces) и [EVK whitepaper](https://github.com/euler-xyz/euler-vault-kit/blob/master/docs/whitepaper.md)
- [Aerodrome Slipstream deployments](https://github.com/aerodrome-finance/slipstream)

Адреса, code hashes, fees и balances дополнительно проверены прямыми Base RPC
чтениями 15 сентября 2026. RPC URL и runtime artifacts в Git не сохраняются.
