# 0011: атомарные события pending-транзакции

Статус: полный поток сохранён как диагностический read-only input; дефолтный
путь заменён ADR 0014. Submit не разрешён.

## Контекст

`pendingLogs` экономно фильтрует адреса, но каждый log приходит отдельным
сообщением. У сообщения нет признака «последний log транзакции». Vault deposit,
withdraw или rebalance может изменить balances, supply и positions несколькими
логами; публикация локальной модели между ними создала бы состояние, которого
никогда не существовало на EVM.

Base `newFlashblockTransactions(true)` возвращает одну preconfirmed транзакцию
вместе со всеми receipt logs. Это даёт естественную атомарную границу, но требует
принимать и разбирать весь поток транзакций Base.

## Решение

WebSocket adapter получил опциональный `includeFullTransactions`. В этом режиме
вторая подписка меняется с `pendingLogs` на
`newFlashblockTransactions(true)`. Failed transaction и транзакция без
релевантных событий отбрасываются внутри socket callback. Наружу выходит один
компактный `relevant-transaction` с transaction identity, общим partial block
hash и полным набором только нужных logs.

`createIchiMarketLogMatcher` принимает все события Vault, Hydrex source pool,
oracle plugin/beacon и разрешённых exit pools. Для WETH/USDC принимается только
`Transfer`, где Vault является `from` или `to`; остальные массовые token
transfers отбрасываются. Все релевантные logs одной транзакции обязаны иметь
один block hash.

Режим включается только через `SHADOW_FULL_TRANSACTIONS=1` в probe/collector.
По умолчанию сохраняется дешёвая фильтрованная `pendingLogs` подписка.

## Evidence и последствия

15-секундный live smoke получил 83 Flashblock updates, девять релевантных
транзакций и девять полных наборов logs без gap/disconnect. Отдельное измерение
всего full stream показало `58.2 tx/s` и `0.317 MB/s`; перед длительным run надо
проверить provider billing и доступную полосу сервера.

Этот слой решает transaction boundary, но ещё не публикует pending market view.
Следующий шаг — накапливать релевантные транзакции текущего partial block,
проецировать их от проверенного canonical parent и сравнивать локально выбранный
размер с одной полной simulation того же state.
