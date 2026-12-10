# Atomic Arbitrage

A bot that trades price differences between ICHI vaults and decentralized
exchanges. Each trade runs in a single transaction on an EVM chain.

## How it started

I found this niche while running my
[ICHI–Binance arbitrage bot](https://github.com/cvvcvccvvcvc/arbitrage-bot)
privately. After months of trading between ICHI and Binance, I built a version
that could settle entirely on-chain.

I started the project on September 11, 2026. The first profitable live trades
landed on Sonic on September 25.
[See the first trade on SonicScan.](https://sonicscan.org/tx/0x6b6f8c8a35561cd0a6ae42f1da7405c032129182e3cd284716cee6eb447128fa)

In the first three weeks, from September 25 through October 15, the bot
completed 7,736 trades and made about $1,185 after gas, including gas spent
on reverted trades and cancellations.

The route was visible on-chain. By mid-October, other searchers were
running the same cycle and winning nearly every trade I tracked in a
two-day sample on Base.

## How it works

The bot deposits one token into an ICHI vault, redeems the shares for both
tokens, and swaps the second token back into the first on a DEX. The JavaScript
planner sizes the trade and estimates profit after fees and gas. The Solidity
executor can use a flash loan and reverts if the trade earns less than the
required profit in the starting token.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm run test:planner
```

The planner tests run without a wallet or an RPC endpoint. Start with the
[project map](docs/project-map.md) to find the code and the relevant tests.
