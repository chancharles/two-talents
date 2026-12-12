import fs from 'node:fs';
import path from 'node:path';
import { parseModelJson } from '../app/src/engine/modelJson';
import {
  getStartingInvestableCad,
  runHistoricalGauntlet,
  simulateCohort,
} from '../app/src/engine/simulator';
import {
  buildDailySeries,
  buildMonthlySeries,
  buildNasdaqLookup,
  findIndexByYm,
} from '../app/src/engine/sp500';
import type { RawSp500File } from '../app/src/engine/types';

function formatCad(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
}

function readJsonFile<T>(relPath: string): T {
  const abs = path.resolve(process.cwd(), relPath);
  return JSON.parse(fs.readFileSync(abs, 'utf8')) as T;
}

function readStdinIfPiped(): string | null {
  if (process.stdin.isTTY) return null;
  try {
    const text = fs.readFileSync(0, 'utf8');
    return text.trim().length > 0 ? text : null;
  } catch {
    return null;
  }
}

function main(): void {
  const args = process.argv.slice(2);
  let inputFile: string | undefined;
  let startOverride: string | undefined;
  let includeGauntlet = false;
  let includeYearly = false;
  let includeWithdrawals = true;
  let jsonOutput = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--start' && args[i + 1]) {
      startOverride = args[i + 1];
      i += 1;
    } else if (arg === '--gauntlet') {
      includeGauntlet = true;
    } else if (arg === '--yearly') {
      includeYearly = true;
    } else if (arg === '--no-withdrawals') {
      includeWithdrawals = false;
    } else if (arg === '--json') {
      jsonOutput = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/eval.mjs [model.json] [options]',
          '       pbpaste | node scripts/eval.mjs [options]',
          '',
          'Options:',
          '  --start YYYY-MM   Override Era Replay start month',
          '  --gauntlet        Also run full Historical Gauntlet (1928+ cohorts)',
          '  --yearly          Print yearly portfolio snapshots',
          '  --no-withdrawals  Hide monthly expense withdrawal rows',
          '  --json            Output machine-readable JSON',
        ].join('\n'),
      );
      return;
    } else if (!arg.startsWith('-')) {
      inputFile = arg;
    }
  }

  let rawModelText: string | null = null;
  if (inputFile) {
    rawModelText = fs.readFileSync(path.resolve(process.cwd(), inputFile), 'utf8');
  } else {
    rawModelText = readStdinIfPiped();
  }

  const exported = rawModelText
    ? parseModelJson(rawModelText)
    : parseModelJson(
        fs.readFileSync(path.resolve(process.cwd(), 'simulation.config.json'), 'utf8'),
      );
  const params = exported.params;
  const startYm = startOverride ?? exported.selectedStartYm ?? '1966-01';

  const sp500Raw = readJsonFile<RawSp500File>('data/sp500.json');
  const nasdaqRaw = readJsonFile<RawSp500File>('data/nasdaq.json');
  const series = buildMonthlySeries(sp500Raw);
  const dailySeries = buildDailySeries(sp500Raw);
  const ndxMonthly = buildMonthlySeries(nasdaqRaw);
  const ndxDaily = buildDailySeries(nasdaqRaw);
  const nasdaqLookup = buildNasdaqLookup(ndxMonthly, ndxDaily);

  const startIdx = findIndexByYm(series, startYm);
  const cohort = simulateCohort(series, startIdx, params, dailySeries, {
    recordTransactions: true,
    nasdaqLookup,
  });

  const gauntlet = includeGauntlet
    ? runHistoricalGauntlet(series, params, dailySeries, nasdaqLookup)
    : null;

  if (jsonOutput) {
    console.log(
      JSON.stringify(
        {
          startYm: cohort.startYm,
          endYm: cohort.endYm,
          params,
          cohort: {
            survived: cohort.survived,
            depletionYear: cohort.depletionYear,
            yearsSimulated: cohort.yearsSimulated,
            startingTotalCad: cohort.startingTotalCad,
            startingInvestableCad: cohort.startingInvestableCad,
            endingTotalReal: cohort.endingTotalReal,
            endingTotalNominal: cohort.endingTotalNominal,
            minTotalReal: cohort.minTotalReal,
            maxRealPortfolioDrawdown: cohort.maxRealPortfolioDrawdown,
            longestUnderwaterMonths: cohort.longestUnderwaterMonths,
            transactions: cohort.transactions ?? [],
            ...(includeYearly
              ? {
                  yearlySnapshots: cohort.snapshots.filter(
                    (s) => s.monthIndex % 12 === 0,
                  ),
                }
              : {}),
          },
          ...(gauntlet
            ? {
                gauntlet: {
                  survivalRate: gauntlet.survivalRate,
                  survivalCount: gauntlet.survivalCount,
                  totalCompleteCount: gauntlet.totalCompleteCount,
                  medianEndingReal: gauntlet.medianEndingReal,
                  p10EndingReal: gauntlet.p10EndingReal,
                  worstEndingReal: gauntlet.worstEndingReal,
                  worstDepletionYear: gauntlet.worstDepletionYear,
                },
              }
            : {}),
        },
        null,
        2,
      ),
    );
    return;
  }

  const investable = getStartingInvestableCad(params);
  console.log('=== Lagom Retire Model Evaluation ===');
  console.log(
    `Start: ${cohort.startYm} -> ${cohort.endYm} (${cohort.yearsSimulated} yrs${cohort.isPartial ? ', partial' : ''}) | Granularity: ${params.simulationGranularity}`,
  );
  console.log(
    `Wealth: ${formatCad(investable)} investable + ${formatCad(params.cashReserveCad)} reserve | Spending: ${formatCad(params.annualSpendingCad)}/yr (${(params.inflationRate * 100).toFixed(1)}% infl)`,
  );
  console.log(
    `Allocation: Current ${Math.round(params.currentEquityPct * 100)}% -> Target ${Math.round(params.equityTargetPct * 100)}% Eq (${Math.round((1 - params.nasdaqEquityPct) * 100)}/${Math.round(params.nasdaqEquityPct * 100)} S&P/NDX)`,
  );
  console.log(
    `Strategy: ${params.deploymentStrategy} | Timing: ${params.marketTimingStrategy} (${params.athTriggerIndex.toUpperCase()} / ${params.drawdownReference}) | Withdrawal: ${params.withdrawalStrategy} (${params.cashReserveMode})`,
  );
  console.log('');
  console.log('--- Cohort Outcome ---');
  console.log(
    `Status: ${cohort.survived ? 'SURVIVED' : `DEPLETED (Year ${cohort.depletionYear})`} | Ending Real: ${formatCad(cohort.endingTotalReal)} | Ending Nominal: ${formatCad(cohort.endingTotalNominal)}`,
  );
  console.log(
    `Min Real: ${formatCad(cohort.minTotalReal)} | Max Real DD: ${(cohort.maxRealPortfolioDrawdown * 100).toFixed(1)}% | Longest Underwater: ${(cohort.longestUnderwaterMonths / 12).toFixed(1)} yrs`,
  );

  if (gauntlet) {
    console.log('');
    console.log('--- Historical Gauntlet ---');
    console.log(
      `Survival: ${gauntlet.survivalCount}/${gauntlet.totalCompleteCount} (${(gauntlet.survivalRate * 100).toFixed(1)}%) | Median Real: ${formatCad(gauntlet.medianEndingReal)} | P10 Real: ${formatCad(gauntlet.p10EndingReal)} | Worst Real: ${formatCad(gauntlet.worstEndingReal)}`,
    );
  }

  const txs = (cohort.transactions ?? []).filter(
    (tx) =>
      includeWithdrawals ||
      (tx.type !== 'withdrawal' && tx.type !== 'expense_sell'),
  );
  console.log('');
  console.log(`--- Transactions (${txs.length}) ---`);
  for (const tx of txs) {
    const amt = tx.type === 'wait' ? '—' : formatCad(tx.amountReal);
    const tag =
      tx.type === 'withdrawal'
        ? 'WDRW'
        : tx.type === 'expense_sell'
          ? 'ESEL'
          : tx.type === 'tax'
            ? 'TAX '
            : tx.type.toUpperCase().padEnd(4);
    let extraText = '';
    if (tx.type === 'withdrawal' && tx.withdrawalBreakdown && tx.remainingAccounts) {
      const fromStr = tx.withdrawalBreakdown
        .map((i) => `${i.account} ${formatCad(i.grossReal)}`)
        .join(', ');
      const rem = tx.remainingAccounts;
      extraText = ` — From: ${fromStr} | Rem: NR ${formatCad(rem.nonRegReal)}, TFSA ${formatCad(rem.tfsaReal)}, RRSP ${formatCad(rem.rrspReal)}, Res ${formatCad(rem.cashReserveReal)}`;
    } else if (tx.type === 'tax' && tx.taxBreakdown && tx.remainingAccounts) {
      const tb = tx.taxBreakdown;
      const rem = tx.remainingAccounts;
      extraText = ` — Int ${formatCad(tb.interestReal)}, Div ${formatCad(tb.dividendsReal)}, CapGains ${formatCad(tb.realizedCapGainsReal)} | Rem: NR ${formatCad(rem.nonRegReal)}, TFSA ${formatCad(rem.tfsaReal)}, RRSP ${formatCad(rem.rrspReal)}, Res ${formatCad(rem.cashReserveReal)}`;
    }
    console.log(
      `[${tag}] ${tx.date} | ${amt.padStart(8)} | Eq ${formatCad(tx.equitiesReal)} / Cash ${formatCad(tx.cashReal)} | ${tx.reason}${tx.detail ? ` — ${tx.detail}` : ''}${extraText}`,
    );
  }

  if (includeYearly) {
    console.log('');
    console.log('--- Yearly Snapshots (Real CAD) ---');
    for (const s of cohort.snapshots) {
      if (s.monthIndex % 12 !== 0) continue;
      console.log(
        `Yr ${String(s.yearNumber).padStart(2)} (${s.ym}): Total ${formatCad(s.totalReal)} | Eq ${formatCad(s.equitiesReal)} | Cash ${formatCad(s.undeployedCashReal)} | Reserve ${formatCad(s.cashReserveReal)} | S&P ${s.sp500Close.toFixed(1)}`,
      );
    }
  }
}

main();
