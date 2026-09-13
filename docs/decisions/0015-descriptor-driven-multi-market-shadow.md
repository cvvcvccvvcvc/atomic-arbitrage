# 0015: descriptor-driven multi-market shadow

Статус: принято для read-only shadow; не разрешает deployment или submit.

## Контекст

Одна и та же пара может иметь два ICHI Vault с противоположными разрешёнными
deposit tokens. Это разные источники прибыли, но их source и exit pools часто
совпадают. Отдельный collector на каждый Vault повторял бы WebSocket payload,
canonical heads, pool replicas и bootstrap RPC. Адресные ветки в collector также
затруднили бы перенос на новые сети.

## Решение

Сеть описывается набором неизменяемых market descriptor: Vault и его orientation,
source/plugin identity, exit pools, funding и границы sizing. Один collector
принимает список descriptor одной сети, подписывается на объединение необходимых
адресов и поддерживает отдельную Vault replica и статистику для каждого рынка.
Общие логи source/exit pool доставляются один раз и применяются ко всем нужным
репликам. Рынки разных сетей запускаются отдельными процессами.

Статические V3 fee остаются частью snapshot. Для pool с `feeMode = dynamic`
collector выполняет один Multicall для всех требующих обновления pools после их
событий с минимальным интервалом 15 блоков и контрольный раз в 60 блоков. Fee
передаётся в coherent commit того же block и сохраняется в observation. Ошибка
fee read закрывает block evaluation; stale fee не считается точной котировкой.

Локальный planner возвращает суммы в нейтральных `deposit token` и `paired token`
полях. Старый token1 API остаётся адаптером совместимости. Любой descriptor
mismatch, неизвестный event, gap или reorg закрывает соответствующую оценку и
вызывает coherent reload; он не превращается в прибыльный сигнал.

## Последствия

- противоположные Vault направления учитываются как отдельные opportunities;
- один descriptor может сравнивать несколько совместимых exit pools и выбирать
  лучший локальный net result без дополнительных RPC на hot path;
- добавление Vault не требует ветки в domain-модели или collector;
- общий поток снижает сетевой трафик и provider usage относительно отдельных
  процессов;
- оценка нескольких рынков добавляет только локальные миллисекунды после блока;
- dynamic fee требует ограниченного фонового RPC, но один batch обслуживает все
  такие pools процесса;
- каждый новый descriptor всё равно требует fork parity и server smoke;
- read-only multi-market shadow не расширяет production executor allowlist.
