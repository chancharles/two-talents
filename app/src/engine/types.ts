export interface RawSp500Entry {
  d: string;
  c: number;
}

export interface RawSp500File {
  symbol: string;
  name: string;
  source: string;
  downloadedAt: string;
  startDate: string;
  endDate: string;
  count: number;
  data: RawSp500Entry[];
}

export interface MonthlyPoint {
  ym: string;
  year: number;
  month: number;
  close: number;
  priceReturn: number;
  ath: number;
  marketDrawdown: number;
}

export interface DailyPoint {
  date: string;
  ym: string;
  year: number;
  month: number;
  close: number;
  priceReturn: number;
  ath: number;
  marketDrawdown: number;
  isMonthEnd: boolean;
  daysInMonth: number;
}

export interface DipBuyAthSellState {
  buyTier: number;
  buyCycleStartCash: number;
  cycleAth: number;
  sellTier: number;
  sellCycleStartInvested: number;
}

export type DeploymentStrategy =
  | 'lump_sum'
  | 'all_cash'
  | 'dca'
  | 'drawdown_tranches'
  | 'glidepath';

export type WithdrawalStrategy =
  | 'fixed'
  | 'cash_bucket'
  | 'guardrails'
  | 'cash_bucket_guardrails';

export type CashReserveMode = 'dynamic_bucket' | 'spend_first';

export type MarketTimingStrategy = 'buy_and_hold' | 'drawdown_exit' | 'dip_buy_ath_sell';

export type SimulationGranularity = 'monthly' | 'daily';

export type RebalanceMode = 'annual' | 'threshold' | 'none';

export interface SimulationParams {
  // Accounts & FX
  nonRegCad: number;
  nonRegUsd: number;
  fxUsdToCad: number;
  tfsaCad: number;
  rrspCad: number;
  cashReserveCad: number;

  // Spending & Horizon
  annualSpendingCad: number;
  inflationRate: number;
  horizonYears: number;
  taxDrag: number;
  cppOasAnnualCad: number;
  cppOasStartYear: number;

  // Portfolio & Returns
  equityTargetPct: number;
  dividendYield: number;
  bondYield: number;
  cashYield: number;
  mer: number;
  rebalanceMode: RebalanceMode;

  // Strategy Controls
  deploymentStrategy: DeploymentStrategy;
  dcaMonths: number;
  drawdownTranchesInitialPct: number;
  glidepathStartEquity: number;
  glidepathYears: number;
  glidepathStepMonths: number;
  withdrawalStrategy: WithdrawalStrategy;
  cashReserveMode: CashReserveMode;
  bucketDrawdownThreshold: number;
  guardrailCutPct: number;
  marketTimingStrategy: MarketTimingStrategy;
  drawdownExitDropPct: number;
  drawdownExitReentryMonths: number;
  drawdownExitSpreadMonths: number;
  simulationGranularity: SimulationGranularity;
}

export type FundingSource =
  | 'portfolio'
  | 'cash_reserve'
  | 'mixed'
  | 'cpp_oas'
  | 'depleted';

export interface MonthlySnapshot {
  monthIndex: number;
  yearNumber: number;
  ym: string;
  equitiesNominal: number;
  bondsNominal: number;
  cashReserveNominal: number;
  undeployedCashNominal: number;
  totalNominal: number;
  equitiesReal: number;
  bondsReal: number;
  cashReserveReal: number;
  undeployedCashReal: number;
  totalReal: number;
  withdrawalNominal: number;
  withdrawalReal: number;
  fundingSource: FundingSource;
  sp500Close: number;
  sp500Drawdown: number;
  portfolioRealDrawdown: number;
}

export interface CohortResult {
  startYm: string;
  startYear: number;
  endYm: string;
  yearsSimulated: number;
  isPartial: boolean;
  survived: boolean;
  depletionYear: number | null;
  startingTotalCad: number;
  startingInvestableCad: number;
  endingTotalNominal: number;
  endingTotalReal: number;
  minTotalReal: number;
  maxRealPortfolioDrawdown: number;
  maxSp500DrawdownY1to5: number;
  maxSp500DrawdownY1to10: number;
  longestUnderwaterMonths: number;
  totalWithdrawnReal: number;
  snapshots: MonthlySnapshot[];
}

export interface GauntletSummary {
  completeCohorts: CohortResult[];
  partialCohorts: CohortResult[];
  survivalCount: number;
  totalCompleteCount: number;
  survivalRate: number;
  medianEndingReal: number;
  p10EndingReal: number;
  worstEndingReal: number;
  medianEndingNominal: number;
  p10EndingNominal: number;
  worstEndingNominal: number;
  worstDepletionYear: number | null;
}

export interface StrategyComparisonRow {
  id: string;
  label: string;
  description: string;
  survivalRate: number;
  survivalCount: number;
  totalCompleteCount: number;
  medianEndingReal: number;
  p10EndingReal: number;
  worstEndingReal: number;
  worstDepletionYear: number | null;
  medianMaxDrawdown: number;
}

export interface DeploymentCombinationConfig {
  id: string;
  label: string;
  deploymentStrategy: DeploymentStrategy;
  marketTimingStrategy: MarketTimingStrategy;
  params: SimulationParams;
}

export interface YearStrategyResult {
  id: string;
  label: string;
  deploymentStrategy: DeploymentStrategy;
  marketTimingStrategy: MarketTimingStrategy;
  startYm: string;
  endYm: string;
  yearsSimulated: number;
  isPartial: boolean;
  survived: boolean;
  depletionYear: number | null;
  endingTotalReal: number;
  endingTotalNominal: number;
  minTotalReal: number;
  maxRealPortfolioDrawdown: number;
  longestUnderwaterMonths: number;
}

export interface YearStrategySummary {
  year: number;
  startYm: string;
  endYm: string;
  eraLabel: string;
  yearsSimulated: number;
  isPartial: boolean;
  totalCount: number;
  survivedCount: number;
  bestStrategy: YearStrategyResult | null;
  surviving: YearStrategyResult[];
  depleted: YearStrategyResult[];
}

export interface GameDecision {
  fundingSource: 'auto' | 'portfolio' | 'cash_reserve' | 'refill_cash';
  spendingScale: 0.85 | 1.0 | 1.1;
  rebalance: boolean;
}

export interface GameState {
  startIdx: number;
  startYm: string;
  eraLabel: string;
  params: SimulationParams;
  currentMonthOffset: number;
  currentYear: number;
  equities: number;
  bonds: number;
  cashReserve: number;
  undeployedCash: number;
  realPeak: number;
  reentryMonthsRemaining: number;
  reentrySpreadRemaining: number;
  drawdownExitArmed: boolean;
  dipBuyAthSellState: DipBuyAthSellState;
  finished: boolean;
  survived: boolean;
  depletionYear: number | null;
  lastDecisionNote: string;
  snapshots: MonthlySnapshot[];
}

export interface CrisisPreset {
  id: string;
  ym: string;
  label: string;
  shortLabel: string;
  description: string;
}

export interface RawEtfEntry {
  d: string;
  c: number;
  adj: number;
}

export interface RawDividendEntry {
  d: string;
  v: number;
}

export interface RawEtfFile {
  symbol: string;
  name: string;
  currency: string;
  source: string;
  downloadedAt: string;
  startDate: string;
  endDate: string;
  count: number;
  dividendCount: number;
  data: RawEtfEntry[];
  dividends: RawDividendEntry[];
}

export interface MonthlyEtfPoint {
  ym: string;
  year: number;
  month: number;
  close: number;
  adjClose: number;
  priceReturn: number;
  totalReturn: number;
  dividendSum: number;
  monthlyDivYield: number;
}

export interface EtfAllocationMix {
  id: string;
  label: string;
  sp500Weight: number;
  xeiWeight: number;
  vcnWeight: number;
}

export interface EtfMonthlySnapshot {
  monthIndex: number;
  yearNumber: number;
  ym: string;
  totalNominal: number;
  totalReal: number;
  cashReserveReal: number;
  equitiesReal: number;
  bondsReal: number;
  dividendsReal: number;
  spendingReal: number;
  equityDrawdown: number;
}

export interface EtfBacktestResult {
  mix: EtfAllocationMix;
  startYm: string;
  endYm: string;
  yearsSimulated: number;
  survived: boolean;
  depletionYear: number | null;
  startingTotalCad: number;
  endingTotalNominal: number;
  endingTotalReal: number;
  minTotalReal: number;
  maxRealPortfolioDrawdown: number;
  totalDividendsReal: number;
  totalDividendsAppliedReal: number;
  totalSpendingReal: number;
  dividendCoveragePct: number;
  avgAnnualDividendYield: number;
  cagrTotalReturn: number;
  forcedBearSalesReal: number;
  snapshots: EtfMonthlySnapshot[];
}
