import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Eye,
  Gamepad2,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  StepForward,
  Trophy,
} from 'lucide-react';
import {
  initBlindGame,
  simulateCohort,
  stepBlindGameYear,
  STRATEGY_PRESETS,
} from '../engine/simulator';
import type {
  DailyPoint,
  GameDecision,
  GameState,
  MonthlyPoint,
  SimulationParams,
} from '../engine/types';
import { formatCad, formatPct } from '../utils/format';

interface BlindGameViewProps {
  series: MonthlyPoint[];
  dailySeries?: DailyPoint[];
  params: SimulationParams;
  realMode: boolean;
}

export function BlindGameView({
  series,
  dailySeries,
  params,
  realMode,
}: BlindGameViewProps) {
  const [difficulty, setDifficulty] = useState<'any' | 'crash_only'>('crash_only');
  const [game, setGame] = useState<GameState>(() =>
    initBlindGame(series, params, 'crash_only'),
  );
  const [decision, setDecision] = useState<GameDecision>({
    fundingSource: 'auto',
    spendingScale: 1.0,
    rebalance: true,
  });
  const [autoPlay, setAutoPlay] = useState(false);

  const startNewGame = (nextMode = difficulty) => {
    setAutoPlay(false);
    setGame(initBlindGame(series, params, nextMode));
  };

  useEffect(() => {
    if (!autoPlay || game.finished) {
      if (game.finished && autoPlay) {
        setAutoPlay(false);
      }
      return;
    }
    const timer = window.setInterval(() => {
      setGame((prev) => stepBlindGameYear(prev, series, decision));
    }, 350);
    return () => window.clearInterval(timer);
  }, [autoPlay, game.finished, series, decision]);

  const latest = game.snapshots[game.snapshots.length - 1];
  const currentTotal = realMode ? latest.totalReal : latest.totalNominal;
  const currentCash = realMode
    ? latest.cashReserveReal
    : latest.cashReserveNominal;
  const nextInflationFactor = Math.pow(
    1 + params.inflationRate,
    (game.currentYear + 1) / 1,
  );
  const nextYearExpense =
    (realMode ? params.annualSpendingCad : params.annualSpendingCad * nextInflationFactor) *
    decision.spendingScale;

  // Yearly chart points (masked as Year 0, Year 1, ... until game ends)
  const chartData = useMemo(() => {
    return game.snapshots
      .filter((s, idx) => idx === 0 || s.monthIndex % 12 === 0 || idx === game.snapshots.length - 1)
      .map((s) => ({
        yearLabel: game.finished ? `${s.ym}` : `Yr ${s.yearNumber}`,
        portfolio: Math.round(
          realMode
            ? s.equitiesReal + s.bondsReal + s.undeployedCashReal
            : s.equitiesNominal + s.bondsNominal + s.undeployedCashNominal,
        ),
        cashReserve: Math.round(realMode ? s.cashReserveReal : s.cashReserveNominal),
        drawdownPct: Number((s.sp500Drawdown * 100).toFixed(1)),
      }));
  }, [game.snapshots, game.finished, realMode]);

  // Benchmark autopilot strategies on the exact same hidden startIdx once finished
  const benchmarks = useMemo(() => {
    if (!game.finished) return [];
    return STRATEGY_PRESETS.map((preset) => {
      const result = simulateCohort(
        series,
        game.startIdx,
        {
          ...params,
          ...preset.patch,
        },
        dailySeries,
      );
      return {
        label: preset.label,
        survived: result.survived,
        depletionYear: result.depletionYear,
        endingWealth: realMode ? result.endingTotalReal : result.endingTotalNominal,
      };
    });
  }, [game.finished, game.startIdx, series, dailySeries, params, realMode]);

  const inBearMarket = latest.sp500Drawdown <= -0.15;

  return (
    <div className="space-y-6">
      {/* Header & Mode Selector */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
            <Gamepad2 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Blind Survival Mode — Live Crisis Simulator
            </h3>
            <p className="text-xs text-slate-400">
              Calendar dates are masked as <strong>Year 1 → Year {params.horizonYears}</strong>. Survive unknown historical crashes and compare against autopilot strategies when the era is revealed.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={difficulty}
            onChange={(e) => {
              const mode = e.target.value as 'any' | 'crash_only';
              setDifficulty(mode);
              startNewGame(mode);
            }}
            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="crash_only">Hard Mode: Historic Crash Starts</option>
            <option value="any">All Historical Eras (1928–1986)</option>
          </select>
          <button
            type="button"
            onClick={() => startNewGame()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New Mystery Era
          </button>
        </div>
      </section>

      {/* Live HUD */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <HudCard
          label="Timeline Progress"
          value={`Year ${game.currentYear} / ${params.horizonYears}`}
          subtext={game.finished ? `Revealed: ${game.startYm}` : 'Calendar Masked'}
          tone="sky"
        />
        <HudCard
          label={`Total Wealth (${realMode ? 'Real' : 'Nominal'})`}
          value={formatCad(currentTotal, true)}
          subtext={latest.totalReal <= 1 ? 'Depleted!' : `${formatPct(latest.portfolioRealDrawdown, 1)} from peak`}
          tone={currentTotal <= 1 ? 'rose' : 'emerald'}
        />
        <HudCard
          label="5-Yr Cash Reserve"
          value={formatCad(currentCash, true)}
          subtext={`${(latest.cashReserveReal / Math.max(1, params.annualSpendingCad)).toFixed(1)} yrs of real spending`}
          tone="sky"
        />
        <HudCard
          label="S&P 500 Drawdown"
          value={formatPct(latest.sp500Drawdown, 1)}
          subtext={inBearMarket ? 'Bear Market Alert!' : 'Normal range'}
          tone={inBearMarket ? 'rose' : 'emerald'}
        />
        <HudCard
          label="Next Yr Expense Bill"
          value={formatCad(nextYearExpense)}
          subtext={`Scale: ${Math.round(decision.spendingScale * 100)}%`}
          tone="amber"
        />
      </div>

      {/* Crisis Alert Banner */}
      {!game.finished && inBearMarket && (
        <div className="flex items-center gap-3 bg-rose-500/15 border border-rose-500/40 rounded-xl px-4 py-3 text-xs text-rose-200">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
          <div>
            <strong>Market Crisis in Year {game.currentYear}:</strong> Equities
            are down <strong>{formatPct(latest.sp500Drawdown, 1)}</strong> from
            their peak. Consider drawing from your 5-year cash reserve or
            trimming discretionary spending by 15% until markets recover.
          </div>
        </div>
      )}

      {/* Player Controls & Live Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Decision Panel */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h4 className="text-sm font-semibold text-slate-100">
            Year {Math.min(params.horizonYears, game.currentYear + 1)} Decision Controls
          </h4>

          <div className="space-y-2">
            <span className="text-xs text-slate-400 block">Funding Source</span>
            {(
              [
                ['auto', 'Autopilot (Use Sidebar Rule)'],
                ['cash_reserve', 'Spend Cash Reserve (Protect Equities)'],
                ['portfolio', 'Sell Investable Portfolio Pro-Rata'],
                ['refill_cash', 'Portfolio + Refill Cash Reserve'],
              ] as const
            ).map(([val, label]) => (
              <label
                key={val}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition ${
                  decision.fundingSource === val
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-200'
                    : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="fundingSource"
                  checked={decision.fundingSource === val}
                  onChange={() =>
                    setDecision((d) => ({ ...d, fundingSource: val }))
                  }
                  className="accent-emerald-500"
                />
                {label}
              </label>
            ))}
          </div>

          <div className="space-y-2">
            <span className="text-xs text-slate-400 block">
              Annual Spending Adjustment
            </span>
            <div className="grid grid-cols-3 gap-2">
              {([0.85, 1.0, 1.1] as const).map((scale) => (
                <button
                  key={scale}
                  type="button"
                  onClick={() =>
                    setDecision((d) => ({ ...d, spendingScale: scale }))
                  }
                  className={`py-2 rounded-lg text-xs font-medium border cursor-pointer transition ${
                    decision.spendingScale === scale
                      ? 'bg-sky-500/20 border-sky-500 text-sky-200'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}
                >
                  {scale === 0.85 ? '-15% Trim' : scale === 1.0 ? '100% Base' : '+10% Bonus'}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={decision.rebalance}
              onChange={(e) =>
                setDecision((d) => ({ ...d, rebalance: e.target.checked }))
              }
              className="accent-emerald-500"
            />
            Rebalance Equities/Bonds to target ({Math.round(params.equityTargetPct * 100)}%)
          </label>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              disabled={game.finished}
              onClick={() =>
                setGame((prev) => stepBlindGameYear(prev, series, decision))
              }
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-2.5 text-xs font-semibold text-white cursor-pointer transition"
            >
              <StepForward className="w-4 h-4" />
              Step 1 Year
            </button>
            <button
              type="button"
              disabled={game.finished}
              onClick={() => setAutoPlay((v) => !v)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-4 py-2.5 text-xs font-semibold text-slate-100 cursor-pointer transition"
            >
              {autoPlay ? (
                <>
                  <Pause className="w-4 h-4" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  Auto
                </>
              )}
            </button>
          </div>

          <div className="text-[11px] text-slate-400 bg-slate-950/60 border border-slate-800 rounded-lg p-2.5">
            {game.lastDecisionNote}
          </div>
        </div>

        {/* Live Chart */}
        <div className="xl:col-span-2 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-slate-100">
              Live Trajectory ({realMode ? "Today's Dollars" : 'Nominal CAD'})
            </h4>
            <span className="text-xs text-slate-400">
              {game.finished ? `Era: ${game.eraLabel}` : 'Mystery Era Hidden'}
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="yearLabel" stroke="#94a3b8" fontSize={11} />
                <YAxis
                  stroke="#94a3b8"
                  fontSize={11}
                  tickFormatter={(v: number) => formatCad(v, true)}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                  formatter={(val: number, name: string) => [formatCad(val), name]}
                />
                <Area
                  type="monotone"
                  dataKey="cashReserve"
                  stackId="1"
                  name="5-Yr Cash Reserve"
                  stroke="#38bdf8"
                  fill="#0284c7"
                  fillOpacity={0.55}
                />
                <Area
                  type="monotone"
                  dataKey="portfolio"
                  stackId="1"
                  name="Investable Portfolio"
                  stroke="#34d399"
                  fill="#059669"
                  fillOpacity={0.55}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* End-of-Game Era Reveal & Benchmark */}
      {game.finished && (
        <section className="bg-slate-900/90 border border-emerald-500/40 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Eye className="w-6 h-6 text-emerald-400" />
              <div>
                <h4 className="text-base font-bold text-slate-50">
                  Mystery Era Revealed: {game.eraLabel}
                </h4>
                <p className="text-xs text-slate-300">
                  {game.survived
                    ? `You survived all ${params.horizonYears} years and finished with ${formatCad(currentTotal)}!`
                    : `Your portfolio depleted in Year ${game.depletionYear}.`}
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              <Trophy className="w-4 h-4" />
              {game.survived ? 'Runway Survived' : 'Runway Exhausted'}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">Run / Strategy on {game.startYm}</th>
                  <th className="py-2 px-3 text-right">Outcome</th>
                  <th className="py-2 pl-3 text-right">
                    Ending Wealth ({realMode ? 'Real' : 'Nominal'})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                <tr className="bg-emerald-500/10 font-semibold">
                  <td className="py-2.5 pr-3 text-emerald-300">
                    Your Interactive Playthrough
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {game.survived ? (
                      <span className="text-emerald-400">Survived {params.horizonYears}y</span>
                    ) : (
                      <span className="text-rose-400">Depleted Yr {game.depletionYear}</span>
                    )}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-slate-100">
                    {formatCad(currentTotal)}
                  </td>
                </tr>
                {benchmarks.map((b) => (
                  <tr key={b.label}>
                    <td className="py-2.5 pr-3 text-slate-200">{b.label}</td>
                    <td className="py-2.5 px-3 text-right">
                      {b.survived ? (
                        <span className="text-emerald-400">Survived {params.horizonYears}y</span>
                      ) : (
                        <span className="text-rose-400">Depleted Yr {b.depletionYear}</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 text-right text-slate-300">
                      {formatCad(b.endingWealth)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

interface HudCardProps {
  label: string;
  value: string;
  subtext: string;
  tone: 'emerald' | 'rose' | 'sky' | 'amber';
}

function HudCard({ label, value, subtext, tone }: HudCardProps) {
  const color = {
    emerald: 'text-emerald-400',
    rose: 'text-rose-400',
    sky: 'text-sky-400',
    amber: 'text-amber-400',
  }[tone];

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3.5">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className={`text-lg font-bold mt-0.5 ${color}`}>{value}</div>
      <div className="text-[11px] text-slate-400 truncate">{subtext}</div>
    </div>
  );
}
