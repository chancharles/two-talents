import { useState, type ReactNode } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Info,
  RotateCcw,
} from 'lucide-react';
import { DEFAULT_PARAMS, getStartingInvestableCad } from '../engine/simulator';
import {
  CASH_RESERVE_MODE_DOCS,
  REBALANCE_MODE_DOCS,
  WITHDRAWAL_STRATEGY_DOCS,
} from '../engine/strategyDocs';
import type {
  CashReserveMode,
  DeploymentStrategy,
  MarketTimingStrategy,
  RebalanceMode,
  SimulationGranularity,
  SimulationParams,
  WithdrawalStrategy,
} from '../engine/types';
import { formatCad, formatPct } from '../utils/format';
import { RangeSlider } from './RangeSlider';

interface SidebarProps {
  params: SimulationParams;
  onChange: (next: SimulationParams) => void;
  onOpenStrategyGuide: () => void;
}

function formatGlidepathStep(months: number): string {
  if (months === 1) return 'Every 1 mo (Monthly)';
  if (months === 3) return 'Every 3 mos (Quarterly)';
  if (months === 6) return 'Every 6 mos (Semi-Annual)';
  if (months === 12) return 'Every 12 mos (Annual)';
  return `Every ${months} mos`;
}

export function Sidebar({
  params,
  onChange,
  onOpenStrategyGuide,
}: SidebarProps) {
  const investableCad = getStartingInvestableCad(params);
  const totalWealthCad = investableCad + params.cashReserveCad;
  const activeWithdrawalDoc = WITHDRAWAL_STRATEGY_DOCS[params.withdrawalStrategy];
  const activeReserveDoc = CASH_RESERVE_MODE_DOCS[params.cashReserveMode];
  const activeRebalanceDoc = REBALANCE_MODE_DOCS[params.rebalanceMode];
  const isDipBuyAthSell = params.marketTimingStrategy === 'dip_buy_ath_sell';

  const [openSections, setOpenSections] = useState({
    accounts: true,
    spending: true,
    allocation: true,
    deployment: true,
    drawdown: true,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const update = <K extends keyof SimulationParams>(
    key: K,
    value: SimulationParams[K],
  ) => {
    onChange({ ...params, [key]: value });
  };

  return (
    <aside className="w-full lg:w-88 shrink-0 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-5 h-fit">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Simulation Controls
          </h2>
          <p className="text-xs text-slate-400">
            Investable: {formatCad(investableCad, true)} + Reserve:{' '}
            {formatCad(params.cashReserveCad, true)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(DEFAULT_PARAMS)}
          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
          title="Reset to simulation.config.json defaults"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      {/* Summary Banner */}
      <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 text-xs space-y-1">
        <div className="flex justify-between">
          <span className="text-slate-400">Total Starting Wealth</span>
          <span className="font-semibold text-emerald-400">
            {formatCad(totalWealthCad)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-400">Initial Withdrawal Rate (Yr 1)</span>
          <span className="font-medium text-slate-200">
            {formatPct(
              totalWealthCad > 0 ? params.annualSpendingCad / totalWealthCad : 0,
              2,
            )}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-400">Reserve Coverage</span>
          <span className="font-medium text-sky-400">
            {(
              params.cashReserveCad / Math.max(1, params.annualSpendingCad)
            ).toFixed(1)}{' '}
            yrs
          </span>
        </div>
      </div>

      {/* 1. Accounts & FX */}
      <CollapsibleSection
        title="Accounts & Currency"
        badge={formatCad(totalWealthCad, true)}
        isOpen={openSections.accounts}
        onToggle={() => toggleSection('accounts')}
        withBorder={false}
      >
        <div className="grid grid-cols-2 gap-2.5">
          <NumberField
            label="Non-Reg CAD"
            value={params.nonRegCad}
            step={50_000}
            onChange={(v) => update('nonRegCad', v)}
          />
          <NumberField
            label="Non-Reg USD"
            value={params.nonRegUsd}
            step={50_000}
            onChange={(v) => update('nonRegUsd', v)}
          />
          <NumberField
            label="TFSA (CAD)"
            value={params.tfsaCad}
            step={10_000}
            onChange={(v) => update('tfsaCad', v)}
          />
          <NumberField
            label="RRSP (CAD)"
            value={params.rrspCad}
            step={10_000}
            onChange={(v) => update('rrspCad', v)}
          />
          <NumberField
            label="5-Yr Cash Reserve"
            value={params.cashReserveCad}
            step={25_000}
            onChange={(v) => update('cashReserveCad', v)}
          />
          <NumberField
            label="USD / CAD FX"
            value={params.fxUsdToCad}
            step={0.02}
            min={0.8}
            max={2.0}
            onChange={(v) => update('fxUsdToCad', v)}
          />
        </div>
      </CollapsibleSection>

      {/* 2. Spending, Inflation & Tax */}
      <CollapsibleSection
        title="Runway, Spending & Inflation"
        badge={`${formatCad(params.annualSpendingCad, true)} · ${formatPct(params.inflationRate, 1)}`}
        isOpen={openSections.spending}
        onToggle={() => toggleSection('spending')}
      >
        <SliderField
          label="Annual Expenses (Today's CAD)"
          display={formatCad(params.annualSpendingCad)}
          min={30_000}
          max={150_000}
          step={2_500}
          value={params.annualSpendingCad}
          onChange={(v) => update('annualSpendingCad', v)}
        />
        <SliderField
          label="Annual Inflation Rate"
          display={formatPct(params.inflationRate, 1)}
          min={0.01}
          max={0.08}
          step={0.005}
          value={params.inflationRate}
          onChange={(v) => update('inflationRate', v)}
        />
        <div className="grid grid-cols-2 gap-2.5">
          <NumberField
            label="Runway (Years)"
            value={params.horizonYears}
            min={10}
            max={60}
            step={5}
            onChange={(v) => update('horizonYears', v)}
          />
          <NumberField
            label="Tax Drag (%)"
            value={Number((params.taxDrag * 100).toFixed(1))}
            min={0}
            max={40}
            step={1}
            onChange={(v) => update('taxDrag', v / 100)}
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <NumberField
            label="CPP/OAS (CAD/yr)"
            value={params.cppOasAnnualCad}
            min={0}
            max={50_000}
            step={2_000}
            onChange={(v) => update('cppOasAnnualCad', v)}
          />
          <NumberField
            label="CPP/OAS Start Yr"
            value={params.cppOasStartYear}
            min={1}
            max={35}
            step={1}
            onChange={(v) => update('cppOasStartYear', v)}
          />
        </div>
      </CollapsibleSection>

      {/* 3. Asset Allocation & Return Assumptions */}
      <CollapsibleSection
        title="Allocation & Return Modeling"
        badge={`${Math.round(params.equityTargetPct * 100)}/${Math.round((1 - params.equityTargetPct) * 100)}`}
        isOpen={openSections.allocation}
        onToggle={() => toggleSection('allocation')}
      >
        <SliderField
          label={`Target Equity / Fixed Income`}
          display={`${Math.round(params.equityTargetPct * 100)}% / ${Math.round((1 - params.equityTargetPct) * 100)}%`}
          min={0.2}
          max={1.0}
          step={0.05}
          value={params.equityTargetPct}
          onChange={(v) => update('equityTargetPct', v)}
        />

        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-200 flex gap-2 items-start">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <span>
            <strong>^GSPC Caveat:</strong> <code>data/sp500.json</code> is price-only
            (excludes dividends). Add an annual dividend yield below to model
            total equity returns.
          </span>
        </div>

        <SliderField
          label="S&P 500 Dividend Yield Add-Back"
          display={formatPct(params.dividendYield, 2)}
          min={0}
          max={0.05}
          step={0.002}
          value={params.dividendYield}
          onChange={(v) => update('dividendYield', v)}
        />
        <div className="grid grid-cols-3 gap-2">
          <NumberField
            label="Bond %"
            value={Number((params.bondYield * 100).toFixed(1))}
            min={0}
            max={10}
            step={0.5}
            onChange={(v) => update('bondYield', v / 100)}
          />
          <NumberField
            label="Cash %"
            value={Number((params.cashYield * 100).toFixed(1))}
            min={0}
            max={10}
            step={0.5}
            onChange={(v) => update('cashYield', v / 100)}
          />
          <NumberField
            label="MER %"
            value={Number((params.mer * 100).toFixed(2))}
            min={0}
            max={2}
            step={0.05}
            onChange={(v) => update('mer', v / 100)}
          />
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-slate-300">Rebalance</span>
          <select
            value={params.rebalanceMode}
            onChange={(e) =>
              update('rebalanceMode', e.target.value as RebalanceMode)
            }
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="annual">Annual</option>
            <option value="threshold">5% Drift Band</option>
            <option value="none">None</option>
          </select>
        </label>

        <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-2.5 text-[11px] space-y-1">
          <div className="font-semibold text-amber-300">
            Rebalance ({activeRebalanceDoc.title}):
          </div>
          <p className="text-slate-300 leading-relaxed">
            {activeRebalanceDoc.summary}
          </p>
        </div>
      </CollapsibleSection>

      {/* 4. Deployment Strategy */}
      <CollapsibleSection
        title="Deployment Strategy"
        isOpen={openSections.deployment}
        onToggle={() => toggleSection('deployment')}
      >

        <label className="block space-y-1">
          <span className="text-xs text-slate-300">Capital Deployment</span>
          <select
            value={params.deploymentStrategy}
            disabled={isDipBuyAthSell}
            onChange={(e) =>
              update('deploymentStrategy', e.target.value as DeploymentStrategy)
            }
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <option value="lump_sum">Lump Sum (100% Day 1)</option>
            <option value="all_cash">100% Cash (Day 1)</option>
            <option value="dca">Time-Based DCA (Monthly Tranches)</option>
            <option value="drawdown_tranches">
              DCA + Dip Acceleration (-10/-20/-30%)
            </option>
            <option value="glidepath">
              Rising Equity Glidepath ({Math.round(params.glidepathStartEquity * 100)}% → Target)
            </option>
          </select>
          {isDipBuyAthSell && (
            <p className="text-[11px] text-amber-300/90 leading-snug">
              Entry timing is controlled by the active Dip Buy (-15/-30/-40%) → ATH Sell (+15/+30/+40%) rule.
            </p>
          )}
        </label>

        {!isDipBuyAthSell &&
          (params.deploymentStrategy === 'dca' ||
            params.deploymentStrategy === 'drawdown_tranches') && (
          <SliderField
            label={
              params.deploymentStrategy === 'dca'
                ? 'DCA Window'
                : 'Dip-Accel Window (Max Months)'
            }
            display={`${params.dcaMonths} mos`}
            min={6}
            max={48}
            step={6}
            value={params.dcaMonths}
            onChange={(v) => update('dcaMonths', v)}
          />
        )}

        {!isDipBuyAthSell && params.deploymentStrategy === 'drawdown_tranches' && (
          <SliderField
            label="Initial Equity Investment"
            display={`${Math.round(params.drawdownTranchesInitialPct * 100)}%`}
            min={0}
            max={1}
            step={0.05}
            value={params.drawdownTranchesInitialPct}
            onChange={(v) => update('drawdownTranchesInitialPct', v)}
          />
        )}

        {!isDipBuyAthSell && params.deploymentStrategy === 'glidepath' && (() => {
          const totalSteps = Math.max(
            1,
            (params.glidepathYears * 12) / Math.max(1, params.glidepathStepMonths),
          );
          const stepPct =
            ((params.equityTargetPct - params.glidepathStartEquity) * 100) /
            totalSteps;
          const sign = stepPct >= 0 ? '+' : '';
          return (
            <div className="space-y-2.5 pt-1">
              <SliderField
                label="Starting Equity %"
                display={`${Math.round(params.glidepathStartEquity * 100)}%`}
                min={0}
                max={1}
                step={0.05}
                value={params.glidepathStartEquity}
                onChange={(v) => update('glidepathStartEquity', v)}
              />
              <SliderField
                label="Glidepath Duration"
                display={`${params.glidepathYears} ${params.glidepathYears === 1 ? 'yr' : 'yrs'}`}
                min={1}
                max={20}
                step={1}
                value={params.glidepathYears}
                onChange={(v) => update('glidepathYears', v)}
              />
              <SliderField
                label="Step Frequency"
                display={formatGlidepathStep(params.glidepathStepMonths)}
                min={1}
                max={12}
                step={1}
                value={params.glidepathStepMonths}
                onChange={(v) => update('glidepathStepMonths', v)}
              />
              <p className="text-[11px] text-slate-400 leading-snug">
                Shifts {sign}
                {stepPct.toFixed(1)}% per step from{' '}
                {Math.round(params.glidepathStartEquity * 100)}% →{' '}
                {Math.round(params.equityTargetPct * 100)}% over{' '}
                {params.glidepathYears}{' '}
                {params.glidepathYears === 1 ? 'yr' : 'yrs'} (every{' '}
                {params.glidepathStepMonths}{' '}
                {params.glidepathStepMonths === 1 ? 'mo' : 'mos'}).
              </p>
            </div>
          );
        })()}

        <label className="block space-y-1">
          <span className="text-xs text-slate-300">Market Timing / Exit Rule</span>
          <select
            value={params.marketTimingStrategy}
            onChange={(e) =>
              update('marketTimingStrategy', e.target.value as MarketTimingStrategy)
            }
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="buy_and_hold">Stay Invested (Buy &amp; Hold)</option>
            <option value="drawdown_exit">
              Sell at -{Math.round(params.drawdownExitDropPct * 100)}% ATH → Buy Back
            </option>
            <option value="dip_buy_ath_sell">
              Buy Dips (-15/-30/-40%) → Sell ATH (+15/+30/+40%)
            </option>
          </select>
        </label>

        {params.marketTimingStrategy === 'drawdown_exit' && (
          <div className="space-y-2.5 pt-1">
            <SliderField
              label="Sell Trigger (Drop from ATH)"
              display={`-${Math.round(params.drawdownExitDropPct * 100)}%`}
              min={0.05}
              max={0.5}
              step={0.05}
              value={params.drawdownExitDropPct}
              onChange={(v) => update('drawdownExitDropPct', v)}
            />
            <SliderField
              label="Buy-Back Wait Window"
              display={`${params.drawdownExitReentryMonths} ${params.drawdownExitReentryMonths === 1 ? 'mo' : 'mos'}`}
              min={1}
              max={36}
              step={1}
              value={params.drawdownExitReentryMonths}
              onChange={(v) => update('drawdownExitReentryMonths', v)}
            />
            <SliderField
              label="Buy-Back Spread"
              display={
                params.drawdownExitSpreadMonths === 1
                  ? '1 mo (Lump Sum)'
                  : `${params.drawdownExitSpreadMonths} mos`
              }
              min={1}
              max={24}
              step={1}
              value={params.drawdownExitSpreadMonths}
              onChange={(v) => update('drawdownExitSpreadMonths', v)}
            />
          </div>
        )}

        <div className="space-y-1">
          <span className="text-xs text-slate-300 block">Simulation Granularity</span>
          <div className="grid grid-cols-2 rounded-lg bg-slate-950 border border-slate-700 p-0.5 text-xs">
            {(['monthly', 'daily'] as SimulationGranularity[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => update('simulationGranularity', mode)}
                className={`py-1.5 rounded-md font-medium capitalize transition cursor-pointer ${
                  params.simulationGranularity === mode
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode === 'monthly' ? 'By Month' : 'By Day'}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            {params.simulationGranularity === 'daily'
              ? 'Evaluates market-timing triggers, drawdowns, and threshold rebalancing on every trading day.'
              : 'Evaluates market-timing triggers and drawdowns at each month-end close.'}
          </p>
        </div>
      </CollapsibleSection>

      {/* 5. Drawdown Strategy */}
      <CollapsibleSection
        title="Drawdown Strategy"
        isOpen={openSections.drawdown}
        onToggle={() => toggleSection('drawdown')}
        headerAction={
          <button
            type="button"
            onClick={onOpenStrategyGuide}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 transition cursor-pointer shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Compare all
          </button>
        }
      >

        <label className="block space-y-1">
          <span className="text-xs text-slate-300">Withdrawal Rule</span>
          <select
            value={params.withdrawalStrategy}
            onChange={(e) =>
              update('withdrawalStrategy', e.target.value as WithdrawalStrategy)
            }
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="fixed">Fixed Inflation-Adjusted Spending</option>
            <option value="cash_bucket">
              5-Yr Cash-Bucket Volatility Shield
            </option>
            <option value="guardrails">
              Dynamic Guardrails (-15% in Bear Markets)
            </option>
            <option value="cash_bucket_guardrails">
              Cash-Bucket Shield + Dynamic Guardrails
            </option>
          </select>
        </label>

        {/* Live Withdrawal Strategy Explanation */}
        <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3 space-y-2 text-[11px]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-emerald-300">
                {activeWithdrawalDoc.title}
              </div>
              <div className="text-slate-400 mt-0.5">
                {activeWithdrawalDoc.tagline}
              </div>
            </div>
          </div>
          <ul className="space-y-1 text-slate-300 list-disc pl-3.5">
            {activeWithdrawalDoc.howItWorks.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className="pt-1.5 border-t border-slate-800/80 text-slate-400">
            <span className="font-semibold text-sky-300">
              Reserve ({activeReserveDoc.title}):
            </span>{' '}
            {activeReserveDoc.tagline}
          </div>
          <button
            type="button"
            onClick={onOpenStrategyGuide}
            className="w-full mt-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 py-1.5 font-medium transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
            Compare All Withdrawal Strategies
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-slate-300">5-Yr Reserve Role</span>
          <select
            value={params.cashReserveMode}
            onChange={(e) =>
              update('cashReserveMode', e.target.value as CashReserveMode)
            }
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="dynamic_bucket">Dynamic Bucket</option>
            <option value="spend_first">Spend First (Yr 1–5)</option>
          </select>
        </label>
      </CollapsibleSection>
    </aside>
  );
}

interface CollapsibleSectionProps {
  title: string;
  badge?: string;
  isOpen: boolean;
  onToggle: () => void;
  withBorder?: boolean;
  headerAction?: ReactNode;
  children: ReactNode;
}

function CollapsibleSection({
  title,
  badge,
  isOpen,
  onToggle,
  withBorder = true,
  headerAction,
  children,
}: CollapsibleSectionProps) {
  return (
    <section
      className={`space-y-3 ${withBorder ? 'border-t border-slate-800 pt-4' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          className="flex-1 flex items-center justify-between gap-2 text-left group cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400 group-hover:text-slate-200 transition">
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300" />
            )}
            {title}
          </span>
          {!isOpen && badge && (
            <span className="text-[11px] font-medium text-emerald-400/90 tabular-nums">
              {badge}
            </span>
          )}
        </button>
        {headerAction}
      </div>
      {isOpen && <div className="space-y-3">{children}</div>}
    </section>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}

function NumberField({
  label,
  value,
  step = 1,
  min = 0,
  max,
  onChange,
}: NumberFieldProps) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-slate-400 block truncate">{label}</span>
      <input
        type="number"
        value={value}
        step={step}
        min={min}
        max={max}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (Number.isFinite(parsed)) {
            onChange(Math.max(min, max !== undefined ? Math.min(max, parsed) : parsed));
          }
        }}
        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
      />
    </label>
  );
}

interface SliderFieldProps {
  label: string;
  display: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}

function SliderField({
  label,
  display,
  value,
  min,
  max,
  step,
  onChange,
}: SliderFieldProps) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-semibold text-emerald-400">{display}</span>
      </div>
      <RangeSlider
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={onChange}
        ariaLabel={label}
      />
    </div>
  );
}
