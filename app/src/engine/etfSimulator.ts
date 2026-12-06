import { getStartingInvestableCad } from './simulator';
import type {
  EtfAllocationMix,
  EtfBacktestResult,
  EtfMonthlySnapshot,
  MonthlyEtfPoint,
  MonthlyPoint,
  RawEtfFile,
  SimulationParams,
} from './types';

export const ETF_ALLOCATION_PRESETS: EtfAllocationMix[] = [
  {
    id: 'sp500_only',
    label: '100% S&P 500',
    sp500Weight: 1.0,
    xeiWeight: 0,
    vcnWeight: 0,
  },
  {
    id: 'sp60_vcn40',
    label: '60% S&P 500 / 40% VCN',
    sp500Weight: 0.6,
    xeiWeight: 0,
    vcnWeight: 0.4,
  },
  {
    id: 'sp60_xei40',
    label: '60% S&P 500 / 40% XEI',
    sp500Weight: 0.6,
    xeiWeight: 0.4,
    vcnWeight: 0,
  },
  {
    id: 'balanced_50_25_25',
    label: '50% S&P / 25% XEI / 25% VCN',
    sp500Weight: 0.5,
    xeiWeight: 0.25,
    vcnWeight: 0.25,
  },
  {
    id: 'xei_only',
    label: '100% XEI.TO (CA High Div)',
    sp500Weight: 0,
    xeiWeight: 1.0,
    vcnWeight: 0,
  },
  {
    id: 'vcn_only',
    label: '100% VCN.TO (CA All Cap)',
    sp500Weight: 0,
    xeiWeight: 0,
    vcnWeight: 1.0,
  },
];

export const ETF_WINDOW_PRESETS = [
  { ym: '2013-09', label: '2013-09 — Full 3-Way Overlap (~13.2 yrs)' },
  { ym: '2015-01', label: '2015-01 — 2015 TSX Oil Slump (~11.9 yrs)' },
  { ym: '2020-02', label: '2020-02 — COVID-19 Crash (~6.8 yrs)' },
  { ym: '2022-01', label: '2022-01 — 2022 Rate-Hike Bear (~4.8 yrs)' },
];

export function buildMonthlyEtfSeries(raw: RawEtfFile): MonthlyEtfPoint[] {
  const monthEndMap = new Map<string, { d: string; c: number; adj: number }>();
  for (const row of raw.data) {
    if (
      !row.d ||
      !Number.isFinite(row.c) ||
      !Number.isFinite(row.adj) ||
      row.c <= 0 ||
      row.adj <= 0
    ) {
      continue;
    }
    const ym = row.d.slice(0, 7);
    const existing = monthEndMap.get(ym);
    if (!existing || row.d > existing.d) {
      monthEndMap.set(ym, row);
    }
  }

  const divMonthMap = new Map<string, number>();
  for (const div of raw.dividends) {
    if (!div.d || !Number.isFinite(div.v) || div.v <= 0) continue;
    const ym = div.d.slice(0, 7);
    divMonthMap.set(ym, (divMonthMap.get(ym) ?? 0) + div.v);
  }

  const sorted = Array.from(monthEndMap.entries()).sort((a, b) =>
    a[0].localeCompare(b[0]),
  );

  const out: MonthlyEtfPoint[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const [ym, entry] = sorted[i];
    const year = Number(ym.slice(0, 4));
    const month = Number(ym.slice(5, 7));
    const prevClose = i > 0 ? out[i - 1].close : entry.c;
    const prevAdj = i > 0 ? out[i - 1].adjClose : entry.adj;
    const priceReturn = i > 0 ? entry.c / prevClose - 1 : 0;
    const totalReturn = i > 0 ? entry.adj / prevAdj - 1 : 0;
    const dividendSum = divMonthMap.get(ym) ?? 0;
    const monthlyDivYield = i > 0 && prevClose > 0 ? dividendSum / prevClose : 0;

    out.push({
      ym,
      year,
      month,
      close: entry.c,
      adjClose: entry.adj,
      priceReturn,
      totalReturn,
      dividendSum,
      monthlyDivYield,
    });
  }

  return out;
}

export function normalizeMix(mix: EtfAllocationMix): EtfAllocationMix {
  const sum =
    Math.max(0, mix.sp500Weight) +
    Math.max(0, mix.xeiWeight) +
    Math.max(0, mix.vcnWeight);
  if (sum <= 0) {
    return { ...mix, sp500Weight: 1, xeiWeight: 0, vcnWeight: 0 };
  }
  return {
    ...mix,
    sp500Weight: Math.max(0, mix.sp500Weight) / sum,
    xeiWeight: Math.max(0, mix.xeiWeight) / sum,
    vcnWeight: Math.max(0, mix.vcnWeight) / sum,
  };
}

export function simulateEtfAllocation(
  sp500Series: MonthlyPoint[],
  xeiSeries: MonthlyEtfPoint[],
  vcnSeries: MonthlyEtfPoint[],
  startYm: string,
  params: SimulationParams,
  rawMix: EtfAllocationMix,
): EtfBacktestResult {
  const mix = normalizeMix(rawMix);

  const spMap = new Map(sp500Series.map((p) => [p.ym, p]));
  const xeiMap = new Map(xeiSeries.map((p) => [p.ym, p]));
  const vcnMap = new Map(vcnSeries.map((p) => [p.ym, p]));

  const commonYms = vcnSeries
    .map((p) => p.ym)
    .filter((ym) => ym >= startYm && spMap.has(ym) && xeiMap.has(ym))
    .sort((a, b) => a.localeCompare(b));

  const investableCad = getStartingInvestableCad(params);
  const startingTotalCad = investableCad + params.cashReserveCad;

  if (commonYms.length < 2) {
    return {
      mix,
      startYm,
      endYm: startYm,
      yearsSimulated: 0,
      survived: true,
      depletionYear: null,
      startingTotalCad,
      endingTotalNominal: startingTotalCad,
      endingTotalReal: startingTotalCad,
      minTotalReal: startingTotalCad,
      maxRealPortfolioDrawdown: 0,
      totalDividendsReal: 0,
      totalDividendsAppliedReal: 0,
      totalSpendingReal: 0,
      dividendCoveragePct: 0,
      avgAnnualDividendYield: 0,
      cagrTotalReturn: 0,
      forcedBearSalesReal: 0,
      snapshots: [],
    };
  }

  const targetEqWeight = params.equityTargetPct;
  const initEqTotal = investableCad * targetEqWeight;
  let eqSp500 = initEqTotal * mix.sp500Weight;
  let eqXei = initEqTotal * mix.xeiWeight;
  let eqVcn = initEqTotal * mix.vcnWeight;
  let bonds = investableCad * (1 - targetEqWeight);
  let cashReserve = params.cashReserveCad;

  let realPeak = startingTotalCad;
  let minTotalReal = startingTotalCad;
  let maxRealPortfolioDrawdown = 0;
  let totalDividendsReal = 0;
  let totalDividendsAppliedReal = 0;
  let totalSpendingReal = 0;
  let forcedBearSalesReal = 0;
  let sumAnnualizedYieldPoints = 0;

  let equityTrIndex = 1;
  let equityTrPeak = 1;
  let survived = true;
  let depletionYear: number | null = null;
  let spendingScale = 1.0;

  const snapshots: EtfMonthlySnapshot[] = [
    {
      monthIndex: 0,
      yearNumber: 0,
      ym: commonYms[0],
      totalNominal: startingTotalCad,
      totalReal: startingTotalCad,
      cashReserveReal: cashReserve,
      equitiesReal: initEqTotal,
      bondsReal: bonds,
      dividendsReal: 0,
      spendingReal: 0,
      equityDrawdown: 0,
    },
  ];

  const monthlyMerFactor = 1 - Math.max(0, params.mer) / 12;
  const monthlySpDivYield = Math.max(0, params.dividendYield) / 12;
  const monthlyBondReturn =
    Math.pow(1 + Math.max(-0.5, params.bondYield), 1 / 12) * monthlyMerFactor - 1;
  const monthlyCashReturn = Math.pow(1 + Math.max(0, params.cashYield), 1 / 12) - 1;

  for (let m = 1; m < commonYms.length; m += 1) {
    const ym = commonYms[m];
    const spPt = spMap.get(ym)!;
    const xeiPt = xeiMap.get(ym)!;
    const vcnPt = vcnMap.get(ym)!;

    // 1. Track cumulative equity sleeve total return index (for drawdown shield & CAGR)
    const spMonthlyTr =
      (1 + spPt.priceReturn) * (1 + monthlySpDivYield) * monthlyMerFactor - 1;
    const xeiMonthlyTr = xeiPt.totalReturn;
    const vcnMonthlyTr = vcnPt.totalReturn;
    const blendedTr =
      mix.sp500Weight * spMonthlyTr +
      mix.xeiWeight * xeiMonthlyTr +
      mix.vcnWeight * vcnMonthlyTr;

    equityTrIndex *= 1 + blendedTr;
    if (equityTrIndex > equityTrPeak) {
      equityTrPeak = equityTrIndex;
    }
    const equityDrawdown = equityTrPeak > 0 ? equityTrIndex / equityTrPeak - 1 : 0;

    // 2. Collect real cash dividends & apply price appreciation separately
    const divSp500 = eqSp500 * monthlySpDivYield;
    const divXei = eqXei * xeiPt.monthlyDivYield;
    const divVcn = eqVcn * vcnPt.monthlyDivYield;
    const cashDividends = Math.max(0, divSp500 + divXei + divVcn);

    const eqBeforeReturn = eqSp500 + eqXei + eqVcn;
    if (eqBeforeReturn > 1) {
      sumAnnualizedYieldPoints += (cashDividends / eqBeforeReturn) * 12;
    }

    eqSp500 = Math.max(0, eqSp500 * (1 + spPt.priceReturn) * monthlyMerFactor);
    eqXei = Math.max(0, eqXei * (1 + xeiPt.priceReturn));
    eqVcn = Math.max(0, eqVcn * (1 + vcnPt.priceReturn));
    bonds = Math.max(0, bonds * (1 + monthlyBondReturn));
    cashReserve = Math.max(0, cashReserve * (1 + monthlyCashReturn));

    // 3. Inflation & spending requirement
    const cpiFactor = Math.pow(1 + params.inflationRate, m / 12);
    const yearNumber = Math.ceil(m / 12);

    if (
      (params.withdrawalStrategy === 'guardrails' ||
        params.withdrawalStrategy === 'cash_bucket_guardrails') &&
      m > 12 &&
      m % 12 === 1
    ) {
      const currentRealTotal =
        (eqSp500 + eqXei + eqVcn + bonds + cashReserve + cashDividends) / cpiFactor;
      if (currentRealTotal < startingTotalCad * 0.8) {
        spendingScale = Math.max(1 - params.guardrailCutPct, 0.7);
      } else if (currentRealTotal > startingTotalCad * 1.15) {
        spendingScale = 1.05;
      } else {
        spendingScale = 1.0;
      }
    }

    const grossSpendNominal =
      (params.annualSpendingCad / 12) * cpiFactor * spendingScale;
    const cppOasOffsetNominal =
      yearNumber >= params.cppOasStartYear
        ? (params.cppOasAnnualCad / 12) * cpiFactor
        : 0;
    const netNeededNominal = Math.max(0, grossSpendNominal - cppOasOffsetNominal);

    // 4. Use cash dividends first toward spending; reinvest any surplus
    const effectiveTax = Math.min(0.45, Math.max(0, params.taxDrag));
    const afterTaxDivs = cashDividends * (1 - effectiveTax);
    const divsAppliedNet = Math.min(netNeededNominal, afterTaxDivs);
    const excessNetDivs = Math.max(0, afterTaxDivs - divsAppliedNet);
    const excessGrossDivs =
      effectiveTax < 1 ? excessNetDivs / (1 - effectiveTax) : excessNetDivs;

    if (excessGrossDivs > 0.01) {
      eqSp500 += excessGrossDivs * mix.sp500Weight;
      eqXei += excessGrossDivs * mix.xeiWeight;
      eqVcn += excessGrossDivs * mix.vcnWeight;
    }

    const remainingNeed = Math.max(0, netNeededNominal - divsAppliedNet);

    const drawInvestable = (netAmt: number): number => {
      const grossReq = netAmt / (1 - effectiveTax);
      const eqTotal = eqSp500 + eqXei + eqVcn;
      const available = eqTotal + bonds;
      if (available <= 0.01) return 0;
      const taken = Math.min(available, grossReq);
      const ratio = taken / available;
      if (equityDrawdown <= -0.1) {
        forcedBearSalesReal += (eqTotal * ratio) / cpiFactor;
      }
      eqSp500 *= 1 - ratio;
      eqXei *= 1 - ratio;
      eqVcn *= 1 - ratio;
      bonds *= 1 - ratio;
      return taken * (1 - effectiveTax);
    };

    if (remainingNeed > 0.01) {
      const useReserve =
        cashReserve > 0.01 &&
        (params.cashReserveMode === 'spend_first' ||
          ((params.withdrawalStrategy === 'cash_bucket' ||
            params.withdrawalStrategy === 'cash_bucket_guardrails') &&
            equityDrawdown <= params.bucketDrawdownThreshold));

      if (useReserve) {
        const fromCash = Math.min(cashReserve, remainingNeed);
        cashReserve -= fromCash;
        const left = remainingNeed - fromCash;
        if (left > 0.01) {
          const fromPort = drawInvestable(left);
          if (fromCash + fromPort + 1 < remainingNeed && survived) {
            survived = false;
            depletionYear = yearNumber;
          }
        }
      } else {
        const fromPort = drawInvestable(remainingNeed);
        const left = remainingNeed - fromPort;
        if (left > 0.01) {
          if (cashReserve > 0.01) {
            const fromCash = Math.min(cashReserve, left);
            cashReserve -= fromCash;
            if (fromPort + fromCash + 1 < remainingNeed && survived) {
              survived = false;
              depletionYear = yearNumber;
            }
          } else if (survived) {
            survived = false;
            depletionYear = yearNumber;
          }
        }
      }
    }

    // 5. Optional Cash Reserve Refill on healthy market recovery
    const targetCashNominal = params.cashReserveCad * cpiFactor;
    if (
      params.cashReserveMode === 'dynamic_bucket' &&
      (params.withdrawalStrategy === 'cash_bucket' ||
        params.withdrawalStrategy === 'cash_bucket_guardrails') &&
      equityDrawdown >= -0.03 &&
      cashReserve < targetCashNominal
    ) {
      const eqTotal = eqSp500 + eqXei + eqVcn;
      const available = eqTotal + bonds;
      if (available > 1) {
        const shortfall = targetCashNominal - cashReserve;
        const stepRefill = Math.min(
          shortfall,
          targetCashNominal / 36,
          available * 0.25,
        );
        const ratio = stepRefill / available;
        eqSp500 *= 1 - ratio;
        eqXei *= 1 - ratio;
        eqVcn *= 1 - ratio;
        bonds *= 1 - ratio;
        cashReserve += stepRefill;
      }
    }

    // 6. Rebalancing
    const eqTotal = eqSp500 + eqXei + eqVcn;
    const activeInvestable = eqTotal + bonds;
    if (activeInvestable > 1) {
      const shouldRebalance =
        (params.rebalanceMode === 'annual' && m % 12 === 0) ||
        (params.rebalanceMode === 'threshold' &&
          Math.abs(eqTotal / activeInvestable - targetEqWeight) > 0.05);

      if (shouldRebalance) {
        const nextEq = activeInvestable * targetEqWeight;
        eqSp500 = nextEq * mix.sp500Weight;
        eqXei = nextEq * mix.xeiWeight;
        eqVcn = nextEq * mix.vcnWeight;
        bonds = activeInvestable * (1 - targetEqWeight);
      }
    }

    const totalNominal = eqSp500 + eqXei + eqVcn + bonds + cashReserve;
    const totalReal = totalNominal / cpiFactor;
    if (totalReal > realPeak) realPeak = totalReal;
    if (totalReal < minTotalReal) minTotalReal = totalReal;
    const portDd = realPeak > 0 ? totalReal / realPeak - 1 : 0;
    if (portDd < maxRealPortfolioDrawdown) {
      maxRealPortfolioDrawdown = portDd;
    }

    totalDividendsReal += cashDividends / cpiFactor;
    totalDividendsAppliedReal += divsAppliedNet / cpiFactor;
    totalSpendingReal += netNeededNominal / cpiFactor;

    snapshots.push({
      monthIndex: m,
      yearNumber,
      ym,
      totalNominal,
      totalReal,
      cashReserveReal: cashReserve / cpiFactor,
      equitiesReal: (eqSp500 + eqXei + eqVcn) / cpiFactor,
      bondsReal: bonds / cpiFactor,
      dividendsReal: cashDividends / cpiFactor,
      spendingReal: netNeededNominal / cpiFactor,
      equityDrawdown,
    });
  }

  const monthsSimulated = commonYms.length - 1;
  const yearsSimulated = Number((monthsSimulated / 12).toFixed(1));
  const lastSnap = snapshots[snapshots.length - 1];
  const cagrTotalReturn =
    monthsSimulated > 0
      ? Math.pow(equityTrIndex, 12 / monthsSimulated) - 1
      : 0;

  return {
    mix,
    startYm: commonYms[0],
    endYm: commonYms[commonYms.length - 1],
    yearsSimulated,
    survived,
    depletionYear,
    startingTotalCad,
    endingTotalNominal: lastSnap.totalNominal,
    endingTotalReal: lastSnap.totalReal,
    minTotalReal,
    maxRealPortfolioDrawdown,
    totalDividendsReal,
    totalDividendsAppliedReal,
    totalSpendingReal,
    dividendCoveragePct:
      totalSpendingReal > 0
        ? Math.min(1, totalDividendsAppliedReal / totalSpendingReal)
        : 0,
    avgAnnualDividendYield:
      monthsSimulated > 0 ? sumAnnualizedYieldPoints / monthsSimulated : 0,
    cagrTotalReturn,
    forcedBearSalesReal,
    snapshots,
  };
}

export function compareEtfAllocations(
  sp500Series: MonthlyPoint[],
  xeiSeries: MonthlyEtfPoint[],
  vcnSeries: MonthlyEtfPoint[],
  startYm: string,
  params: SimulationParams,
  customMix?: EtfAllocationMix,
): EtfBacktestResult[] {
  const mixes = customMix
    ? [{ ...customMix, id: 'custom', label: 'Your Custom Mix' }, ...ETF_ALLOCATION_PRESETS]
    : ETF_ALLOCATION_PRESETS;
  return mixes.map((mix) =>
    simulateEtfAllocation(sp500Series, xeiSeries, vcnSeries, startYm, params, mix),
  );
}
