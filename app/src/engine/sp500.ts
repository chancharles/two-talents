import type {
  CrisisPreset,
  DailyPoint,
  MonthlyPoint,
  NasdaqLookup,
  RawSp500File,
} from './types';

export function buildNasdaqLookup(
  monthly?: MonthlyPoint[] | null,
  daily?: DailyPoint[] | null,
): NasdaqLookup {
  const monthlyByYm = new Map<string, MonthlyPoint>();
  if (monthly) {
    for (const pt of monthly) {
      monthlyByYm.set(pt.ym, pt);
    }
  }
  const dailyByDate = new Map<string, DailyPoint>();
  if (daily) {
    for (const pt of daily) {
      dailyByDate.set(pt.date, pt);
    }
  }
  return { monthlyByYm, dailyByDate };
}

export const CRISIS_PRESETS: CrisisPreset[] = [
  {
    id: '1929-crash',
    ym: '1929-09',
    label: '1929-09 — Great Depression Peak',
    shortLabel: '1929 Peak',
    description: 'Worst equity crash in US history (-86% peak-to-trough).',
  },
  {
    id: '1966-stagflation',
    ym: '1966-01',
    label: '1966-01 — Stagflation & Lost Decade',
    shortLabel: '1966 Stagflation',
    description: 'Classic worst-case 4% rule start: flat nominal equities + high inflation.',
  },
  {
    id: '1973-oil',
    ym: '1973-01',
    label: '1973-01 — 1973–74 Oil Shock',
    shortLabel: '1973 Oil Shock',
    description: 'Immediate -48% bear market paired with persistent inflation.',
  },
  {
    id: '2000-dotcom',
    ym: '2000-03',
    label: '2000-03 — Dot-Com Bubble Peak (Partial)',
    shortLabel: '2000 Dot-Com',
    description: 'Two ~50% crashes in the first 9 years ("Lost Decade").',
  },
  {
    id: '2007-gfc',
    ym: '2007-10',
    label: '2007-10 — Global Financial Crisis (Partial)',
    shortLabel: '2007 GFC',
    description: 'Severe -55% drawdown right at retirement start.',
  },
  {
    id: '2020-covid',
    ym: '2020-02',
    label: '2020-02 — COVID-19 Crash (Partial)',
    shortLabel: '2020 COVID',
    description: 'Sharp -34% plunge followed by rapid V-shaped recovery.',
  },
  {
    id: '2022-rates',
    ym: '2022-01',
    label: '2022-01 — 2022 Rate-Hike Bear (Partial)',
    shortLabel: '2022 Rate Shock',
    description: 'Recent inflation & rate-shock drawdown stress test.',
  },
];

/**
 * Resample daily Yahoo Finance ^GSPC data into month-end observations.
 * Keeps the last trading day of each YYYY-MM month and computes monthly price return
 * and running market drawdown from the all-time high up to that month.
 */
export function buildMonthlySeries(raw: RawSp500File): MonthlyPoint[] {
  const monthEndMap = new Map<string, { d: string; c: number }>();

  for (const row of raw.data) {
    if (!row.d || typeof row.c !== 'number' || !Number.isFinite(row.c) || row.c <= 0) {
      continue;
    }
    const ym = row.d.slice(0, 7);
    const existing = monthEndMap.get(ym);
    if (!existing || row.d > existing.d) {
      monthEndMap.set(ym, row);
    }
  }

  const sortedEntries = Array.from(monthEndMap.entries()).sort((a, b) =>
    a[0].localeCompare(b[0]),
  );

  const points: MonthlyPoint[] = [];
  let runningPeak = 0;
  let runningPeakDate = '';

  for (let i = 0; i < sortedEntries.length; i += 1) {
    const [ym, entry] = sortedEntries[i];
    const year = Number(ym.slice(0, 4));
    const month = Number(ym.slice(5, 7));
    const prevClose = i > 0 ? points[i - 1].close : entry.c;
    const priceReturn = i > 0 ? entry.c / prevClose - 1 : 0;

    if (entry.c > runningPeak) {
      runningPeak = entry.c;
      runningPeakDate = entry.d;
    }
    const marketDrawdown = runningPeak > 0 ? entry.c / runningPeak - 1 : 0;

    points.push({
      ym,
      year,
      month,
      close: entry.c,
      priceReturn,
      ath: runningPeak,
      athDate: runningPeakDate,
      marketDrawdown,
    });
  }

  return points;
}

/**
 * Build a sorted daily ^GSPC series with running ATH, daily price return,
 * market drawdown, and month-end / trading-days-per-month metadata.
 */
export function buildDailySeries(raw: RawSp500File): DailyPoint[] {
  const dayMap = new Map<string, number>();

  for (const row of raw.data) {
    if (!row.d || typeof row.c !== 'number' || !Number.isFinite(row.c) || row.c <= 0) {
      continue;
    }
    dayMap.set(row.d, row.c);
  }

  const sortedEntries = Array.from(dayMap.entries()).sort((a, b) =>
    a[0].localeCompare(b[0]),
  );

  const monthCounts = new Map<string, number>();
  for (const [date] of sortedEntries) {
    const ym = date.slice(0, 7);
    monthCounts.set(ym, (monthCounts.get(ym) ?? 0) + 1);
  }

  const points: DailyPoint[] = [];
  let runningPeak = 0;
  let runningPeakDate = '';

  for (let i = 0; i < sortedEntries.length; i += 1) {
    const [date, close] = sortedEntries[i];
    const ym = date.slice(0, 7);
    const year = Number(ym.slice(0, 4));
    const month = Number(ym.slice(5, 7));
    const prevClose = i > 0 ? points[i - 1].close : close;
    const priceReturn = i > 0 ? close / prevClose - 1 : 0;

    if (close > runningPeak) {
      runningPeak = close;
      runningPeakDate = date;
    }
    const marketDrawdown = runningPeak > 0 ? close / runningPeak - 1 : 0;
    const isMonthEnd =
      i === sortedEntries.length - 1 || sortedEntries[i + 1][0].slice(0, 7) !== ym;

    points.push({
      date,
      ym,
      year,
      month,
      close,
      priceReturn,
      ath: runningPeak,
      athDate: runningPeakDate,
      marketDrawdown,
      isMonthEnd,
      daysInMonth: monthCounts.get(ym) ?? 1,
    });
  }

  return points;
}

export function findDailyMonthEndIndex(dailySeries: DailyPoint[], ym: string): number {
  let firstAfter = -1;
  for (let i = 0; i < dailySeries.length; i += 1) {
    const pt = dailySeries[i];
    if (!pt.isMonthEnd) continue;
    if (pt.ym === ym) return i;
    if (firstAfter === -1 && pt.ym >= ym) {
      firstAfter = i;
    }
  }
  return firstAfter >= 0 ? firstAfter : 0;
}

export function findIndexByYm(series: MonthlyPoint[], ym: string): number {
  const exact = series.findIndex((p) => p.ym === ym);
  if (exact >= 0) return exact;
  const after = series.findIndex((p) => p.ym >= ym);
  return after >= 0 ? after : 0;
}

export function describeHistoricalEra(startYear: number, startYm: string): string {
  if (startYear >= 1928 && startYear <= 1932) {
    return `${startYm} — Great Depression Era`;
  }
  if (startYear >= 1937 && startYear <= 1941) {
    return `${startYm} — Pre-WWII Recession & War Shock`;
  }
  if (startYear >= 1946 && startYear <= 1964) {
    return `${startYm} — Post-War Expansion Era`;
  }
  if (startYear >= 1965 && startYear <= 1972) {
    return `${startYm} — Pre-Stagflation / Nifty Fifty Peak`;
  }
  if (startYear >= 1973 && startYear <= 1981) {
    return `${startYm} — 1970s Stagflation & Oil Shock Era`;
  }
  if (startYear >= 1982 && startYear <= 1998) {
    return `${startYm} — Great Bull Market Era`;
  }
  if (startYear >= 1999 && startYear <= 2002) {
    return `${startYm} — Dot-Com Bubble Era`;
  }
  if (startYear >= 2007 && startYear <= 2009) {
    return `${startYm} — Global Financial Crisis Era`;
  }
  return `${startYm} — Modern Market Era`;
}
