# Canadian Retirement Runway Simulator

An interactive two-mode retirement backtesting & simulation game powered by [`data/sp500.json`](data/sp500.json) (`^GSPC`, 1927–2026), [`data/xei.json`](data/xei.json) (`XEI.TO`, 2012–2026), and [`data/vcn.json`](data/vcn.json) (`VCN.TO`, 2013–2026), managed via `mise`.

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

1. **Historical Gauntlet**: Stress-tests your portfolio across all 59 complete 40-year historical start cohorts (`1928–1986`) plus post-1986 partial-horizon stress tests, with a clickable **Start-Year Heatmap**, **Strategy Face-Off Table**, and **Years 1–10 Drawdown Impact** scatter plot.
2. **Era Deep-Dive Replay**: Inspect synchronized portfolio sleeve balances, S&P 500 drawdowns, and annualized withdrawals for any crisis preset (`1929`, `1966`, `1973`, `2000`, `2007`, `2020`, `2022`) or custom start month.
3. **Blind Survival Game**: Drops you into a masked historical retirement era (`Year 1 → Year 40`), lets you make live downturn decisions (spend cash reserve vs. sell equities vs. tighten spending), and reveals the true era at the end to compare against autopilot strategies.
4. **Today's Dollars Default**: Charts default to inflation-adjusted (real) CAD with a one-click toggle to nominal CAD.
5. **^GSPC Dividend Caveat**: Because `data/sp500.json` is a price-only index, the simulator includes an explicit configurable **Dividend Yield Add-Back** slider (default `1.80%`) so total-return 40-year survival is modeled realistically.
6. **Externalized Baseline Config**: Initial simulation parameters are loaded from [`simulation.config.json`](simulation.config.json).
7. **Month-End Resampling & Entry Timing**: Daily `^GSPC` prices are resampled to month-end closes. Historical Gauntlet cohorts start at January month-end (`YYYY-01`, so Lump Sum + Buy & Hold buys at the end of January with the first return in February), while Era Replay starts at the selected month-end close.
