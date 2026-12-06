import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Play,
  ShieldCheck,
  Trophy,
  X,
} from 'lucide-react';
import {
  evaluateStrategiesForYear,
  getAvailableStartYears,
} from '../engine/simulator';
import type {
  DailyPoint,
  MonthlyPoint,
  NasdaqLookup,
  SimulationParams,
  YearStrategyResult,
} from '../engine/types';
import { formatCad, formatPct } from '../utils/format';

interface StrategyOptimizerModalProps {
  open: boolean;
  onClose: () => void;
  series: MonthlyPoint[];
  dailySeries?: DailyPoint[];
  nasdaqLookup?: NasdaqLookup;
  params: SimulationParams;
  realMode: boolean;
  selectedStartYm: string;
  onApplyStrategy: (patch: Partial<SimulationParams>) => void;
  onApplyAndReplay: (patch: Partial<SimulationParams>, startYm: string) => void;
}

const CRISIS_YEARS = [1929, 1966, 1973, 2000, 2007, 2020, 2022];

function resolveInitialYear(selectedStartYm: string, availableYears: number[]): number {
  const parsed = Number(selectedStartYm.slice(0, 4));
  if (Number.isFinite(parsed) && availableYears.includes(parsed)) {
    return parsed;
  }
  if (availableYears.includes(1966)) {
    return 1966;
  }
  return availableYears[0] ?? 1928;
}

export function StrategyOptimizerModal({
  open,
  onClose,
  series,
  dailySeries,
  nasdaqLookup,
  params,
  realMode,
  selectedStartYm,
  onApplyStrategy,
  onApplyAndReplay,
}: StrategyOptimizerModalProps) {
  const availableYears = useMemo(() => getAvailableStartYears(series), [series]);
  const [selectedYear, setSelectedYear] = useState<number>(() =>
    resolveInitialYear(selectedStartYm, availableYears),
  );

  useEffect(() => {
    if (!open) return;
    setSelectedYear(resolveInitialYear(selectedStartYm, availableYears));
  }, [open, selectedStartYm, availableYears]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const summary = useMemo(() => {
    if (!open) return null;
    return evaluateStrategiesForYear(
      series,
      selectedYear,
      params,
      dailySeries,
      nasdaqLookup,
    );
  }, [open, series, selectedYear, params, dailySeries, nasdaqLookup]);

  if (!open || !summary) return null;

  const yearIndex = availableYears.indexOf(selectedYear);
  const canGoPrev = yearIndex > 0;
  const canGoNext = yearIndex >= 0 && yearIndex < availableYears.length - 1;
  const quickPickYears = CRISIS_YEARS.filter((y) => availableYears.includes(y));

  const formatEndingWealth = (r: YearStrategyResult) =>
    formatCad(realMode ? r.endingTotalReal : r.endingTotalNominal, true);

  const applyPatch = (r: YearStrategyResult): Partial<SimulationParams> => ({
    deploymentStrategy: r.deploymentStrategy,
    marketTimingStrategy: r.marketTimingStrategy,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="strategy-optimizer-title"
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-6 space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="strategy-optimizer-title"
                className="text-lg font-bold text-slate-50"
              >
                Best Strategy by Start Year
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Runs all {summary.totalCount} Deployment &amp; Market-Timing combinations for the selected start year using your current sidebar settings (withdrawal rule, reserve mode, allocation, spending, yields, and{' '}
                <strong>{params.simulationGranularity === 'daily' ? 'daily' : 'monthly'}</strong> granularity), checks survival, and ranks surviving strategies by resulting wealth.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer shrink-0"
            aria-label="Close best strategy by year modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Year Selector */}
        <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-semibold text-slate-200">
                Retirement Start Year
              </span>
              <div className="inline-flex items-center gap-1 ml-1">
                <button
                  type="button"
                  disabled={!canGoPrev}
                  onClick={() => canGoPrev && setSelectedYear(availableYears[yearIndex - 1])}
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-slate-200 transition cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Previous year"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  aria-label="Select start year"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-100 focus:outline-none focus:border-emerald-500"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!canGoNext}
                  onClick={() => canGoNext && setSelectedYear(availableYears[yearIndex + 1])}
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-slate-200 transition cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Next year"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5">
              <span className="font-medium text-slate-100">{summary.eraLabel}</span>
              <span className="text-slate-500 mx-1.5">·</span>
              <span className="text-slate-400">
                {summary.startYm} → {summary.endYm} ({summary.yearsSimulated} yrs)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400 mr-1">Crisis Years:</span>
            {quickPickYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setSelectedYear(yr)}
                className={`px-2.5 py-1 rounded-md text-xs border transition cursor-pointer ${
                  selectedYear === yr
                    ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-semibold'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>

          {summary.isPartial && (
            <div className="flex items-center gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>
                <strong>Partial-Horizon Cohort:</strong> Only {summary.yearsSimulated} years of data exist from {summary.startYm} to {summary.endYm} (short of your {params.horizonYears}-year horizon).
              </span>
            </div>
          )}
        </div>

        {/* Winner / Outcome Banner */}
        {summary.bestStrategy ? (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    <ShieldCheck className="w-4 h-4" />
                    #1 Best Strategy for {summary.year}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 font-medium">
                    {summary.survivedCount} / {summary.totalCount} Survived
                  </span>
                </div>
                <div className="text-base font-bold text-slate-50">
                  {summary.bestStrategy.label}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onApplyStrategy(applyPatch(summary.bestStrategy!))}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition cursor-pointer"
                >
                  Apply Strategy
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onApplyAndReplay(applyPatch(summary.bestStrategy!), summary.startYm)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Apply &amp; Replay {summary.year}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">
                  Ending Wealth ({realMode ? 'Real' : 'Nom'})
                </div>
                <div className="font-bold text-emerald-400 text-sm mt-0.5">
                  {formatEndingWealth(summary.bestStrategy)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">Min Real Wealth</div>
                <div className="font-bold text-slate-100 text-sm mt-0.5">
                  {formatCad(summary.bestStrategy.minTotalReal, true)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">Max Real Portfolio DD</div>
                <div className="font-bold text-amber-300 text-sm mt-0.5">
                  {formatPct(summary.bestStrategy.maxRealPortfolioDrawdown, 1)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">Longest Underwater</div>
                <div className="font-bold text-slate-100 text-sm mt-0.5">
                  {(summary.bestStrategy.longestUnderwaterMonths / 12).toFixed(1)} yrs
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-rose-300">
                <AlertTriangle className="w-4 h-4" />
                No Strategy Survived {summary.year}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-500/30 font-medium">
                0 / {summary.totalCount} Survived
              </span>
            </div>
            <p className="text-xs text-rose-200/90">
              All {summary.totalCount} deployment and market-timing combinations depleted before the {params.horizonYears}-year horizon under your current spending and withdrawal settings.
              {summary.depleted[0]?.depletionYear !== null &&
                ` Longest-lasting strategy (${summary.depleted[0].label}) depleted in Year ${summary.depleted[0].depletionYear}.`}
            </p>
          </div>
        )}

        {/* Surviving Strategies Ranked Table */}
        {summary.surviving.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Surviving Strategies ({summary.surviving.length} / {summary.totalCount}) — Ranked by Resulting Wealth ({realMode ? 'Real' : 'Nominal'})
            </h3>
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Rank</th>
                    <th className="py-2.5 px-3 font-medium">Strategy</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      Ending Wealth ({realMode ? 'Real' : 'Nom'})
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">Min Real Wealth</th>
                    <th className="py-2.5 px-3 font-medium text-right">Max Portfolio DD</th>
                    <th className="py-2.5 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {summary.surviving.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-2.5 px-3 font-bold text-slate-300 tabular-nums">
                        #{idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-100">{row.label}</span>
                          {idx === 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold">
                              #1 Best
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-[11px] font-semibold text-emerald-400">
                          Survived
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-100">
                        {formatEndingWealth(row)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-300">
                        {formatCad(row.minTotalReal, true)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-amber-300">
                        {formatPct(row.maxRealPortfolioDrawdown, 1)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onApplyStrategy(applyPatch(row))}
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-emerald-600 text-slate-200 text-[11px] font-semibold transition cursor-pointer"
                        >
                          Apply
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Failed / Depleted Strategies Table */}
        {summary.depleted.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-300/90">
              Failed Strategies ({summary.depleted.length}) — Depleted Before Horizon
            </h3>
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Strategy</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      Ending Wealth ({realMode ? 'Real' : 'Nom'})
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">Max Portfolio DD</th>
                    <th className="py-2.5 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {summary.depleted.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-800/40 transition opacity-85">
                      <td className="py-2.5 px-3 font-medium text-slate-200">
                        {row.label}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-[11px] font-semibold text-rose-400">
                          {row.depletionYear !== null
                            ? `Depleted Yr ${row.depletionYear}`
                            : 'Depleted'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-400">
                        {formatEndingWealth(row)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-amber-300/80">
                        {formatPct(row.maxRealPortfolioDrawdown, 1)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onApplyStrategy(applyPatch(row))}
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold transition cursor-pointer"
                        >
                          Apply
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
