# 0005: временный executor внутри pending simulation

Статус: принято для read-only E4 shadow; не разрешает deploy или submit.

## Контекст

Для полного pending `eth_call` нужен уже развёрнутый executor, но публичный
deploy раскроет контракт до завершения shadow. Упрощённая последовательность
отдельных Vault/DEX вызовов не воспроизводит атомарное состояние и callback
Morpho. Base `eth_simulateV1` поддерживает последовательные calls и state
overrides на pre-confirmed `pending` state.

Публичные Base endpoints на дату решения работают только через HTTP; WSS требует
провайдера. Base также объявил будущий переход от Flashblocks к каноническим
200-мс блокам в Denim. Поэтому источник state signals не связывается с одним
типом подписки.

## Решение

Каждый exact probe использует временный EOA через state override. Первый call
создаёт неизменённый `AtomicIchiPancakeMorphoExecutor`, второй вызывает его
`executeFlash`. Оба call существуют только внутри simulation. Возврат функции и
`Executed` event обязаны совпасть; отдельно записываются execution gas, revert и
общая RPC latency. Несколько candidate deposits запускаются независимыми
запросами параллельно, чтобы каждый видел один исходный pending state.

Пять market reads выполняются с отдельного временного адреса. Они не расходуют
nonce deployer и дают каждому результату fingerprint Vault/Pancake state.
Иначе read calls перед deployment незаметно меняют адрес создаваемого контракта,
а вызов пустого ожидаемого адреса может выглядеть как успешный.

Net estimate включает execution gas, фиксированный transaction overhead,
настраиваемый gas multiplier, верхнюю границу L1 data fee и operator fee из
Base `GasPriceOracle`. Комиссии переводятся в USDC по исполнимому среднему курсу
того же WETH→USDC swap. Profit gate будущего submit обязан повторно проверять
net, а не только contract surplus.

Временный deployment gas не входит в экономику будущей сделки. Его RPC работа
входит в измеренную shadow latency и делает эту оценку консервативной. После
реального deploy exact simulation переключится на обычный вызов того же calldata.

## Последствия

- До deploy доступен полный Vault → Morpho callback → Pancake цикл на живом
  состоянии без подписи и движения капитала.
- У probe отсутствует `eth_sendRawTransaction` и приватный ключ.
- Разные параллельные запросы могут увидеть соседние Flashblocks. Fingerprint
  Vault/Pancake внутри каждого bundle определяет, сравнимы ли candidate sizes;
  pending headers до и после дополнительно отмечают движение внешнего state.
- Публичный endpoint подходит для функционального smoke, но его latency и rate
  limits не являются оценкой будущего провайдера.
- Fingerprint не является полным state root: он не доказывает равенство всех
  tick bitmap и storage slots, поэтому exact execution остаётся источником
  результата каждой отдельной candidate.

## Источники

1. Base, [`eth_simulateV1`](https://docs.base.org/base-chain/api-reference/flashblocks-api/eth_simulateV1).
2. Base, [RPC Overview](https://docs.base.org/base-chain/api-reference/rpc-overview).
3. Base, [Flashblocks overview](https://docs.base.org/base-chain/api-reference/flashblocks-api/flashblocks-api-overview).
4. Optimism, [`GasPriceOracle`](https://docs.optimism.io/stack/transactions/fees#estimating-the-l1-data-fee).
5. Alchemy, [Base Flashblocks API quickstart](https://www.alchemy.com/docs/reference/base-flashblocks-api-quickstart).
