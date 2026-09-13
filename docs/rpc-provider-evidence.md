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
| Chainstack env endpoint | 0/6 | не оценивался | Настроенный endpoint относится к Sonic, поэтому это не Base comparison |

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

## Следующая проверка

Длительный RUVDS shadow должен отдельно сохранить event bytes по WSS-роли,
request count/failures по HTTP-роли, conditional retry, stale reasons и latency.
Через контрольные короткие окна его revisions нужно сравнить с полным
`newFlashblockTransactions(true)` потоком. Только это докажет, что экономия не
создала систематические false negatives.

72-часовой read-only run запущен 13.09.2026 в `12:09:49 UTC` из commit
`858730b`. Server run id:
`20260913T120949Z-lean-72h-858730b`, container:
`atomic-shadow-lean-72h-20260913T120949Z`, плановое окончание — 16.09.2026 в
`12:09:49 UTC`. Первый health check: container running, restart/OOM отсутствуют,
11 записей, `stderr=0`, recorded errors `0`. Runtime не содержит submit path и
не отправляет транзакции.
