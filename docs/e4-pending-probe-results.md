# E4: временная pending simulation на Base

Дата проверки: 12 сентября 2026 года. Chain id: `8453`.

## Что проверено

Read-only probe выполнил полный Morpho-funded
`Vault deposit → withdraw → WETH/USDC swap → flash repayment` на живом
pre-confirmed `pending` state. Executor временно создавался внутри
`eth_simulateV1`; код, approvals и balances исчезали после simulation. Скрипт не
имеет пути отправки транзакции и не использует signer.

Для каждого запуска одновременно проверялись депозиты `$2,000`, `$3,000` и
`$5,000`. Результат принимался только при ожидаемой структуре ответа, совпадении
return value с `Executed` event и успешно декодированных market reads. Эти reads
выполнялись отдельным EOA: использование deployer для чтений увеличивало его
nonce, меняло адрес создаваемого executor и позволяло ошибочно вызвать пустой
адрес. Regression test фиксирует правильное разделение адресов.

## Экономическая оценка

Из contract surplus вычитаются:

- execution gas и `30,000` gas transaction overhead;
- множитель `1.25` к наблюдаемой цене execution gas;
- `getL1FeeUpperBound` для размера будущей unsigned EIP-1559 transaction;
- `getOperatorFee` системного Base `GasPriceOracle`.

При наблюдаемой цене газа `6,000,000 wei` execution cost составлял примерно
`$0.015–$0.017`. L1 upper bound был меньше `$0.000003`, operator fee — ноль.
Последние два расхода малы в этом режиме, но включены, чтобы расчёт не зависел от
их текущего нулевого или почти нулевого значения.

Во время разработки один изолированный state дал положительный расчёт после
execution gas примерно `$0.03/$0.05/$0.09` для трёх размеров. Этот снимок не
входит в агрегат ниже и подтверждает только работу положительной ветки, а не
частоту или достижимую прибыль.

## Короткий smoke

Сохранены 10 последовательных запусков, 30 exact simulations. Во всех десяти
запусках три candidate имели одинаковый Vault/Pancake fingerprint.

| Deposit | Executable | RPC p50 | RPC max |
|---:|---:|---:|---:|
| `$2,000` | `0/10` | `336.6 ms` | `748.7 ms` |
| `$3,000` | `0/10` | `340.0 ms` | `699.5 ms` |
| `$5,000` | `0/10` | `436.4 ms` | `899.6 ms` |

В каждом запуске public pending header менялся между чтениями до и после.
Simulation context совпал с наблюдаемым до запуска pending header только в
`2/10` случаев. Отдельная проверка настроенного `BASE_RPC_URL` поддержала тот же
метод: три simulations заняли `225–383 ms` и совпали с видимым pending context,
но один снимок не является latency distribution.

Generated evidence:
`../research/artifacts/experiments/base-weth-usdc-atomic/20260912Te4-pending-smoke/`.

## Вывод

Функциональная часть E4 подтверждена: до deploy можно безопасно получать exact
результат полного атомарного маршрута на live state и считать net с Base fees.
Короткая выборка не подтверждает частоту возможностей и не закрывает production
gate.

Публичный HTTP polling не подходит как окончательный hot path. Его сотни
миллисекунд уходят на один уже дорогой exact probe, state часто успевает
измениться, а возвращённый simulation context может отставать. Следующий этап —
подключить сменный low-latency WSS/canonical-header source, использовать локальную
V3-модель как дешёвый фильтр, запускать exact simulation только для кандидатов и
собрать минимум 72 часа opportunity lifetime/capture data. Deployment и submit
до этого не разрешаются.

## Проверка WSS source

Настроенный Alchemy Base endpoint поддерживает `newFlashblocks` и `pendingLogs`
с существующим API key. В воспроизводимом 45-секундном run получено 247
Flashblock updates на 23 канонических высотах. Медианный интервал составил
`179.5 ms`, p95 — `395.8 ms`, максимум — `516.6 ms`. Одна фильтрованная подписка
на Vault/Hydrex/Pancake/Aerodrome получила девять релевантных логов: семь от
Pancake и два от Aerodrome. Соединение не разрывалось. Отдельная короткая
проверка показала, что обычный `newHeads` по-прежнему приходит примерно раз в две
секунды, поэтому для hot path нужен именно `newFlashblocks`.

Generated evidence:
`../research/artifacts/experiments/base-weth-usdc-atomic/20260912Te4b-flashblocks-wss-smoke/`.

Это меняет следующий шаг: нет смысла polling-ом симулировать каждый 200-мс
state. `pendingLogs` является бесплатным по latency предварительным сигналом;
точный end-to-end probe нужен только после релевантного изменения и один раз при
переходе к новому canonical block для TWAP drift. Если simulation ещё идёт,
новые сигналы должны заменять ожидающий state, а не накапливать очередь старых.
Локальная V3 replica остаётся источником быстрого sizing/split, но не заменяет
последнюю полную simulation.

Источник реализован как узкий read-only adapter без signer и методов отправки.
Он отклоняет запуск, если не подтверждены обе подписки, не передаёт RPC URL в
события и требует, чтобы callback только ставил работу в очередь. Отдельная
оболочка уже выполняет bounded reconnect/resubscribe, отмечает каждый outage
одним gap и добавляет connection epoch. После восьми неудачных повторов run
останавливается; исключение callback не маскируется переподключением.

Повторная проверка 12 сентября обнаружила два поддерживаемых wire format.
Официальный Base stream использует `payload_id/index/base/diff`, а настроенный
provider отдаёт накопленный стандартный block object с растущим массивом
transactions. Новый sequence tracker проверяет raw indexes либо accumulated
transaction prefix и создаёт явный gap marker при пропуске, смене parent/hash
или wire format. При новой accumulated-высоте он требует canonical parent sync:
провайдер не присылает последний partial hash перед сменой блока. Shadow scripts
теперь считают provider shape и gaps.

Полный `newFlashblockTransactions(true)` даёт границу одной транзакции и все её
logs, но короткий live sample составил `58.2 tx/s` и `0.317 MB/s`; постоянно
парсить весь Base traffic ради нескольких адресов невыгодно. Поэтому он добавлен
как opt-in `SHADOW_FULL_TRANSACTIONS=1`: matcher пропускает целиком только
успешные транзакции с Vault/Hydrex/exit-pool событиями или Vault-related token
transfers. 15-секундный smoke получил 83 Flashblocks и девять релевантных
транзакций без gap/disconnect. Recovery-чтение
pending header и трёх фильтрованных log batches заняло p50 `153.624 ms`,
p95/max `618.390 ms` на 12 samples. Поэтому оно годится после gap, но возвращать
его в каждую возможность нельзя.

Base также документировал будущий Denim, где Flashblocks заменяются canonical
200-ms blocks. Mainnet activation пока не назначен. Transport поэтому остаётся
отделённым от market replicas: после Denim `newHeads/logs` заменят текущие
subscriptions, а локальная V3/ICHI математика сохранится.

## Event-driven end-to-end smoke

Минутный collector связал реальный WSS stream с тем же exact evaluator. Trigger
создавался для каждой уникальной транзакции с релевантным логом, при старте и раз
в десять новых block numbers. Медленная работа выполнялась последовательно; во
время неё сохранялся только самый свежий ожидающий state.

| Метрика | Результат |
|---|---:|
| Всего triggers / probes | `9 / 9` |
| Уникальные market transactions | `5` |
| Periodic / initial probes | `3 / 1` |
| Candidate observations | `27` |
| Executable / positive-net candidates | `0 / 0` |
| Candidate simulation p50 / p95 / max | `260.9 / 387.5 / 467.2 ms` |
| State-read p50 / max | `213.2 / 891.6 ms` |
| Signal-to-evaluation-start p50 / max | `0.063 / 795.7 ms` |
| Errors / disconnects | `0 / 0` |

Ожидание `795.7 ms` возникло, когда новый trigger пришёл во время уже идущей
evaluation. В более плотном потоке очередь заменит старый ожидающий marker новым,
а не увеличит отставание. В этом коротком run замена не понадобилась.

Внутренние market fingerprints трёх candidates совпали в `9/9` probes.
Block-context number simulation совпал с предварительно прочитанным pending
header только один раз; медианное числовое отставание составило три блока,
максимальное — четыре. Документация Base отдельно предупреждает, что
`block.number/timestamp/basefee` внутри pending call могут отражать закэшированный
исторический Flashblock. Поэтому это поле является диагностикой метаданных, а не
доказательством stale storage. Для сравнения candidates используется market
fingerprint внутри каждого bundle; связь результата с конкретным WSS trigger
ещё требует отдельной проверки.

Generated evidence:
`../research/artifacts/experiments/base-weth-usdc-atomic/20260912Te4c-event-driven-shadow-smoke/`.

При текущей частоте событий поддерживать отдельный pending tick overlay только
ради сокращения числа probes преждевременно: за минуту было пять релевантных
транзакций против сотен Flashblocks. Локальная V3-модель уже нужна для выбора
размера и split без десятков Quoter calls. Следующий latency-инкремент должен
выбрать один лучший размер локально и оставить одну обязательную full simulation
перед submit. Перед 72-часовым run также нужны reconnect/resubscribe и gap marker.
