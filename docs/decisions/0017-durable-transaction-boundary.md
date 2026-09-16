# 0017: durable transaction boundary before live submission

Статус: реализована автономная граница хранения; signer, submit и production
wiring не разрешены.

## Контекст

Атомарный executor защищает token balance внутри EVM, но не защищает runtime от
неизвестного результата отправки. Если RPC принял подписанную транзакцию и ответ
потерялся, повторная сделка может использовать тот же nonce, конкурировать с уже
принятой транзакцией или скрыть фактический расход gas. Timeout, restart и
отсутствующий receipt не доказывают, что транзакция не существует.

## Решение

`FileActionGuard` хранит одну unresolved EVM action на постоянном локальном
томе. До первого внешнего эффекта runtime обязан:

1. получить эксклюзивную filesystem lease и убедиться, что action state пуст;
2. внутри lease прочитать nonce, выполнить свежую exact simulation, собрать и
   подписать окончательную транзакцию;
3. сохранить её hash, chain/nonce/calldata identity и gas caps через temporary file,
   `fsync`, atomic rename и directory `fsync`;
4. только после успешной записи вызвать submission transport.

Потерянный ответ оставляет ту же identity в файле. Следующий процесс может
получить lease, но не может начать другую action, пока точный hash не найден в
receipt/status API и результат не сверен. Corrupt state также блокирует работу.
Identity нельзя заменить при обновлении статуса или очистке.

Lease directory не объявляется устаревшей по возрасту или PID: контейнерные PID
и сетевые задержки не являются доказательством отсутствия живого владельца.
После crash оператор сначала останавливает все runtime, сверяет durable state и
chain, затем отдельно удаляет оставшуюся lease. Автоматический timeout-clear
запрещён.

Guard не хранит private key или raw signed transaction. `details` принимает
только обычные JSON-значения; amount, nonce и fee выше безопасного диапазона JS
записываются decimal strings. Runtime state и lease не входят в Git.

## Последствия

- один и тот же guard подходит Base, Sonic, Flare и следующим EVM-сетям;
- неизвестная отправка или restart безопасно останавливают новые сделки;
- guard сам не подписывает, не отправляет и не интерпретирует receipt;
- до live canary ещё нужны signer boundary, typed submission result, fresh exact
  simulation, receipt/replacement reconciliation и операторская команда
  восстановления;
- включение sender или ключа требует отдельного production-решения и E5 review.
