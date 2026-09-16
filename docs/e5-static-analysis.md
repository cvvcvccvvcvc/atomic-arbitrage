# E5 static analysis

Дата проверки: 16 сентября 2026 года.

Команда:

```text
.venv/bin/slither . --filter-paths 'contracts/test|node_modules'
```

Первый полный запуск проанализировал 28 contracts через 102 detectors и выдал
14 результатов:

| Detector | Impact | Количество | Разбор |
|---|---:|---:|---|
| `reentrancy-balance` | High | 6 | Намеренные balance-delta проверки вокруг flash/Vault calls. Public entry имеет `nonReentrant`; callback привязан к immutable lender, фазе и request hash. |
| `reentrancy-no-eth` | Medium | 2 | Намеренный lender callback. До route calls фаза меняется на `Executing`, поэтому повторный callback не проходит. |
| `uninitialized-local` | Medium | 1 | Отсутствующий optional secondary binding имеет стандартное нулевое memory-значение; constructor отвергает частично заполненную конфигурацию. |
| `incorrect-equality` | Medium | 1 | `amount == 0` пропускает пустую сторону split и не участвует в authorization или оценке прибыли. |
| `reentrancy-benign` / `reentrancy-events` | Low | 2 | Очистка callback context и событие происходят после проверенного callback/route; событие не является источником состояния. |
| `timestamp` | Low | 1 | Timestamp используется только как верхняя граница срока действия. Манипуляция не может ослабить final-balance invariant. |
| `cyclomatic-complexity` | Informational | 1 | Constructor последовательно проверяет immutable Vault, lender и два exit bindings. Разделение скрыло бы одну границу в нескольких helpers без уменьшения числа условий. |

Для каждого объяснённого места добавлена локальная Slither-аннотация. Глобальные
detectors не отключены, поэтому новая внешняя call site или новая balance check
снова появится в отчёте. Повторный запуск обязан завершаться с нулём результатов.

Это закрывает автоматическую triage, но не E5 целиком. До deployment остаются
независимый ручной review contract diff, fuzz границ, rehearsal ownership/pause
и отдельное production-решение.
