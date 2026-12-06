import { useMemo, useState } from 'react';
import { RangeSlider } from './RangeSlider';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Coins,
  Info,
  Layers,
  ShieldCheck,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import {
  compareEtfAllocations,
  ETF_ALLOCATION_PRESETS,
  ETF_WINDOW_PRESETS,
  normalizeMix,
  simulateEtfAllocation,
} from '../engine/etfSimulator';
import type {
  EtfAllocationMix,
  MonthlyEtfPoint,
  MonthlyPoint,
  SimulationParams,
} from '../engine/types';
import { formatCad, formatPct } from '../utils/format';
import { useDebouncedValue } from '../utils/useDebouncedValue';

interface EtfAllocationViewProps {
  sp500Series: MonthlyPoint[];
  xeiSeries: MonthlyEtfPoint[];
  vcnSeries: MonthlyEtfPoint[];
  params: SimulationParams;
  realMode: boolean;
}

export function EtfAllocationView({
  sp500Series,
  xeiSeries,
  vcnSeries,
  params,
  realMode,
}: EtfAllocationViewProps) {
  const [startYm, setStartYm] = useState('2013-09');
  const [rawMix, setRawMix] = useState<EtfAllocationMix>({
    id: 'custom',
    label: 'Your Custom Mix',
    sp500Weight: 0.6,
    xeiWeight: 0.25,
    vcnWeight: 0.15,
  });

  const customMix = useMemo(() => normalizeMix(rawMix), [rawMix]);
  const debouncedRawMix = useDebouncedValue(rawMix, 150);
  const debouncedCustomMix = useMemo(
    () => normalizeMix(debouncedRawMix),
    [debouncedRawMix],
  );

  const comparisonRows = useMemo(
    () =>
      compareEtfAllocations(
        sp500Series,
        xeiSeries,
        vcnSeries,
        startYm,
        params,
        debouncedCustomMix,
      ),
    [sp500Series, xeiSeries, vcnSeries, startYm, params, debouncedCustomMix],
  );

  const customResult = comparisonRows[0];
  const spOnlyResult = comparisonRows.find((r) => r.mix.id === 'sp500_only')!;
  const spXeiResult = comparisonRows.find((r) => r.mix.id === 'sp60_xei40')!;
  const spVcnResult = comparisonRows.find((r) => r.mix.id === 'sp60_vcn40')!;

  const lineChartData = useMemo(() => {
    return customResult.snapshots.map((snap, idx) => ({
      ym: snap.ym,
      custom: Math.round(
        realMode ? snap.totalReal : snap.totalNominal,
      ),
      sp500: Math.round(
        realMode
          ? (spOnlyResult.snapshots[idx]?.totalReal ?? 0)
          : (spOnlyResult.snapshots[idx]?.totalNominal ?? 0),
      ),
      sp60_xei40: Math.round(
        realMode
          ? (spXeiResult.snapshots[idx]?.totalReal ?? 0)
          : (spXeiResult.snapshots[idx]?.totalNominal ?? 0),
      ),
      sp60_vcn40: Math.round(
        realMode
          ? (spVcnResult.snapshots[idx]?.totalReal ?? 0)
          : (spVcnResult.snapshots[idx]?.totalNominal ?? 0),
      ),
    }));
  }, [customResult, spOnlyResult, spXeiResult, spVcnResult, realMode]);

  // Annual dividends vs annual expenses chart for custom mix vs 100% S&P 500 & 60/40 XEI
  const annualDividendData = useMemo(() => {
    const byYear = new Map<
      number,
      { year: string; customDiv: number; spDiv: number; xei60Div: number; expense: number }
    >();

    for (let i = 1; i < customResult.snapshots.length; i += 1) {
      const c = customResult.snapshots[i];
      const sp = spOnlyResult.snapshots[i];
      const xei = spXeiResult.snapshots[i];
      const yr = c.yearNumber;
      const cpi = Math.pow(1 + params.inflationRate, c.monthIndex / 12);
      const mult = realMode ? 1 : cpi;

      const cur = byYear.get(yr) ?? {
        year: `Yr ${yr}`,
        customDiv: 0,
        spDiv: 0,
        xei60Div: 0,
        expense: 0,
      };
      cur.customDiv += c.dividendsReal * mult;
      cur.spDiv += (sp?.dividendsReal ?? 0) * mult;
      cur.xei60Div += (xei?.dividendsReal ?? 0) * mult;
      cur.expense += c.spendingReal * mult;
      byYear.set(yr, cur);
    }

    return Array.from(byYear.values()).map((d) => ({
      ...d,
      customDiv: Math.round(d.customDiv),
      spDiv: Math.round(d.spDiv),
      xei60Div: Math.round(d.xei60Div),
      expense: Math.round(d.expense),
    }));
  }, [customResult, spOnlyResult, spXeiResult, params.inflationRate, realMode]);

  // Also test 100% XEI vs 100% VCN pure total return for quick callout
  const xeiOnlySummary = useMemo(
    () =>
      simulateEtfAllocation(sp500Series, xeiSeries, vcnSeries, startYm, params, {
        id: 'xei_only',
        label: '100% XEI',
        sp500Weight: 0,
        xeiWeight: 1,
        vcnWeight: 0,
      }),
    [sp500Series, xeiSeries, vcnSeries, startYm, params],
  );

  return (
    <div className="space-y-6">
      {/* Header & Horizon Note */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Layers className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                XEI.TO vs. VCN.TO vs. S&amp;P 500 Allocation Lab
              </h3>
              <p className="text-xs text-slate-400">
                Uses actual Yahoo Finance total returns &amp; real cash dividend payouts for{' '}
                <strong>XEI.TO</strong> (Canadian High Dividend, monthly payouts) and{' '}
                <strong>VCN.TO</strong> (Canadian All-Cap, quarterly payouts) alongside{' '}
                <strong>S&amp;P 500</strong> inside your{' '}
                {Math.round(params.equityTargetPct * 100)}% equity sleeve.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs">
            <span className="text-slate-300">Start Window:</span>
            <select
              value={startYm}
              onChange={(e) => setStartYm(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
            >
              {ETF_WINDOW_PRESETS.map((w) => (
                <option key={w.ym} value={w.ym}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 px-3.5 py-2.5 text-xs text-sky-200 flex items-start gap-2.5">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-400" />
          <span>
            <strong>How Dividends Help in Retirement:</strong> Real cash dividends are applied directly toward your{' '}
            <strong>{formatCad(params.annualSpendingCad)}/yr</strong> spending bill before touching your 5-year cash reserve or selling shares (surplus dividends are reinvested). Note that{' '}
            <code>VCN.TO</code> launched in Aug 2013 and <code>XEI.TO</code> in Jan 2012, so overlapping history spans{' '}
            <strong>{customResult.startYm} → {customResult.endYm} ({customResult.yearsSimulated} yrs)</strong>. Pure <code>XEI.TO</code> averages{' '}
            <strong>{formatPct(xeiOnlySummary.avgAnnualDividendYield, 2)}</strong> cash yield, and Canadian eligible dividends also enjoy favorable tax credits in your Non-Registered CAD account.
          </span>
        </div>
      </section>

      {/* Equity Mix Sliders & Presets */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              Customize Equity Sleeve Mix (Normalized to 100% of Equities)
            </h4>
            <p className="text-xs text-slate-400">
              Current Split: <strong>{Math.round(customMix.sp500Weight * 100)}% S&amp;P 500</strong> +{' '}
              <strong className="text-amber-300">{Math.round(customMix.xeiWeight * 100)}% XEI.TO</strong> +{' '}
              <strong className="text-sky-300">{Math.round(customMix.vcnWeight * 100)}% VCN.TO</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ETF_ALLOCATION_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  setRawMix({
                    ...preset,
                    id: 'custom',
                    label: 'Your Custom Mix',
                  })
                }
                className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 hover:border-emerald-500 text-[11px] text-slate-200 transition cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <MixSlider
            label="US S&P 500 Weight"
            pct={customMix.sp500Weight}
            rawValue={rawMix.sp500Weight}
            color="accent-emerald-500"
            onChange={(v) => setRawMix((m) => ({ ...m, sp500Weight: v }))}
          />
          <MixSlider
            label="XEI.TO (CA High Dividend)"
            pct={customMix.xeiWeight}
            rawValue={rawMix.xeiWeight}
            color="accent-amber-500"
            onChange={(v) => setRawMix((m) => ({ ...m, xeiWeight: v }))}
          />
          <MixSlider
            label="VCN.TO (CA All Cap)"
            pct={customMix.vcnWeight}
            rawValue={rawMix.vcnWeight}
            color="accent-sky-500"
            onChange={(v) => setRawMix((m) => ({ ...m, vcnWeight: v }))}
          />
        </div>
      </section>

      {/* KPI Cards for Custom Mix */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiBox
          icon={<Wallet className="w-5 h-5 text-emerald-400" />}
          label={`Ending Wealth (${realMode ? 'Real' : 'Nominal'})`}
          value={formatCad(
            realMode ? customResult.endingTotalReal : customResult.endingTotalNominal,
            true,
          )}
          subtext={`Over ${customResult.yearsSimulated} yrs (${customResult.startYm}→${customResult.endYm})`}
        />
        <KpiBox
          icon={<Coins className="w-5 h-5 text-amber-400" />}
          label="Avg Equity Cash Yield"
          value={formatPct(customResult.avgAnnualDividendYield, 2)}
          subtext={`Equity CAGR: ${formatPct(customResult.cagrTotalReturn, 2)}/yr`}
        />
        <KpiBox
          icon={<ShieldCheck className="w-5 h-5 text-sky-400" />}
          label="Spending Covered by Dividends"
          value={formatPct(customResult.dividendCoveragePct, 1)}
          subtext={`${formatCad(customResult.totalDividendsReal, true)} real dividends earned`}
        />
        <KpiBox
          icon={<TrendingDown className="w-5 h-5 text-rose-400" />}
          label="Max Real Portfolio Drawdown"
          value={formatPct(customResult.maxRealPortfolioDrawdown, 1)}
          subtext={`Min real wealth: ${formatCad(customResult.minTotalReal, true)}`}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              Portfolio Trajectory Comparison ({realMode ? "Today's Dollars" : 'Nominal CAD'})
            </h4>
            <p className="text-xs text-slate-400">
              Your Custom Mix vs. 100% S&amp;P 500, 60/40 XEI, and 60/40 VCN.
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={lineChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="ym" stroke="#94a3b8" fontSize={11} minTickGap={24} />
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
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line
                  type="monotone"
                  dataKey="custom"
                  name="Your Custom Mix"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="sp500"
                  name="100% S&P 500"
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                  strokeWidth={1.75}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="sp60_xei40"
                  name="60% S&P / 40% XEI"
                  stroke="#f59e0b"
                  strokeWidth={1.75}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="sp60_vcn40"
                  name="60% S&P / 40% VCN"
                  stroke="#38bdf8"
                  strokeWidth={1.75}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              Annual Cash Dividends vs. Annual Expense Bill ({realMode ? 'Real' : 'Nominal'})
            </h4>
            <p className="text-xs text-slate-400">
              Higher dividend yield shrinks how much cash you need to pull from reserves or share sales.
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={annualDividendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="year" stroke="#94a3b8" fontSize={11} />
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
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="customDiv" name="Custom Mix Dividends" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="spDiv" name="100% S&P Dividends" fill="#64748b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expense" name="Annual Expense Bill" fill="#f43f5e" fillOpacity={0.45} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Comparison Table */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
        <h4 className="text-sm font-semibold text-slate-100">
          Side-by-Side Allocation Comparison ({customResult.startYm} → {customResult.endYm})
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-3">Equity Sleeve Allocation</th>
                <th className="py-2.5 px-3 text-right">
                  Ending Wealth ({realMode ? 'Real' : 'Nominal'})
                </th>
                <th className="py-2.5 px-3 text-right">Equity CAGR</th>
                <th className="py-2.5 px-3 text-right">Avg Cash Yield</th>
                <th className="py-2.5 px-3 text-right">Spending Paid by Divs</th>
                <th className="py-2.5 px-3 text-right">Real Divs Earned</th>
                <th className="py-2.5 pl-3 text-right">Max Real DD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {comparisonRows.map((row, idx) => (
                <tr
                  key={row.mix.id}
                  className={idx === 0 ? 'bg-emerald-500/10 font-semibold' : 'hover:bg-slate-800/40'}
                >
                  <td className="py-2.5 pr-3 text-slate-100">
                    {row.mix.label}
                    {idx === 0 && (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                        {Math.round(row.mix.sp500Weight * 100)}/{Math.round(row.mix.xeiWeight * 100)}/{Math.round(row.mix.vcnWeight * 100)}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-200">
                    {formatCad(realMode ? row.endingTotalReal : row.endingTotalNominal, true)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-sky-300">
                    {formatPct(row.cagrTotalReturn, 2)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-amber-300">
                    {formatPct(row.avgAnnualDividendYield, 2)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-400">
                    {formatPct(row.dividendCoveragePct, 1)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-300">
                    {formatCad(row.totalDividendsReal, true)}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-rose-300">
                    {formatPct(row.maxRealPortfolioDrawdown, 1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface MixSliderProps {
  label: string;
  pct: number;
  rawValue: number;
  color: string;
  onChange: (value: number) => void;
}

function MixSlider({ label, pct, rawValue, color, onChange }: MixSliderProps) {
  return (
    <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
      <div className="flex justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-bold text-slate-100">{Math.round(pct * 100)}%</span>
      </div>
      <RangeSlider
        value={rawValue}
        min={0}
        max={1}
        step={0.05}
        onChange={onChange}
        ariaLabel={label}
        accentClassName={color}
      />
    </div>
  );
}

interface KpiBoxProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  subtext: string;
}

function KpiBox({ icon, label, value, subtext }: KpiBoxProps) {
  return (
    <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-4 space-y-1.5">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>{label}</span>
        {icon}
      </div>
      <div className="text-2xl font-bold tracking-tight text-slate-50">{value}</div>
      <div className="text-[11px] text-slate-400">{subtext}</div>
    </div>
  );
}
