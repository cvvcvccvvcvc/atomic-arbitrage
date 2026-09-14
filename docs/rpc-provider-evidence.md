# RPC provider evidence

Этот документ хранит воспроизводимые наблюдения для назначения RPC-ролей. Он не
задаёт провайдеров в коде: runtime получает URL через конфигурацию. Ключи, полные
URL, raw responses и временные artifacts в Git не сохраняются.

## Методика

Замеры 13.09.2026 выполнены с MacBook в России без VPN против Base mainnet.
Alchemy `pendingLogs` давал входной сигнал. Для одного и того же набора первых
уникальных market transaction параллельно вызывались
`eth_getTransactionReceipt(txHash)` и `eth_getBlockByNumber("pending", false)`.
`ok` означает, что receipt существовал либо pending block имел тот же номер, что
signal. `advanced` означает нормальную гонку: к моменту ответа provider уже
перешёл к следующему pending block. Короткая выборка сравнивает совместимость и
порядок latency, но не является SLA.

## Малые одинаковые окна

| Provider | Preconfirmed receipt | Pending block | Наблюдение |
|---|---:|---:|---|
| Alchemy secondary | 5/5, p50 407 ms | 4/5 same-height, p50 424 ms | Самый стабильный reference; расходует Alchemy CU |
| Ankr | 5/5, p50 695 ms | 5/5 same-height, p50 480 ms | Обе pending-роли поддержаны |
| dRPC | 5/5, p50 1080 ms | 3/5 same-height, p50 448 ms | Поддерживает preconfirmed HTTP; burst обоих методов упирался в `429` до сокращения signal set |
| Infura | 5/5, p50 1071 ms | 3/5 same-height, p50 1012 ms | Поддерживает preconfirmed HTTP, но совмещение pending и bootstrap/reconciliation вызвало throttling |
| Старый `CHAINSTACK_RPC` | 0/6 | не оценивался | Endpoint относился к Sonic и не являлся Base comparison |

В отдельном раннем окне Alchemy reference дал 6/6 полных контекстов с p50 около
125 ms, dRPC — 6/6 с p50 около 572 ms, Infura — 5/6 с p50 около 1115 ms. Разброс
между окнами велик, поэтому решение должно опираться на длительный shadow, а не
на одно значение p50.

## Полные минутные shadow-прогоны

| Pending HTTP profile | Relevant logs / receipts / block reads | Errors / stale | Hydration p50 | Signal-to-evaluation p50 |
|---|---:|---:|---:|---:|
| Infura receipt + dRPC block | 27 / 14 / 14 | 0 / 2 | 700 ms | 1160 ms |
| dRPC receipt + dRPC block | 10 / 10 / 10 | 0 / 1 | 688 ms | 782 ms |
| Ankr до conditional retry | 16 / 16 / 16 | 0 / 5 | 228 ms | 456 ms |
| Ankr после conditional retry | 34 / 32 / 36 | 0 / 3 | 262 ms | 709 ms |

Во всех строках canonical heads шли через Infura WSS, canonical bootstrap/audit
через отдельный Alchemy endpoint, а signal и `eth_simulateV1` через основной
Alchemy endpoint. Разная market activity не позволяет сравнивать абсолютное
число событий между строками. Последняя строка показывает назначение четырёх
дополнительных block reads: обычный путь остался параллельным, а отстающий ответ
получил второй шанс.

До удаления Aerodrome из single-Pancake E4 один 20-секундный адресный probe
получил 6 Aerodrome и 3 Pancake logs. Текущий executor не может использовать
Aerodrome, поэтому его сигналы исключены до появления multi-route planner и
executor.

## Текущий профиль для длительного shadow

- `BASE_SIGNAL_WSS_URL`: Alchemy с поддержкой Base `pendingLogs`.
- `BASE_CANONICAL_WSS_URL`: любой устойчивый стандартный `newHeads`; проверен
  dRPC на RUVDS. Infura работал локально, но на RUVDS передал только семь heads
  за минуту.
- `BASE_PENDING_RECEIPT_RPC_URL` и `BASE_PENDING_BLOCK_RPC_URL`: Ankr показал
  лучший короткий профиль; dRPC остаётся проверенной альтернативой. При росте
  числа активных pool роли можно разнести.
- `BASE_SIMULATION_RPC_URL`: endpoint с `eth_simulateV1`; проверен Alchemy.
- `BASE_CANONICAL_RPC_URL`: отдельная quota для bootstrap и редкого audit;
  проверен Alchemy.

Cold-start canonical bootstrap читает позиции и oracle history и поэтому имеет
отдельный `SHADOW_CANONICAL_RPC_TIMEOUT_MS`. Его увеличение не замедляет
opportunity path, который ограничен `SHADOW_RPC_TIMEOUT_MS`.

Провайдерная ошибка завершает текущую возможность. Автоматический переход на
fallback внутри уже собранного attempt запрещён: новый provider должен начать
новый attempt и заново пройти все identity checks.

## Chainstack Base 14.09.2026

Новый Base Global Node проверен против того же Alchemy endpoint без VPN. В
двенадцати параллельных HTTP-сериях оба провайдера ответили 12/12 раз. Для
Chainstack latency имела p50/p95/max `115/225/230 ms`, для Alchemy —
`108/208/226 ms`. Chainstack 12/12 раз возвращал формирующийся `pending` block
впереди `latest`; 11/12 последовательных pending-снимков менялись, число
транзакций составляло от 1 до 176. Простой `eth_simulateV1` занял `141 ms`
против `112 ms` у Alchemy.

Одновременный локальный WSS probe за 90 секунд получил у каждого провайдера 44
одинаковых `newHeads` и пять одинаковых `pendingLogs`; Chainstack доставлял эти
пять logs на 0–6 ms раньше, медиана преимущества составила 3 ms. На Selectel
более активное 180-секундное окно дало у обоих ровно 90 общих heads и 526
pending logs без close или error. Значит Base WSS Chainstack не воспроизводит
потерю потока, наблюдавшуюся на маршруте RUVDS → Alchemy.

Receipt проверялся в момент получения Chainstack `pendingLogs`. Локально оба
провайдера вернули 12/12 receipt с нулём расхождений в `blockNumber`,
`transactionIndex` и `status`; p50 Chainstack/Alchemy была `135/134 ms`, p95 —
`432/515 ms`. На Selectel результат составил 20/20 у обоих, ноль расхождений,
p50 `63/61 ms`, p95 `236/209 ms`. Ни один sample не потребовал повторного
чтения.

Полная read-only Morpho/ICHI simulation дала одинаковые pending context,
fingerprint, economics, gas и ожидаемый защитный revert у обоих провайдеров;
Chainstack занял `669 ms`, Alchemy `786 ms`. Отдельный запуск настоящего
`HttpJsonRpcClient` на Selectel также завершился с exit `0`, gas `874,211` и RPC
latency `252 ms`. Он не отправлял транзакцию.

Первый восьмирыночный canonical smoke через Chainstack обработал 154 блока за
пять минут: `0` gaps, `0` RPC failures, одно соединение, 197 HTTP requests и
пустой stderr. Единственный reload USDC→cbBTC в точности совпал по блоку и
причине с параллельным Alchemy-run и оказался слишком строгим локальным
условием bitmap recenter, то есть не ошибкой провайдера.

После исправления recenter и добавления прямых event counters второй smoke за
`309.8 s` обработал 153 блока: 154 head notifications, 924 log notifications и
177 HTTP calls, `0` reload/gaps/errors/stale work/RPC failures. Всего 1,255 RU
за окно проецируются в `~10.50m RU/month` для текущего восьмирыночного canonical
portfolio. Рынки должны оставаться в одном chain-level процессе: отдельный
process на Vault повторно оплатил бы head и пересекающиеся pool logs.

Полный пятиминутный compact pending shadow на Selectel получил 150 heads и 183
filtered pending logs, построил 169 local views и выполнил 40 полных
`eth_simulateV1`. Итог: `0` coordinator errors/gaps/reloads, один connection,
hydration p50/p95 `68/196 ms`, signal-to-evaluation-start p50/p95 `73/229 ms`,
simulation p50/p95 `133/234 ms`. Два единичных HTTP ответа завершились ошибкой
на старом клиенте, но conditional retry восстановил оба контекста. Всего было
333 WSS notifications и 492 HTTP calls; при неизменной активности это около
`7.13m RU/month` для одного compact pending процесса. Повтор с явным identity
encoding получил 150 heads, 143 pending logs и выполнил 60 simulations: все 448
HTTP calls успешны, coordinator сохранил `0` errors/gaps/reloads и отбросил один
нормально устаревший receipt. Второе окно проецируется в `6.40m RU/month`.
Рабочий диапазон этих двух пятиминутных samples — `6.4–7.1m RU/month`; реальный
месяц нужно считать по добавленным event counters, а не экстраполировать одно
активное окно.

Отдельный `newFlashblocks` probe на Selectel подтвердил поддержку тяжёлого
потока: 989 событий для 91 формирующегося блока за 180 секунд, `161.1 MB`,
максимум `861,791` bytes на событие, без close/error. Это диагностический и
comparison path, а не рекомендуемый постоянный signal. По
[правилам RU](https://docs.chainstack.com/docs/request-units) каждая WSS push
notification является отдельным request; наблюдавшаяся частота проецируется в
`~14.24m RU/month` ещё до canonical logs и HTTP. Compact
`newHeads + pendingLogs + receipt` сохраняет полный final simulation и поэтому
остаётся основным runtime-путём; full Flashblocks нужен для ограниченных parity
окон.

Тот же 180-секундный heavy probe выполнен непосредственно на RUVDS, где рвался
Alchemy: 979 событий для 90 блоков, `130.6 MB`, максимум `640,908` bytes,
подписка подтверждена и прожила всё окно без close/error. Соседний CEX–DEX bot
остался running с прежним restart count. Следовательно, оплаченный RUVDS можно
сохранить: прежнее ограничение относится к маршруту RUVDS → Alchemy, а не к
способности хоста принимать Flashblocks.

При локальном receipt probe Node 26 четыре из первых двенадцати HTTP-ответов
пришли как нераспакованный zstd body. Явный `Accept-Encoding: identity` дал
12/12, а затем 40/40 последовательных pending block reads с p50/p95
`114/243 ms`. `HttpJsonRpcClient` закрепляет этот header; это устраняет
зависимость от версии встроенного Fetch и не меняет JSON-RPC semantics.

Бесплатный Developer endpoint не обслужил historical-state `eth_call` старше
текущего окна и вернул требование archive upgrade. Для live path это не
ограничение: все его state reads относятся к текущему или формирующемуся блоку.
[Growth](https://chainstack.com/pricing/) стоит `$49/month`, включает `20m RU`,
`250 RPS`, десять nodes и archive data; перерасход стоит `$15` за `1m RU`.
Один план поэтому может дать отдельные Base и BSC endpoints, но BSC transport
нужно проверить после создания второго node.

Growth оплачен 14.09.2026. Chainstack назначается primary для Base signal,
canonical, pending receipt/block и simulation. Alchemy сохраняется как холодный
fallback и parity reference, но не используется до обновления исчерпанной
месячной квоты. URL назначаются по ролям через env; planner/coordinator не знает
имя провайдера.

Четырёхчасовой run на 7,152 блоках показал два безопасных источника экономии.
Aerodrome deep cbBTC и Uniswap WETH/USDC 30 bp создали соответственно 18,123 и
2,457 notifications, но ни разу не выиграли прибыльную котировку; они удалены из
hot descriptors. Из оставшихся exit-only событий 11,622 относились к `Collect`
и другим сообщениям, которые V3 replica не использует. Topic subscription теперь
оставляет все поддерживаемые `Swap/Mint/Burn`, а критические Vault/source/plugin
адреса остаются широкими. На отдельном 62-блочном окне новый фильтр сохранил 540
из 734 прежних релевантных delivery (`26.4%` экономии) без потери model event.

С учётом обоих изменений measured canonical projection снижается примерно с
`10.50m` до `6.1m RU/month`. Девятый cbXRP→WETH рынок переиспользует существующие
source/exit адреса и на историческом окне имел нулевую добавочную регулярную WSS
нагрузку. Вместе с compact pending `6.4–7.1m` текущая Base проекция составляет
`~12.5–13.2m RU/month`, оставляя `~6.8–7.5m` allowance. Это бюджет по коротким
окнам; решение о новых сетях принимается по недельным counters. BSC пока не
запускается.

Selectel release `76fadd8` прошёл 63-блочный девятирынковый smoke через
Chainstack primary с `104` HTTP requests, `0` failures/fallbacks, одним WSS
connection и `0` gaps/reloads/route errors. Текущий 72-часовой run
`20260914T172159Z-base9-chainstack-72h-76fadd8` на первом статусе обработал 33
блока, сделал 85 HTTP requests только через primary и не записал ни одной
ошибки. Эти counters являются начальной проверкой wiring; фактический месячный
RU rate следует пересчитать по завершённому длинному окну.

Primary retry и fallback не создают расхода в здоровом режиме. При retryable
transport/rate-limit ошибке primary пробуется дважды, затем каждый разрешённый
fallback один раз и в конце снова primary. Детерминированный contract revert не
повторяется. Каждый WSS reconnect и 15-секундный head silence создаёт gap и
полную coherent recovery; status содержит только endpoint index. Постоянный full
`newFlashblocks` не включается: compact path сохраняет обязательную полную
симуляцию перед будущим submit при меньшем RU.

## RUVDS smoke

Старый filtered run на commit `9e20734` был остановлен после 4 часов 36 минут.
Он принял `3.5 GB`, выполнил 7 608 полных оценок и записал `36 MB` JSONL. Его
trigger имел `localPlan=null`, поэтому продолжение давало дорогой baseline, но не
проверяло новый локальный gate. Artifact сохранён на сервере.

Финальный минутный run нового профиля использовал server-proven preconfirmation
endpoint для Pancake `pendingLogs` и exact simulation, dRPC только для
`newHeads`, Ankr для receipt/pending block и тот же server preconfirmation HTTP для
canonical bootstrap/audit. Результат:

| Метрика | Значение |
|---|---:|
| canonical heads | 30 |
| Pancake/Vault/Hydrex pending logs | 11 |
| pending signal bytes | 12 122 |
| receipt / block reads | 10 / 11 |
| RPC errors / stream gaps | 0 / 0 |
| hydration p50 | 255 ms |
| local planner p50 | 3.2 ms |
| signal → evaluation start p50 | 318 ms |
| one exact audit simulation | 756 ms |

Отдельный preconfirmation WSS того же провайдера отдавал на RUVDS только семь
последовательных `newHeads` за минуту, поэтому он оставлен только для custom
`pendingLogs`. Стандартный WSS из старого Base HTTP endpoint не установил
соединение. dRPC выдал ожидаемые 30 heads без HTTP-конкуренции. Secondary
Alchemy HTTP дважды не завершил Vault bootstrap за 10/30 секунд с RUVDS, хотя
работал локально; проверенный серверный preconfirmation HTTP загрузил replica за
5.2 секунды.

## Длительность WebSocket 13.09.2026

Каждый probe был ограничен 180 секундами. Один и тот же Alchemy endpoint и
одинаковые подписки разделяют влияние provider и сетевого пути.

| Хост / endpoint | `pendingLogs` | `newHeads` | Вывод |
|---|---:|---:|---|
| Mac без VPN / Alchemy | 180 s, 67 events, без close | 180 s, 89 events, без close | Локальный путь устойчив |
| RUVDS / Alchemy | close `1006` около 124 s | close `1006` около 98 s | Сбой пути RUVDS → Alchemy |
| RUVDS / dRPC | не проверялся | 180 s, 90 events | Подходит для canonical heads |
| RUVDS / Base preconf | не открылся | не проверялся | Не является fallback на этом хосте |
| Selectel / Alchemy | 180 s, 44 events, без close | 180 s, 90 events, без close | Подходит для длительного shadow |
| Selectel / Base preconf | не открылся, close `1006` | не проверялся | Не использовать как signal |

На RUVDS повторные Alchemy sockets жили около 86 и 197 секунд. Reconnect до ack
занимал около 664 ms, после чего следующая попытка не открылась в границах probe.
Это не общий запрет российского IP: Selectel с тем же географическим классом
стабилен. Наблюдение указывает на конкретный маршрут/egress RUVDS, а не на формат
сообщений или размер payload.

## BSC canonical transport 14.09.2026

Первый длительный BSC shadow использовал PublicNode для `newHeads/logs` и
публичный BlastAPI для HTTP. Последовательность наблюдений показала в основном
единичные пропуски head, а соединение закрывалось с code `1006` почти ровно раз
в 20 минут. Поэтому это свойство конкретного WSS, а не Aave/Vault/Pancake модели
и не общая проблема Selectel.

Минутная матрица с одинаковыми `newHeads` и узким Pancake log-фильтром на
Selectel дала:

| WSS | Heads | Gaps | Результат |
|---|---:|---:|---|
| Alchemy | 133 | 0 | Работает, но полный header stream тарифицируется по байтам |
| Infura | 132 | 0 | Работает |
| dRPC explicit WSS | 124 | 0 | close `1006` через `56.5 s` |
| Ankr-derived WSS | 0 | 0 | Соединение не открылось |
| PublicNode | 133 | 0 | Короткое окно чистое, длительный run нестабилен |

Alchemy передал около `0.32 MB/min`. При BSC block rate это проецируется примерно
в `0.46 GB/day`; официальные `0.04 CU/byte` дают около `18.3m CU/day`, поэтому
Alchemy `newHeads` не подходит как основной экономичный signal одного Vault.

Infura также не является бесплатной заменой для постоянного BSC stream. По её
[официальной таблице](https://docs.infura.io/get-started/pricing/credit-cost/)
`newHeads` стоит `50 credits` за блок, а каждая `logs`
подписка — `300 credits` за блок. Текущий BSC market использует один `newHeads`
и три узких `logs` filter. При наблюдавшихся `~7,977 blocks/hour` это даёт
проекцию около `182m credits/day`, тогда как free tier содержит `3m/day`.
Пятиминутный контрольный collector на Infura был чистым (`669` блоков, одна
connection, `0` gaps/errors), но остановлен, чтобы не расходовать quota.

Отдельный трёхминутный collector commit `db7160b` подтвердил, что explicit dRPC
WSS нестабилен и под реальной нагрузкой: `392` блока, `3` connections, `5` gaps,
два успешных backfill на суммарно `21` блок. Data-path остался корректным
(`0` backfill failures/errors/stale work, пустой stderr), однако такой WSS
подходит только как fallback.

Для редкого backfill одного блока двенадцать последовательных Selectel попыток
читали один header и три log-фильтра параллельно:

| HTTP | Success | p50 | p95/max | Вывод |
|---|---:|---:|---:|---|
| Alchemy | 12/12 | 62 ms | 199 ms | Быстро, но расходует платную quota |
| Ankr | 12/12 | 167 ms | 305 ms | Текущий экономичный backfill RPC |
| dRPC | 12/12 | 415 ms | 1973 ms | Медленный fallback |
| public BlastAPI | 0/12 | — | — | Rate-limit во время пробы |

Отдельный real-chain smoke через Ankr восстановил один искусственно пропущенный
head, проверил три фильтра и продолжил два sealed блока за `391 ms`. Backfill
остаётся provider-neutral: WSS и HTTP назначаются через descriptor environment,
а имена провайдеров не попадают в assembler или planner.

Экономичная текущая роль для длительного BSC shadow: PublicNode как бесплатный
WSS signal и Ankr как bootstrap/backfill HTTP. Числовые пропуски PublicNode
восстанавливаются bounded backfill; reconnect примерно раз в 20 минут пока
остаётся полной reload. Минутные snapshots предыдущего run приблизительно
классифицируют `221` gaps как `151` поздний log, `47` числовых head gaps, `23`
connection losses и один parent mismatch. Поэтому текущий patch убирает полную
reload только для head gaps и сокращает ожидаемый HTTP объём примерно на
`10–20%`, а не вдвое. Обычный блок по-прежнему не добавляет HTTP RPC. Поздние
PublicNode logs остаются отдельной transport-задачей; безопасный текущий ответ на
них — полная reload.

Три дополнительные keyless WSS были проверены настоящим collector profile:
BlockPI и Blast исчерпали восемь reconnect попыток с WebSocket error, OnFinality
ответил rate-limit с требованием API key, Nariox восемь раз не подтвердил
подписки за timeout. Они не являются рабочими бесплатными fallback в текущем
окружении Selectel.

72-часовой run `20260914T081504Z-bsc-backfill-72h-db7160b` запущен на Selectel с
PublicNode WSS и Ankr HTTP. За первые 22 минуты он обработал `2,797` блоков:
пять fail-closed reload и один успешный backfill одного пропущенного head
(`1 × eth_getBlockByNumber + 3 × eth_getLogs`), `0` backfill failures/errors/
stale work и пустой stderr. После этого предыдущий BSC run
`20260913T184541Z-bsc-pnl-72h-b4ec64a` остановлен; его dataset сохранён.

## Остановленный filtered-run

72-часовой read-only run из commit `858730b` был остановлен 13.09.2026 в
`14:53:48 UTC`, когда появились два блокирующих ограничения. За 2 часа 39 минут
он записал 451 строку: 440 local plans, 216 exact evaluations, 11 errors и 50
connection epochs. Container завершён штатным `SIGTERM`, OOM и restart не было;
artifact сохранён. Runtime не содержал submit path и не отправлял транзакции.

Серия из семи liquidity-invariant errors показала, что incremental sync не
восстанавливал ранее разошедшуюся replica. Coordinator теперь требует полный
canonical reload после projection/evaluation invariant. Второе ограничение —
верхняя граница `$5,000`, которую baseline выбирал в 1 805 из 1 980 положительных
строк. Она заменена фактическим строгим Vault deposit limit.

## Следующая проверка

Пятиминутный Selectel smoke commit `64b6f3d` завершился самостоятельно с exit
`0`: 151 canonical heads, 71 pending-log events, 54 local plans, пять exact
audits, `0` RPC errors, `0` gaps и один connection epoch. Planner
p50/p95/max — `4.177/5.955/19.129 ms`, hydration p50 — `161 ms`. На момент
проверки соседний `life-notes-app-1` оставался healthy.

72-часовой read-only run
`20260913T173129Z-shadow-72h-64b6f3d` запущен на Selectel 13.09.2026 в
`17:31:30 UTC`; плановое окончание — 16.09.2026 около `17:31 UTC`. Он должен
отдельно сохранить event bytes по WSS-роли, request count/failures по HTTP-роли,
conditional retry, stale reasons, replica reload и latency. Через контрольные
короткие окна его revisions нужно сравнить с полным
`newFlashblockTransactions(true)` потоком. Только это докажет, что экономия не
создала систематические false negatives. Runtime не содержит submit path и не
отправляет транзакции.
