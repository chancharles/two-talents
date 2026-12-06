# Two Talents - A Canadian Retirement Runway Simulator

An interactive retirement backtesting & simulation app powered by [`data/sp500.json`](data/sp500.json) (`^GSPC`, 1927–2026) and [`data/nasdaq.json`](data/nasdaq.json) (`^IXIC`, 1971–2026), managed via `mise`.

## Quick Start with `mise`

```bash
mise trust          # First time only
mise run install    # Installs npm dependencies
mise run dev        # Starts the local Vite server at http://localhost:5173
```

## Quality & Verification Commands

```bash
mise run typecheck  # Strict TypeScript check (tsc --noEmit)
mise run test       # Run simulation engine unit tests (Vitest)
mise run build      # Build production bundle into dist/
mise run check      # Runs typecheck + test + build
```

## Key Features

1. **Historical Gauntlet**: Stress-tests your portfolio across all 59 complete 40-year historical start cohorts (`1928–1986`) plus post-1986 partial-horizon stress tests (with corresponding NASDAQ `^IXIC` comparisons from 1972 onward), featuring a clickable **Start-Year Heatmap**, **Strategy Face-Off Table**, and **Years 1–10 Drawdown Impact** scatter plot.
2. **Era Deep-Dive Replay**: Inspect synchronized portfolio sleeve balances, S&P 500 & NASDAQ drawdowns, and annualized withdrawals for any crisis preset (`1929`, `1966`, `1973`, `2000`, `2007`, `2020`, `2022`) or custom start month.
3. **Account-Aware Tax & Withdrawal Order**: Drag-and-drop withdrawal ordering across Non-Registered (tax drag %), RRSP/RRIF (2× tax drag up to 45%), and TFSA (0% tax), with `localStorage` persistence for all parameters.
4. **Today's Dollars Default**: Charts default to inflation-adjusted (real) CAD with a one-click toggle to nominal CAD.
5. **^GSPC Dividend Caveat**: Because `data/sp500.json` is a price-only index, the simulator includes an explicit configurable **Dividend Yield Add-Back** slider (default `1.80%`) so total-return 40-year survival is modeled realistically.
6. **Externalized Baseline Config**: Initial simulation parameters are loaded from [`simulation.config.json`](simulation.config.json).
7. **Month-End Resampling & Entry Timing**: Daily `^GSPC` prices are resampled to month-end closes. Historical Gauntlet cohorts start at January month-end (`YYYY-01`, so Lump Sum + Buy & Hold buys at the end of January with the first return in February), while Era Replay starts at the selected month-end close.
