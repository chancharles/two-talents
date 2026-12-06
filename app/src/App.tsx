import { useEffect, useMemo, useState } from 'react';
import { BarChart3, BookOpen, Gamepad2, History, Layers, Loader2, Trophy } from 'lucide-react';
import { BlindGameView } from './components/BlindGameView';
import { EtfAllocationView } from './components/EtfAllocationView';
import { GauntletView } from './components/GauntletView';
import { ReplayView } from './components/ReplayView';
import { Sidebar } from './components/Sidebar';
import { StrategyGuideModal } from './components/StrategyGuideModal';
import { StrategyOptimizerModal } from './components/StrategyOptimizerModal';
import { buildMonthlyEtfSeries } from './engine/etfSimulator';
import {
  compareStrategies,
  DEFAULT_PARAMS,
  runHistoricalGauntlet,
} from './engine/simulator';
import { buildDailySeries, buildMonthlySeries } from './engine/sp500';
import type {
  DailyPoint,
  MonthlyEtfPoint,
  MonthlyPoint,
  RawEtfFile,
  RawSp500File,
  SimulationParams,
} from './engine/types';
import { useDebouncedValue } from './utils/useDebouncedValue';

type ActiveTab = 'gauntlet' | 'replay' | 'game' | 'etf';

export function App() {
  const [series, setSeries] = useState<MonthlyPoint[] | null>(null);
  const [dailySeries, setDailySeries] = useState<DailyPoint[] | null>(null);
  const [xeiSeries, setXeiSeries] = useState<MonthlyEtfPoint[] | null>(null);
  const [vcnSeries, setVcnSeries] = useState<MonthlyEtfPoint[] | null>(null);
  const [meta, setMeta] = useState<{ startDate: string; endDate: string; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [params, setParams] = useState<SimulationParams>(DEFAULT_PARAMS);
  const debouncedParams = useDebouncedValue(params, 200);
  const isUpdating = debouncedParams !== params;
  const [realMode, setRealMode] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('gauntlet');
  const [selectedStartYm, setSelectedStartYm] = useState('1966-01');
  const [showStrategyGuide, setShowStrategyGuide] = useState(false);
  const [showOptimizer, setShowOptimizer] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/data/sp500.json').then((res) => {
        if (!res.ok) throw new Error(`Failed to load /data/sp500.json (HTTP ${res.status})`);
        return res.json() as Promise<RawSp500File>;
      }),
      fetch('/data/xei.json').then((res) => {
        if (!res.ok) throw new Error(`Failed to load /data/xei.json (HTTP ${res.status})`);
        return res.json() as Promise<RawEtfFile>;
      }),
      fetch('/data/vcn.json').then((res) => {
        if (!res.ok) throw new Error(`Failed to load /data/vcn.json (HTTP ${res.status})`);
        return res.json() as Promise<RawEtfFile>;
      }),
    ])
      .then(([spRaw, xeiRaw, vcnRaw]) => {
        if (cancelled) return;
        setSeries(buildMonthlySeries(spRaw));
        setDailySeries(buildDailySeries(spRaw));
        setXeiSeries(buildMonthlyEtfSeries(xeiRaw));
        setVcnSeries(buildMonthlyEtfSeries(vcnRaw));
        setMeta({
          startDate: spRaw.startDate,
          endDate: spRaw.endDate,
          count: spRaw.count,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const gauntletSummary = useMemo(() => {
    if (!series || activeTab !== 'gauntlet') return null;
    return runHistoricalGauntlet(series, debouncedParams, dailySeries ?? undefined);
  }, [series, activeTab, debouncedParams, dailySeries]);

  const strategyRows = useMemo(() => {
    if (!series || activeTab !== 'gauntlet') return [];
    return compareStrategies(series, debouncedParams, dailySeries ?? undefined);
  }, [series, activeTab, debouncedParams, dailySeries]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md bg-rose-950/40 border border-rose-500/40 rounded-2xl p-6 text-sm text-rose-200 space-y-2">
          <h1 className="text-lg font-bold">Could not load S&amp;P 500 dataset</h1>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  if (!series || !xeiSeries || !vcnSeries) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-3 text-slate-300">
        <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
        <span className="text-sm">Loading S&amp;P 500 historical dataset (1927–2026)...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 backdrop-blur-md bg-slate-950/85 border-b border-slate-800/80">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-50">
              Canadian Retirement Runway Simulator
            </h1>
            <p className="text-xs text-slate-400">
              Backtested on Yahoo Finance ^GSPC ({meta?.startDate} → {meta?.endDate},{' '}
              {meta?.count.toLocaleString()} trading days)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Real vs Nominal Dollar Toggle */}
            <div className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-1 text-xs">
              <button
                type="button"
                onClick={() => setRealMode(true)}
                className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  realMode
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Today&apos;s Dollars (Real)
              </button>
              <button
                type="button"
                onClick={() => setRealMode(false)}
                className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  !realMode
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Nominal Dollars
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowStrategyGuide(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-emerald-300 transition cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Strategy Guide
            </button>

            <button
              type="button"
              onClick={() => setShowOptimizer(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 transition cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5" />
              Find Best Strategy
            </button>

            {/* Mode Switcher */}
            <nav className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-1 text-xs">
              <TabButton
                active={activeTab === 'gauntlet'}
                onClick={() => setActiveTab('gauntlet')}
                icon={<BarChart3 className="w-3.5 h-3.5" />}
                label="Historical Gauntlet"
              />
              <TabButton
                active={activeTab === 'replay'}
                onClick={() => setActiveTab('replay')}
                icon={<History className="w-3.5 h-3.5" />}
                label="Era Replay"
              />
              <TabButton
                active={activeTab === 'game'}
                onClick={() => setActiveTab('game')}
                icon={<Gamepad2 className="w-3.5 h-3.5" />}
                label="Blind Survival Game"
              />
              <TabButton
                active={activeTab === 'etf'}
                onClick={() => setActiveTab('etf')}
                icon={<Layers className="w-3.5 h-3.5" />}
                label="XEI vs VCN Lab"
              />
            </nav>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
        <Sidebar
          params={params}
          onChange={setParams}
          onOpenStrategyGuide={() => setShowStrategyGuide(true)}
        />

        <div className="flex-1 min-w-0 relative">
          {isUpdating && (
            <div className="pointer-events-none fixed bottom-4 right-4 z-30 inline-flex items-center gap-2 rounded-xl bg-slate-900/95 border border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-emerald-300 shadow-lg backdrop-blur-sm">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Updating simulation...
            </div>
          )}
          <div className={isUpdating ? 'opacity-80 transition-opacity' : 'transition-opacity'}>
            {activeTab === 'gauntlet' && gauntletSummary && (
              <GauntletView
                summary={gauntletSummary}
                strategyRows={strategyRows}
                realMode={realMode}
                horizonYears={debouncedParams.horizonYears}
                selectedStartYm={selectedStartYm}
                onSelectCohort={(ym) => {
                  setSelectedStartYm(ym);
                  setActiveTab('replay');
                }}
                onOpenStrategyGuide={() => setShowStrategyGuide(true)}
              />
            )}
            {activeTab === 'replay' && (
              <ReplayView
                series={series}
                dailySeries={dailySeries ?? undefined}
                params={debouncedParams}
                realMode={realMode}
                selectedStartYm={selectedStartYm}
                onSelectStartYm={setSelectedStartYm}
              />
            )}
            {activeTab === 'game' && (
              <BlindGameView
                series={series}
                dailySeries={dailySeries ?? undefined}
                params={debouncedParams}
                realMode={realMode}
              />
            )}
            {activeTab === 'etf' && (
              <EtfAllocationView
                sp500Series={series}
                xeiSeries={xeiSeries}
                vcnSeries={vcnSeries}
                params={debouncedParams}
                realMode={realMode}
              />
            )}
          </div>
        </div>
      </main>

      <StrategyGuideModal
        open={showStrategyGuide}
        onClose={() => setShowStrategyGuide(false)}
        params={params}
        onChangeParams={setParams}
      />

      <StrategyOptimizerModal
        open={showOptimizer}
        onClose={() => setShowOptimizer(false)}
        series={series}
        dailySeries={dailySeries ?? undefined}
        params={debouncedParams}
        realMode={realMode}
        selectedStartYm={selectedStartYm}
        onApplyStrategy={(patch) => {
          setParams((prev) => ({ ...prev, ...patch }));
          setShowOptimizer(false);
        }}
        onApplyAndReplay={(patch, startYm) => {
          setParams((prev) => ({ ...prev, ...patch }));
          setSelectedStartYm(startYm);
          setActiveTab('replay');
          setShowOptimizer(false);
        }}
      />
    </div>
  );
}

interface TabButtonProps {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}

function TabButton({ active, onClick, icon, label }: TabButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
        active
          ? 'bg-slate-800 text-white shadow-sm'
          : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

export default App;
