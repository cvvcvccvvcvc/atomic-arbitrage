# Атомарный ICHI DEX–DEX арбитраж

## Статус и вывод

Первый кандидат — ICHI WETH/USDC Vault `0x0C9b…26c6` на Base. Операция покупает
WETH через `USDC deposit → immediate withdraw`, затем продаёт WETH в одном или
нескольких on-chain пулах и возвращает USDC. Вся последовательность должна быть
одной EVM-транзакцией с абсолютной проверкой итогового баланса.

Базовый маршрут использует только PancakeSwap V3 WETH/USDC 0,01%. Aerodrome
0,008% и исходный Hydrex добавляются в модель как кандидаты, но не в первую
реализацию: дополнительный venue оправдан только доказанным приростом после gas
и минимального route increment. Исторические данные показывают экономический
потенциал, но production пока не одобрен. Нужны full-transaction fork simulation
и shadow на Base Flashblocks.

Второй исследовательский кандидат — token1-only WBNB/BTCB Vault
`0x73C…eeE9` на BSC с выходом BTCB → WBNB через Pancake V3 0,05% и Aave V3
flash funding. Он использует ту же domain-математику, но отдельный market
descriptor, канонический `newHeads/logs` transport и BSC-specific executor ABI.
Его текущий статус — read-only shadow; Base production gate он не расширяет.

Следующий приоритет по потенциальной прибыли — пара cbBTC/WETH на Base. Два
разных ICHI Vault разрешают противоположные односторонние депозиты: cbBTC в
`0x5586…f045` и WETH в `0xCf27…d779`. Это две независимые возможности: у них
разные inventory, deposit limit и цена немедленного выхода. Общий source pool,
Pancake, два Aerodrome и Uniswap exit pools и поток событий загружаются один
раз. Один canonical collector может поэтому оценивать оба направления на каждом
подтверждённом блоке без второго тяжёлого WebSocket-потока.

Runtime получает список market descriptor через `SHADOW_MARKET_IDS`. Descriptor
задаёт сеть, Vault orientation, токены, source, разрешённые exit pools, flash
funding и границы размера. Domain-модель и collector не содержат адресных веток
для конкретного Vault. В одном процессе разрешены только рынки одной сети;
разные сети запускаются отдельными процессами с тем же кодом.

Первый Flare batch содержит шесть направлений трёх пар: stFLR↔WFLR,
stXRP↔FXRP и WFLR↔USD₮0, суммарный структурный TVL фиксированного среза около
`$2.163m`. Он запускается отдельным read-only shadow-процессом. Market
descriptors используют Ankr EVM как primary, dRPC как fallback, три shared
SparkDEX V4 source replicas, четыре standard-V3 exit pools и четыре
независимых SparkDEX V3/Integral flash pools. Один generic
`AtomicIchiPoolFlashExecutor` связывается constructor-конфигурацией с одним
Vault, lender и максимум двумя exit pool/router; новые адреса во время сделки
передать нельзя.

Следующий Base descriptor — WETH-deposit Vault `0x07e7…89ad` той же Hydrex
WETH/USDC пары. Paired USDC сравнивается одновременно через Pancake 1 bp,
Aerodrome 0.8 bp и Uniswap 30 bp; каждый pool получает собственный оптимальный
размер, после чего выбирается максимальный net result. Morpho предоставляет WETH
principal без protocol premium. Этот canonical shadow не заменяет отдельный
pending/exact USDC-deposit эксперимент и не разрешает исполнение.

Четвёртый Base descriptor покрывает WETH→cbXRP Vault `0xb50e…b8fc` и глубокий
Aerodrome Slipstream exit `0xb90f…03d6`. Он использует ту же общую Morpho WETH
ликвидность, общий canonical stream, локальную V3 replica и динамическое чтение
fee; отдельного процесса или ветки в planner для нового токена нет.

Обратный USDC→WETH Vault `0x0C9b…26c6` является отдельным descriptor той же
пары. Он разделяет source и все три exit replicas с WETH→USDC, использует
Morpho USDC principal и добавляет только собственное Vault состояние и локальный
поиск размера.

WETH→cbETH Vault `0x8a81…f05a` использует тот же generic token1 путь, но прямой
Hydrex plugin проверяется по runtime code hash. Его Aerodrome exit принадлежит
другому Slipstream deployment и остаётся обычным descriptor с динамической fee;
domain-модель от адреса router или factory не зависит.
Обратный cbETH→WETH Vault `0x5057…9060` является отдельным token0 descriptor,
но разделяет тот же source, plugin, exit replica и dynamic-fee read. Поэтому он
добавляет отдельный Vault inventory и opportunity без нового DEX snapshot.

USDC→cbBTC Vault `0x5feb…dd27` добавлен тем же generic token0 descriptor. Он
сравнивает cbBTC→USDC через Pancake V3 1 bp, Aerodrome Slipstream с динамической
fee и Uniswap V3 5 bp, а principal берёт из прямой Morpho USDC ликвидности.
Source plugin имеет неизменяемый ожидаемый runtime code hash; отдельной ветки в
collector, Vault model или optimizer для этого рынка нет.

Обратный cbBTC→USDC Vault `0x2515…1b6a` использует тот же source pool, plugin и
три exit replicas, но собственный token1 inventory и deposit limit. Morpho
предоставляет прямой cbBTC principal без premium. Descriptor добавляет только
Vault snapshot и локальный optimizer: новых exit-pool snapshot, dynamic-fee
read или постоянного потока DEX events для него не требуется.

USDC→HYDX Vault `0xff8b…73f7` расширяет exit-модель за пределы V3. Его внешний
Hydrex Classic pool `0x605a…2E1d` объявлен в descriptor как
`volatile-constant-product`; runtime выбирает для всего exit set отдельные
snapshot, `Sync` decoder, state transition и exact-input quote. ICHI replica,
optimizer и coherent market boundary остаются общими. Runtime code hash пула и
прямого source plugin фиксируются, `stable=false` проверяется при bootstrap.
Математика пула подтверждена против `getAmountOut` в обе стороны: `getFee()`
возвращает единицы по `0,001 bp`, которые нормализуются в общие millionths
(`180 → 1,800 fee pips = 18 bp`). Обычный блок применяет только `Sync` и не
читает storage.

WETH→MCADE Vault `0x07d3…9fc5` повторно использует ту же volatile
constant-product replica с Aerodrome Classic exit `0x2b4a…26b5`. Различается
только descriptor комиссии: pool подтверждает свой factory, runtime code hash
factory фиксируется, а `getFee(pool,false)` читается с него. Значение Aerodrome
задано в basis points и нормализуется в общие millionths (`30 → 3,000 fee pips
= 30 bp`). Такая граница позволяет подключать classic pools без адресных веток
в planner, replica или collector.

Следующий Base batch добавляет пять независимых Vault: USDC→DAI, WETH→weETH,
WETH→WOLF, WETH→BNKR и WETH→FACY. Они используют существующие generic ICHI и
concentrated-liquidity replicas, прямой Morpho principal в USDC или WETH и
шесть новых exit pools. USDC→DAI сравнивает Uniswap и Pancake по `1 bp`,
WETH→weETH использует Aerodrome Slipstream `0.85 bp`, WETH→WOLF — Uniswap `1
bp`, WETH→BNKR сравнивает dynamic-fee Aerodrome примерно `26–29 bp` с Uniswap
`100 bp`, WETH→FACY — Pancake `25 bp`. Dynamic pool использует тот же
concentrated-liquidity adapter и общий canonical fee batch; snapshot и router
quote проверяются на одном block timestamp. Комиссия будущего блока остаётся
частью обязательной full-transaction simulation.

Два Trebleswap WETH/USDC Vault используют Algebra Integral source с
`communityFee=100`: 10% swap fee уходит protocol community, остальное
накапливается в NFT-позициях. Перед расчётом shares ICHI вызывает
`_cleanPositions(true)`, собирает эти fees и отдельно удерживает `ammFee` и
`baseFee`. Поэтому replica моделирует не только principal позиций, но и точный
результат следующего сбора. Она читает NFT manager checkpoints, общий fee
growth пула и outer growth трёх уникальных граничных ticks, применяет uint256
wrap и Q128 rounding Algebra, затем те же два независимых integer fee floor,
что и Vault. Для текущего factory `ammFee=65%`, `baseFee=15%`, поэтому Vault
сохраняет около 20% gross LP fee при ненулевом AMM recipient.

После source swap canonical replica обновляет цену и одним Multicall3 читает
только `globalState`, два total fee growth и три boundary ticks. Quote остаётся
закрыт, пока этот refresh не завершён. Deposit, withdraw, rebalance, collect или
изменение factory fee требуют полного snapshot reload, потому что они меняют
NFT checkpoints. Начальная загрузка объединяет две NFT positions и pool fee
evidence в один multicall после проверки factory, manager и fee configuration.
Pending-проекция source swap пока не публикует локальную котировку без
доступного pending fee-growth state; full-transaction simulation остаётся
обязательной границей исполнения.

Pancake V3 и AerodromeV2 ICHI sources используют тот же внешний контракт Vault,
но другое хранение LP state. Общий `sourceModel` выбирает standard-V3 snapshot:
Pancake positions адресуются packed ключом `(vault,tickLower,tickUpper)`, а
Aerodrome positions принадлежат NFT manager. Fee adapter воспроизводит поведение
конкретного Vault: Pancake crystallizes fee growth, но оставляет gross owed fees
в denominator; Aerodrome очищает NFT positions и применяет ICHI factory cuts.
Swap обновляет цену/TWAP и помечает fee evidence dirty, Flash делает то же без
изменения цены. Deposit, withdraw и изменение принадлежащих Vault positions
остаются fail-closed reload. Protocol-specific чтения заканчиваются на границе
adapter; planner и `IchiVaultReplica` работают с прежним общим snapshot.

Второй Base batch добавляет USDC→KIBBLE, USDC→wtCOIN, WETH→VIRTUAL,
WETH→TIBBIR и WETH→cbLTC. Все пять Vault принимают прямой Morpho asset без
premium, разрешают только ожидаемую сторону депозита и имеют
`communityFee=1000`. KIBBLE выходит через Uniswap V3 `100 bp`; wtCOIN — через
более глубокий Aerodrome CL `30 bp`; VIRTUAL — через Aerodrome Classic с fee,
прочитанной из factory; TIBBIR и cbLTC — через две поддерживаемые версии
Aerodrome Slipstream по `25 bp`. Адрес SwapRouter хранится в descriptor только
как evidence для exact fork и будущего executor; локальная replica зависит от
состояния пула, а не от router deployment. Router обязан принадлежать тому же
factory, что и pool. Например, WETH/USDC pool `0x4e392f…16dd` создан factory
`0xf8f2eB…61Ef` и исполняется через router `0x698Cb2…A92F`; старый router
`0xBE6D8f…18a5` относится к factory `0x5e7BB1…809A` и выбирает другой pool.

Запасной Uniswap wtCOIN `100 bp` исключён. Он мельче и дороже основного выхода,
а его разреженная ликвидность требует большой bitmap window. Подписка на него
увеличила бы bootstrap и оплачиваемый поток событий, не улучшая текущую границу
исполнения. Основной Aerodrome route побитово совпадает с реальным router на
fixed fork.

Маршрут выхода является явной последовательностью `poolIds` и `tokenPath`.
Каждый hop проверяется против реальных token0/token1 загруженного pool, после
чего exact-output предыдущего hop становится exact-input следующего. Все pools
маршрута принадлежат одной неизменяемой market generation с одинаковыми block
number/hash. Прямые exits автоматически представляются одним hop, поэтому им
не нужна отдельная ветка. Повторное использование одного pool внутри маршрута
пока запрещено: для него потребовалась бы последовательная мутация локального
состояния. Даже точный локальный multihop остаётся поисковой моделью; полная
атомарная transaction simulation обязана подтвердить финальный balance и gas.

Первый двухшаговый рынок — cbBTC→KIBBLE: Vault принимает прямой Morpho cbBTC,
а полученный KIBBLE продаётся через Uniswap V3 KIBBLE→WETH `30 bp` и Aerodrome
Slipstream WETH→cbBTC с текущей dynamic fee около `25 bp`. Суммарная номинальная
swap fee составляет около `55 bp` до impact и gas.

Третий Base batch добавляет WETH→DEXTF, WETH→cbADA и USDC→MRDN. DEXTF выбран
из-за Vault около `$52.5k`, хотя единственный индексированный Aerodrome exit
имеет лишь около `$48` ликвидности: bounded local quote должен измерить его
реальную исполнимую capacity, а не считать весь Vault доступным. cbADA и MRDN
имеют небольшие Vault около `$341/$325`, но более глубокие выходы около
`$71k/$127k`. Все три используют прямой Morpho WETH/USDC, Hydrex source с
`communityFee=1000` и Aerodrome Slipstream с динамической fee.

Следующий накопленный batch использует уже существующие source и exit replicas
для обратных BNKR→WETH и FACY→WETH Vault. Поэтому эти два направления добавляют
по одной Vault replica, но не создают новых pool streams. Тот же batch добавляет
VIRTUAL→CEO. Это единственный оставшийся прямой кандидат, которому понадобились
новые общие свойства модели: legacy ICHI position, Uniswap V2 exit и налог
токена при переводе в exit pool.

Legacy ICHI хранит Algebra positions по ключу
`vaultAddress << 48 | uint24(tickLower) << 24 | uint24(tickUpper)`, без NFT.
Перед расчётом shares Vault синхронизирует накопленный fee growth, поэтому он
входит в mint denominator. Address-position adapter читает `ammFeeRecipient`,
`ammFee` и `baseFee`, но deposit этой версии не собирает LP fees: два вызова
`burn(0)` только переносят новый growth в `tokensOwed`. Поэтому весь gross fee
входит в mint denominator, остаётся привязанным к старым позициям и не попадает
в немедленный withdraw нового depositor. Factory cuts применятся позднее при
явном `collectFees` или rebalance; на Flare тогда удерживается `baseFee=20%`.
Общий dispatcher сохраняет отдельный NFT adapter для Trebleswap, где deposit
действительно собирает позиции и модель free balance отличается.

CEO берёт текущий `totalSellTaxBasisPoints` только когда получатель отмечен как
liquidity pool. Snapshot проверяет, что фиксированный Uniswap V2 pair признан
таким получателем, после чего локальная котировка сначала вычитает transfer tax,
затем pool fee и price impact. `Sync(uint112,uint112)` обновляет reserves из
canonical logs; изменения sell tax и списка liquidity pools обновляются по
событиям токена. Фиксированные `30 bp` не перечитываются по RPC. Перебор размера
остаётся чисто локальным и не добавляет ожидания между обнаружением состояния и
выбором кандидата. Полная симуляция точной транзакции остаётся обязательной,
поскольку администратор токена или состояние Vault могут измениться.

Совместимые Vault с TVL порядка `$7–26` пока не включены: каждый потребовал бы
новый активный exit stream и dynamic-fee reads, тогда как верхняя граница
извлекаемого value уже мала. Они остаются кандидатами после измерения third
batch, а не добавляются автоматически ради числа рынков.

Завершающий direct Base batch добавляет WETH→AIXBT, QuickSwap WETH→USDC,
Pancake WETH→DEGEN и AerodromeV2 USDC→wtCOIN. Последний выходит через
Hydrex/Algebra CL pool. Общая exit adapter выбирает ABI по `protocol`:
standard pools читают `slot0/tickBitmap/ticks`, Hydrex читает
`globalState/tickTable/Algebra ticks`; дальше обе формы нормализуются в одну
V3-кривую. У Algebra Integral `tickTable` индексируется по raw tick с шагом 1,
отдельно от изменяемого `tickSpacing`, который ограничивает новые позиции;
runtime сохраняет обе величины и применяет bitmap events в правильной системе
координат. Hydrex pool дополнительно требует runtime code hash. Его dynamic
`fee()` входит в существующий общий fee batch, а Swap/Mint/Burn уже входят в
единый canonical log stream. Это расширение не добавляет RPC quote в block hot
path: перебор размера остаётся локальным.

Base shadow больше не вычитает произвольный фиксированный cost `$0.05` или его
эквивалент в другом deposit token. Он помечает opportunity только при gross
surplus не меньше одной минимальной единицы deposit token и отдельно записывает
gross, estimated cost и estimated net. Для Base estimated fixed cost поэтому
равен нулю. Это правило предназначено для обнаружения возможностей: production
решение всё равно обязано вычесть свежие execution gas и OP Stack L1 data fee из
полной calldata simulation до отправки транзакции.

Live fee нельзя фиксировать на весь run. Для Aerodrome Slipstream collector
перечитывает `fee()` одним Multicall после pool event и контрольным чтением раз
в 60 блоков.
Hydrex Classic `getFee()` не перечитывается после обычного `Sync`: swap не может
изменить настройку fee, поэтому достаточно общего контрольного чтения раз в 60
блоков. Aerodrome Classic factory fee имеет тот же редкий режим: `Sync` меняет
reserves, но не factory configuration. Все значения нормализуются в
`exitFeePips`, а несколько due pools входят в один HTTP request. Production всё
равно требует свежую полную simulation точного calldata. `SHADOW_QUOTE_ORIGIN`
позволяет считать fee для будущего operator EOA; до его назначения используется
фиксированный исследовательский EOA без ключа.

Одинаковые exit pool snapshots для нескольких направлений разделяют in-flight
загрузку по ключу состояния: для V3 это `pool/block/origin/window`, для
constant-product — `pool/block/origin/code-hash/stable/fee-source`. Не более двух
уникальных pools загружаются одновременно по умолчанию, чтобы bootstrap не
создавал burst и provider timeout; предел можно изменить через
`SHADOW_BOOTSTRAP_POOL_CONCURRENCY`.
После bootstrap каждая replica развивается локально и не делит изменяемое
состояние. Ошибка одного exit quote помечает только этот route; остальные
исполнимые routes продолжают shadow, а ошибка и последующее восстановление
записываются явно. Если не осталось ни одного route, market evaluation падает.

| Компонент | Адрес / параметр на 11.09.2026 |
|---|---|
| ICHI Vault | `0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6` |
| Hydrex Integral WETH/USDC | `0x82dbe18346a8656dBB5E76F74bf3AE279cC16B29` |
| Pancake V3 WETH/USDC 0,01% | `0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38` |
| Aerodrome Slipstream WETH/USDC 0,008% | `0x4e392fbfe4d0557c82d2f97f02ec39daa31516dd` |
| Deposit token | native USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| Paired token | WETH `0x4200000000000000000000000000000000000006` |

## Механика покупки через Vault

Верифицированный ICHI-контракт принимает USDC в `deposit(0, D, receiver)`, сразу
выпускает shares и позволяет передать эти shares в `withdraw` без cooldown.^1
Обе функции имеют `nonReentrant`, но последовательные вызовы из родительского
executor допустимы: guard завершается вместе с первым внешним вызовом до начала
второго. Solidity revert откатывает все state changes текущей транзакции.^2

Для token1-only deposit контракт начинает с `shares = deposit1`, а существующие
активы Vault оценивает в token1 через максимальную из spot, основного TWAP и
auxiliary TWAP. Для token0-only Vault зеркальная ветка использует
`shares = deposit0` и минимальную из трёх цен при оценке нового token0. Затем обе
ветки используют одинаковые integer mint/withdraw формулы. Именно orientation и
pool valuation определяют долю второго токена при немедленном выходе.^1

Пусть до сделки:

- `X` — весь WETH Vault;
- `Y` — весь USDC Vault;
- `S` — total supply shares;
- `Pᵥ = max(Pspot, Ptwap, Paux)` — USDC за WETH;
- `V = PᵥX + Y` — оценка Vault;
- `D` — внесённый USDC.

Без округления minted shares равны:

```text
z = D × S / V
```

После депозита доля немедленного withdraw:

```text
f = z / (S + z) = D / (V + D)
```

Withdraw возвращает приблизительно:

```text
q = fX WETH
u = f(Y + D) USDC
```

Чистый USDC, потраченный на WETH:

```text
C = D − u = fPᵥX = Pᵥq
```

Следовательно, пропорциональный `deposit → withdraw` экономически покупает WETH
по ICHI pool valuation `Pᵥ`. Реальный контракт дополнительно содержит LP
позиции, integer rounding, fee sync и минимальный остаток shares. Production
решение обязано брать `q` и `u` из полного `eth_call`, а не из этой формулы.

Deposit не совершает swap и не сдвигает Hydrex tick. Withdraw сжигает часть LP
ликвидности и также не меняет цену, но уменьшает доступную ликвидность вокруг
текущего tick. Это важно для последующей продажи обратно в Hydrex: котировка
должна вычисляться после withdraw в том же simulated state.

## Можно ли продать обратно в Hydrex

Для этого USDC-deposit `Pᵥ ≥ Pspot` по определению. Инфинитезимальный Hydrex
выход до price impact не превышает `q × Pspot`; после pool fee и price impact он
строго меньше. Поэтому:

```text
HydrexOut(q) < q × Pspot ≤ q × Pᵥ = C
```

Продажа **всего** полученного WETH обратно в исходный Hydrex не может быть
прибыльной. При `Pᵥ = Pspot` теряются fee и slippage; при TWAP выше spot WETH был
куплен через Vault ещё дороже. Снижение ликвидности после withdraw ухудшает этот
маршрут дополнительно.

Частичная продажа в Hydrex теоретически может входить в глобально оптимальный
split. Покупочная цена уже понесена и одинакова для всего `q`; при распределении
важно максимизировать общий USDC-выход. Если крупная продажа настолько продавит
Pancake и Aerodrome, что следующая единица WETH получит в Hydrex больше USDC
после всех fees, часть объёма следует направить в Hydrex. Этот Hydrex-leg останется
убыточным сам по себе, но может быть менее плохим, чем ещё более глубокое
продавливание другого пула.

На измеренных размерах это условие не выполнялось. Pancake оставался лучше
начальной net-цены Hydrex даже для 10 ETH, тогда как весь WETH Vault составлял
около 4–6 ETH, а ожидаемый выход при депозите $2k–$10k — значительно меньше.
Поэтому первая версия не должна реализовывать Hydrex exit.

## Оптимальное распределение продажи

Пусть executor получил `Q` WETH, а `gᵢ(x)` — точный USDC output пула `i` при
продаже `x` WETH после его fee и price impact. Задача:

```text
maximize  Σ gᵢ(xᵢ) − variableGas(active routes)
subject to Σ xᵢ = Q
           xᵢ ≥ 0
```

Без fixed cost это стандартная выпуклая задача оптимального CFMM-routing.^3 Для
каждого используемого пула в оптимуме совпадает предельный net output:

```text
g₁′(x₁) = g₂′(x₂) = … = λ
```

Это точная версия интуиции «не продавить один пул сильнее остальных». Нужно
выравнивать не отображаемые spot-цены, а **предельные исполнимые цены после
fee**. Fee создаёт no-trade band, поэтому итоговые spot-цены могут различаться и
при оптимальном результате.

Если после нашей транзакции другой on-chain арбитражёр может купить WETH в
продавленном нами пуле и тут же продать в другом доступном нам пуле с положительным
net PnL, это сильный признак, что наш split оставил деньги. Правильный optimizer
должен был перенести часть объёма во второй пул. Но последующий арбитраж не всегда
означает ошибку:

- он мог использовать CEX, другую сеть или маршрут, недоступный атомарной сделке;
- цена могла измениться после нашего включения;
- его прибыль могла появиться только после следующей внешней сделки;
- различие внутри fees и gas является нормальным no-trade region.

Для обычного constant-product пула с входным reserve `a`, выходным reserve `b`
и fee multiplier `γ`:

```text
g(x) = bγx / (a + γx)
g′(x) = γab / (a + γx)²
```

Optimizer распределяет следующую малую часть WETH в pool с наибольшим `g′(x)`.
Для концентрированной ликвидности тот же принцип применяется кусочно внутри
каждого active-liquidity interval.

При fixed gas за дополнительный router задача становится задачей выбора subset
пулов плюс split внутри subset.^3 Для трёх разрешённых venues достаточно
проверять ограниченный набор:

```text
{Pancake}
{Aerodrome}
{Hydrex}
{Pancake, Aerodrome}
{Pancake, Hydrex}
{Aerodrome, Hydrex}
{Pancake, Aerodrome, Hydrex}
```

Новый subset принимается только если его точный net PnL превосходит лучший
более простой вариант на `multi_route_increment_usdc`. Это покрывает
дополнительный gas, риск второго router и ошибку котировки. Начальный increment
следует измерить; $0,05 — разумная стартовая гипотеза, а не вечная константа.

### Концентрированная ликвидность

Pancake V3, Aerodrome Slipstream и Hydrex Integral используют концентрированную
ликвидность. Quote curve является кусочно-гладкой: при пересечении tick меняется
активная liquidity. Одних `slot0`, spot и текущей liquidity недостаточно для
точного крупного split; нужны tick bitmap/liquidity net или официальные quoter
вызовы. Математика V3 описана в whitepaper Uniswap.^4

E3 реализовал общий локальный tick cache и детерминированный двухпуловый solver.
Начальный snapshot загружается через Multicall, затем `Swap/Mint/Burn` применяются
строго по последовательным block identities. Gap, reorg или выход quote за
загруженное bitmap-окно требуют полной перезагрузки. Aerodrome dynamic fee
читается от имени EOA оператора, потому что fee module поддерживает скидку по
`tx.origin`. Отдельные dynamic modules могут пересчитать fee непосредственно
при swap по новому timestamp/TWAP; локальный pre-swap read для них остаётся
candidate estimate, а разрешение на исполнение даёт только полная симуляция
той же транзакции.

Pancake и Aerodrome объединяются в один replica set. Новый block становится
видим planner только после успешного чтения обоих пулов и повторной проверки
его hash; split никогда не смешивает состояния разных блоков. Во время
обновления старый read view остаётся стабильным. Ошибка одного пула, reorg или
смещение active tick к краю локального bitmap-окна вызывает общую точную
перезагрузку на target block.

Если один рынок имеет и V3-подобные, и volatile constant-product выходы,
`MixedExitPoolReplicaSet` оставляет каждую кривую в её существующей точной
реплике и публикует единый read view только после совпадения block number/hash
обеих групп. Planner по-прежнему видит один список pool IDs и выбирает route
через общий `quoteExactInput`; частичное обновление одной группы не становится
видимым. Это позволяет сравнивать Slipstream и Aerodrome Classic без отдельного
market loop, сетевого потока или нового RPC-вызова на каждом блоке.

Vault и этот набор exit pools дополнительно публикуются через
`IchiExitMarketReplicaSet`. Координатор параллельно обновляет обе реплики на
один block number, проверяет общий hash и пару токенов и только затем меняет
доступное planner поколение. При частичной ошибке planner продолжает видеть
предыдущую согласованную версию. Flashblock header можно передать готовым, без
дополнительного RPC перед локальным расчётом.

Локальная модель является быстрым поисковиком кандидата, а не разрешением на
submit. После E4d поток проектируется так:

1. получить один согласованный Vault/source/exit-pool snapshot;
2. локально вычислять `Q(D)` для каждого candidate deposit;
3. найти лучший single-pool quote и разрешённый split;
4. логарифмическим поиском выбрать `D`, максимизирующий полный net PnL;
5. выполнить один полный `eth_call` выбранного executor calldata;
6. разрешить submit только по exact PnL, gas cap и неизменившемуся plan.

Pure-модель уже побитно совпала с Vault на max/p99/negative fork-состояниях и с
полным executor для выбранного размера. Canonical replica дополнительно совпала
со свежим snapshot после реального Hydrex swap и внешнего Vault deposit. Она
повторяет Algebra cumulative tick и обновляет LP principal локально; сложные
Vault/pool события, gap и reorg вызывают reload. Canonical Vault и exit pools
закрыты одним неизменяемым market generation. Pending overlay ждёт первую
полную границу блока, проверяет все transaction indexes и чисто проецирует
накопленные receipt logs поверх canonical parent. E4 collector использует этот
view для локального выбора размера и выполняет одну полную simulation выбранного
Pancake calldata. Нерелевантные partial headers без нового `marketRevision` не
запускают повторный расчёт.

Algebra state ABI и event ABI определяются независимо. Source с
`globalState/tickTable` может испускать как Integral `Swap` с полями
`overrideFee/pluginFee`, так и стандартный семипольный V3 `Swap`; обе формы
нормализуются в одно обновление цены, liquidity и tick. Тот же source может
испускать `Burn` как с `pluginFee`, так и без него; обе формы проходят одну
проверку владельца позиции. Неизвестная сигнатура по-прежнему закрывает текущую
generation и вызывает полный reload.

На max/p99 E2-blocks exact `$2k/$3k/$5k` выходы составляли `0.265–0.631 WETH`.
Для всех них optimum остался 100% Pancake. На max block Aerodrome leg впервые
появился около `5 WETH`: split улучшил gross output на $0.163969. Поэтому
single-Pancake executor сохраняется, а общая модель уже готова собирать E3
shadow evidence. Подробности находятся в
[`e3-local-routing-results.md`](e3-local-routing-results.md).

### Предварительный swap в Hydrex

Атомарность технически позволяет изменить Hydrex spot до вызова Vault. Такая
операция не входит в baseline. Если spot является максимумом valuation inputs,
продажа WETH перед deposit может опустить его только до следующего максимума
TWAP/aux-TWAP. Сами TWAP нельзя существенно сдвинуть внутри одной транзакции.
Цена манипуляции включает fee, impact, возврат заёмного WETH и anti-manipulation
ограничение Vault.

Это уже не пассивное извлечение существующего расхождения, а целенаправленное
изменение oracle input перед выпуском shares. Оно меняет угрозы для Vault LP,
экономическую модель и требования к review. Первая архитектура запрещает любые
source-pool swaps до `deposit`; возможное adversarial исследование должно иметь
отдельное решение и никогда не включаться скрытым параметром routing.

## Полный PnL и размер депозита

Для candidate deposit `D` полный simulator возвращает `q(D)` WETH и `u(D)`
USDC после withdraw. Для выбранного split:

```text
PnL(D, x) = u(D) + Σ gᵢ(xᵢ) − D − gasUSD
```

Production planner максимизирует не discrepancy и не сумму WETH, а этот PnL с
ограничениями:

- `PnL ≥ minExpectedProfit`;
- точный output взят из одного pending-state;
- сумма route amounts равна фактически полученному WETH;
- deposit не превышает vault limit и capital allocation;
- price impact и gas не превышают аварийные caps;
- нет unresolved предыдущей транзакции.

Deposit ratio полезен для наблюдений и дешёвого предварительного фильтра, но не
должен быть жёстким верхним gate. Если exact PnL положителен при высоком ratio,
сделка всё равно экономически допустима. После каждого исполнения Vault inventory
изменяется, поэтому planner обязан заново симулировать следующую сделку.

Историческая spot-модель 10.09.2026 получила для Pancake p99 gross edge 5,68
bps и максимум 9,51 bps. При $0,20 минимального PnL, $0,02 gas и 1 bps отдельного
slippage allowance модельный порог составил 6,04 bps для $2k, 4,74 bps для $3k
и 3,70 bps для $5k. Это верхняя граница: exact-size shadow может существенно
уменьшить число возможностей.^5

### Собственный капитал и flash loan

Atomicity позволяет взять deposit token только на время транзакции. Morpho Blue
реализует fee-free flash loan: контракт переводит запрошенный token, вызывает
callback и забирает обратно ровно `assets`, без premium.^11 У него нет закрытого
списка flash-loan reserves: доступен фактический ERC-20 balance singleton.
Поэтому market descriptor фиксирует разрешённый token. Canonical shadow
ограничивает размер последним `balanceOf(Morpho)`: один Multicall3 читает все
уникальные deposit tokens при bootstrap и раз в 60 блоков. Production всё равно
обязан повторить balance и полный возврат principal в exact simulation.

Срез Base `51 337 835–51 338 143` подтвердил глубокие balances USDC, WETH,
cbBTC, cbETH, cbXRP, EURC, wstETH и weETH. Он также нашёл достаточные для
отдельных небольших Vault balances VVV, VIRTUAL, WMTX, KTA, cbDOGE и cbLTC.
Последняя группа считается opportunistic: эти токены могут исчезнуть из Morpho
без изменения самого протокола. Точные balances, альтернативные lenders,
direct Vault batch и funding через предварительный swap находятся в
[`base-market-funding.md`](base-market-funding.md).

При Morpho funding формула PnL не меняется: `D` должен быть возвращён внутри той
же транзакции, прибыль остаётся после возврата. Добавляются callback gas и
контрактный риск. Практический рабочий капитал уменьшается до ETH для gas и
небольшого операционного резерва.

E2b реализовал отдельный Morpho executor поверх той же route-логики, что и
owned-capital контроль. На max и p99 fork-состояниях pre-gas surplus совпал
побитно, а успешная $5k транзакция добавила около 73 тыс. receipt gas без
premium. Поэтому Morpho принят как предпочтительный Base funding candidate.
Точный результат и ограничения находятся в
[`e2b-morpho-fork-results.md`](e2b-morpho-fork-results.md).

Funding не выбирается произвольным параметром транзакции. Morpho и owned capital
имеют отдельные entry contracts с общей внутренней route-логикой. Для другой сети
или lender появляется отдельный проверенный funding executor только после
конкретного экономического доказательства.

Pool-based flash lender обязан быть отделён и от source pool, и от всех pool в
exit route. Во время flash callback lender держит reentrancy lock: ICHI withdraw
может burn/collect позиции source pool, а закрывающий swap обращается к exit pool.
Совпадение любой из этих ролей поэтому считается несовместимым ещё при сборке
market descriptor. Ослабить это правило можно только после отдельного fork-proof
для конкретной реализации pool.

На Flare отдельные SparkDEX V3 pools дают стандартный
`uniswapV3FlashCallback`. Lender identity проверяется по token pair, fee и
runtime code hash, а live capacity равна ERC-20 `balanceOf(pool)`. Для первого
batch fee составляет 5 bps для stXRP, FXRP и WFLR и 1 bp для USD₮0. Source
SparkDEX V4 pool не используется как lender из-за его lock. Enosys pool не
поддерживает `flash()` и используется только через фиксированный standard-V3
router.

На Base Aave V3, Balancer V2/V3 и Euler EVK дают дополнительные источники.
Aave на текущем состоянии берёт 5 bps; Balancer и unhooked Euler могут не брать
отдельный premium, но их полезные balances обычно существенно меньше Morpho.
Owned capital остаётся необязательным stable/bluechip fallback: при наличии
fee-free Morpho он экономит только callback gas и не оправдывает отдельную
капитальную аллокацию сам по себе.

На BSC таким кандидатом является Aave V3. Проверенный Pool сообщил premium
`5 bps`; exact fixed-fork cycle вернул principal плюс этот premium. Поэтому BSC
planner вычитает округлённый вверх proportional funding cost для каждого
размера и отдельный консервативный gas cost. Изменение on-chain premium против
market descriptor останавливает shadow вместо молчаливого изменения экономики.

На Sonic funding выбирается чистой exact-amount функцией из allowlist конкретного
asset: Silo с нулевым premium, затем Balancer с `3 bps`, затем Aave с `5 bps`.
Выбор учитывает фактическую capacity и округляет fee вверх; descriptor не может
подменить deposit asset другим токеном. Первый review batch содержит `24`
направления примерно на `$187.68k` структурного TVL. Они входят в отдельный
chain-level canonical shadow: один `SONIC_CHAINSTACK_WSS` поток доставляет heads
и отфильтрованные logs, а общий HTTP bootstrap и редкие capacity/rate refresh
идут через `SONIC_CHAINSTACK_RPC`. Все рынки одной сети обязаны оставаться в
одном процессе, чтобы не оплачивать одинаковые heads, pool events и bootstrap
для каждого Vault отдельно.

DEX family является частью типа exit, а не названием интерфейса Vault. На Sonic
один Beets pool USDC/stS действительно использует Balancer V2 weighted math и
локально совпадает с `queryBatchSwap` с контрактными округлениями. Beets
WBTC/WETH и wS/stS являются Gyro ECLP. Они котируются отдельной BigInt-моделью
из `@balancer-labs/balancer-maths` с live token rates и проверенными rate-provider
identities. Weighted-формула для них запрещена; точная ECLP-модель совпала с
Balancer V2 `queryBatchSwap` для обоих направлений каждого pool.

Balancer V2 replica обновляет cash/managed balances по `Swap`,
`PoolBalanceChanged` и `PoolBalanceManaged`, а fee — по событию конкретного
pool. Gyro token rates перечитываются одним batch не чаще раза в 60 блоков либо
после события pool. Локальный optimizer сначала ограничен live Vault limit и
live flash capacity, затем двоичным поиском уменьшает размер при 30% Balancer,
Gyro asset-bound или границе загруженного CL bitmap. Эти поиски используют
только локальные модели и не добавляют RPC в block hot path.

Нулевой или слишком малый `deposit0Max/deposit1Max` не является повреждением
реплики: Vault может штатно запретить новые deposits. Такой рынок получает
`vault-deposit-limit-below-minimum`, пока остальные рынки продолжают тот же
block. Отрицательный/нецелый limit и любой нераспознанный сбой quote остаются
fatal, чтобы wiring failure не маскировался под отсутствие возможности.

Discovered Vault с нулевым limit не получает полноценные source/exit replicas.
Отдельная one-shot проверка раз в сутки читает `allowToken0/1` и оба limits всех
кандидатов одним Multicall3. Переход в `open-review-required` только создаёт
операторский сигнал; автоматическая активация запрещена, пока descriptor, route,
funding и fixed-fork цикл не проверены. Уже проверенный active market при
временном закрытии остаётся настроенным и возвращает дешёвый skip, поэтому его
можно безопасно возобновить без новой ветки runtime.

Новая сеть не получает постоянный head/log stream, пока суммарный открытый TVL
рассматриваемых Vault меньше `$20k`. Это network-level экономическая граница:
она не отбрасывает отдельный малый Vault внутри уже работающей сети. Закрытые
Vault такой сети остаются в суточном Multicall-наблюдении, которое не создаёт
WSS, pool replicas или block hot path. Для Ethereum первичный research floor
равен `$50k` на Vault из-за mainnet gas; это приоритет исследования, а не
доказательство неприбыльности. Более мелкий Vault возвращается в очередь, если
точная gas-inclusive экономика показывает полезную сделку.

Cold registry хранит только закрытые Vault с последним известным TVL от `$1k`.
На снимке 16.09.2026 в него входят Hedera, Celo, Polygon, Linea, Nibiru,
Ethereum и Flare в дополнение к Base/BSC. Наличие profile в коде не включает
сетевой процесс: новый timer разрешён только после live-проверки адресов через
явно настроенный RPC этой сети. Один timer выполняет один block read и один
Multicall на весь registry сети.

Каждый Vault с TVL от `$1k` обязан иметь один явный lifecycle status: active,
ready, closed-limit watch, route-dependency watch, route/funding research,
unsupported или excluded с конкретной причиной. Текущий PnL, deposit ratio и
paired inventory не являются структурной причиной исключения. Новые markets
одной сети добавляются batch-ами и проходят один общий fixed-state suite и один
общий smoke; отдельные per-market deployments запрещены без диагностической
необходимости.

Flash loan не создаёт конкурентного преимущества: тот же бесплатный капитал
доступен другим searchers. Напротив, он снижает барьер копирования стратегии.
Операционным преимуществом остаются наблюдение pending-state, скорость,
безошибочное sizing и private submission.

## Архитектура

```mermaid
flowchart LR
    F[Preconfirmation or canonical state source] --> W[State watcher]
    W --> Q[Vault and DEX quote service]
    Q --> P[Pure opportunity planner]
    P --> S[Full transaction simulation]
    S -->|profitable| G[Durable action guard]
    G --> B[Signer and private submitter]
    B --> E[Restricted executor]
    E --> M[Morpho or owned funding]
    E --> V[ICHI Vault]
    E --> D[Pancake / allowed DEX]
    B --> R[Receipt reconciler]
    R --> O[Journal and metrics]
    S --> O
```

### State watcher

Watcher получает Flashblocks/pending headers от WSS-провайдера и отслеживает
изменения Hydrex, ICHI valuation inputs, Vault totals, Pancake и разрешённых
альтернатив. Публичные Base endpoints сейчас доступны только по HTTP, поэтому
polling используется для функционального smoke, а не считается production hot
path. Base объявил будущую замену Flashblocks каноническими 200-ms блоками в
Denim; источник сигналов поэтому является сменным и не меняет planner.^6

Production-shaped shadow не принимает глобальные `newFlashblocks` и
`newFlashblockTransactions` по умолчанию. Signal WSS держит три `pendingLogs`
фильтра: все события Vault/Hydrex/plugin и текущего исполнимого Pancake route,
а также только WETH/USDC `Transfer`, где Vault является отправителем или
получателем. Aerodrome state остаётся частью E3 routing-модели, но его поток не
будит single-Pancake E4 planner. Socket callback лишь ставит marker в очередь и
никогда не ждёт RPC. Canonical `newHeads` может идти через отдельный WSS.

Первый marker транзакции запускает параллельно два чтения через независимые
pending RPC-роли:
полный `eth_getTransactionReceipt(txHash)` и
`eth_getBlockByNumber("pending", false)`. Receipt даёт настоящую атомарную
границу всех событий транзакции, а block подтверждает её индекс и canonical
parent. Локальная модель применяет только релевантные receipt logs, но одним
пакетом. Повторные logs той же транзакции дедуплицируются. Смена transaction
prefix, gap или reconnect инвалидирует pending view; после подключения остаток
уже начатого блока намеренно пропускается. Если параллельный block-read отстал от
receipt, повторяется только он; уже перешедший вперёд block означает stale signal.

Последовательный `newHeads` commit'ит canonical block в replica локально и
сбрасывает завершённый pending view. Узкие canonical logs читаются при старте,
после stale/gap и периодически; полный reload нужен только при разрыве цепочки или
невозможности применить block. Поэтому обычный двухсекундный блок не перечитывает
Vault и DEX storage. Local planner выполняется на каждом новом market revision.
Exact simulation выполняется для каждого положительного кандидата и, для
контроля false negatives, не чаще одного раза за настроенный интервал.

Transport wrapper после разрыва публикует один gap, повторяет подписки с
ограниченным exponential backoff и назначает новому соединению следующий epoch.
Ошибка consumer callback или исчерпание восьми повторов останавливает run.
Pending replica после gap не используется до восстановления canonical parent.

Диагностическая точная pending-проекция заменяет фильтрованные receipts на
`newFlashblocks` и `newFlashblockTransactions(true)`. Она доказывает каждый
transaction index и остаётся эталоном для периодического сравнения. Режим
включается только через `SHADOW_FULL_TRANSACTIONS=1`: измеренный глобальный поток
слишком дорог по трафику и provider CU для постоянной работы одного Vault.

Шесть URL являются конфигурационными ролями, а не именами провайдеров:
`BASE_SIGNAL_WSS_URL`, `BASE_CANONICAL_WSS_URL`,
`BASE_PENDING_RECEIPT_RPC_URL`, `BASE_PENDING_BLOCK_RPC_URL`,
`BASE_SIMULATION_RPC_URL` и `BASE_CANONICAL_RPC_URL`. Общий
`BASE_PENDING_RPC_URL` остаётся fallback для двух pending HTTP-ролей. Так RUVDS
может принимать маленький фильтрованный WSS, разнести receipt и большой pending
block по доступным quota, а exact simulation отправлять узлу с
`eth_simulateV1`. Межпровайдерный контекст проходит transaction/log/prefix/parent
checks. Ошибка любой роли отбрасывает текущую возможность; автоматический
failover потребует нового целого attempt с повторной проверкой state identity.

Сравнение реальных endpoint'ов и рекомендуемые назначения записываются в
[`rpc-provider-evidence.md`](rpc-provider-evidence.md); имена провайдеров не
попадают в domain или planner.

Wire format не считается частью domain-контракта. Base raw stream содержит
`payload_id/index/base/diff`, а текущий provider возвращает накопленный block
object. Adapter нормализует оба варианта, проверяет последовательный raw index
или transaction prefix и передаёт явный gap в recovery. Нестабильный
`metadata` не используется.

Base планирует заменить Flashblocks каноническими блоками по 200 ms в Denim;
срок mainnet activation пока не определён. После перехода source использует
`newHeads/logs`, market replicas и planner остаются теми же, а pending overlay
и pending simulation заменяются проверкой последнего canonical state.

### Quote service

Quote service принадлежит chain adapter. Он собирает один согласованный snapshot
и предоставляет:

- локальный integer `deposit → withdraw` result для candidate `D` из Vault
  supply/totals/free balances, двух LP positions, spot и обоих TWAP;
- exact-input output curves разрешённых pools;
- gas estimate полного route;
- block/flashblock identity и observation time.

Для V3-совместимых exit pools adapter хранит `slot0`, active liquidity, fee,
bitmap и liquidity net по тикам. Общая domain-математика не знает адресов или
RPC. Pancake/Aerodrome adapters отвечают за ABI и fee semantics. Добавление
нового DEX требует доказать совпадение его swap math и сравнить локальный output
с реальным Quoter/router; похожий интерфейс сам по себе недостаточен.

Начальный ICHI snapshot загружается серией Multicall на фиксированном block:
основной вызов читает Vault descriptor/totals/free balances/positions, source
pool state/plugin, оба TWAP и проверяемую identity plugin; один или несколько
пакетов добавляют raw oracle history до максимального TWAP period. Loader
проверяет block hash до и после чтения, точное воспроизведение TWAP и totals и
отклоняет изменение ожидаемых адресов, orientation, decimals, периодов,
beacon implementation либо direct runtime code hash, а также fee policy. Десять
Base live-загрузок полной history дали p50
`713.157 ms`, p95/max `1361.442 ms`, поэтому это путь запуска и recovery.

Canonical replica применяет упорядоченные логи только следующего block. Первый
Hydrex swap в новом timestamp записывает cumulative tick с pre-swap spot;
следующие swap того же timestamp меняют только конечный spot. Token transfers,
внешний односторонний deposit разрешённого token0 либо token1 и соответствующий
`DepositMax` обновляются локально. `Withdraw`,
`Rebalance`, fee-bearing изменения позиции, смена plugin/community fee/beacon,
неизвестный event, gap или reorg требуют полной перезагрузки. Один immutable
read view не меняется, пока новая версия ещё собирается.

На сетях без preconfirmation feed канонический transport сначала подписывается
на `newHeads` и узкие `logs`, а затем загружает anchor snapshot. Критические
Vault/source/plugin адреса остаются широкими для fail-closed обработки
неизвестных событий; exit-only pools получают topic-фильтр всех вариантов
`Swap/Mint/Burn`, поддерживаемых replica. События,
пришедшие во время bootstrap, буферизуются. Блок применяется только после head
его ребёнка. Если stream пропустил до 16 последовательных heads, assembler
сохраняет anchor и уже полученный будущий head, а HTTP adapter дочитывает каждый
пропущенный header и все узкие log-фильтры. Вся восстановленная цепочка должна
совпасть по `number/hash/parentHash`, а последний hash — с parent будущего head.
Только после этой проверки блоки попадают в replicas. Блоки читаются
последовательно, а фильтры одного блока — параллельно, чтобы не создавать RPC
burst. Ошибка backfill, больший разрыв, reconnect, поздний/removed log или
parent mismatch по-прежнему вызывают полную reload. Поэтому обычный блок не
делает HTTP RPC, а редкая потеря WSS-события не требует дорогого snapshot всех
Vault и pool replicas.

Canonical HTTP и WSS имеют независимые упорядоченные списки endpoint'ов. Один
retryable transport/rate-limit сбой повторяет primary, затем включает холодные
fallback по одному и в конце снова primary. Детерминированный `eth_call` revert
не повторяется на другом провайдере. HTTP failover остаётся внутри чтения
фиксированного block number, а loaders проверяют block hash до и после составного
snapshot. Любой WSS reconnect или 15-секундное отсутствие heads создаёт gap и
новую coherent generation до возобновления оценок. Поэтому fallback не смешивает
непроверенные состояния и не создаёт трафик в здоровом режиме.

Результат с разными block identities недействителен. Ошибка pool/quoter не
становится частичным успехом: planner может оценить subset без этого venue только
если такой subset явно разрешён и полностью котирован.

Локальный Vault result не является safety proof. ICHI синхронизирует position
fees через `burn(0)` перед mint shares, а configuration и oracle plugin могут
измениться. Поэтому descriptor mismatch, неизвестный event, gap или reorg
инвалидируют replica, а полный executor simulation остаётся последней проверкой.

### Opportunity planner

Planner является чистой функцией. Он выбирает deposit, venue subset, split,
`minProfit`, gas cap и deadline. Целевая функция вычитает фиксированный gas cost
и округлённый вверх proportional funding cost, поэтому flash-loan premium влияет
и на решение, и на оптимальный размер. Planner не выполняет RPC, не подписывает
и не отправляет транзакции. Все суммы на границе хранятся в integer base units.

### Full-transaction simulator

После дешёвого фильтра full-transaction simulation исполняет тот же executor
calldata, который может быть отправлен. Это важнее отдельных `deposit`,
`withdraw` и quoter calls: симуляция видит minted shares, сожжённую Hydrex
liquidity, порядок нескольких swaps, allowance и финальный balance invariant в
одном состоянии.

До постоянного deploy E4 использует `eth_simulateV1`: первый call временно
создаёт неизменённый Morpho executor через state override, второй вызывает
`executeFlash`. После simulation код и все изменения исчезают. После реального
deploy тот же интерфейс переходит на обычный `eth_call` готового calldata.

Перед временным deploy тот же bundle читает 17 полей состояния Vault, обеих LP
позиций, Hydrex и Pancake. Эти поля сравниваются с локальным view. Возвращённые
`block.number/timestamp/basefee` записываются отдельно: Base предупреждает, что
Flashblocks RPC может отдавать актуальное preconfirmed state с кэшированными
метаданными контекста нескольких предыдущих блоков.

Два следующих read-only вызова bundle получают `getL1FeeUpperBound(256)` и
`getOperatorFee(2_000_000)`. После построения unsigned transaction evaluator
проверяет её реальный размер и фактически использованный gas против этих caps.
Несовпадение является ошибкой, поэтому ускорение не может тихо занизить fee.

Simulator возвращает итоговый USDC, WETH/shares dust, gas estimate и revert
reason. Возврат `executeFlash` обязан совпасть с `Executed` event. Изменение
calldata после успешной симуляции требует новой симуляции.

Экономическая оценка добавляет к execution gas transaction overhead, запас к
наблюдаемой цене газа, верхнюю границу L1 data fee и operator fee из системного
Base `GasPriceOracle`. Fee reads идут внутри exact bundle, а `eth_gasPrice`
стартует параллельно с ним. Эти расходы переводятся в USDC по среднему
исполнимому курсу того же swap. Возможность проходит дальше только по
положительному net.

### Restricted executor

E2/E2b используют общий `AtomicIchiPancakeRoute`: chain id, Vault, tokens,
Hydrex source pool, Pancake router и Pancake pool заданы в bytecode, а constructor
принимает только owner и operator. `AtomicIchiPancakeExecutor` получает principal
оператора; `AtomicIchiPancakeMorphoExecutor` получает тот же principal только из
фиксированного Base Morpho. Оба продают весь WETH через один Pancake route и
требуют точного восстановления исходных WETH/share balances. Split-параметры
появятся только после прохождения E3 и новой версии контракта.

Flare использует отдельный generic `AtomicIchiPoolFlashExecutor`. Его
constructor принимает typed configuration, но после deployment все Vault,
source, lender, token, exit pool и router адреса immutable. Constructor
проверяет chain id, single-sided orientation, lender protocol, code hash,
token/fee/plugin, exit token/fee, router code hash и несовпадение
lender/source/exits. Он поддерживает два явно перечисленных callback ABI:
Uniswap V3 и Algebra Integral с фиксированным flash fee `0,01%`; произвольный
lender ABI не принимается. `executeFlash` принимает
только principal, долю primary exit в millionths, строго положительный
`minimumProfit` и deadline. Callback проверяет caller, phase, context hash,
точный rounded-up pool fee и факт получения principal. После split executor
возвращает `principal+fee` lender, сохраняет начальные paired/share/deposit
balances, обнуляет allowances и переводит оператору только surplus.
Каждый reviewed market descriptor строит этот tuple одной общей функцией; fork
разворачивает и проверяет отдельный immutable executor для всех шести
направлений, включая обе стороны каждой пары.

### Base canonical exact gate

Base canonical shadow хранит более широкий набор exit routes, чем первый
restricted executor. Поэтому exact gate не использует глобального локального
победителя: для `base-usdc-weth` он отдельно находит Morpho/Pancake plan. Если
прибылен только Aerodrome, observation остаётся полезным для будущего executor,
но RPC exact audit не запускается и текущий контракт не считается исполнимым.

Для положительного Pancake plan официальный Base Flashblocks HTTP выполняет
transient `eth_simulateV1` на canonical block. Возвращённый simulated block
обязан непосредственно продолжать этот block, а Vault, source и Pancake
fingerprint обязан совпасть с локальной replica. Gas limit получает 20% reserve.
К execution gas добавляются верхние границы L1 data и operator fee из
`GasPriceOracle`. Общая стоимость ETH переводится в USDC по Pancake spot с 1%
ценовым reserve и округлением вверх. Вторая симуляция использует этот USDC cost
плюс один base unit как on-chain `minimumSurplusUSDC`.

Chainstack canonical stream и официальный Base simulation backend публикуют
один block не одновременно. Read-only auditor поэтому начинает pinned simulation
только после возраста block в 5 секунд. Если constructor всё ещё не видит
Morpho code, ровно один readiness retry разрешён через 1 секунду. Другие RPC
ошибки и contract reverts не повторяются. Это задержка сбора canonical evidence;
она не входит в будущий pending decision-to-submit path.

Canonical exact режим является выборочной проверкой модели. Он не подписывает и
не отправляет транзакции, а cache неизменившегося candidate fingerprint не
разрешён для будущего submit. Production path обязан повторить exact simulation
на свежем pending state, сохранить signed transaction identity durable guard и
только затем отправить те же calldata и gas bounds.

До публичного deployment Flare проверяет тот же immutable executor через Ankr
state override. Pinned-block constructor call получает config-specific runtime
code; transient state воспроизводит operator slot и исходное состояние
`ReentrancyGuard`. Подготовка проверяет, что synthetic address пуст, а getter
возвращает ожидаемого operator. Только локально положительный кандидат получает
`eth_estimateGas`. Затем gas limit округляется вверх с 20% reserve и переводится
в deposit token; полный exact `eth_call` выполняется только если локальный
surplus покрывает эту сумму. В exact calldata `minimumProfit` равен максимальной
стоимости gas плюс один base unit, поэтому успешный call обязан оставить
положительный net при заданных gas caps. Runtime hash и canonical block hash
фиксируются в результате. dRPC остаётся canonical/fallback transport и не
используется для override simulation.

WFLR-denominated gas не требует ценового RPC, когда deposit token — WFLR. Если
WFLR является paired token, его стоимость берётся из локальной исполнимой quote
того же reviewed exit; для split выбирается более высокая из двух оценок, чтобы
не занизить расход. stXRP/FXRP используют FLR/USD и XRP/USD из официального
FtsoV2, адрес которого разрешается через FlareContractRegistry на pinned block;
stXRP дополнительно проходит через локальную FXRP→stXRP quote. Feed timestamp
обязан быть не старше 120 секунд и не может находиться в будущем относительно
block. Shadow может переиспользовать неизменившийся exact result до 60 blocks,
но production submit обязан выполнить свежий audit и не использует этот cache.

Upgradeability Enosys учитывается до планирования: concentrated-liquidity
loader проверяет одновременно proxy code hash, EIP-1967 implementation address
и implementation code hash на том же block. Событие `Upgraded(address)`
немедленно инвалидирует локальную реплику; reload повторно доказывает новую
identity и fail-closed останавливает market при несовпадении. Full transaction simulation
остаётся финальной границей, поэтому upgrade или любое расхождение route state
может только отменить сделку, а не обойти balance invariant.

Концептуальный typed input:

```text
amountInUSDC
minimumProfitUSDC
deadline
route amounts for explicitly supported pools
```

Executor:

1. запоминает собственные исходные USDC, WETH и Vault-share balances;
2. получает ровно `amountInUSDC` от оператора или фиксированного Morpho;
3. проверяет строгую границу `amount < deposit1Max`, даёт Vault точный
   allowance и вызывает deposit;
4. withdraw всех minted shares на себя;
5. продаёт весь WETH по явному split через фиксированные routers/pools;
6. требует, чтобы WETH/share balances вернулись к исходным значениям в пределах
   явно разрешённого rounding dust;
7. требует `finalBalance ≥ startBalance + amountInUSDC + minimumProfitUSDC`;
8. для Morpho выдаёт allowance ровно на principal и ждёт его списания;
9. возвращает оператору principal+profit в owned-варианте либо только profit в
   flash-варианте, не трогая существовавший до вызова dust.

Gas оплачивается отдельно в ETH и не входит в USDC balance контракта. Поэтому
planner устанавливает on-chain surplus не ниже `minimumNetProfitUSDC +
conservativeGasBudgetUSDC` и одновременно ограничивает transaction `maxFee`.

Первая версия не принимает arbitrary calldata, token path, router, Vault,
recipient или callback target. Она не upgradeable и не использует `delegatecall`.
Allowances выдаются на точную сумму фиксированным контрактам; расширение venue
требует нового review. Emergency pause блокирует новые executions. Rescue не
может выполняться в середине незавершённой операции и должен быть прозрачно
ограничен владельцем.

### Submission и reconciliation

Успешный `eth_call` не гарантирует включение в то же состояние. Транзакция
отправляется сразу через проверенный private/preconfirmation путь. On-chain
`minimumProfitUSDC` защищает основной капитал от stale state; gas не защищён.

Перед отправкой durable guard сохраняет chain id, sender, nonce, calldata hash,
amount и expected block. Неизвестный receipt, replacement или restart блокируют
следующую capital action до reconciliation. Нельзя автоматически очищать guard
по timeout.

Эта граница теперь реализована отдельно от sender в `FileActionGuard`. Hash уже
подписанной окончательной транзакции является `operationId` и записывается через
`fsync + atomic rename` до первого сетевого эффекта. Один filesystem lease
исключает параллельных владельцев, corrupt state закрывает execution, а смена
identity при обновлении или очистке запрещена. Lease после crash не считается
stale по времени или PID. Реализация пока не содержит signer, raw transaction,
submit transport или ключ; она не меняет read-only статус runtime. Полный
контракт и ограничения закреплены в
[`0017-durable-transaction-boundary.md`](decisions/0017-durable-transaction-boundary.md).

## Отказы и границы атомарности

| Событие | Результат | Обязательная реакция |
|---|---|---|
| Vault deposit/withdraw revert | вся транзакция откатывается | записать reason, не повторять без нового state |
| DEX slippage или `minProfit` не выполнен | откат, расход gas | учесть в failed-gas budget и latency metrics |
| Router/pool вернул неожиданный token amount | откат final invariant | остановить route до review |
| Транзакция pending/receipt неизвестен | капитал может быть в полёте | guard блокирует новый execution |
| RPC расходится по block identity | quote недействителен | отбросить snapshot |
| Contract paused | новые сделки невозможны | только диагностика/reconciliation |
| Private endpoint недоступен | strategy leak/latency меняются | fail closed, если public fallback не разрешён явно |

Atomicity защищает от частичного on-chain результата, но не от contract bug,
ошибочного токена, злонамеренного router, потраченного gas, утечки private key или
неверного ownership. Fork и canary обязательны.

## Видимость и копирование стратегии

Private submission скрывает calldata от публичного mempool до включения и
снижает риск sandwich/copy в текущем состоянии. Alchemy документирует private
MEV-protected routing для Base.^7 Sequencer и RPC provider всё равно видят
запрос, а после включения calldata, адреса и transfers навсегда публичны.

Следствия:

- повтор той же транзакции после нашей обычно уже невыгоден: Vault inventory и
  DEX price изменены, а чужой `minProfit` должен вызвать revert;
- наблюдатель может понять стратегию и конкурировать за следующие состояния;
- неверифицированный bytecode, proxy или новый контракт на каждую сделку не дают
  устойчивой секретности и увеличивают риск;
- off-chain размер, фильтры и timing остаются приватным преимуществом, но их
  можно частично восстановить по серии сделок;
- shadow `eth_call` не оставляет on-chain следа, хотя виден RPC provider.

Поэтому prototype можно развивать без production deployment. Решение о запуске
должно учитывать ожидаемую прибыль после конкуренции, а не только техническую
атомарность. Для production предпочтительны собственный или доверенный private
RPC, минимальное время между simulation и submit и отсутствие публичных
предварительных транзакций approval/configuration непосредственно перед сделкой.

## Открытые решения

1. Подтверждает ли full-transaction fork реальный PnL исторической spot-модели?
2. Как часто exact $2k/$3k/$5k opportunities сохраняются хотя бы один следующий
   Flashblock?
3. Каков реальный failed-gas budget при конкуренции?
4. Улучшает ли Aerodrome или Hydrex результат хотя бы на route increment после
   gas? До положительного ответа executor остаётся single-Pancake.
5. Даёт ли Alchemy private submission требуемую скорость preconfirmation с
   production-хоста?
6. При каком объёме публичная история сделок привлекает конкурента и меняет
   capture rate?
7. Нужен ли общий Capital Manager или отдельный жёсткий wallet cap достаточно
   безопасен для canary?
8. Окупает ли fee-free Morpho flash loan дополнительный callback gas и риск после
   доказательства owned-capital executor?

Ответы получает последовательность экспериментов в
[`experiments.md`](experiments.md). Ни один открытый вопрос не разрешается
оптимистичным default для production.

## Sources

1. ICHI, [verified ICHIVault source on Base Blockscout](https://base.blockscout.com/address/0x0C9be6dF4e114D5Cb04Cbb934172Be1FcC5526c6?tab=contract); ICHI, [How ICHI Works](https://docs.ichi.org/home/how-ichi-works). Contract and mechanics accessed 11 September 2026.
2. Solidity, [Error handling: assert, require, revert and exceptions](https://docs.soliditylang.org/en/latest/control-structures.html#error-handling-assert-require-revert-and-exceptions). Accessed 11 September 2026.
3. Guillermo Angeris, Alex Evans, Tarun Chitra, [“Optimal Routing for Constant Function Market Makers”](https://arxiv.org/abs/2204.05238), 2022.
4. Hayden Adams et al., [“Uniswap v3 Core” whitepaper](https://app.uniswap.org/whitepaper-v3.pdf), 2021; Uniswap Labs, [Smart Order Router](https://github.com/Uniswap/smart-order-router).
5. Local reproducible evidence: `../research/docs/vaults/base-weth-usdc-exit-routes-20260911.md` and ignored artifact `../research/artifacts/weth_usdc_dex_exit_2026-09-10.json`, generated 11 September 2026.
6. Base, [Flashblocks overview](https://docs.base.org/base-chain/api-reference/flashblocks-api/flashblocks-api-overview) and [preconfirmation transaction submission](https://docs.base.org/base-chain/api-reference/ethereum-json-rpc-api/eth_sendRawTransaction). Accessed 11 September 2026.
7. Alchemy, [MEV Protection](https://www.alchemy.com/docs/reference/mev-protection) and [Base Flashblocks quickstart](https://www.alchemy.com/docs/reference/base-flashblocks-api-quickstart). Accessed 11 September 2026.
8. PancakeSwap, [PancakeSwap v3 addresses](https://developer.pancakeswap.finance/contracts/v3/addresses) and [Pancake v3 contracts](https://github.com/pancakeswap/pancake-v3-contracts). Accessed 11 September 2026.
9. Aerodrome Finance, [Slipstream concentrated-liquidity contracts](https://github.com/aerodrome-finance/slipstream). Accessed 11 September 2026.
10. GeckoTerminal, [Pancake WETH/USDC 0.01% pool](https://www.geckoterminal.com/base/pools/0x72ab388e2e2f6facef59e3c3fa2c4e29011c2d38) and [Aerodrome WETH/USDC 0.008% pool](https://www.geckoterminal.com/base/pools/0x4e392fbfe4d0557c82d2f97f02ec39daa31516dd). Mutable third-party liquidity and volume snapshots accessed 11 September 2026.
11. Morpho Association, [Morpho Blue core repository and fee-free flash-loan implementation](https://github.com/morpho-org/morpho-blue), and [official Base deployment records](https://github.com/morpho-org/morpho-blue-deployment/tree/main/broadcast/DeployMorpho.sol/8453). Source and live USDC balance accessed 11 September 2026.
