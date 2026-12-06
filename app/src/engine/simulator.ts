import { getAccountInclusionRate, solveGrossWithdrawal } from './canadianTax';
import { INITIAL_SIMULATION_PARAMS } from './config';
import { describeHistoricalEra, findDailyMonthEndIndex } from './sp500';
import type {
  AccountType,
  CohortResult,
  DailyPoint,
  DeploymentCombinationConfig,
  DeploymentStrategy,
  DipBuyAthSellState,
  FundingSource,
  GauntletSummary,
  MarketTimingStrategy,
  MonthlyPoint,
  MonthlySnapshot,
  NasdaqLookup,
  SimulationParams,
  StrategyComparisonRow,
  TradeTransaction,
  YearStrategyResult,
  YearStrategySummary,
} from './types';

export interface SimulateCohortOptions {
  recordTransactions?: boolean;
  nasdaqLookup?: NasdaqLookup;
}

export const DEFAULT_PARAMS: SimulationParams = INITIAL_SIMULATION_PARAMS;

function initAccountBalances(params: SimulationParams): Record<AccountType, number> {
  return {
    non_reg: Math.max(0, params.nonRegCad + params.nonRegUsd * params.fxUsdToCad),
    tfsa: Math.max(0, params.tfsaCad),
    rrsp: Math.max(0, params.rrspCad),
  };
}

export function isCashStartStrategy(
  params: Pick<SimulationParams, 'deploymentStrategy' | 'marketTimingStrategy'>,
): boolean {
  return (
    params.marketTimingStrategy === 'dip_buy_ath_sell' ||
    params.deploymentStrategy === 'all_cash' ||
    params.deploymentStrategy === 'dca' ||
    params.deploymentStrategy === 'drawdown_tranches'
  );
}

function initNonRegAcb(
  nonRegBalance: number,
  params: SimulationParams,
): number {
  if (isCashStartStrategy(params)) {
    return nonRegBalance;
  }
  const gainPct = Math.max(0, Math.min(1, params.nonRegUnrealizedGainPct));
  return nonRegBalance * (1 - gainPct);
}

function scaleAccountBalances(
  balances: Record<AccountType, number>,
  factor: number,
): Record<AccountType, number> {
  return {
    non_reg: Math.max(0, balances.non_reg * factor),
    tfsa: Math.max(0, balances.tfsa * factor),
    rrsp: Math.max(0, balances.rrsp * factor),
  };
}

function getDrawdownExitThreshold(params: SimulationParams): number {
  return -Math.abs(params.drawdownExitDropPct);
}

function deployDrawdownExitTranche(
  equities: number,
  bonds: number,
  undeployedCash: number,
  targetEqWeight: number,
  tranchesRemaining: number,
): {
  equities: number;
  bonds: number;
  undeployedCash: number;
  nextRemaining: number;
  deployedAmt: number;
} {
  const remaining = Math.max(1, Math.round(tranchesRemaining));
  const deployAmt = remaining <= 1 ? undeployedCash : undeployedCash / remaining;
  const clampedEq = Math.max(0, Math.min(1, targetEqWeight));
  return {
    equities: equities + deployAmt * clampedEq,
    bonds: bonds + deployAmt * (1 - clampedEq),
    undeployedCash: Math.max(0, undeployedCash - deployAmt),
    nextRemaining: remaining - 1,
    deployedAmt: deployAmt,
  };
}

const THRESHOLD_EPS = 1e-9;
const DIP_BUY_THRESHOLDS = [-0.15, -0.3, -0.4] as const;
const DIP_BUY_FRACTIONS = [0.2, 0.4, 1.0] as const;
const ATH_SELL_THRESHOLDS = [0.15, 0.3, 0.4] as const;
const ATH_SELL_FRACTIONS = [0.2, 0.3, 1.0] as const;

export function getStartingInvestableCad(params: SimulationParams): number {
  return (
    params.nonRegCad +
    params.nonRegUsd * params.fxUsdToCad +
    params.tfsaCad +
    params.rrspCad
  );
}

function getTargetEquityWeight(params: SimulationParams, monthOffset: number): number {
  if (
    params.deploymentStrategy !== 'glidepath' ||
    params.marketTimingStrategy === 'dip_buy_ath_sell'
  ) {
    return params.equityTargetPct;
  }
  const totalMonths = Math.max(1, params.glidepathYears * 12);
  const progress = Math.min(1, monthOffset / totalMonths);
  return (
    params.glidepathStartEquity +
    (params.equityTargetPct - params.glidepathStartEquity) * progress
  );
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

function rebalancePortfolio(
  equities: number,
  bonds: number,
  targetEqWeight: number,
): { equities: number; bonds: number } {
  const total = equities + bonds;
  if (total <= 0) return { equities: 0, bonds: 0 };
  const clampedTarget = Math.max(0, Math.min(1, targetEqWeight));
  return {
    equities: total * clampedTarget,
    bonds: total * (1 - clampedTarget),
  };
}

type TradeCallback = (
  type: 'buy' | 'sell' | 'wait',
  amountNominal: number,
  reason: string,
  detail?: string,
) => void;

function createInitialDipBuyAthSellState(
  startAth: number,
  startAthDate: string,
): DipBuyAthSellState {
  return {
    buyTier: 0,
    buyCycleStartCash: 0,
    cycleAth: startAth,
    cycleAthDate: startAthDate,
    sellTier: 0,
    sellCycleStartInvested: 0,
  };
}

function formatIndexNum(n: number): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getInitialBuyDetail(params: SimulationParams): string {
  const eqPct = Math.round(params.equityTargetPct * 100);
  if (params.deploymentStrategy === 'glidepath') {
    return `Start ${Math.round(params.glidepathStartEquity * 100)}% eq → ${eqPct}% over ${params.glidepathYears}y`;
  }
  if (params.deploymentStrategy === 'drawdown_tranches') {
    return `${Math.round(params.drawdownTranchesInitialPct * 100)}% initial equity + ${100 - eqPct}% bonds`;
  }
  if (params.deploymentStrategy === 'dca') {
    return `${100 - eqPct}% bonds on Day 1 (equities via ${params.dcaMonths}m DCA)`;
  }
  return `Target ${eqPct}% equities / ${100 - eqPct}% bonds`;
}

function applyDipBuyAthSell(
  close: number,
  ath: number,
  athDate: string,
  marketDrawdown: number,
  targetEqWeight: number,
  equities: number,
  bonds: number,
  undeployedCash: number,
  prevState: DipBuyAthSellState,
  onTrade?: TradeCallback,
  indexLabel = 'S&P',
  refLabel = 'ATH',
): {
  equities: number;
  bonds: number;
  undeployedCash: number;
  state: DipBuyAthSellState;
} {
  const state: DipBuyAthSellState = { ...prevState };

  // 1. Sitting in cash waiting for initial -15% drop: track rising ATH
  if (state.buyTier === 0 && equities + bonds <= 0.01) {
    if (marketDrawdown > DIP_BUY_THRESHOLDS[0] + THRESHOLD_EPS) {
      state.cycleAth = ath;
      state.cycleAthDate = athDate;
      return { equities, bonds, undeployedCash, state };
    }
  }

  // 2. Partial sell / new ATH followed by a new -15% crash -> start fresh buy cycle
  if (
    ath > state.cycleAth &&
    marketDrawdown <= DIP_BUY_THRESHOLDS[0] + THRESHOLD_EPS &&
    undeployedCash > 0.01
  ) {
    state.cycleAth = ath;
    state.cycleAthDate = athDate;
    state.buyTier = 0;
    state.buyCycleStartCash = 0;
    state.sellTier = 0;
    state.sellCycleStartInvested = 0;
  }

  // 3. Buy triggers (-15% -> 20%, -30% -> 40%, -40% -> remaining of starting cycle cash)
  const drawdownFromCycleAth = state.cycleAth > 0 ? close / state.cycleAth - 1 : 0;
  if (
    state.buyTier === 0 &&
    drawdownFromCycleAth <= DIP_BUY_THRESHOLDS[0] + THRESHOLD_EPS &&
    undeployedCash > 0.01
  ) {
    state.buyCycleStartCash = undeployedCash;
  }
  while (
    state.buyTier < DIP_BUY_THRESHOLDS.length &&
    drawdownFromCycleAth <= DIP_BUY_THRESHOLDS[state.buyTier] + THRESHOLD_EPS &&
    undeployedCash > 0.01
  ) {
    const isLast = state.buyTier === DIP_BUY_THRESHOLDS.length - 1;
    const buyAmt = isLast
      ? undeployedCash
      : Math.min(undeployedCash, state.buyCycleStartCash * DIP_BUY_FRACTIONS[state.buyTier]);
    equities += buyAmt * targetEqWeight;
    bonds += buyAmt * (1 - targetEqWeight);
    undeployedCash -= buyAmt;
    if (onTrade && buyAmt > 0.01) {
      const pctLabel = Math.round(Math.abs(DIP_BUY_THRESHOLDS[state.buyTier]) * 100);
      const ddPct = (drawdownFromCycleAth * 100).toFixed(1);
      onTrade(
        'buy',
        buyAmt,
        `Dip Buy (-${pctLabel}% ${refLabel})`,
        `${indexLabel} ${formatIndexNum(close)} vs ${indexLabel} ${refLabel} ${formatIndexNum(state.cycleAth)} (${state.cycleAthDate}) — ${ddPct}%, crossed -${pctLabel}%`,
      );
    }
    state.buyTier += 1;
  }

  // 4. Sell triggers (+15% -> 20%, +30% -> 30%, +40% -> all of invested balance when selling begins)
  if (equities + bonds > 0.01 && state.cycleAth > 0 && state.sellTier < ATH_SELL_THRESHOLDS.length) {
    const gainAboveCycleAth = close / state.cycleAth - 1;
    if (state.sellTier === 0 && gainAboveCycleAth >= ATH_SELL_THRESHOLDS[0] - THRESHOLD_EPS) {
      state.sellCycleStartInvested = equities + bonds;
    }
    while (
      state.sellTier < ATH_SELL_THRESHOLDS.length &&
      gainAboveCycleAth >= ATH_SELL_THRESHOLDS[state.sellTier] - THRESHOLD_EPS &&
      equities + bonds > 0.01
    ) {
      const invested = equities + bonds;
      const isLast = state.sellTier === ATH_SELL_THRESHOLDS.length - 1;
      const sellAmt = isLast
        ? invested
        : Math.min(invested, state.sellCycleStartInvested * ATH_SELL_FRACTIONS[state.sellTier]);
      const ratio = invested > 0 ? sellAmt / invested : 0;
      equities *= 1 - ratio;
      bonds *= 1 - ratio;
      undeployedCash += sellAmt;
      if (onTrade && sellAmt > 0.01) {
        const pctLabel = Math.round(ATH_SELL_THRESHOLDS[state.sellTier] * 100);
        const gainPct = (gainAboveCycleAth * 100).toFixed(1);
        onTrade(
          'sell',
          sellAmt,
          `${refLabel} Take-Profit (+${pctLabel}%)`,
          `${indexLabel} ${formatIndexNum(close)} vs Prior ${indexLabel} ${refLabel} ${formatIndexNum(state.cycleAth)} (${state.cycleAthDate}) — +${gainPct}%, crossed +${pctLabel}%`,
        );
      }
      state.sellTier += 1;
    }
    if (state.sellTier >= ATH_SELL_THRESHOLDS.length || equities + bonds <= 0.01) {
      equities = 0;
      bonds = 0;
      state.buyTier = 0;
      state.buyCycleStartCash = 0;
      state.sellTier = 0;
      state.sellCycleStartInvested = 0;
      state.cycleAth = ath;
      state.cycleAthDate = athDate;
    }
  }

  return { equities, bonds, undeployedCash, state };
}

interface StepMonthContext {
  monthOffset: number;
  point: MonthlyPoint;
  localPeakSp500: number;
  triggerLocalPeak: number;
  triggerLocalPeakDate: string;
  equities: number;
  bonds: number;
  cashReserve: number;
  undeployedCash: number;
  accountBalances: Record<AccountType, number>;
  nonRegAcb: number;
  ytdTaxableIncomeReal: number;
  realPeak: number;
  spendingScale: number;
  tranchesTriggered: number;
  reentryMonthsRemaining: number;
  reentrySpreadRemaining: number;
  drawdownExitArmed: boolean;
  dipBuyAthSellState: DipBuyAthSellState;
  params: SimulationParams;
  nasdaqLookup?: NasdaqLookup;
  onTrade?: TradeCallback;
}

interface StepMonthOutput {
  equities: number;
  bonds: number;
  cashReserve: number;
  undeployedCash: number;
  accountBalances: Record<AccountType, number>;
  nonRegAcb: number;
  ytdTaxableIncomeReal: number;
  realPeak: number;
  localPeakSp500: number;
  triggerLocalPeak: number;
  triggerLocalPeakDate: string;
  spendingScale: number;
  tranchesTriggered: number;
  reentryMonthsRemaining: number;
  reentrySpreadRemaining: number;
  drawdownExitArmed: boolean;
  dipBuyAthSellState: DipBuyAthSellState;
  snapshot: MonthlySnapshot;
  depleted: boolean;
}

function applyMonthlyDeployment(
  params: SimulationParams,
  monthOffset: number,
  localDrawdown: number,
  equities: number,
  undeployedCash: number,
  tranchesTriggered: number,
  reentryRemaining: number,
  onTrade?: TradeCallback,
): { equities: number; undeployedCash: number; tranchesTriggered: number } {
  if (
    undeployedCash <= 0.01 ||
    reentryRemaining !== 0 ||
    params.marketTimingStrategy === 'dip_buy_ath_sell' ||
    params.deploymentStrategy === 'all_cash'
  ) {
    return { equities, undeployedCash, tranchesTriggered };
  }

  if (params.deploymentStrategy === 'dca') {
    const remainingMonths = Math.max(1, params.dcaMonths - monthOffset + 1);
    const deployAmt =
      monthOffset >= params.dcaMonths ? undeployedCash : undeployedCash / remainingMonths;
    equities += deployAmt;
    undeployedCash -= deployAmt;
    if (onTrade && deployAmt > 0.01) {
      onTrade(
        'buy',
        deployAmt,
        'DCA Tranche',
        `Scheduled month ${Math.min(monthOffset, params.dcaMonths)}/${params.dcaMonths}`,
      );
    }
  } else if (params.deploymentStrategy === 'drawdown_tranches') {
    const thresholds = [-0.1, -0.2, -0.3];
    while (
      tranchesTriggered < thresholds.length &&
      localDrawdown <= thresholds[tranchesTriggered] &&
      undeployedCash > 0.01
    ) {
      const remainingTranches = thresholds.length - tranchesTriggered;
      const accelAmt = undeployedCash / remainingTranches;
      equities += accelAmt;
      undeployedCash -= accelAmt;
      if (onTrade && accelAmt > 0.01) {
        const pctLabel = Math.round(Math.abs(thresholds[tranchesTriggered]) * 100);
        const ddPct = (localDrawdown * 100).toFixed(1);
        onTrade(
          'buy',
          accelAmt,
          `Dip Accel (-${pctLabel}%)`,
          `Local DD ${ddPct}% crossed -${pctLabel}% trigger`,
        );
      }
      tranchesTriggered += 1;
    }
    // Smooth monthly DCA over remaining dcaMonths so there is no end-of-window cliff
    if (undeployedCash > 0.01) {
      const remainingMonths = Math.max(1, params.dcaMonths - monthOffset + 1);
      const dcaSlice =
        monthOffset >= params.dcaMonths
          ? undeployedCash
          : undeployedCash / remainingMonths;
      equities += dcaSlice;
      undeployedCash -= dcaSlice;
      if (onTrade && dcaSlice > 0.01) {
        onTrade(
          'buy',
          dcaSlice,
          'DCA Tranche',
          `Scheduled month ${Math.min(monthOffset, params.dcaMonths)}/${params.dcaMonths}`,
        );
      }
    }
  } else {
    const deployAmt = undeployedCash;
    equities += undeployedCash;
    undeployedCash = 0;
    if (onTrade && deployAmt > 0.01) {
      onTrade('buy', deployAmt, 'Deploy Cash');
    }
  }

  return { equities, undeployedCash, tranchesTriggered };
}

function applyMonthlyCashflowsAndRebalance(input: {
  params: SimulationParams;
  monthOffset: number;
  ym: string;
  close: number;
  localDrawdown: number;
  equities: number;
  bonds: number;
  cashReserve: number;
  undeployedCash: number;
  accountBalances: Record<AccountType, number>;
  nonRegAcb: number;
  ytdTaxableIncomeReal: number;
  realPeak: number;
  spendingScale: number;
}): {
  equities: number;
  bonds: number;
  cashReserve: number;
  undeployedCash: number;
  accountBalances: Record<AccountType, number>;
  nonRegAcb: number;
  ytdTaxableIncomeReal: number;
  realPeak: number;
  spendingScale: number;
  snapshot: MonthlySnapshot;
  depleted: boolean;
} {
  const { params, monthOffset, ym, close, localDrawdown } = input;
  let {
    equities,
    bonds,
    cashReserve,
    undeployedCash,
    nonRegAcb,
    ytdTaxableIncomeReal,
    realPeak,
    spendingScale,
  } = input;
  let accountBalances = { ...input.accountBalances };

  // Reset annual YTD taxable income at the start of each 12-month retirement year
  if (monthOffset % 12 === 1) {
    ytdTaxableIncomeReal = 0;
  }

  // 3. Inflation factor & monthly spending need
  const cpiFactor = Math.pow(1 + params.inflationRate, monthOffset / 12);
  const yearNumber = Math.ceil(monthOffset / 12);

  // Guardrails adjustment at the start of each retirement year (after Year 1)
  if (
    (params.withdrawalStrategy === 'guardrails' ||
      params.withdrawalStrategy === 'cash_bucket_guardrails') &&
    monthOffset > 12 &&
    monthOffset % 12 === 1
  ) {
    const currentRealTotal = (equities + bonds + cashReserve + undeployedCash) / cpiFactor;
    const startingRealTotal = getStartingInvestableCad(params) + params.cashReserveCad;
    if (currentRealTotal < startingRealTotal * 0.8) {
      spendingScale = Math.max(1 - params.guardrailCutPct, 0.7);
    } else if (currentRealTotal > startingRealTotal * 1.15) {
      spendingScale = 1.05;
    } else {
      spendingScale = 1.0;
    }
  }

  const grossSpendNominal = (params.annualSpendingCad / 12) * cpiFactor * spendingScale;
  const cppOasOffsetNominal =
    yearNumber >= params.cppOasStartYear
      ? (params.cppOasAnnualCad / 12) * cpiFactor
      : 0;
  // CPP/OAS is 100% taxable ordinary income filling the bottom of the brackets
  ytdTaxableIncomeReal += cppOasOffsetNominal / cpiFactor;
  const netNeededNominal = Math.max(0, grossSpendNominal - cppOasOffsetNominal);

  // 4. Determine funding source
  let fundingSource: FundingSource = netNeededNominal === 0 ? 'cpp_oas' : 'portfolio';
  let withdrawnNominal = netNeededNominal;
  let depleted = false;

  const drawFromInvestable = (netAmountNominal: number): number => {
    const available = equities + bonds + undeployedCash;
    if (available <= 0.01 || netAmountNominal <= 0.01) return 0;

    let remainingNetReal = netAmountNominal / cpiFactor;
    let totalGrossTaken = 0;
    let totalNetDelivered = 0;

    for (const acct of params.withdrawalOrder) {
      if (remainingNetReal <= 0.01 / cpiFactor) break;
      const balNominal = accountBalances[acct];
      if (balNominal <= 0.01) continue;

      const balReal = balNominal / cpiFactor;
      const gainRatio =
        acct === 'non_reg' && balNominal > 0.01
          ? Math.max(0, 1 - nonRegAcb / balNominal)
          : 0;
      const inclusionRate = getAccountInclusionRate(acct, gainRatio);
      const solved = solveGrossWithdrawal({
        targetNetReal: remainingNetReal,
        maxGrossReal: balReal,
        ytdTaxableIncomeReal,
        inclusionRate,
        province: params.province,
        filingStatus: params.filingStatus,
      });

      const grossTakenNominal = Math.min(balNominal, solved.grossReal * cpiFactor);
      const netDeliveredNominal = solved.netReal * cpiFactor;

      if (acct === 'non_reg' && balNominal > 0.01) {
        nonRegAcb *= Math.max(0, 1 - grossTakenNominal / balNominal);
      }
      accountBalances[acct] = Math.max(0, balNominal - grossTakenNominal);
      ytdTaxableIncomeReal += solved.taxableAddedReal;
      totalGrossTaken += grossTakenNominal;
      totalNetDelivered += netDeliveredNominal;
      remainingNetReal = Math.max(0, remainingNetReal - solved.netReal);
    }

    if (totalGrossTaken > 0) {
      const ratio = Math.min(1, totalGrossTaken / available);
      equities *= 1 - ratio;
      bonds *= 1 - ratio;
      undeployedCash *= 1 - ratio;
    }

    return totalNetDelivered;
  };

  if (netNeededNominal > 0) {
    let preferCashReserve = false;

    if (params.cashReserveMode === 'spend_first') {
      preferCashReserve = cashReserve > 0.01;
    } else if (
      params.withdrawalStrategy === 'cash_bucket' ||
      params.withdrawalStrategy === 'cash_bucket_guardrails'
    ) {
      // Volatility shield: draw from cash bucket when S&P 500 is down beyond threshold
      preferCashReserve =
        cashReserve > 0.01 && localDrawdown <= params.bucketDrawdownThreshold;
    }

    if (preferCashReserve && cashReserve > 0.01) {
      const fromCash = Math.min(cashReserve, netNeededNominal);
      cashReserve -= fromCash;
      const remainder = netNeededNominal - fromCash;
      if (remainder > 0.01) {
        const fromPort = drawFromInvestable(remainder);
        withdrawnNominal = fromCash + fromPort;
        fundingSource = fromPort > 0.01 ? 'mixed' : 'cash_reserve';
        if (withdrawnNominal + 1 < netNeededNominal) {
          depleted = true;
          fundingSource = 'depleted';
        }
      } else {
        withdrawnNominal = fromCash;
        fundingSource = 'cash_reserve';
      }
    } else {
      const fromPort = drawFromInvestable(netNeededNominal);
      const remainder = netNeededNominal - fromPort;
      if (remainder > 0.01) {
        if (cashReserve > 0.01) {
          const fromCash = Math.min(cashReserve, remainder);
          cashReserve -= fromCash;
          withdrawnNominal = fromPort + fromCash;
          fundingSource = fromPort > 0.01 ? 'mixed' : 'cash_reserve';
          if (withdrawnNominal + 1 < netNeededNominal) {
            depleted = true;
            fundingSource = 'depleted';
          }
        } else {
          withdrawnNominal = fromPort;
          depleted = true;
          fundingSource = 'depleted';
        }
      } else {
        withdrawnNominal = fromPort;
        fundingSource = 'portfolio';
      }
    }
  }

  // 5. Optional Cash Reserve Refill when market is healthy (Dynamic Bucket mode)
  const targetCashReal = params.cashReserveCad;
  const targetCashNominal = targetCashReal * cpiFactor;
  const shouldAutoRefill =
    params.cashReserveMode === 'dynamic_bucket' &&
    (params.withdrawalStrategy === 'cash_bucket' ||
      params.withdrawalStrategy === 'cash_bucket_guardrails') &&
    localDrawdown >= -0.03 &&
    cashReserve < targetCashNominal;

  if (shouldAutoRefill && equities + bonds > 1) {
    const shortfall = Math.max(0, targetCashNominal - cashReserve);
    const maxRefillStep = Math.min(shortfall, targetCashNominal * (1 / 36));
    const available = equities + bonds;
    const totalInvestableBeforeRefill = available + undeployedCash;
    const refillAmount = Math.min(maxRefillStep, available * 0.25);
    if (refillAmount > 1) {
      const ratio = refillAmount / available;
      equities *= 1 - ratio;
      bonds *= 1 - ratio;
      cashReserve += refillAmount;
      if (totalInvestableBeforeRefill > 0) {
        const refillScale = Math.max(0, 1 - refillAmount / totalInvestableBeforeRefill);
        accountBalances = scaleAccountBalances(accountBalances, refillScale);
        nonRegAcb *= refillScale;
      }
    }
  }

  // 6. Rebalancing
  const targetEqWeight = getTargetEquityWeight(params, monthOffset);
  const investableActive = equities + bonds;
  if (investableActive > 1) {
    const glidepathTotalMonths = Math.max(1, Math.round(params.glidepathYears * 12));
    const glidepathInterval = Math.max(1, Math.round(params.glidepathStepMonths));
    const doGlidepathStep =
      params.deploymentStrategy === 'glidepath' &&
      params.marketTimingStrategy !== 'dip_buy_ath_sell' &&
      monthOffset <= glidepathTotalMonths &&
      (monthOffset % glidepathInterval === 0 || monthOffset === glidepathTotalMonths);

    const doRebalance =
      doGlidepathStep ||
      (params.rebalanceMode === 'annual' && monthOffset % 12 === 0) ||
      (params.rebalanceMode === 'threshold' &&
        Math.abs(equities / investableActive - targetEqWeight) > 0.05);

    if (doRebalance) {
      const rebalanced = rebalancePortfolio(equities, bonds, targetEqWeight);
      equities = rebalanced.equities;
      bonds = rebalanced.bonds;
    }
  }

  const totalNominal = equities + bonds + cashReserve + undeployedCash;
  const totalReal = totalNominal / cpiFactor;
  if (totalReal > realPeak) {
    realPeak = totalReal;
  }
  const portfolioRealDrawdown = realPeak > 0 ? totalReal / realPeak - 1 : 0;

  if (totalNominal <= 1 && !depleted) {
    depleted = true;
    fundingSource = 'depleted';
  }

  const annualExpenseNominal = grossSpendNominal * 12;
  const snapshot: MonthlySnapshot = {
    monthIndex: monthOffset,
    yearNumber,
    ym,
    equitiesNominal: equities,
    bondsNominal: bonds,
    cashReserveNominal: cashReserve,
    undeployedCashNominal: undeployedCash,
    totalNominal,
    nonRegNominal: accountBalances.non_reg,
    tfsaNominal: accountBalances.tfsa,
    rrspNominal: accountBalances.rrsp,
    annualExpenseNominal,
    equitiesReal: equities / cpiFactor,
    bondsReal: bonds / cpiFactor,
    cashReserveReal: cashReserve / cpiFactor,
    undeployedCashReal: undeployedCash / cpiFactor,
    totalReal,
    nonRegReal: accountBalances.non_reg / cpiFactor,
    tfsaReal: accountBalances.tfsa / cpiFactor,
    rrspReal: accountBalances.rrsp / cpiFactor,
    annualExpenseReal: annualExpenseNominal / cpiFactor,
    withdrawalNominal: withdrawnNominal,
    withdrawalReal: withdrawnNominal / cpiFactor,
    fundingSource,
    sp500Close: close,
    sp500Drawdown: localDrawdown,
    portfolioRealDrawdown,
  };

  return {
    equities,
    bonds,
    cashReserve,
    undeployedCash,
    accountBalances,
    nonRegAcb,
    ytdTaxableIncomeReal,
    realPeak,
    spendingScale,
    snapshot,
    depleted,
  };
}

function getInitialBuyReason(params: SimulationParams): string {
  if (params.deploymentStrategy === 'glidepath') return 'Initial Glidepath';
  if (params.deploymentStrategy === 'drawdown_tranches') return 'Initial Tranche + Bonds';
  if (params.deploymentStrategy === 'dca') return 'Initial Bond Allocation';
  return 'Initial Lump Sum';
}

function stepSingleMonth(ctx: StepMonthContext): StepMonthOutput {
  const { params, point, monthOffset, nasdaqLookup, onTrade } = ctx;
  let {
    equities,
    bonds,
    cashReserve,
    undeployedCash,
    accountBalances,
    nonRegAcb,
    ytdTaxableIncomeReal,
    realPeak,
    localPeakSp500,
    triggerLocalPeak,
    triggerLocalPeakDate,
    spendingScale,
    tranchesTriggered,
    reentryMonthsRemaining,
    reentrySpreadRemaining,
    drawdownExitArmed,
    dipBuyAthSellState,
  } = ctx;

  if (point.close > localPeakSp500) {
    localPeakSp500 = point.close;
  }
  const localDrawdown = localPeakSp500 > 0 ? point.close / localPeakSp500 - 1 : 0;

  // 1. Apply monthly investment returns (blended S&P 500 + NASDAQ total return proxies)
  const monthlyDivFactor = Math.pow(1 + Math.max(0, params.dividendYield), 1 / 12);
  const monthlyNdxDivFactor = Math.pow(
    1 + Math.max(0, params.nasdaqDividendYield),
    1 / 12,
  );
  const monthlyMerFactor = 1 - Math.max(0, params.mer) / 12;
  const spEquityReturn =
    (1 + point.priceReturn) * monthlyDivFactor * monthlyMerFactor - 1;
  const ndxPoint = nasdaqLookup?.monthlyByYm.get(point.ym);
  const ndxWeight = Math.max(0, Math.min(1, params.nasdaqEquityPct));
  const monthlyEquityReturn =
    ndxWeight > 0 && ndxPoint
      ? (1 - ndxWeight) * spEquityReturn +
        ndxWeight *
          ((1 + ndxPoint.priceReturn) * monthlyNdxDivFactor * monthlyMerFactor - 1)
      : spEquityReturn;
  const monthlyBondReturn =
    Math.pow(1 + Math.max(-0.5, params.bondYield), 1 / 12) * monthlyMerFactor - 1;
  const monthlyCashReturn = Math.pow(1 + Math.max(0, params.cashYield), 1 / 12) - 1;

  const prevInvestable = equities + bonds + undeployedCash;
  equities = Math.max(0, equities * (1 + monthlyEquityReturn));
  bonds = Math.max(0, bonds * (1 + monthlyBondReturn));
  cashReserve = Math.max(0, cashReserve * (1 + monthlyCashReturn));
  undeployedCash = Math.max(0, undeployedCash * (1 + monthlyCashReturn));
  const nextInvestable = equities + bonds + undeployedCash;
  if (prevInvestable > 0) {
    accountBalances = scaleAccountBalances(accountBalances, nextInvestable / prevInvestable);
  }

  // 1b. Market Timing (uses S&P 500 or NASDAQ ATH/local-peak drawdown depending on athTriggerIndex & drawdownReference)
  const useNdxTrigger = params.athTriggerIndex === 'nasdaq' && Boolean(ndxPoint);
  const triggerClose = useNdxTrigger && ndxPoint ? ndxPoint.close : point.close;
  if (triggerClose > triggerLocalPeak) {
    triggerLocalPeak = triggerClose;
    triggerLocalPeakDate = point.ym;
  }
  const localTriggerDrawdown =
    triggerLocalPeak > 0 ? triggerClose / triggerLocalPeak - 1 : 0;
  const useLocalPeak = params.drawdownReference === 'local_peak';
  const triggerAth = useLocalPeak
    ? triggerLocalPeak
    : useNdxTrigger && ndxPoint
      ? ndxPoint.ath
      : point.ath;
  const triggerAthDate = useLocalPeak
    ? triggerLocalPeakDate
    : useNdxTrigger && ndxPoint
      ? ndxPoint.athDate
      : point.athDate;
  const triggerDrawdown = useLocalPeak
    ? localTriggerDrawdown
    : useNdxTrigger && ndxPoint
      ? ndxPoint.marketDrawdown
      : point.marketDrawdown;
  const triggerSuffix = useNdxTrigger ? ' (NDX)' : '';
  const idxName = useNdxTrigger ? 'NASDAQ' : 'S&P';
  const refName = useLocalPeak ? 'Peak' : 'ATH';
  const exitPrefix = useLocalPeak ? 'Peak Drawdown Exit' : 'ATH Drawdown Exit';

  if (params.marketTimingStrategy === 'drawdown_exit') {
    const exitThreshold = getDrawdownExitThreshold(params);
    if (reentryMonthsRemaining > 0) {
      reentryMonthsRemaining -= 1;
      if (reentryMonthsRemaining === 0) {
        const targetEqWeight = getTargetEquityWeight(params, monthOffset);
        const deployed = deployDrawdownExitTranche(
          equities,
          bonds,
          undeployedCash,
          targetEqWeight,
          params.drawdownExitSpreadMonths,
        );
        equities = deployed.equities;
        bonds = deployed.bonds;
        undeployedCash = deployed.undeployedCash;
        reentrySpreadRemaining = deployed.nextRemaining;
        if (onTrade && deployed.deployedAmt > 0.01) {
          onTrade(
            'buy',
            deployed.deployedAmt,
            params.drawdownExitSpreadMonths > 1 ? 'Re-Entry Tranche' : 'Re-Entry Buy',
            params.drawdownExitSpreadMonths > 1
              ? `After ${params.drawdownExitReentryMonths}m wait (1/${params.drawdownExitSpreadMonths} spread)`
              : `After ${params.drawdownExitReentryMonths}m wait window`,
          );
        }
        if (reentrySpreadRemaining === 0) {
          if (useLocalPeak) {
            triggerLocalPeak = triggerClose;
            triggerLocalPeakDate = point.ym;
            drawdownExitArmed = true;
          } else {
            drawdownExitArmed = triggerDrawdown > exitThreshold;
          }
        }
      }
    } else if (reentrySpreadRemaining > 0) {
      const targetEqWeight = getTargetEquityWeight(params, monthOffset);
      const deployed = deployDrawdownExitTranche(
        equities,
        bonds,
        undeployedCash,
        targetEqWeight,
        reentrySpreadRemaining,
      );
      equities = deployed.equities;
      bonds = deployed.bonds;
      undeployedCash = deployed.undeployedCash;
      reentrySpreadRemaining = deployed.nextRemaining;
      if (onTrade && deployed.deployedAmt > 0.01) {
        const trancheNum =
          params.drawdownExitSpreadMonths - reentrySpreadRemaining;
        onTrade(
          'buy',
          deployed.deployedAmt,
          'Re-Entry Tranche',
          `Re-entry spread ${trancheNum}/${params.drawdownExitSpreadMonths}`,
        );
      }
      if (reentrySpreadRemaining === 0) {
        if (useLocalPeak) {
          triggerLocalPeak = triggerClose;
          triggerLocalPeakDate = point.ym;
          drawdownExitArmed = true;
        } else {
          drawdownExitArmed = triggerDrawdown > exitThreshold;
        }
      }
    } else {
      if (!drawdownExitArmed && triggerDrawdown > exitThreshold) {
        drawdownExitArmed = true;
      }
      if (drawdownExitArmed && triggerDrawdown <= exitThreshold) {
        const exitAmt = equities + bonds;
        undeployedCash += exitAmt;
        equities = 0;
        bonds = 0;
        if (onTrade) {
          const dropPct = Math.round(Math.abs(params.drawdownExitDropPct) * 100);
          const ddPct = (triggerDrawdown * 100).toFixed(1);
          const triggerDetail = `${idxName} ${formatIndexNum(triggerClose)} vs ${idxName} ${refName} ${formatIndexNum(triggerAth)} (${triggerAthDate}) — ${ddPct}%, crossed -${dropPct}%`;
          if (exitAmt > 0.01) {
            onTrade(
              'sell',
              exitAmt,
              `${exitPrefix} (-${dropPct}%)${triggerSuffix}`,
              triggerDetail,
            );
          } else {
            onTrade(
              'wait',
              0,
              `Wait Window Started (-${dropPct}%)${triggerSuffix}`,
              `${triggerDetail}; waiting ${params.drawdownExitReentryMonths}m to buy`,
            );
          }
        }
        reentryMonthsRemaining = Math.max(1, Math.round(params.drawdownExitReentryMonths));
        reentrySpreadRemaining = 0;
        drawdownExitArmed = false;
      }
    }
  } else if (params.marketTimingStrategy === 'dip_buy_ath_sell') {
    const targetEqWeight = getTargetEquityWeight(params, monthOffset);
    const updated = applyDipBuyAthSell(
      triggerClose,
      triggerAth,
      triggerAthDate,
      triggerDrawdown,
      targetEqWeight,
      equities,
      bonds,
      undeployedCash,
      dipBuyAthSellState,
      onTrade
        ? (type, amt, reason, detail) =>
            onTrade(type, amt, `${reason}${triggerSuffix}`, detail)
        : undefined,
      idxName,
      refName,
    );
    equities = updated.equities;
    bonds = updated.bonds;
    undeployedCash = updated.undeployedCash;
    dipBuyAthSellState = updated.state;
  }

  // 2. Capital Deployment (for DCA and Drawdown Tranches)
  const deployed = applyMonthlyDeployment(
    params,
    monthOffset,
    localDrawdown,
    equities,
    undeployedCash,
    tranchesTriggered,
    reentryMonthsRemaining + reentrySpreadRemaining,
    onTrade,
  );
  equities = deployed.equities;
  undeployedCash = deployed.undeployedCash;
  tranchesTriggered = deployed.tranchesTriggered;

  // 3-6. Cashflows, Guardrails, Refill & Rebalancing
  const cashflowOut = applyMonthlyCashflowsAndRebalance({
    params,
    monthOffset,
    ym: point.ym,
    close: point.close,
    localDrawdown,
    equities,
    bonds,
    cashReserve,
    undeployedCash,
    accountBalances,
    nonRegAcb,
    ytdTaxableIncomeReal,
    realPeak,
    spendingScale,
  });

  return {
    equities: cashflowOut.equities,
    bonds: cashflowOut.bonds,
    cashReserve: cashflowOut.cashReserve,
    undeployedCash: cashflowOut.undeployedCash,
    accountBalances: cashflowOut.accountBalances,
    nonRegAcb: cashflowOut.nonRegAcb,
    ytdTaxableIncomeReal: cashflowOut.ytdTaxableIncomeReal,
    realPeak: cashflowOut.realPeak,
    localPeakSp500,
    triggerLocalPeak,
    triggerLocalPeakDate,
    spendingScale: cashflowOut.spendingScale,
    tranchesTriggered,
    reentryMonthsRemaining,
    reentrySpreadRemaining,
    drawdownExitArmed,
    dipBuyAthSellState,
    snapshot: cashflowOut.snapshot,
    depleted: cashflowOut.depleted,
  };
}

function initPortfolioBuckets(params: SimulationParams): {
  equities: number;
  bonds: number;
  cashReserve: number;
  undeployedCash: number;
} {
  const investable = getStartingInvestableCad(params);
  const startEqWeight = getTargetEquityWeight(params, 0);

  if (params.marketTimingStrategy === 'dip_buy_ath_sell' || params.deploymentStrategy === 'all_cash') {
    return {
      equities: 0,
      bonds: 0,
      cashReserve: params.cashReserveCad,
      undeployedCash: investable,
    };
  }

  if (params.deploymentStrategy === 'dca') {
    const equityTarget = investable * params.equityTargetPct;
    const bondTarget = investable * (1 - params.equityTargetPct);
    return {
      equities: 0,
      bonds: bondTarget,
      cashReserve: params.cashReserveCad,
      undeployedCash: equityTarget,
    };
  }

  if (params.deploymentStrategy === 'drawdown_tranches') {
    const equityTarget = investable * params.equityTargetPct;
    const bondTarget = investable * (1 - params.equityTargetPct);
    const initialPct = Math.max(0, Math.min(1, params.drawdownTranchesInitialPct));
    return {
      equities: equityTarget * initialPct,
      bonds: bondTarget,
      cashReserve: params.cashReserveCad,
      undeployedCash: equityTarget * (1 - initialPct),
    };
  }

  return {
    equities: investable * startEqWeight,
    bonds: investable * (1 - startEqWeight),
    cashReserve: params.cashReserveCad,
    undeployedCash: 0,
  };
}

function simulateCohortDaily(
  series: MonthlyPoint[],
  startIdx: number,
  params: SimulationParams,
  dailySeries: DailyPoint[],
  options?: SimulateCohortOptions,
): CohortResult {
  const startPoint = series[startIdx];
  const dailyStartIdx = findDailyMonthEndIndex(dailySeries, startPoint.ym);
  const startDay = dailySeries[dailyStartIdx] ?? {
    date: startPoint.ym,
    close: startPoint.close,
    ath: startPoint.ath,
    athDate: startPoint.athDate,
    marketDrawdown: startPoint.marketDrawdown,
  };
  const targetMonths = Math.max(12, Math.round(params.horizonYears * 12));

  const initialBuckets = initPortfolioBuckets(params);
  let equities = initialBuckets.equities;
  let bonds = initialBuckets.bonds;
  let cashReserve = initialBuckets.cashReserve;
  let undeployedCash = initialBuckets.undeployedCash;
  let accountBalances = initAccountBalances(params);
  let nonRegAcb = initNonRegAcb(accountBalances.non_reg, params);
  let ytdTaxableIncomeReal = 0;

  const recordTx = Boolean(options?.recordTransactions);
  const transactions: TradeTransaction[] | undefined = recordTx ? [] : undefined;
  if (transactions && equities + bonds > 0.01) {
    const initAmt = equities + bonds;
    transactions.push({
      type: 'buy',
      date: startDay.date,
      ym: startPoint.ym,
      amountNominal: initAmt,
      amountReal: initAmt,
      sp500Close: startDay.close,
      reason: getInitialBuyReason(params),
      detail: getInitialBuyDetail(params),
    });
  }

  const startingInvestableCad = getStartingInvestableCad(params);
  const startingTotalCad = startingInvestableCad + params.cashReserveCad;
  let realPeak = startingTotalCad;
  let localPeakSp500 = startDay.close;
  let spendingScale = 1.0;
  let tranchesTriggered = 0;
  let reentryDaysRemaining = 0;
  let reentrySpreadMonthsRemaining = 0;
  let reentrySpreadDaysUntilNext = 0;
  const nasdaqLookup = options?.nasdaqLookup;
  const startNdxDay = nasdaqLookup?.dailyByDate.get(startDay.date) ??
    nasdaqLookup?.monthlyByYm.get(startPoint.ym);
  const useStartNdxTrigger =
    params.athTriggerIndex === 'nasdaq' && Boolean(startNdxDay);
  const startTriggerClose =
    useStartNdxTrigger && startNdxDay ? startNdxDay.close : startDay.close;
  let triggerLocalPeak = startTriggerClose;
  let triggerLocalPeakDate = startDay.date;
  const useLocalPeak = params.drawdownReference === 'local_peak';
  const startTriggerAth = useLocalPeak
    ? startTriggerClose
    : useStartNdxTrigger && startNdxDay
      ? startNdxDay.ath
      : startDay.ath;
  const startTriggerAthDate = useLocalPeak
    ? startDay.date
    : useStartNdxTrigger && startNdxDay
      ? startNdxDay.athDate
      : startDay.athDate;
  const startTriggerDrawdown =
    useStartNdxTrigger && startNdxDay
      ? startNdxDay.marketDrawdown
      : startDay.marketDrawdown;

  let drawdownExitArmed = useLocalPeak
    ? true
    : startTriggerDrawdown > getDrawdownExitThreshold(params);
  let dipBuyAthSellState = createInitialDipBuyAthSellState(
    startTriggerAth,
    startTriggerAthDate,
  );

  let survived = true;
  let depletionYear: number | null = null;
  let minTotalReal = startingTotalCad;
  let maxRealPortfolioDrawdown = 0;
  let maxSp500DrawdownY1to5 = 0;
  let maxSp500DrawdownY1to10 = 0;
  let currentUnderwater = 0;
  let longestUnderwaterMonths = 0;
  let totalWithdrawnReal = 0;

  const snapshots: MonthlySnapshot[] = [
    {
      monthIndex: 0,
      yearNumber: 0,
      ym: startPoint.ym,
      equitiesNominal: equities,
      bondsNominal: bonds,
      cashReserveNominal: cashReserve,
      undeployedCashNominal: undeployedCash,
      totalNominal: startingTotalCad,
      nonRegNominal: accountBalances.non_reg,
      tfsaNominal: accountBalances.tfsa,
      rrspNominal: accountBalances.rrsp,
      annualExpenseNominal: params.annualSpendingCad,
      equitiesReal: equities,
      bondsReal: bonds,
      cashReserveReal: cashReserve,
      undeployedCashReal: undeployedCash,
      totalReal: startingTotalCad,
      nonRegReal: accountBalances.non_reg,
      tfsaReal: accountBalances.tfsa,
      rrspReal: accountBalances.rrsp,
      annualExpenseReal: params.annualSpendingCad,
      withdrawalNominal: 0,
      withdrawalReal: 0,
      fundingSource: 'portfolio',
      sp500Close: startDay.close,
      sp500Drawdown: 0,
      portfolioRealDrawdown: 0,
    },
  ];

  const monthlyDivFactor = Math.pow(1 + Math.max(0, params.dividendYield), 1 / 12);
  const monthlyNdxDivFactor = Math.pow(
    1 + Math.max(0, params.nasdaqDividendYield),
    1 / 12,
  );
  const monthlyMerFactor = 1 - Math.max(0, params.mer) / 12;
  const monthlyBondFactor =
    Math.pow(1 + Math.max(-0.5, params.bondYield), 1 / 12) * monthlyMerFactor;
  const monthlyCashFactor = Math.pow(1 + Math.max(0, params.cashYield), 1 / 12);
  const ndxWeight = Math.max(0, Math.min(1, params.nasdaqEquityPct));

  let monthOffset = 0;
  let dayInMonth = 0;

  for (
    let d = dailyStartIdx + 1;
    d < dailySeries.length && monthOffset < targetMonths;
    d += 1
  ) {
    const day = dailySeries[d];
    dayInMonth += 1;
    const daysInMonth = Math.max(1, day.daysInMonth);

    const dailyDivFactor = Math.pow(monthlyDivFactor, 1 / daysInMonth);
    const dailyNdxDivFactor = Math.pow(monthlyNdxDivFactor, 1 / daysInMonth);
    const dailyMerFactor = Math.pow(monthlyMerFactor, 1 / daysInMonth);
    const spDailyEquityReturn =
      (1 + day.priceReturn) * dailyDivFactor * dailyMerFactor - 1;
    const ndxDay = nasdaqLookup?.dailyByDate.get(day.date);
    const dailyEquityReturn =
      ndxWeight > 0 && ndxDay
        ? (1 - ndxWeight) * spDailyEquityReturn +
          ndxWeight *
            ((1 + ndxDay.priceReturn) * dailyNdxDivFactor * dailyMerFactor - 1)
        : spDailyEquityReturn;
    const dailyBondReturn = Math.pow(monthlyBondFactor, 1 / daysInMonth) - 1;
    const dailyCashReturn = Math.pow(monthlyCashFactor, 1 / daysInMonth) - 1;

    const prevInvestable = equities + bonds + undeployedCash;
    equities = Math.max(0, equities * (1 + dailyEquityReturn));
    bonds = Math.max(0, bonds * (1 + dailyBondReturn));
    cashReserve = Math.max(0, cashReserve * (1 + dailyCashReturn));
    undeployedCash = Math.max(0, undeployedCash * (1 + dailyCashReturn));
    const nextInvestable = equities + bonds + undeployedCash;
    if (prevInvestable > 0) {
      accountBalances = scaleAccountBalances(accountBalances, nextInvestable / prevInvestable);
    }

    if (day.close > localPeakSp500) {
      localPeakSp500 = day.close;
    }
    const localDrawdown = localPeakSp500 > 0 ? day.close / localPeakSp500 - 1 : 0;

    // Track daily extremes before month-end cashflows
    const cpiFactorDaily = Math.pow(
      1 + params.inflationRate,
      (monthOffset + dayInMonth / daysInMonth) / 12,
    );
    const recordDailyTrade: TradeCallback | undefined = transactions
      ? (
          type,
          amountNominal,
          reason,
          detail,
        ) => {
          if (type !== 'wait' && amountNominal <= 0.01) return;
          transactions.push({
            type,
            date: day.date,
            ym: day.ym,
            amountNominal,
            amountReal: amountNominal / cpiFactorDaily,
            sp500Close: day.close,
            reason,
            ...(detail ? { detail } : {}),
          });
        }
      : undefined;

    // Daily Market Timing evaluation (uses S&P 500 or NASDAQ ATH/local-peak drawdown depending on athTriggerIndex & drawdownReference)
    const useNdxTrigger = params.athTriggerIndex === 'nasdaq' && Boolean(ndxDay);
    const triggerClose = useNdxTrigger && ndxDay ? ndxDay.close : day.close;
    if (triggerClose > triggerLocalPeak) {
      triggerLocalPeak = triggerClose;
      triggerLocalPeakDate = day.date;
    }
    const localTriggerDrawdown =
      triggerLocalPeak > 0 ? triggerClose / triggerLocalPeak - 1 : 0;
    const triggerAth = useLocalPeak
      ? triggerLocalPeak
      : useNdxTrigger && ndxDay
        ? ndxDay.ath
        : day.ath;
    const triggerAthDate = useLocalPeak
      ? triggerLocalPeakDate
      : useNdxTrigger && ndxDay
        ? ndxDay.athDate
        : day.athDate;
    const triggerDrawdown = useLocalPeak
      ? localTriggerDrawdown
      : useNdxTrigger && ndxDay
        ? ndxDay.marketDrawdown
        : day.marketDrawdown;
    const triggerSuffix = useNdxTrigger ? ' (NDX)' : '';
    const idxName = useNdxTrigger ? 'NASDAQ' : 'S&P';
    const refName = useLocalPeak ? 'Peak' : 'ATH';
    const exitPrefix = useLocalPeak ? 'Peak Drawdown Exit' : 'ATH Drawdown Exit';

    const approxMonthOffset = monthOffset + (day.isMonthEnd ? 1 : dayInMonth / daysInMonth);
    if (params.marketTimingStrategy === 'drawdown_exit') {
      const exitThreshold = getDrawdownExitThreshold(params);
      if (reentryDaysRemaining > 0) {
        reentryDaysRemaining -= 1;
        if (reentryDaysRemaining === 0) {
          const targetEqWeight = getTargetEquityWeight(params, approxMonthOffset);
          const deployed = deployDrawdownExitTranche(
            equities,
            bonds,
            undeployedCash,
            targetEqWeight,
            params.drawdownExitSpreadMonths,
          );
          equities = deployed.equities;
          bonds = deployed.bonds;
          undeployedCash = deployed.undeployedCash;
          reentrySpreadMonthsRemaining = deployed.nextRemaining;
          if (recordDailyTrade && deployed.deployedAmt > 0.01) {
            recordDailyTrade(
              'buy',
              deployed.deployedAmt,
              params.drawdownExitSpreadMonths > 1 ? 'Re-Entry Tranche' : 'Re-Entry Buy',
              params.drawdownExitSpreadMonths > 1
                ? `After ${params.drawdownExitReentryMonths}m wait (1/${params.drawdownExitSpreadMonths} spread)`
                : `After ${params.drawdownExitReentryMonths}m wait window`,
            );
          }
          if (reentrySpreadMonthsRemaining > 0) {
            reentrySpreadDaysUntilNext = 21;
          } else {
            if (useLocalPeak) {
              triggerLocalPeak = triggerClose;
              triggerLocalPeakDate = day.date;
              drawdownExitArmed = true;
            } else {
              drawdownExitArmed = triggerDrawdown > exitThreshold;
            }
          }
        }
      } else if (reentrySpreadMonthsRemaining > 0) {
        reentrySpreadDaysUntilNext -= 1;
        if (reentrySpreadDaysUntilNext <= 0) {
          const targetEqWeight = getTargetEquityWeight(params, approxMonthOffset);
          const deployed = deployDrawdownExitTranche(
            equities,
            bonds,
            undeployedCash,
            targetEqWeight,
            reentrySpreadMonthsRemaining,
          );
          equities = deployed.equities;
          bonds = deployed.bonds;
          undeployedCash = deployed.undeployedCash;
          reentrySpreadMonthsRemaining = deployed.nextRemaining;
          if (recordDailyTrade && deployed.deployedAmt > 0.01) {
            const trancheNum =
              params.drawdownExitSpreadMonths - reentrySpreadMonthsRemaining;
            recordDailyTrade(
              'buy',
              deployed.deployedAmt,
              'Re-Entry Tranche',
              `Re-entry spread ${trancheNum}/${params.drawdownExitSpreadMonths}`,
            );
          }
          if (reentrySpreadMonthsRemaining > 0) {
            reentrySpreadDaysUntilNext = 21;
          } else {
            if (useLocalPeak) {
              triggerLocalPeak = triggerClose;
              triggerLocalPeakDate = day.date;
              drawdownExitArmed = true;
            } else {
              drawdownExitArmed = triggerDrawdown > exitThreshold;
            }
          }
        }
      } else {
        if (!drawdownExitArmed && triggerDrawdown > exitThreshold) {
          drawdownExitArmed = true;
        }
        if (drawdownExitArmed && triggerDrawdown <= exitThreshold) {
          const exitAmt = equities + bonds;
          undeployedCash += exitAmt;
          equities = 0;
          bonds = 0;
          if (recordDailyTrade) {
            const dropPct = Math.round(Math.abs(params.drawdownExitDropPct) * 100);
            const ddPct = (triggerDrawdown * 100).toFixed(1);
            const triggerDetail = `${idxName} ${formatIndexNum(triggerClose)} vs ${idxName} ${refName} ${formatIndexNum(triggerAth)} (${triggerAthDate}) — ${ddPct}%, crossed -${dropPct}%`;
            if (exitAmt > 0.01) {
              recordDailyTrade(
                'sell',
                exitAmt,
                `${exitPrefix} (-${dropPct}%)${triggerSuffix}`,
                triggerDetail,
              );
            } else {
              recordDailyTrade(
                'wait',
                0,
                `Wait Window Started (-${dropPct}%)${triggerSuffix}`,
                `${triggerDetail}; waiting ${params.drawdownExitReentryMonths}m to buy`,
              );
            }
          }
          reentryDaysRemaining = Math.max(
            1,
            Math.round(params.drawdownExitReentryMonths * 21),
          );
          reentrySpreadMonthsRemaining = 0;
          reentrySpreadDaysUntilNext = 0;
          drawdownExitArmed = false;
        }
      }
    } else if (params.marketTimingStrategy === 'dip_buy_ath_sell') {
      const targetEqWeight = getTargetEquityWeight(params, approxMonthOffset);
      const updated = applyDipBuyAthSell(
        triggerClose,
        triggerAth,
        triggerAthDate,
        triggerDrawdown,
        targetEqWeight,
        equities,
        bonds,
        undeployedCash,
        dipBuyAthSellState,
        recordDailyTrade
          ? (type, amt, reason, detail) =>
              recordDailyTrade(type, amt, `${reason}${triggerSuffix}`, detail)
          : undefined,
        idxName,
        refName,
      );
      equities = updated.equities;
      bonds = updated.bonds;
      undeployedCash = updated.undeployedCash;
      dipBuyAthSellState = updated.state;
    }

    // Intra-month threshold rebalancing if not month-end
    if (!day.isMonthEnd && params.rebalanceMode === 'threshold' && equities + bonds > 1) {
      const targetEqWeight = getTargetEquityWeight(params, approxMonthOffset);
      if (Math.abs(equities / (equities + bonds) - targetEqWeight) > 0.05) {
        const rebalanced = rebalancePortfolio(equities, bonds, targetEqWeight);
        equities = rebalanced.equities;
        bonds = rebalanced.bonds;
      }
    }

    const totalRealDaily =
      (equities + bonds + cashReserve + undeployedCash) / cpiFactorDaily;
    if (totalRealDaily > realPeak) {
      realPeak = totalRealDaily;
    }
    const dailyPortfolioDd = realPeak > 0 ? totalRealDaily / realPeak - 1 : 0;
    if (totalRealDaily < minTotalReal) {
      minTotalReal = totalRealDaily;
    }
    if (dailyPortfolioDd < maxRealPortfolioDrawdown) {
      maxRealPortfolioDrawdown = dailyPortfolioDd;
    }
    if (monthOffset < 60 && localDrawdown < maxSp500DrawdownY1to5) {
      maxSp500DrawdownY1to5 = localDrawdown;
    }
    if (monthOffset < 120 && localDrawdown < maxSp500DrawdownY1to10) {
      maxSp500DrawdownY1to10 = localDrawdown;
    }

    if (day.isMonthEnd) {
      monthOffset += 1;
      dayInMonth = 0;

      const deployed = applyMonthlyDeployment(
        params,
        monthOffset,
        localDrawdown,
        equities,
        undeployedCash,
        tranchesTriggered,
        reentryDaysRemaining + reentrySpreadMonthsRemaining,
        recordDailyTrade,
      );
      equities = deployed.equities;
      undeployedCash = deployed.undeployedCash;
      tranchesTriggered = deployed.tranchesTriggered;

      const cashflowOut = applyMonthlyCashflowsAndRebalance({
        params,
        monthOffset,
        ym: day.ym,
        close: day.close,
        localDrawdown,
        equities,
        bonds,
        cashReserve,
        undeployedCash,
        accountBalances,
        nonRegAcb,
        ytdTaxableIncomeReal,
        realPeak,
        spendingScale,
      });

      equities = cashflowOut.equities;
      bonds = cashflowOut.bonds;
      cashReserve = cashflowOut.cashReserve;
      undeployedCash = cashflowOut.undeployedCash;
      accountBalances = cashflowOut.accountBalances;
      nonRegAcb = cashflowOut.nonRegAcb;
      ytdTaxableIncomeReal = cashflowOut.ytdTaxableIncomeReal;
      realPeak = cashflowOut.realPeak;
      spendingScale = cashflowOut.spendingScale;

      const snap = cashflowOut.snapshot;
      snapshots.push(snap);
      totalWithdrawnReal += snap.withdrawalReal;

      if (snap.totalReal < minTotalReal) {
        minTotalReal = snap.totalReal;
      }
      if (snap.portfolioRealDrawdown < maxRealPortfolioDrawdown) {
        maxRealPortfolioDrawdown = snap.portfolioRealDrawdown;
      }
      if (snap.portfolioRealDrawdown < -0.001) {
        currentUnderwater += 1;
        if (currentUnderwater > longestUnderwaterMonths) {
          longestUnderwaterMonths = currentUnderwater;
        }
      } else {
        currentUnderwater = 0;
      }

      if (cashflowOut.depleted && survived) {
        survived = false;
        depletionYear = snap.yearNumber;
      }
    }
  }

  const lastSnap = snapshots[snapshots.length - 1];
  const isPartial = monthOffset < targetMonths;

  return {
    startYm: startPoint.ym,
    startYear: startPoint.year,
    endYm: lastSnap.ym,
    yearsSimulated: Number((monthOffset / 12).toFixed(1)),
    isPartial,
    survived,
    depletionYear,
    startingTotalCad,
    startingInvestableCad,
    endingTotalNominal: lastSnap.totalNominal,
    endingTotalReal: lastSnap.totalReal,
    minTotalReal,
    maxRealPortfolioDrawdown,
    maxSp500DrawdownY1to5,
    maxSp500DrawdownY1to10,
    longestUnderwaterMonths,
    totalWithdrawnReal,
    snapshots,
    ...(transactions ? { transactions } : {}),
  };
}

export function simulateCohort(
  series: MonthlyPoint[],
  startIdx: number,
  params: SimulationParams,
  dailySeries?: DailyPoint[],
  options?: SimulateCohortOptions,
): CohortResult {
  if (params.simulationGranularity === 'daily' && dailySeries && dailySeries.length > 0) {
    return simulateCohortDaily(series, startIdx, params, dailySeries, options);
  }

  const startPoint = series[startIdx];
  const targetMonths = Math.max(12, Math.round(params.horizonYears * 12));
  const availableMonths = Math.max(0, series.length - 1 - startIdx);
  const simMonths = Math.min(targetMonths, availableMonths);
  const isPartial = simMonths < targetMonths;

  const initialBuckets = initPortfolioBuckets(params);
  let equities = initialBuckets.equities;
  let bonds = initialBuckets.bonds;
  let cashReserve = initialBuckets.cashReserve;
  let undeployedCash = initialBuckets.undeployedCash;
  let accountBalances = initAccountBalances(params);
  let nonRegAcb = initNonRegAcb(accountBalances.non_reg, params);
  let ytdTaxableIncomeReal = 0;

  const recordTx = Boolean(options?.recordTransactions);
  const transactions: TradeTransaction[] | undefined = recordTx ? [] : undefined;
  if (transactions && equities + bonds > 0.01) {
    const initAmt = equities + bonds;
    transactions.push({
      type: 'buy',
      date: startPoint.ym,
      ym: startPoint.ym,
      amountNominal: initAmt,
      amountReal: initAmt,
      sp500Close: startPoint.close,
      reason: getInitialBuyReason(params),
      detail: getInitialBuyDetail(params),
    });
  }

  const startingInvestableCad = getStartingInvestableCad(params);
  const startingTotalCad = startingInvestableCad + params.cashReserveCad;
  let realPeak = startingTotalCad;
  let localPeakSp500 = startPoint.close;
  let spendingScale = 1.0;
  let tranchesTriggered = 0;
  let reentryMonthsRemaining = 0;
  let reentrySpreadRemaining = 0;
  const nasdaqLookup = options?.nasdaqLookup;
  const startNdxPt = nasdaqLookup?.monthlyByYm.get(startPoint.ym);
  const useStartNdxTrigger =
    params.athTriggerIndex === 'nasdaq' && Boolean(startNdxPt);
  const startTriggerClose =
    useStartNdxTrigger && startNdxPt ? startNdxPt.close : startPoint.close;
  let triggerLocalPeak = startTriggerClose;
  let triggerLocalPeakDate = startPoint.ym;
  const useLocalPeak = params.drawdownReference === 'local_peak';
  const startTriggerAth = useLocalPeak
    ? startTriggerClose
    : useStartNdxTrigger && startNdxPt
      ? startNdxPt.ath
      : startPoint.ath;
  const startTriggerAthDate = useLocalPeak
    ? startPoint.ym
    : useStartNdxTrigger && startNdxPt
      ? startNdxPt.athDate
      : startPoint.athDate;
  const startTriggerDrawdown =
    useStartNdxTrigger && startNdxPt
      ? startNdxPt.marketDrawdown
      : startPoint.marketDrawdown;

  let drawdownExitArmed = useLocalPeak
    ? true
    : startTriggerDrawdown > getDrawdownExitThreshold(params);
  let dipBuyAthSellState = createInitialDipBuyAthSellState(
    startTriggerAth,
    startTriggerAthDate,
  );

  let survived = true;
  let depletionYear: number | null = null;
  let minTotalReal = startingTotalCad;
  let maxRealPortfolioDrawdown = 0;
  let maxSp500DrawdownY1to5 = 0;
  let maxSp500DrawdownY1to10 = 0;
  let currentUnderwater = 0;
  let longestUnderwaterMonths = 0;
  let totalWithdrawnReal = 0;

  const snapshots: MonthlySnapshot[] = [
    {
      monthIndex: 0,
      yearNumber: 0,
      ym: startPoint.ym,
      equitiesNominal: equities,
      bondsNominal: bonds,
      cashReserveNominal: cashReserve,
      undeployedCashNominal: undeployedCash,
      totalNominal: startingTotalCad,
      nonRegNominal: accountBalances.non_reg,
      tfsaNominal: accountBalances.tfsa,
      rrspNominal: accountBalances.rrsp,
      annualExpenseNominal: params.annualSpendingCad,
      equitiesReal: equities,
      bondsReal: bonds,
      cashReserveReal: cashReserve,
      undeployedCashReal: undeployedCash,
      totalReal: startingTotalCad,
      nonRegReal: accountBalances.non_reg,
      tfsaReal: accountBalances.tfsa,
      rrspReal: accountBalances.rrsp,
      annualExpenseReal: params.annualSpendingCad,
      withdrawalNominal: 0,
      withdrawalReal: 0,
      fundingSource: 'portfolio',
      sp500Close: startPoint.close,
      sp500Drawdown: 0,
      portfolioRealDrawdown: 0,
    },
  ];

  for (let m = 1; m <= simMonths; m += 1) {
    const point = series[startIdx + m];
    const cpiFactor = Math.pow(1 + params.inflationRate, m / 12);
    const out = stepSingleMonth({
      monthOffset: m,
      point,
      localPeakSp500,
      triggerLocalPeak,
      triggerLocalPeakDate,
      equities,
      bonds,
      cashReserve,
      undeployedCash,
      accountBalances,
      nonRegAcb,
      ytdTaxableIncomeReal,
      realPeak,
      spendingScale,
      tranchesTriggered,
      reentryMonthsRemaining,
      reentrySpreadRemaining,
      drawdownExitArmed,
      dipBuyAthSellState,
      params,
      nasdaqLookup,
      onTrade: transactions
        ? (type, amountNominal, reason, detail) => {
            if (type !== 'wait' && amountNominal <= 0.01) return;
            transactions.push({
              type,
              date: point.ym,
              ym: point.ym,
              amountNominal,
              amountReal: amountNominal / cpiFactor,
              sp500Close: point.close,
              reason,
              ...(detail ? { detail } : {}),
            });
          }
        : undefined,
    });

    equities = out.equities;
    bonds = out.bonds;
    cashReserve = out.cashReserve;
    undeployedCash = out.undeployedCash;
    accountBalances = out.accountBalances;
    nonRegAcb = out.nonRegAcb;
    ytdTaxableIncomeReal = out.ytdTaxableIncomeReal;
    realPeak = out.realPeak;
    localPeakSp500 = out.localPeakSp500;
    triggerLocalPeak = out.triggerLocalPeak;
    triggerLocalPeakDate = out.triggerLocalPeakDate;
    spendingScale = out.spendingScale;
    tranchesTriggered = out.tranchesTriggered;
    reentryMonthsRemaining = out.reentryMonthsRemaining;
    reentrySpreadRemaining = out.reentrySpreadRemaining;
    drawdownExitArmed = out.drawdownExitArmed;
    dipBuyAthSellState = out.dipBuyAthSellState;

    const snap = out.snapshot;
    snapshots.push(snap);
    totalWithdrawnReal += snap.withdrawalReal;

    if (snap.totalReal < minTotalReal) {
      minTotalReal = snap.totalReal;
    }
    if (snap.portfolioRealDrawdown < maxRealPortfolioDrawdown) {
      maxRealPortfolioDrawdown = snap.portfolioRealDrawdown;
    }
    if (m <= 60 && snap.sp500Drawdown < maxSp500DrawdownY1to5) {
      maxSp500DrawdownY1to5 = snap.sp500Drawdown;
    }
    if (m <= 120 && snap.sp500Drawdown < maxSp500DrawdownY1to10) {
      maxSp500DrawdownY1to10 = snap.sp500Drawdown;
    }
    if (snap.portfolioRealDrawdown < -0.001) {
      currentUnderwater += 1;
      if (currentUnderwater > longestUnderwaterMonths) {
        longestUnderwaterMonths = currentUnderwater;
      }
    } else {
      currentUnderwater = 0;
    }

    if (out.depleted && survived) {
      survived = false;
      depletionYear = snap.yearNumber;
    }
  }

  const lastSnap = snapshots[snapshots.length - 1];

  return {
    startYm: startPoint.ym,
    startYear: startPoint.year,
    endYm: lastSnap.ym,
    yearsSimulated: Number((simMonths / 12).toFixed(1)),
    isPartial,
    survived,
    depletionYear,
    startingTotalCad,
    startingInvestableCad,
    endingTotalNominal: lastSnap.totalNominal,
    endingTotalReal: lastSnap.totalReal,
    minTotalReal,
    maxRealPortfolioDrawdown,
    maxSp500DrawdownY1to5,
    maxSp500DrawdownY1to10,
    longestUnderwaterMonths,
    totalWithdrawnReal,
    snapshots,
    ...(transactions ? { transactions } : {}),
  };
}

export function runHistoricalGauntlet(
  series: MonthlyPoint[],
  params: SimulationParams,
  dailySeries?: DailyPoint[],
  nasdaqLookup?: NasdaqLookup,
): GauntletSummary {
  const completeCohorts: CohortResult[] = [];
  const partialCohorts: CohortResult[] = [];

  // Sample January of each year (or first month of 1928) so each calendar year is represented once
  const seenYears = new Set<number>();
  for (let i = 0; i < series.length - 12; i += 1) {
    const pt = series[i];
    if (pt.year < 1928) continue;
    if (seenYears.has(pt.year)) continue;
    seenYears.add(pt.year);

    const result = simulateCohort(series, i, params, dailySeries, { nasdaqLookup });
    if (result.isPartial) {
      partialCohorts.push(result);
    } else {
      completeCohorts.push(result);
    }
  }

  const survivalCount = completeCohorts.filter((c) => c.survived).length;
  const totalCompleteCount = completeCohorts.length;
  const survivalRate = totalCompleteCount > 0 ? survivalCount / totalCompleteCount : 0;

  const sortedReal = completeCohorts
    .map((c) => c.endingTotalReal)
    .sort((a, b) => a - b);
  const sortedNominal = completeCohorts
    .map((c) => c.endingTotalNominal)
    .sort((a, b) => a - b);

  const failedYears = completeCohorts
    .map((c) => c.depletionYear)
    .filter((y): y is number => y !== null);

  return {
    completeCohorts,
    partialCohorts,
    survivalCount,
    totalCompleteCount,
    survivalRate,
    medianEndingReal: percentile(sortedReal, 0.5),
    p10EndingReal: percentile(sortedReal, 0.1),
    worstEndingReal: sortedReal[0] ?? 0,
    medianEndingNominal: percentile(sortedNominal, 0.5),
    p10EndingNominal: percentile(sortedNominal, 0.1),
    worstEndingNominal: sortedNominal[0] ?? 0,
    worstDepletionYear: failedYears.length > 0 ? Math.min(...failedYears) : null,
  };
}

export interface StrategyPresetDefinition {
  id: string;
  label: string;
  description: string;
  patch: Partial<SimulationParams>;
}

export const STRATEGY_PRESETS: StrategyPresetDefinition[] = [
  {
    id: 'lump_fixed',
    label: 'Lump Sum + Fixed',
    description: '100% immediate deployment; fixed inflation-adjusted spending; cash reserve as last-resort backstop.',
    patch: {
      deploymentStrategy: 'lump_sum',
      withdrawalStrategy: 'fixed',
      cashReserveMode: 'dynamic_bucket',
      marketTimingStrategy: 'buy_and_hold',
    },
  },
  {
    id: 'dca_fixed',
    label: '24-Mo DCA + Fixed',
    description: 'Equity sleeve deployed over 24 months; fixed inflation-adjusted spending.',
    patch: {
      deploymentStrategy: 'dca',
      dcaMonths: 24,
      withdrawalStrategy: 'fixed',
      cashReserveMode: 'dynamic_bucket',
      marketTimingStrategy: 'buy_and_hold',
    },
  },
  {
    id: 'spend_first',
    label: 'Spend 5-Yr Cash First',
    description: 'Lump Sum investable pool compounds untouched in Years 1–5 while spending down the cash reserve.',
    patch: {
      deploymentStrategy: 'lump_sum',
      withdrawalStrategy: 'fixed',
      cashReserveMode: 'spend_first',
      marketTimingStrategy: 'buy_and_hold',
    },
  },
  {
    id: 'cash_bucket_shield',
    label: '5-Yr Volatility Bucket',
    description: 'Lump Sum + draw from cash reserve when S&P 500 is down ≥10% from peak; refill on recovery.',
    patch: {
      deploymentStrategy: 'lump_sum',
      withdrawalStrategy: 'cash_bucket',
      cashReserveMode: 'dynamic_bucket',
      marketTimingStrategy: 'buy_and_hold',
    },
  },
  {
    id: 'glidepath_guardrails',
    label: 'Glidepath + Bucket & Guardrails',
    description: 'Start defensive (40%→75% over 10y) + Volatility Cash Bucket + 15% Bear-Market Guardrails.',
    patch: {
      deploymentStrategy: 'glidepath',
      withdrawalStrategy: 'cash_bucket_guardrails',
      cashReserveMode: 'dynamic_bucket',
      marketTimingStrategy: 'buy_and_hold',
    },
  },
  {
    id: 'drawdown_exit',
    label: 'Sell -10% ATH → Timed Re-Entry',
    description: 'Sell all equities & bonds on a -10% S&P 500 ATH drop; sit in cash and buy back after N months.',
    patch: {
      deploymentStrategy: 'lump_sum',
      withdrawalStrategy: 'fixed',
      cashReserveMode: 'dynamic_bucket',
      marketTimingStrategy: 'drawdown_exit',
    },
  },
  {
    id: 'dip_buy_ath_sell',
    label: 'Dip Buy (-15/-30/-40) → ATH Sell (+15/+30/+40)',
    description: 'Sit in cash; buy 20%/40%/40% at -15%/-30%/-40% from ATH; sell 20%/30%/all at +15%/+30%/+40% above prior ATH.',
    patch: {
      deploymentStrategy: 'lump_sum',
      withdrawalStrategy: 'fixed',
      cashReserveMode: 'dynamic_bucket',
      marketTimingStrategy: 'dip_buy_ath_sell',
    },
  },
];

export function compareStrategies(
  series: MonthlyPoint[],
  baseParams: SimulationParams,
  dailySeries?: DailyPoint[],
  nasdaqLookup?: NasdaqLookup,
): StrategyComparisonRow[] {
  return STRATEGY_PRESETS.map((preset) => {
    const gauntlet = runHistoricalGauntlet(
      series,
      {
        ...baseParams,
        ...preset.patch,
      },
      dailySeries,
      nasdaqLookup,
    );
    const drawdowns = gauntlet.completeCohorts
      .map((c) => c.maxRealPortfolioDrawdown)
      .sort((a, b) => a - b);

    const dropPctLabel = Math.round(baseParams.drawdownExitDropPct * 100);
    const spreadSuffix =
      baseParams.drawdownExitSpreadMonths > 1
        ? ` (${baseParams.drawdownExitSpreadMonths}m spread)`
        : '';
    const label =
      preset.id === 'drawdown_exit'
        ? `Sell -${dropPctLabel}% ATH → ${baseParams.drawdownExitReentryMonths}-Mo Re-Entry${spreadSuffix}`
        : preset.label;

    return {
      id: preset.id,
      label,
      description: preset.description,
      survivalRate: gauntlet.survivalRate,
      survivalCount: gauntlet.survivalCount,
      totalCompleteCount: gauntlet.totalCompleteCount,
      medianEndingReal: gauntlet.medianEndingReal,
      p10EndingReal: gauntlet.p10EndingReal,
      worstEndingReal: gauntlet.worstEndingReal,
      worstDepletionYear: gauntlet.worstDepletionYear,
      medianMaxDrawdown: percentile(drawdowns, 0.5),
    };
  });
}

function formatDeploymentLabel(
  deploymentStrategy: DeploymentStrategy,
  baseParams: SimulationParams,
): string {
  switch (deploymentStrategy) {
    case 'lump_sum':
      return 'Lump Sum';
    case 'all_cash':
      return '100% Cash (Day 1)';
    case 'dca':
      return `DCA (${baseParams.dcaMonths}m)`;
    case 'drawdown_tranches':
      return `DCA + Dip Accel (${Math.round(baseParams.drawdownTranchesInitialPct * 100)}% init, ${baseParams.dcaMonths}m)`;
    case 'glidepath':
      return `Glidepath (${Math.round(baseParams.glidepathStartEquity * 100)}%→${Math.round(baseParams.equityTargetPct * 100)}%, ${baseParams.glidepathYears}y)`;
  }
}

function formatMarketTimingLabel(
  marketTimingStrategy: MarketTimingStrategy,
  baseParams: SimulationParams,
): string {
  switch (marketTimingStrategy) {
    case 'buy_and_hold':
      return 'Buy & Hold';
    case 'drawdown_exit': {
      const dropPctLabel = Math.round(baseParams.drawdownExitDropPct * 100);
      const spreadPart =
        baseParams.drawdownExitSpreadMonths > 1
          ? `/${baseParams.drawdownExitSpreadMonths}m spread`
          : '';
      return `Sell -${dropPctLabel}% ATH (${baseParams.drawdownExitReentryMonths}m${spreadPart})`;
    }
    case 'dip_buy_ath_sell':
      return 'Dip Buy (-15/-30/-40%) → ATH Sell (+15/+30/+40%)';
  }
}

export function buildDeploymentCombinationConfigs(
  baseParams: SimulationParams,
): DeploymentCombinationConfig[] {
  const deployments: DeploymentStrategy[] = [
    'lump_sum',
    'all_cash',
    'dca',
    'drawdown_tranches',
    'glidepath',
  ];
  const timings: MarketTimingStrategy[] = ['buy_and_hold', 'drawdown_exit'];

  const configs: DeploymentCombinationConfig[] = [];
  for (const marketTimingStrategy of timings) {
    for (const deploymentStrategy of deployments) {
      configs.push({
        id: `${deploymentStrategy}__${marketTimingStrategy}`,
        label: `${formatDeploymentLabel(deploymentStrategy, baseParams)} + ${formatMarketTimingLabel(marketTimingStrategy, baseParams)}`,
        deploymentStrategy,
        marketTimingStrategy,
        params: {
          ...baseParams,
          deploymentStrategy,
          marketTimingStrategy,
        },
      });
    }
  }

  configs.push({
    id: 'dip_buy_ath_sell',
    label: formatMarketTimingLabel('dip_buy_ath_sell', baseParams),
    deploymentStrategy: 'lump_sum',
    marketTimingStrategy: 'dip_buy_ath_sell',
    params: {
      ...baseParams,
      deploymentStrategy: 'lump_sum',
      marketTimingStrategy: 'dip_buy_ath_sell',
    },
  });

  return configs;
}

export function getAvailableStartYears(series: MonthlyPoint[]): number[] {
  const years: number[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < series.length - 12; i += 1) {
    const pt = series[i];
    if (pt.year < 1928) continue;
    if (seen.has(pt.year)) continue;
    seen.add(pt.year);
    years.push(pt.year);
  }
  return years;
}

function findStartIndexForYear(series: MonthlyPoint[], year: number): number {
  const exact = series.findIndex((p) => p.year === year);
  if (exact >= 0) return exact;
  const after = series.findIndex((p) => p.year >= year);
  return after >= 0 ? after : 0;
}

export function evaluateStrategiesForYear(
  series: MonthlyPoint[],
  year: number,
  baseParams: SimulationParams,
  dailySeries?: DailyPoint[],
  nasdaqLookup?: NasdaqLookup,
): YearStrategySummary {
  const startIdx = findStartIndexForYear(series, year);
  const startPt = series[startIdx];
  const configs = buildDeploymentCombinationConfigs(baseParams);

  const results: YearStrategyResult[] = configs.map((cfg) => {
    const cohort = simulateCohort(series, startIdx, cfg.params, dailySeries, {
      nasdaqLookup,
    });
    return {
      id: cfg.id,
      label: cfg.label,
      deploymentStrategy: cfg.deploymentStrategy,
      marketTimingStrategy: cfg.marketTimingStrategy,
      startYm: cohort.startYm,
      endYm: cohort.endYm,
      yearsSimulated: cohort.yearsSimulated,
      isPartial: cohort.isPartial,
      survived: cohort.survived,
      depletionYear: cohort.depletionYear,
      endingTotalReal: cohort.endingTotalReal,
      endingTotalNominal: cohort.endingTotalNominal,
      minTotalReal: cohort.minTotalReal,
      maxRealPortfolioDrawdown: cohort.maxRealPortfolioDrawdown,
      longestUnderwaterMonths: cohort.longestUnderwaterMonths,
    };
  });

  const surviving = results
    .filter((r) => r.survived)
    .sort((a, b) => {
      if (b.endingTotalReal !== a.endingTotalReal) {
        return b.endingTotalReal - a.endingTotalReal;
      }
      if (b.minTotalReal !== a.minTotalReal) {
        return b.minTotalReal - a.minTotalReal;
      }
      return b.maxRealPortfolioDrawdown - a.maxRealPortfolioDrawdown;
    });

  const depleted = results
    .filter((r) => !r.survived)
    .sort((a, b) => {
      const aYear = a.depletionYear ?? -1;
      const bYear = b.depletionYear ?? -1;
      if (bYear !== aYear) {
        return bYear - aYear;
      }
      return b.maxRealPortfolioDrawdown - a.maxRealPortfolioDrawdown;
    });

  const sample = results[0];
  return {
    year: startPt.year,
    startYm: sample?.startYm ?? startPt.ym,
    endYm: sample?.endYm ?? startPt.ym,
    eraLabel: describeHistoricalEra(startPt.year, startPt.ym),
    yearsSimulated: sample?.yearsSimulated ?? 0,
    isPartial: sample?.isPartial ?? false,
    totalCount: results.length,
    survivedCount: surviving.length,
    bestStrategy: surviving[0] ?? null,
    surviving,
    depleted,
  };
}

