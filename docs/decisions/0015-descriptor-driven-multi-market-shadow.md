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

Vault, source pool, plugin и beacon остаются в широкой адресной подписке:
неизвестный event на них должен инвалидировать локальную модель. Exit-only V3
pools подписываются только на все поддерживаемые варианты `Swap`, `Mint` и
`Burn`. Остальные события exit pool не меняют используемые planner'ом spot,
active liquidity или tick liquidity; dynamic fee перечитывается после каждого
поддерживаемого pool event и контрольный раз в 60 блоков. Это удаляет `Collect`,
`Flash` и служебные события из оплачиваемого WSS-потока без изменения локальной
кривой обмена.

Статические V3 fee остаются частью snapshot. Для pool с `feeMode = dynamic`
collector выполняет один Multicall для всех затронутых pools после события и
контрольный раз в 60 блоков. Fee передаётся в coherent commit того же block и
сохраняется в observation. Ошибка fee read закрывает block evaluation; stale fee
не считается точной котировкой.

Идентичные snapshot loads нескольких рынков делят один Promise и ограничиваются
тремя параллельными уникальными pool loads. После ответа каждый replica хранит
своё дальнейшее immutable состояние. Failed load удаляется из cache и допускает
повторную попытку. Route quote failures изолируются, записываются и не блокируют
другой точный route того же рынка; отказ всех routes закрывает рынок.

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
- пересекающийся source или exit адрес не создаёт вторую WSS-доставку;
- оценка нескольких рынков добавляет только локальные миллисекунды после блока;
- dynamic fee требует ограниченного фонового RPC, но один batch обслуживает все
  затронутые pools процесса;
- каждый новый descriptor всё равно требует fork parity и server smoke;
- совместимые descriptor выпускаются пакетами: точный fork проверяется для
  каждого нового Vault, затем выполняются один полный suite и один portfolio
  smoke вместо повторного deployment после каждого рынка;
- запасной exit не включается только ради полноты: если он одновременно дороже,
  мельче и требует больше snapshot state, его отсутствие уменьшает provider
  usage без потери лучшей доступной котировки;
- read-only multi-market shadow не расширяет production executor allowlist.
