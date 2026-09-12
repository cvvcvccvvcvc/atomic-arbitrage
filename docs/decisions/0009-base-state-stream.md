# 0009: идентичность Base state stream и переход на Denim

Статус: принято для read-only shadow; pending submit не разрешён.

## Контекст

Base описывает `newFlashblocks` как поток `payload_id/index/base/diff`, но
настроенный провайдер фактически возвращает накопленный стандартный block object:
один `number`, меняющийся partial `hash` и растущий массив `transactions`.
Привязка runtime к одному из форматов делает пропуск update незаметным.

Дополнительно Base объявил будущий Denim: Flashblocks и `pending` state будут
заменены каноническими блоками по 200 ms. На 12 сентября 2026 года Denim ещё не
активирован в Base mainnet/Sepolia и дата активации не определена, но текущий
адаптер должен иметь сменную границу.

## Решение

`FlashblockSequenceTracker` нормализует два формата только по стабильным полям.
Для raw stream он требует `index = 0` в начале, неизменный `payload_id` и строго
последовательные indexes. Для накопленного block object он требует неизменные
base fields и сохранение полного transaction prefix. Новый block обязан быть
следующим по номеру. Для raw diff его `parentHash` обязан ссылаться на последний
увиденный partial hash. Accumulated provider не присылает финальный partial hash
перед новой высотой, поэтому такая граница помечается обязательной синхронизацией
canonical parent через RPC. `metadata` raw stream не используется, поскольку
Base явно считает его нестабильным.

Разрыв, смена формата, reorg или пропущенный raw index создают отдельный `gap`
event. Pending/canonical replica не имеет права применять дальнейший diff без
recovery. Полный накопленный payload можно принять как новую точку после gap,
но локальное состояние всё равно должно быть заново построено от его canonical
parent.

После Denim transport меняется на `newHeads` и `logs`, а planner и canonical
market generation сохраняются. Pending overlay и `eth_simulateV1("pending")`
исчезнут; exact проверка будет выполняться на последнем каноническом 200-ms
state. Переключение transport будет отдельным изменением после появления
mainnet activation parameters.

## Измерения и последствия

- live endpoint подтвердил accumulated-block shape и совпадение block hash у
  фильтрованного Pancake log с текущим partial block;
- полный `newFlashblockTransactions(true)` дал `58.2 tx/s` и `0.317 MB/s` за
  10 секунд, поэтому не выбран как постоянный источник всех receipt logs;
- четыре параллельных pending RPC для header и релевантных logs дали p50
  `153.624 ms`, p95/max `618.390 ms` на 12 samples: это recovery path, а не
  обычный hot path;
- source теперь сообщает provider shape и gap, а shadow tools считают их;
- повторный 8-секундный live smoke после нормализации увидел 44 updates на пяти
  высотах, accumulated-block shape и ноль gaps;
- bounded reconnect/resubscribe реализован отдельной оболочкой; атомарная сборка
  релевантных logs остаётся следующим gate перед локальной pending-проекцией.

## Источники

1. Base, [Flashblocks API overview](https://docs.base.org/base-chain/api-reference/flashblocks-api/flashblocks-api-overview).
2. Base, [`newFlashblocks`](https://docs.base.org/base-chain/api-reference/flashblocks-api/newFlashblocks).
3. Base, [Migrate From Flashblocks](https://docs.base.org/upgrades/denim/migrate-from-flashblocks).
