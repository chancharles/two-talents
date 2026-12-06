import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, Calendar, TrendingDown } from 'lucide-react';
import { CRISIS_PRESETS, findIndexByYm } from '../engine/sp500';
import { simulateCohort } from '../engine/simulator';
import type { DailyPoint, MonthlyPoint, SimulationParams } from '../engine/types';
import { formatCad, formatPct } from '../utils/format';

interface ReplayViewProps {
  series: MonthlyPoint[];
  dailySeries?: DailyPoint[];
  params: SimulationParams;
  realMode: boolean;
  selectedStartYm: string;
  onSelectStartYm: (ym: string) => void;
}

export function ReplayView({
  series,
  dailySeries,
  params,
  realMode,
  selectedStartYm,
  onSelectStartYm,
}: ReplayViewProps) {
  const startIdx = useMemo(
    () => findIndexByYm(series, selectedStartYm),
    [series, selectedStartYm],
  );

  const cohort = useMemo(
    () => simulateCohort(series, startIdx, params, dailySeries),
    [series, startIdx, params, dailySeries],
  );

  // Sample quarterly or every 3 months for crisp chart rendering (keep month 0 & final month)
  const chartData = useMemo(() => {
    const out: Array<{
      ym: string;
      yearLabel: string;
      equities: number;
      bonds: number;
      cashReserve: number;
      undeployedCash: number;
      total: number;
      sp500Close: number;
      sp500DrawdownPct: number;
      annualWithdrawal: number;
    }> = [];

    for (let i = 0; i < cohort.snapshots.length; i += 1) {
      if (i !== 0 && i !== cohort.snapshots.length - 1 && i % 3 !== 0) {
        continue;
      }
      const s = cohort.snapshots[i];
      out.push({
        ym: s.ym,
        yearLabel: `Yr ${(s.monthIndex / 12).toFixed(0)}`,
        equities: Math.round(realMode ? s.equitiesReal : s.equitiesNominal),
        bonds: Math.round(realMode ? s.bondsReal : s.bondsNominal),
        cashReserve: Math.round(realMode ? s.cashReserveReal : s.cashReserveNominal),
        undeployedCash: Math.round(
          realMode ? s.undeployedCashReal : s.undeployedCashNominal,
        ),
        total: Math.round(realMode ? s.totalReal : s.totalNominal),
        sp500Close: s.sp500Close,
        sp500DrawdownPct: Number((s.sp500Drawdown * 100).toFixed(1)),
        annualWithdrawal: Math.round(
          (realMode ? s.withdrawalReal : s.withdrawalNominal) * 12,
        ),
      });
    }
    return out;
  }, [cohort, realMode]);

  const validStartYms = useMemo(
    () => series.filter((p) => p.year >= 1928 && p.month === 1).map((p) => p.ym),
    [series],
  );

  const activePreset = CRISIS_PRESETS.find((p) => p.ym === selectedStartYm);

  const formatTooltipLabel = (
    label: string | number,
    payload?: ReadonlyArray<{ payload?: { sp500Close?: number } }>,
  ) => {
    const close = payload?.[0]?.payload?.sp500Close;
    if (typeof close === 'number' && Number.isFinite(close)) {
      const formattedClose = close.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      return `${label} · S&P 500: ${formattedClose}`;
    }
    return String(label);
  };

  return (
    <div className="space-y-6">
      {/* Start Date & Crisis Presets */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Historical Era Deep-Dive Replay
            </h3>
            <p className="text-xs text-slate-400">
              Cohorts initialize at the month-end close of the selected start month, with returns starting the following {params.simulationGranularity === 'daily' ? 'trading day (daily triggers)' : 'month'}. Inspect portfolio survival, cash-bucket defense, and S&amp;P 500 drawdowns.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <Calendar className="w-4 h-4 text-slate-400" />
            <span className="text-slate-300">Start Month:</span>
            <select
              value={
                series.some((p) => p.ym === selectedStartYm)
                  ? selectedStartYm
                  : validStartYms[0]
              }
              onChange={(e) => onSelectStartYm(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
            >
              {CRISIS_PRESETS.map((p) => (
                <option key={p.id} value={p.ym}>
                  {p.label}
                </option>
              ))}
              <optgroup label="All January Start Years (1928–2025)">
                {validStartYms.map((ym) => (
                  <option key={ym} value={ym}>
                    {ym}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          {CRISIS_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectStartYm(preset.ym)}
              className={`px-3 py-1.5 rounded-lg text-xs border transition cursor-pointer ${
                selectedStartYm === preset.ym
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-200 font-semibold'
                  : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              {preset.shortLabel}
            </button>
          ))}
        </div>

        {activePreset && (
          <div className="text-xs text-slate-300 bg-slate-950/60 border border-slate-800 rounded-xl px-3.5 py-2.5">
            <strong>{activePreset.label}:</strong> {activePreset.description}
          </div>
        )}

        {cohort.isPartial && (
          <div className="flex items-center gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>
              <strong>Partial-Horizon Stress Test:</strong> Only{' '}
              {cohort.yearsSimulated} years of data exist from {cohort.startYm} to{' '}
              {cohort.endYm} (short of {params.horizonYears} years).
            </span>
          </div>
        )}
      </section>

      {/* Cohort Outcome Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatPill
          label="Verdict"
          value={
            cohort.survived
              ? `Survived (${cohort.yearsSimulated}y)`
              : `Depleted Yr ${cohort.depletionYear}`
          }
          tone={cohort.survived ? 'emerald' : 'rose'}
        />
        <StatPill
          label={`Ending Wealth (${realMode ? 'Real' : 'Nominal'})`}
          value={formatCad(
            realMode ? cohort.endingTotalReal : cohort.endingTotalNominal,
            true,
          )}
          tone="sky"
        />
        <StatPill
          label="Min Real Wealth"
          value={formatCad(cohort.minTotalReal, true)}
          tone={cohort.minTotalReal < cohort.startingTotalCad * 0.4 ? 'amber' : 'slate'}
        />
        <StatPill
          label="Max Real Portfolio DD"
          value={formatPct(cohort.maxRealPortfolioDrawdown, 1)}
          tone="amber"
        />
        <StatPill
          label="Longest Underwater"
          value={`${(cohort.longestUnderwaterMonths / 12).toFixed(1)} yrs`}
          tone="slate"
        />
      </div>

      {/* Synchronized Portfolio Stacked Area Chart */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-slate-100">
            Portfolio Balance by Sleeve ({realMode ? "Today's Dollars / Real" : 'Nominal CAD'})
          </h4>
          <span className="text-xs text-slate-400">
            {cohort.startYm} → {cohort.endYm}
          </span>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} syncId="replaySync">
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="ym" stroke="#94a3b8" fontSize={11} minTickGap={30} />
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
                labelFormatter={formatTooltipLabel}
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
                dataKey="undeployedCash"
                stackId="1"
                name="Undeployed / Out-of-Market Cash"
                stroke="#a78bfa"
                fill="#7c3aed"
                fillOpacity={0.45}
              />
              <Area
                type="monotone"
                dataKey="bonds"
                stackId="1"
                name="Fixed Income / Bonds"
                stroke="#fbbf24"
                fill="#d97706"
                fillOpacity={0.45}
              />
              <Area
                type="monotone"
                dataKey="equities"
                stackId="1"
                name="Equities (S&P 500 TR Proxy)"
                stroke="#34d399"
                fill="#059669"
                fillOpacity={0.55}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Synchronized Drawdown & Spending Chart */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <TrendingDown className="w-4 h-4 text-rose-400" />
          <h4 className="text-sm font-semibold text-slate-100">
            Synchronized S&amp;P 500 Drawdown (%) &amp; Annualized Spending Rate
          </h4>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} syncId="replaySync">
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="ym" stroke="#94a3b8" fontSize={11} minTickGap={30} />
              <YAxis
                yAxisId="left"
                stroke="#f43f5e"
                fontSize={11}
                domain={[-90, 5]}
                tickFormatter={(v: number) => `${v}%`}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                stroke="#38bdf8"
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
                labelFormatter={formatTooltipLabel}
                formatter={(val: number, name: string) => [
                  name.includes('Drawdown') ? `${val}%` : formatCad(val),
                  name,
                ]}
              />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="sp500DrawdownPct"
                name="S&P 500 Drawdown"
                stroke="#f43f5e"
                fill="#e11d48"
                fillOpacity={0.25}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="annualWithdrawal"
                name="Annualized Withdrawal"
                stroke="#38bdf8"
                dot={false}
                strokeWidth={2}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}

interface StatPillProps {
  label: string;
  value: string;
  tone: 'emerald' | 'rose' | 'sky' | 'amber' | 'slate';
}

function StatPill({ label, value, tone }: StatPillProps) {
  const textTone = {
    emerald: 'text-emerald-400',
    rose: 'text-rose-400',
    sky: 'text-sky-400',
    amber: 'text-amber-400',
    slate: 'text-slate-100',
  }[tone];

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className={`text-sm font-bold mt-0.5 ${textTone}`}>{value}</div>
    </div>
  );
}
