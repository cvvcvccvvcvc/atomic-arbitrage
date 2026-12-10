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

The early edge lasted a few weeks. Once the trades were on-chain, other
searchers could see the route and run the same cycle. By mid-October, they
landed 133 of 134 successful vault arbitrages in a two-day sample I tracked
on Base.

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
