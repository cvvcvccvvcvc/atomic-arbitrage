# 0014: атомарный filtered-receipt shadow

Статус: принято для read-only shadow; submit по этой модели не разрешён.

## Контекст

Полный `newFlashblocks` плюс `newFlashblockTransactions(true)` доказывает каждый
transaction index и дал удобный эталон pending state. Измеренный поток около
`0.317 MB/s` и provider billing за глобальные события делают его экономически
неприемлемым для постоянного наблюдения за одним Vault. На RUVDS тяжёлые Alchemy
WebSocket messages также почти полностью терялись, хотя маленький
фильтрованный поток и HTTP работали.

Обычный `pendingLogs` дешёвый, но присылает каждый log отдельно. Нельзя
публиковать Vault или DEX state после одного события многошаговой транзакции:
такого промежуточного состояния на EVM не существовало.

## Решение

1. Signal source подписывается на canonical `newHeads` и три `pendingLogs`
   фильтра. Текущий single-Pancake collector принимает Vault, Hydrex, plugin и
   Pancake целиком; массовые WETH/USDC события — только для `Transfer` из Vault
   или в Vault. Aerodrome не входит в hot path, пока planner и executor не умеют
   исполнить этот маршрут.
2. Первый log уникальной транзакции запускает параллельные
   `eth_getTransactionReceipt(txHash)` и
   `eth_getBlockByNumber("pending", false)`. Это независимые URL-роли и ответы
   могут прийти от разных провайдеров. Receipt обязан быть успешным, содержать
   исходный log и находиться по заявленному индексу в pending prefix. Если block
   ещё не дошёл до уже полученного receipt, повторяется только block-read.
   Перешедший вперёд block делает сигнал устаревшим и не повторяется.
3. Все релевантные logs receipt сортируются и применяются одной операцией.
   Повторные сигналы той же транзакции дедуплицируются. Уменьшившийся или
   изменившийся transaction prefix, block gap и смена connection epoch
   инвалидируют view.
4. При старте и reconnect остаток уже строящегося pending block пропускается.
   Каждый последовательный `newHeads` закрывает старый view и локально commit'ит
   следующий canonical block. Полная replica не перечитывается. Три узких
   canonical log-query выполняются при старте, после stale/gap и раз в 30 блоков
   по умолчанию. Несовпадающий parent и пропуск высоты переводят replica на
   `syncTo`. Нарушение инварианта во время pending projection или local planner
   инвалидирует накопленное состояние и требует полного `bootstrap` перед
   следующей оценкой. Штатный последовательный путь остаётся incremental;
   полные восстановления видны в `canonicalReloadCount`.
5. Local planner работает для каждого принятого market revision. Полный
   `eth_simulateV1` обязателен для положительного кандидата. Свежий отрицательный
   view проверяется не чаще одного раза в 300 секунд по умолчанию; `0` отключает
   audit.
6. Signal WSS, canonical-head WSS, receipt HTTP, pending-block HTTP, exact
   simulation и canonical reads являются отдельными URL-ролями. Provider не
   захардкожен. Межпровайдерный pending-контекст допустим только после описанных
   identity checks. Ошибка пропускает возможность; mid-attempt failover не
   выполняется.
7. Одновременно выполняются не более двух гидратаций. Ограниченное завершение
   отменяет активные HTTP-запросы и очередь, поэтому короткий run не продолжает
   расходовать quota после своего deadline.
8. Полный transaction stream остаётся opt-in контрольным режимом через
   `SHADOW_FULL_TRANSACTIONS=1`.

## Стоимость и границы

В steady state без релевантных logs нет HTTP polling и canonical reload. Одна
уникальная market transaction стоит два стандартных pending RPC request плюс
локальный расчёт; отстающий block добавляет один условный retry. По опубликованной
таблице Alchemy базовая гидратация стоит `20 + 20 = 40 CU`; exact
`eth_simulateV1` добавляет `40 CU` только для положительного кандидата или
редкого negative audit. Фактическая стоимость WebSocket events зависит от
провайдера и измеряется отдельно.

Локальный минутный read-only run 13.09.2026 с Ankr на обеих pending HTTP-ролях,
Infura `newHeads` и раздельными Alchemy signal/simulation/canonical endpoint'ами
получил 34 pending log, 32 receipt и 36 block reads. Четыре условных retry не
затронули обычный путь; RPC errors не было. У 32 завершённых контекстов hydration
p50 составил `262 ms`; три уже перешедших block были безопасно отброшены.
Подробная матрица находится в [`../rpc-provider-evidence.md`](../rpc-provider-evidence.md).

На RUVDS тот же профиль с dRPC `newHeads`, Ankr pending HTTP и проверенным
preconfirmation signal/simulation endpoint получил 30 heads и 11 market logs за
минуту без RPC errors или gaps. Hydration p50 составил `255 ms`, локальный
planner — `3.2 ms`; signal-to-evaluation p50 — `318 ms`. Старый run за 4 часа 36
минут принял `3.5 GB`, поэтому filtered-профиль принят для длительного shadow.

Первые 2 часа 39 минут filtered-run обнаружили семь повторных ошибок `active
liquidity became negative` и три сложных pending-перехода (`Burn`, отрицательный
`liquidityGross`, выход за загруженное tick window). Свежая replica на том же
каноническом блоке точно воспроизвела котировки, то есть декодирование текущего
блока корректно, а долгоживущая replica накопила расхождение раньше. После этой
ошибки incremental `syncTo` не является достаточным доказательством
восстановления. Поэтому нарушение инварианта теперь принудительно перечитывает
позиции и V3 ticks перед следующей оценкой; два unit-сценария фиксируют recovery
после ошибки projection и planner.

Filtered режим не доказывает получение каждой нерелевантной транзакции блока.
Ему это не требуется для локальной market-модели, но полнота набора адресов и
topics становится критическим контрактом. Поэтому длительный E4 обязан
сравнить его revisions и решения с короткими окнами полного контрольного режима.
До такого сравнения и отдельного E5 решения отправка транзакций запрещена.

Источники: [Base `pendingLogs`](https://docs.base.org/base-chain/api-reference/flashblocks-api/pendingLogs),
[Alchemy Base Flashblocks quickstart](https://www.alchemy.com/docs/reference/base-flashblocks-api-quickstart),
[Alchemy Compute Unit Costs](https://www.alchemy.com/docs/reference/compute-unit-costs).
