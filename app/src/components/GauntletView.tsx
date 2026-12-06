import { useMemo } from 'react';
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  AlertTriangle,
  BookOpen,
  ShieldCheck,
  TrendingDown,
  Trophy,
} from 'lucide-react';
import type {
  CohortResult,
  GauntletSummary,
  StrategyComparisonRow,
} from '../engine/types';
import { formatCad, formatPct } from '../utils/format';

interface GauntletViewProps {
  summary: GauntletSummary;
  strategyRows: StrategyComparisonRow[];
  nasdaqSummary?: GauntletSummary | null;
  nasdaqStrategyRows?: StrategyComparisonRow[];
  realMode: boolean;
  horizonYears: number;
  selectedStartYm: string;
  onSelectCohort: (startYm: string) => void;
  onOpenStrategyGuide: () => void;
}

const CRASH_YEAR_LABELS: Record<number, { short: string; full: string }> = {
  1929: { short: 'Crash', full: '1929 Great Depression Crash' },
  1937: { short: '1937', full: '1937–38 Recession Crash' },
  1966: { short: 'Stagfl.', full: '1966 Stagflation Peak' },
  1973: { short: 'Oil', full: '1973–74 Oil Shock Bear' },
  1987: { short: 'Blk Mon', full: '1987 Black Monday Crash' },
  2000: { short: 'Dot-Com', full: '2000 Dot-Com Bubble Crash' },
  2008: { short: 'GFC', full: '2008 Global Financial Crisis' },
  2020: { short: 'COVID', full: '2020 COVID-19 Crash' },
  2022: { short: 'Rates', full: '2022 Rate-Hike Bear Market' },
};

export function GauntletView({
  summary,
  strategyRows,
  nasdaqSummary,
  nasdaqStrategyRows = [],
  realMode,
  horizonYears,
  selectedStartYm,
  onSelectCohort,
  onOpenStrategyGuide,
}: GauntletViewProps) {
  const endingValue = (c: CohortResult) =>
    realMode ? c.endingTotalReal : c.endingTotalNominal;

  const medianEnding = realMode
    ? summary.medianEndingReal
    : summary.medianEndingNominal;
  const p10Ending = realMode
    ? summary.p10EndingReal
    : summary.p10EndingNominal;
  const worstEnding = realMode
    ? summary.worstEndingReal
    : summary.worstEndingNominal;

  const hasNasdaqComplete =
    Boolean(nasdaqSummary && nasdaqSummary.totalCompleteCount > 0);
  const nasdaqMedianEnding = nasdaqSummary
    ? realMode
      ? nasdaqSummary.medianEndingReal
      : nasdaqSummary.medianEndingNominal
    : 0;
  const nasdaqP10Ending = nasdaqSummary
    ? realMode
      ? nasdaqSummary.p10EndingReal
      : nasdaqSummary.p10EndingNominal
    : 0;
  const nasdaqWorstEnding = nasdaqSummary
    ? realMode
      ? nasdaqSummary.worstEndingReal
      : nasdaqSummary.worstEndingNominal
    : 0;

  const nasdaqByYear = useMemo(() => {
    const map = new Map<number, CohortResult>();
    if (!nasdaqSummary) return map;
    for (const c of nasdaqSummary.completeCohorts) {
      map.set(c.startYear, c);
    }
    for (const c of nasdaqSummary.partialCohorts) {
      map.set(c.startYear, c);
    }
    return map;
  }, [nasdaqSummary]);

  const nasdaqStrategyById = useMemo(() => {
    const map = new Map<string, StrategyComparisonRow>();
    for (const r of nasdaqStrategyRows) {
      map.set(r.id, r);
    }
    return map;
  }, [nasdaqStrategyRows]);

  const scatterData = useMemo(() => {
    return summary.completeCohorts.map((c) => {
      const ndx = nasdaqByYear.get(c.startYear);
      return {
        startYear: c.startYear,
        startYm: c.startYm,
        earlyDrawdownPct: Number((Math.abs(c.maxSp500DrawdownY1to10) * 100).toFixed(1)),
        endingWealthM: Number((endingValue(c) / 1_000_000).toFixed(2)),
        survived: c.survived,
        depletionYear: c.depletionYear,
        nasdaqEarlyDrawdownPct: ndx
          ? Number((Math.abs(ndx.maxSp500DrawdownY1to10) * 100).toFixed(1))
          : null,
        nasdaqEndingText: ndx
          ? ndx.survived
            ? formatCad(endingValue(ndx), true)
            : `Depleted Yr ${ndx.depletionYear}`
          : null,
      };
    });
  }, [summary.completeCohorts, nasdaqByYear, realMode]);

  const survivedPoints = scatterData.filter((d) => d.survived);
  const failedPoints = scatterData.filter((d) => !d.survived);

  const heatmapCounts = useMemo(() => {
    let survivedComfortable = 0;
    let tight = 0;
    let depleted = 0;
    for (const c of summary.completeCohorts) {
      if (!c.survived) {
        depleted += 1;
      } else if (c.minTotalReal < c.startingTotalCad * 0.45) {
        tight += 1;
      } else {
        survivedComfortable += 1;
      }
    }
    return {
      survivedComfortable,
      tight,
      depleted,
      total: summary.completeCohorts.length,
    };
  }, [summary.completeCohorts]);

  const { bestCohort, worstCohort } = useMemo(() => {
    let best: CohortResult | null = null;
    let worst: CohortResult | null = null;
    for (const c of summary.completeCohorts) {
      const val = realMode ? c.endingTotalReal : c.endingTotalNominal;
      if (
        !best ||
        val > (realMode ? best.endingTotalReal : best.endingTotalNominal)
      ) {
        best = c;
      }
      if (!worst) {
        worst = c;
      } else {
        const worstVal = realMode
          ? worst.endingTotalReal
          : worst.endingTotalNominal;
        const isWorse =
          val < worstVal ||
          (val === worstVal &&
            c.depletionYear !== null &&
            (worst.depletionYear === null ||
              c.depletionYear < worst.depletionYear));
        if (isWorse) {
          worst = c;
        }
      }
    }
    return { bestCohort: best, worstCohort: worst };
  }, [summary.completeCohorts, realMode]);

  const bestStartYm = bestCohort?.startYm ?? null;
  const worstStartYm = worstCohort?.startYm ?? null;

  const getTileColor = (c: CohortResult) => {
    if (!c.survived) {
      return 'bg-rose-500/20 border-rose-500/60 text-rose-200 hover:bg-rose-500/35';
    }
    if (c.minTotalReal < c.startingTotalCad * 0.45) {
      return 'bg-amber-500/20 border-amber-500/50 text-amber-200 hover:bg-amber-500/35';
    }
    return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30';
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          icon={<ShieldCheck className="w-5 h-5 text-emerald-400" />}
          label={`${horizonYears}-Yr Survival Rate`}
          value={formatPct(summary.survivalRate, 1)}
          subtext={`${summary.survivalCount} of ${summary.totalCompleteCount} complete eras (1928–${1928 + summary.totalCompleteCount - 1})`}
          nasdaqSubtext={
            hasNasdaqComplete && nasdaqSummary
              ? `NASDAQ: ${formatPct(nasdaqSummary.survivalRate, 1)} (${nasdaqSummary.survivalCount}/${nasdaqSummary.totalCompleteCount}, 1972–${1972 + nasdaqSummary.totalCompleteCount - 1})`
              : 'NASDAQ: N/A (insufficient history)'
          }
          accent={summary.survivalRate >= 0.9 ? 'emerald' : summary.survivalRate >= 0.75 ? 'amber' : 'rose'}
        />
        <KpiCard
          icon={<Trophy className="w-5 h-5 text-sky-400" />}
          label={`Median Ending Wealth (${realMode ? 'Real' : 'Nominal'})`}
          value={formatCad(medianEnding, true)}
          subtext={`After ${horizonYears} yrs of inflation-adjusted spending`}
          nasdaqSubtext={
            hasNasdaqComplete
              ? `NASDAQ: ${formatCad(nasdaqMedianEnding, true)}`
              : 'NASDAQ: N/A'
          }
          accent="sky"
        />
        <KpiCard
          icon={<TrendingDown className="w-5 h-5 text-amber-400" />}
          label={`10th-Percentile Outcome`}
          value={formatCad(p10Ending, true)}
          subtext="Bottom decile of historical start years"
          nasdaqSubtext={
            hasNasdaqComplete
              ? `NASDAQ: ${formatCad(nasdaqP10Ending, true)}`
              : 'NASDAQ: N/A'
          }
          accent="amber"
        />
        <KpiCard
          icon={<AlertTriangle className="w-5 h-5 text-rose-400" />}
          label="Worst-Case Cohort"
          value={
            summary.worstDepletionYear !== null
              ? `Depleted Yr ${summary.worstDepletionYear}`
              : formatCad(worstEnding, true)
          }
          subtext={
            summary.worstDepletionYear !== null
              ? `Earliest depletion across all ${summary.totalCompleteCount} eras`
              : 'All historical eras survived!'
          }
          nasdaqSubtext={
            hasNasdaqComplete && nasdaqSummary
              ? nasdaqSummary.worstDepletionYear !== null
                ? `NASDAQ: Depleted Yr ${nasdaqSummary.worstDepletionYear}`
                : `NASDAQ: ${formatCad(nasdaqWorstEnding, true)}`
              : 'NASDAQ: N/A'
          }
          accent={summary.worstDepletionYear !== null ? 'rose' : 'emerald'}
        />
      </div>

      {/* Start-Year Heatmap */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Historical Start-Year Heatmap ({horizonYears}-Year Complete Eras)
            </h3>
            <p className="text-xs text-slate-400">
              Each cohort buys at January month-end (<code>YYYY-01</code>), with the first monthly return in February. Click any start year to inspect its full replay.
            </p>
          </div>
          <div className="flex flex-col items-start lg:items-end gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-emerald-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/40 border border-emerald-500" />
                Survived / Thrived: <strong>{heatmapCounts.survivedComfortable}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 text-amber-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/40 border border-amber-500" />
                Tight (&lt;45% min real): <strong>{heatmapCounts.tight}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 border border-rose-500/30 px-2.5 py-1 text-rose-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/40 border border-rose-500" />
                Depleted: <strong>{heatmapCounts.depleted}</strong>
              </span>
              <span className="text-[11px] text-slate-400 pl-1">
                ({heatmapCounts.total} total)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 border border-violet-400/60 px-2.5 py-0.5 text-violet-200">
                <span className="w-2 h-2 rounded-full bg-violet-400" />
                Market Crash Year
              </span>
              {bestCohort && (
                <button
                  type="button"
                  onClick={() => onSelectCohort(bestCohort.startYm)}
                  className="inline-flex items-center gap-1 rounded-full bg-yellow-500/15 border border-yellow-400/60 px-2.5 py-0.5 text-yellow-200 hover:bg-yellow-500/25 transition cursor-pointer"
                  title={`Click to inspect highest-return cohort (${bestCohort.startYm})`}
                >
                  <span>★ Highest Return:</span>
                  <strong>
                    {bestCohort.startYear} ({formatCad(endingValue(bestCohort), true)})
                  </strong>
                </button>
              )}
              {worstCohort && (
                <button
                  type="button"
                  onClick={() => onSelectCohort(worstCohort.startYm)}
                  className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-400/60 px-2.5 py-0.5 text-rose-200 hover:bg-rose-500/25 transition cursor-pointer"
                  title={`Click to inspect lowest-return cohort (${worstCohort.startYm})`}
                >
                  <span>▼ Lowest Return:</span>
                  <strong>
                    {worstCohort.startYear} (
                    {worstCohort.survived
                      ? formatCad(endingValue(worstCohort), true)
                      : `Yr ${worstCohort.depletionYear}`}
                    )
                  </strong>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-6 sm:grid-cols-10 md:grid-cols-12 gap-2">
          {summary.completeCohorts.map((c) => {
            const crash = CRASH_YEAR_LABELS[c.startYear];
            const isBest = c.startYm === bestStartYm;
            const isWorst = c.startYm === worstStartYm;
            const highlightRing =
              selectedStartYm === c.startYm
                ? 'ring-2 ring-white'
                : isBest
                  ? 'ring-2 ring-yellow-400 shadow-sm shadow-yellow-400/20'
                  : isWorst
                    ? 'ring-2 ring-rose-400 shadow-sm shadow-rose-400/20'
                    : crash
                      ? 'ring-1 ring-violet-400/80'
                      : '';
            const ndxCohort = nasdaqByYear.get(c.startYear);
            const ndxOutcome = ndxCohort
              ? ndxCohort.survived
                ? formatCad(endingValue(ndxCohort), true)
                : `Yr ${ndxCohort.depletionYear}`
              : null;
            const tooltipTags = [
              isBest ? 'Highest Return' : null,
              isWorst ? 'Lowest Return' : null,
              crash ? crash.full : null,
              ndxCohort
                ? `NASDAQ: ${ndxCohort.survived ? formatCad(endingValue(ndxCohort), true) : `Depleted Yr ${ndxCohort.depletionYear}`}`
                : null,
            ].filter(Boolean);
            const outcomeText = c.survived
              ? `Survived (${formatCad(endingValue(c), true)})`
              : `Depleted Yr ${c.depletionYear}`;

            return (
              <button
                key={c.startYm}
                type="button"
                onClick={() => onSelectCohort(c.startYm)}
                className={`rounded-lg border px-2 py-2 text-center transition cursor-pointer ${getTileColor(c)} ${highlightRing}`}
                title={`${c.startYm}: ${outcomeText}${tooltipTags.length > 0 ? ` · ${tooltipTags.join(' · ')}` : ''}`}
              >
                <div className="text-xs font-bold">{c.startYear}</div>
                <div className="text-[10px] opacity-85 truncate">
                  {c.survived ? formatCad(endingValue(c), true) : `Yr ${c.depletionYear}`}
                </div>
                {ndxOutcome && (
                  <div className="text-[9px] text-purple-300/90 truncate">
                    NDX: {ndxOutcome}
                  </div>
                )}
                {isBest && (
                  <div className="text-[9px] font-bold text-yellow-300 leading-tight mt-0.5">
                    ★ Best
                  </div>
                )}
                {isWorst && (
                  <div className="text-[9px] font-bold text-rose-300 leading-tight mt-0.5">
                    ▼ Worst
                  </div>
                )}
                {crash && (
                  <div className="text-[9px] font-semibold text-violet-300 leading-tight truncate mt-0.5">
                    {crash.short}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {summary.partialCohorts.length > 0 && (
          <div className="pt-3 border-t border-slate-800/80 space-y-2">
            <div className="text-xs font-medium text-slate-400">
              Partial-Horizon Stress Tests (&lt;{horizonYears} yrs available through 2026-11 — excluded from {horizonYears}-yr survival rate)
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-10 md:grid-cols-12 gap-1.5">
              {summary.partialCohorts.map((c) => {
                const crash = CRASH_YEAR_LABELS[c.startYear];
                const ndxCohort = nasdaqByYear.get(c.startYear);
                const ndxOutcome = ndxCohort
                  ? ndxCohort.survived
                    ? formatCad(endingValue(ndxCohort), true)
                    : `Yr ${ndxCohort.depletionYear}`
                  : null;
                return (
                  <button
                    key={c.startYm}
                    type="button"
                    onClick={() => onSelectCohort(c.startYm)}
                    className={`rounded-md border px-1.5 py-1.5 text-center text-[11px] transition cursor-pointer ${
                      crash
                        ? 'bg-violet-500/15 border-violet-400/60 text-violet-100 hover:bg-violet-500/25 ring-1 ring-violet-400/80'
                        : 'bg-slate-800/60 border-slate-700 text-slate-300 hover:bg-slate-700'
                    } ${selectedStartYm === c.startYm ? 'ring-2 ring-sky-400' : ''}`}
                    title={`${c.startYm} (${c.yearsSimulated} yrs elapsed): ${formatCad(endingValue(c), true)}${ndxOutcome ? ` · NASDAQ: ${ndxOutcome}` : ''}${crash ? ` · ${crash.full}` : ''}`}
                  >
                    <div className="font-semibold">{c.startYear}</div>
                    <div className="text-[9px] text-slate-400">{c.yearsSimulated}y</div>
                    {ndxOutcome && (
                      <div className="text-[9px] text-purple-300/90 truncate">
                        NDX: {ndxOutcome}
                      </div>
                    )}
                    {crash && (
                      <div className="text-[9px] font-semibold text-violet-300 leading-tight truncate">
                        {crash.short}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Strategy Face-Off Table */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Strategy Face-Off ({summary.totalCompleteCount} Complete {horizonYears}-Year Cohorts)
            </h3>
            <p className="text-xs text-slate-400">
              All strategies evaluated with your current account balances, spending, inflation, allocation, and dividend yield settings.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenStrategyGuide}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-emerald-300 transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Explain Strategies
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-3">Strategy</th>
                <th className="py-2.5 px-3 text-right">Survival</th>
                <th className="py-2.5 px-3 text-right">Median Ending (Real)</th>
                <th className="py-2.5 px-3 text-right">10th %ile (Real)</th>
                <th className="py-2.5 px-3 text-right">Worst Case</th>
                <th className="py-2.5 pl-3 text-right">Median Max DD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {strategyRows.map((row) => {
                const ndxRow = nasdaqStrategyById.get(row.id);
                const showNdx = Boolean(ndxRow && ndxRow.totalCompleteCount > 0);
                return (
                  <tr key={row.id} className="hover:bg-slate-800/40">
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-slate-100">{row.label}</div>
                      <div className="text-[11px] text-slate-400">{row.description}</div>
                    </td>
                    <td className="py-3 px-3 text-right font-semibold">
                      <span
                        className={
                          row.survivalRate >= 0.9
                            ? 'text-emerald-400'
                            : row.survivalRate >= 0.75
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }
                      >
                        {formatPct(row.survivalRate, 1)}
                      </span>
                      <div className="text-[10px] text-slate-500">
                        {row.survivalCount}/{row.totalCompleteCount}
                      </div>
                      {showNdx && ndxRow && (
                        <div className="text-[10px] text-purple-300/90 mt-0.5 font-normal">
                          NDX: {formatPct(ndxRow.survivalRate, 1)} ({ndxRow.survivalCount}/{ndxRow.totalCompleteCount})
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-medium text-slate-200">
                      <div>{formatCad(row.medianEndingReal, true)}</div>
                      {showNdx && ndxRow && (
                        <div className="text-[10px] text-purple-300/90 mt-0.5 font-normal">
                          NDX: {formatCad(ndxRow.medianEndingReal, true)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-300">
                      <div>{formatCad(row.p10EndingReal, true)}</div>
                      {showNdx && ndxRow && (
                        <div className="text-[10px] text-purple-300/90 mt-0.5">
                          NDX: {formatCad(ndxRow.p10EndingReal, true)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {row.worstDepletionYear !== null ? (
                        <span className="text-rose-400 font-medium">
                          Depleted Yr {row.worstDepletionYear}
                        </span>
                      ) : (
                        <span className="text-emerald-400 font-medium">
                          {formatCad(row.worstEndingReal, true)}
                        </span>
                      )}
                      {showNdx && ndxRow && (
                        <div className="text-[10px] text-purple-300/90 mt-0.5">
                          NDX:{' '}
                          {ndxRow.worstDepletionYear !== null
                            ? `Depleted Yr ${ndxRow.worstDepletionYear}`
                            : formatCad(ndxRow.worstEndingReal, true)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right text-amber-300">
                      <div>{formatPct(row.medianMaxDrawdown, 1)}</div>
                      {showNdx && ndxRow && (
                        <div className="text-[10px] text-purple-300/90 mt-0.5">
                          NDX: {formatPct(ndxRow.medianMaxDrawdown, 1)}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Drawdown Impact Scatter Plot */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div>
          <h3 className="text-base font-semibold text-slate-100">
            Sequence-of-Returns Drawdown Impact (Years 1–10 Market Drop vs. Ending Wealth)
          </h3>
          <p className="text-xs text-slate-400">
            Each dot is a historical retirement start year. Larger early equity drawdowns compress terminal wealth and drive failures.
          </p>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 12, right: 18, bottom: 20, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                type="number"
                dataKey="earlyDrawdownPct"
                name="Max Y1–10 S&P Drawdown"
                unit="%"
                stroke="#94a3b8"
                fontSize={11}
                label={{
                  value: 'Max S&P 500 Drawdown in Years 1–10 (%)',
                  position: 'bottom',
                  fill: '#94a3b8',
                  fontSize: 11,
                }}
              />
              <YAxis
                type="number"
                dataKey="endingWealthM"
                name="Ending Wealth"
                unit="M"
                stroke="#94a3b8"
                fontSize={11}
                label={{
                  value: `Ending Wealth (${realMode ? 'Real' : 'Nominal'} CAD $M)`,
                  angle: -90,
                  position: 'insideLeft',
                  fill: '#94a3b8',
                  fontSize: 11,
                }}
              />
              <ZAxis range={[60, 60]} />
              <Tooltip
                cursor={{ strokeDasharray: '3 3' }}
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '0.75rem',
                  fontSize: '12px',
                }}
                formatter={(value: number, name: string) => [
                  name === 'Ending Wealth' ? `$${value}M CAD` : `${value}%`,
                  name,
                ]}
                labelFormatter={(_label, payload) => {
                  const pt = payload?.[0]?.payload as {
                    startYm?: string;
                    survived?: boolean;
                    depletionYear?: number | null;
                    nasdaqEarlyDrawdownPct?: number | null;
                    nasdaqEndingText?: string | null;
                  } | undefined;
                  if (!pt) return '';
                  const spLabel = `${pt.startYm} (${pt.survived ? 'Survived' : `Depleted Yr ${pt.depletionYear}`})`;
                  if (pt.nasdaqEndingText) {
                    return `${spLabel} · NASDAQ: ${pt.nasdaqEndingText} (Y1–10 DD: ${pt.nasdaqEarlyDrawdownPct}%)`;
                  }
                  return spLabel;
                }}
              />
              <Scatter name="Survived" data={survivedPoints} fill="#10b981" />
              <Scatter name="Depleted" data={failedPoints} fill="#f43f5e" />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}

interface KpiCardProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  subtext: string;
  nasdaqSubtext?: string;
  accent: 'emerald' | 'sky' | 'amber' | 'rose';
}

function KpiCard({ icon, label, value, subtext, nasdaqSubtext, accent }: KpiCardProps) {
  const accentRing = {
    emerald: 'border-emerald-500/30',
    sky: 'border-sky-500/30',
    amber: 'border-amber-500/30',
    rose: 'border-rose-500/30',
  }[accent];

  return (
    <div
      className={`bg-slate-900/85 border ${accentRing} rounded-2xl p-4 space-y-1.5`}
    >
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>{label}</span>
        {icon}
      </div>
      <div className="text-2xl font-bold tracking-tight text-slate-50">
        {value}
      </div>
      <div className="text-[11px] text-slate-400">{subtext}</div>
      {nasdaqSubtext && (
        <div className="text-[11px] text-purple-300/90 pt-0.5 border-t border-slate-800/70">
          {nasdaqSubtext}
        </div>
      )}
    </div>
  );
}
