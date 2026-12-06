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
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  TrendingDown,
} from 'lucide-react';
import { CRISIS_PRESETS, findIndexByYm } from '../engine/sp500';
import { simulateCohort } from '../engine/simulator';
import type {
  DailyPoint,
  MonthlyPoint,
  NasdaqLookup,
  SimulationParams,
} from '../engine/types';
import { formatCad, formatPct } from '../utils/format';

interface ReplayViewProps {
  series: MonthlyPoint[];
  dailySeries?: DailyPoint[];
  nasdaqSeries?: MonthlyPoint[];
  nasdaqDailySeries?: DailyPoint[];
  nasdaqLookup?: NasdaqLookup;
  params: SimulationParams;
  realMode: boolean;
  selectedStartYm: string;
  onSelectStartYm: (ym: string) => void;
}

export function ReplayView({
  series,
  dailySeries,
  nasdaqSeries,
  nasdaqDailySeries,
  nasdaqLookup,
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
    () =>
      simulateCohort(series, startIdx, params, dailySeries, {
        recordTransactions: true,
        nasdaqLookup,
      }),
    [series, startIdx, params, dailySeries, nasdaqLookup],
  );

  const nasdaqCohort = useMemo(() => {
    if (!nasdaqSeries || nasdaqSeries.length === 0) return null;
    if (selectedStartYm < nasdaqSeries[0].ym) return null;
    const ndxIdx = findIndexByYm(nasdaqSeries, selectedStartYm);
    return simulateCohort(
      nasdaqSeries,
      ndxIdx,
      {
        ...params,
        dividendYield: params.nasdaqDividendYield,
        nasdaqEquityPct: 0,
        athTriggerIndex: 'sp500',
      },
      nasdaqDailySeries,
    );
  }, [nasdaqSeries, nasdaqDailySeries, selectedStartYm, params]);

  const nasdaqByYm = useMemo(() => {
    const map = new Map<string, MonthlyPoint>();
    if (!nasdaqSeries) return map;
    for (const pt of nasdaqSeries) {
      map.set(pt.ym, pt);
    }
    return map;
  }, [nasdaqSeries]);

  const nasdaqDailyByDate = useMemo(() => {
    const map = new Map<string, number>();
    if (!nasdaqDailySeries) return map;
    for (const pt of nasdaqDailySeries) {
      map.set(pt.date, pt.close);
    }
    return map;
  }, [nasdaqDailySeries]);

  const transactions = cohort.transactions ?? [];
  const buyCount = transactions.filter((t) => t.type === 'buy').length;
  const sellCount = transactions.filter((t) => t.type === 'sell').length;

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
      nasdaqClose: number | null;
      nasdaqDrawdownPct: number | null;
      annualWithdrawal: number;
    }> = [];

    let localPeakNasdaq = 0;

    for (let i = 0; i < cohort.snapshots.length; i += 1) {
      const s = cohort.snapshots[i];
      const ndxPt = nasdaqByYm.get(s.ym);
      let ndxDdPct: number | null = null;
      if (ndxPt) {
        if (ndxPt.close > localPeakNasdaq) {
          localPeakNasdaq = ndxPt.close;
        }
        ndxDdPct =
          localPeakNasdaq > 0
            ? Number(((ndxPt.close / localPeakNasdaq - 1) * 100).toFixed(1))
            : 0;
      }

      if (i !== 0 && i !== cohort.snapshots.length - 1 && i % 3 !== 0) {
        continue;
      }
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
        nasdaqClose: ndxPt ? ndxPt.close : null,
        nasdaqDrawdownPct: ndxDdPct,
        annualWithdrawal: Math.round(
          (realMode ? s.withdrawalReal : s.withdrawalNominal) * 12,
        ),
      });
    }
    return out;
  }, [cohort, nasdaqByYm, realMode]);

  const validStartYms = useMemo(
    () => series.filter((p) => p.year >= 1928 && p.month === 1).map((p) => p.ym),
    [series],
  );

  const activePreset = CRISIS_PRESETS.find((p) => p.ym === selectedStartYm);

  const formatTooltipLabel = (
    label: string | number,
    payload?: ReadonlyArray<{ payload?: { sp500Close?: number; nasdaqClose?: number | null } }>,
  ) => {
    const pt = payload?.[0]?.payload;
    const close = pt?.sp500Close;
    const ndxClose = pt?.nasdaqClose;
    const parts: string[] = [String(label)];
    if (typeof close === 'number' && Number.isFinite(close)) {
      parts.push(
        `S&P 500: ${close.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
      );
    }
    if (typeof ndxClose === 'number' && Number.isFinite(ndxClose)) {
      parts.push(
        `NASDAQ: ${ndxClose.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
      );
    }
    return parts.join(' · ');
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
          nasdaqValue={
            nasdaqCohort
              ? nasdaqCohort.survived
                ? `Survived (${nasdaqCohort.yearsSimulated}y)`
                : `Depleted Yr ${nasdaqCohort.depletionYear}`
              : undefined
          }
          tone={cohort.survived ? 'emerald' : 'rose'}
        />
        <StatPill
          label={`Ending Wealth (${realMode ? 'Real' : 'Nominal'})`}
          value={formatCad(
            realMode ? cohort.endingTotalReal : cohort.endingTotalNominal,
            true,
          )}
          nasdaqValue={
            nasdaqCohort
              ? formatCad(
                  realMode
                    ? nasdaqCohort.endingTotalReal
                    : nasdaqCohort.endingTotalNominal,
                  true,
                )
              : undefined
          }
          tone="sky"
        />
        <StatPill
          label="Min Real Wealth"
          value={formatCad(cohort.minTotalReal, true)}
          nasdaqValue={
            nasdaqCohort ? formatCad(nasdaqCohort.minTotalReal, true) : undefined
          }
          tone={cohort.minTotalReal < cohort.startingTotalCad * 0.4 ? 'amber' : 'slate'}
        />
        <StatPill
          label="Max Real Portfolio DD"
          value={formatPct(cohort.maxRealPortfolioDrawdown, 1)}
          nasdaqValue={
            nasdaqCohort
              ? formatPct(nasdaqCohort.maxRealPortfolioDrawdown, 1)
              : undefined
          }
          tone="amber"
        />
        <StatPill
          label="Longest Underwater"
          value={`${(cohort.longestUnderwaterMonths / 12).toFixed(1)} yrs`}
          nasdaqValue={
            nasdaqCohort
              ? `${(nasdaqCohort.longestUnderwaterMonths / 12).toFixed(1)} yrs`
              : undefined
          }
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
                name={
                  params.nasdaqEquityPct > 0
                    ? `Equities (${Math.round((1 - params.nasdaqEquityPct) * 100)}% S&P / ${Math.round(params.nasdaqEquityPct * 100)}% NDX)`
                    : 'Equities (S&P 500 TR Proxy)'
                }
                stroke="#34d399"
                fill="#059669"
                fillOpacity={0.55}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Buy & Sell Transactions */}
        <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Buy &amp; Sell Transactions ({transactions.length})
            </h5>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-medium">
                <ArrowDownLeft className="w-3 h-3" />
                {buyCount} {buyCount === 1 ? 'Buy' : 'Buys'}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 font-medium">
                <ArrowUpRight className="w-3 h-3" />
                {sellCount} {sellCount === 1 ? 'Sell' : 'Sells'}
              </span>
            </div>
          </div>

          {transactions.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              No buy or sell transactions occurred under the current deployment and market-timing rules.
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-950 border-b border-slate-800 text-[11px] text-slate-400">
                  <tr>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Event / Rule</th>
                    <th className="py-2 px-3 text-right">
                      Amount ({realMode ? 'Real' : 'Nominal'})
                    </th>
                    <th className="py-2 px-3 text-right">S&amp;P 500</th>
                    <th className="py-2 px-3 text-right">NASDAQ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {transactions.map((tx, idx) => {
                    const ndxClose =
                      nasdaqDailyByDate.get(tx.date) ?? nasdaqByYm.get(tx.ym)?.close ?? null;
                    const isBuy = tx.type === 'buy';
                    return (
                      <tr
                        key={`${tx.date}-${tx.type}-${idx}`}
                        className="hover:bg-slate-900/60"
                      >
                        <td className="py-2 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide border ${
                              isBuy
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            }`}
                          >
                            {isBuy ? (
                              <ArrowDownLeft className="w-3 h-3" />
                            ) : (
                              <ArrowUpRight className="w-3 h-3" />
                            )}
                            {isBuy ? 'Buy' : 'Sell'}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-200 whitespace-nowrap">
                          {tx.date}
                        </td>
                        <td className="py-2 px-3 text-slate-300">{tx.reason}</td>
                        <td
                          className={`py-2 px-3 text-right font-semibold whitespace-nowrap ${
                            isBuy ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {formatCad(realMode ? tx.amountReal : tx.amountNominal)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-200 whitespace-nowrap">
                          {tx.sp500Close.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="py-2 px-3 text-right text-purple-300/90 whitespace-nowrap">
                          {ndxClose !== null
                            ? ndxClose.toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Synchronized Drawdown & Spending Chart */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <TrendingDown className="w-4 h-4 text-rose-400" />
          <h4 className="text-sm font-semibold text-slate-100">
            Synchronized S&amp;P 500 &amp; NASDAQ Drawdown (%) &amp; Annualized Spending Rate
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
                yAxisId="left"
                type="monotone"
                dataKey="nasdaqDrawdownPct"
                name="NASDAQ Drawdown"
                stroke="#c084fc"
                dot={false}
                strokeWidth={1.75}
                connectNulls={false}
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
  nasdaqValue?: string;
  tone: 'emerald' | 'rose' | 'sky' | 'amber' | 'slate';
}

function StatPill({ label, value, nasdaqValue, tone }: StatPillProps) {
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
      {nasdaqValue && (
        <div className="text-[10px] text-purple-300/90 mt-1">
          NASDAQ: {nasdaqValue}
        </div>
      )}
    </div>
  );
}
