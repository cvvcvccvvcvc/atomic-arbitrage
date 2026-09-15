# 0007: каноническая реплика ICHI Vault и Hydrex oracle

Статус: принято для fork и canonical shadow; pending submit не разрешён.

## Контекст

Локальный выбор deposit занимает единицы миллисекунд, но полный Vault snapshot
добавляет сотни миллисекунд. Для точной оценки нужны не только supply и balances,
но также текущий Hydrex spot, 1200-секундный TWAP, 60-секундный aux TWAP и
стоимость двух LP-позиций. Простое сохранение последнего RPC-ответа становится
ошибочным после swap, внешнего deposit, reorg или изменения plugin.

Hydrex использует Algebra Integral oracle plugin. Перед первым swap в новом
timestamp plugin записывает cumulative tick с предыдущим spot tick; следующие
swap в том же timestamp новую точку не создают. Интерполяция cumulative tick
делит до умножения, поэтому обычная дробная интерполяция может отличаться от
контракта на целое значение.

## Решение

Начальная загрузка фиксирует один block number/hash и получает descriptor,
totals, free balances, обе позиции, Hydrex state, oracle result, raw oracle
history и текущую реализацию plugin beacon. Из полных position amounts
выделяются principal и фиксированные `tokensOwed`. Raw history обязана точно
воспроизвести оба on-chain TWAP; totals обязаны равняться free balances плюс
обе позиции.

После загрузки реплика применяет только следующий полный canonical block.
Hydrex `Swap` добавляет не более одной pre-swap oracle-точки на timestamp,
обновляет spot и локально пересчитывает principal обеих позиций. ERC-20
`Transfer` в Vault или из Vault меняет free balance; внешний односторонний
`Deposit` разрешённого token0 либо token1 меняет total supply; `DepositMax`
меняет соответствующий строгий лимит.

`Withdraw`, `Rebalance`, fee collection, ненулевой Mint/Burn позиции Vault,
flash/excess fees, смена community fee, plugin/config/beacon implementation,
неизвестный event, gap, reorg или изменившийся block hash инвалидируют реплику.
Обычный `Fee(uint16)` исходного Hydrex pool можно игнорировать: swap fee не
входит в spot или oracle. Loader принимает либо `communityFee=1000`, либо явную
fee-accrual модель конкретного position manager. Без одного из этих двух
доказательств snapshot отклоняется.

Для Algebra Integral NFT-модели loader проверяет Vault factory, NFT manager,
position ids и ranges, вычисляет fee growth inside по pool total/outer growth и
применяет ICHI factory cuts. Каждый canonical source `Swap` помечает snapshot
грязным; до публикации следующей generation сервис перечитывает только pool
state, два total fee growth и уникальные boundary ticks одним Multicall3.
Deposit/withdraw/collect для такого Vault требуют полного reload, потому что
они сбрасывают NFT fee checkpoints. Factory fee event также инвалидирует
snapshot. Без завершённого refresh quote закрыт.
Управляющий сервис в таком случае перечитывает полный snapshot и публикует его
только после повторной проверки block hash. Во время обновления старый read view
остаётся неизменным.

Это решение относится только к подтверждённым блокам. Flashblock/pending слой
должен доказать тот же порядок событий и идентичность состояния отдельно.
Перед любой отправкой остаётся обязательной одна полная simulation точного
executor calldata и on-chain final-balance invariant.

## Последствия

- десятки candidate deposit рассчитываются без RPC после обновления реплики;
- Algebra TWAP повторяется с контрактным integer rounding;
- обычный внешний deposit не вынуждает полный reload для `communityFee=1000`;
- Vault с явной NFT fee-accrual моделью перезагружается после deposit/withdraw;
- собственный завершённый withdraw и редкие сложные события требуют reload;
- обновление beacon не может незаметно сохранить старые допущения модели;
- canonical parity сама по себе не открывает production gate.
