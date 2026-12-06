import { describe, expect, it } from 'vitest';
import sp500Raw from '../../../data/sp500.json';
import vcnRaw from '../../../data/vcn.json';
import xeiRaw from '../../../data/xei.json';
import {
  buildMonthlyEtfSeries,
  compareEtfAllocations,
  simulateEtfAllocation,
} from './etfSimulator';
import { DEFAULT_PARAMS } from './simulator';
import { buildMonthlySeries } from './sp500';
import type { RawEtfFile, RawSp500File } from './types';

describe('Multi-ETF Allocation Engine (XEI.TO vs VCN.TO vs S&P 500)', () => {
  const spSeries = buildMonthlySeries(sp500Raw as RawSp500File);
  const xeiSeries = buildMonthlyEtfSeries(xeiRaw as RawEtfFile);
  const vcnSeries = buildMonthlyEtfSeries(vcnRaw as RawEtfFile);

  it('parses XEI.TO and VCN.TO monthly series and shows higher cash yield for XEI', () => {
    expect(xeiSeries.length).toBeGreaterThan(170);
    expect(vcnSeries.length).toBeGreaterThan(150);

    const xeiOnly = simulateEtfAllocation(
      spSeries,
      xeiSeries,
      vcnSeries,
      '2013-09',
      DEFAULT_PARAMS,
      { id: 'xei', label: 'XEI', sp500Weight: 0, xeiWeight: 1, vcnWeight: 0 },
    );
    const vcnOnly = simulateEtfAllocation(
      spSeries,
      xeiSeries,
      vcnSeries,
      '2013-09',
      DEFAULT_PARAMS,
      { id: 'vcn', label: 'VCN', sp500Weight: 0, xeiWeight: 0, vcnWeight: 1 },
    );

    expect(xeiOnly.avgAnnualDividendYield).toBeGreaterThan(
      vcnOnly.avgAnnualDividendYield,
    );
    expect(xeiOnly.dividendCoveragePct).toBeGreaterThan(
      vcnOnly.dividendCoveragePct,
    );
  });

  it('evaluates all allocation presets cleanly across 2013-09 and 2022-01', () => {
    const fullResults = compareEtfAllocations(
      spSeries,
      xeiSeries,
      vcnSeries,
      '2013-09',
      DEFAULT_PARAMS,
    );
    expect(fullResults.length).toBe(6);
    for (const res of fullResults) {
      expect(res.yearsSimulated).toBeGreaterThan(12);
      expect(Number.isFinite(res.endingTotalReal)).toBe(true);
      expect(Number.isFinite(res.cagrTotalReturn)).toBe(true);
    }

    const rateShock = compareEtfAllocations(
      spSeries,
      xeiSeries,
      vcnSeries,
      '2022-01',
      DEFAULT_PARAMS,
    );
    for (const res of rateShock) {
      expect(res.survived).toBe(true);
      expect(Number.isFinite(res.endingTotalReal)).toBe(true);
    }
  });
});
