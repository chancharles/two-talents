import { describe, expect, it } from 'vitest';
import { INITIAL_SIMULATION_PARAMS, parseSimulationParams } from './config';

describe('simulation.config.json loader & validator', () => {
  it('loads baseline defaults cleanly from simulation.config.json', () => {
    expect(INITIAL_SIMULATION_PARAMS.nonRegCad).toBe(1_000_000);
    expect(INITIAL_SIMULATION_PARAMS.nonRegUsd).toBe(600_000);
    expect(INITIAL_SIMULATION_PARAMS.fxUsdToCad).toBe(1.38);
    expect(INITIAL_SIMULATION_PARAMS.tfsaCad).toBe(300_000);
    expect(INITIAL_SIMULATION_PARAMS.rrspCad).toBe(300_000);
    expect(INITIAL_SIMULATION_PARAMS.cashReserveCad).toBe(500_000);
    expect(INITIAL_SIMULATION_PARAMS.annualSpendingCad).toBe(80_000);
    expect(INITIAL_SIMULATION_PARAMS.horizonYears).toBe(40);
    expect(INITIAL_SIMULATION_PARAMS.withdrawalStrategy).toBe('cash_bucket');
    expect(INITIAL_SIMULATION_PARAMS.cashReserveMode).toBe('dynamic_bucket');
    expect(INITIAL_SIMULATION_PARAMS.rebalanceMode).toBe('annual');
    expect(INITIAL_SIMULATION_PARAMS.deploymentStrategy).toBe('lump_sum');
    expect(INITIAL_SIMULATION_PARAMS.drawdownTranchesInitialPct).toBe(0.4);
    expect(INITIAL_SIMULATION_PARAMS.glidepathStepMonths).toBe(12);
    expect(INITIAL_SIMULATION_PARAMS.marketTimingStrategy).toBe('buy_and_hold');
    expect(INITIAL_SIMULATION_PARAMS.drawdownExitDropPct).toBe(0.1);
    expect(INITIAL_SIMULATION_PARAMS.drawdownExitReentryMonths).toBe(12);
    expect(INITIAL_SIMULATION_PARAMS.drawdownExitSpreadMonths).toBe(1);
    expect(INITIAL_SIMULATION_PARAMS.simulationGranularity).toBe('monthly');
  });

  it('rejects non-object inputs', () => {
    expect(() => parseSimulationParams(null)).toThrow(/expected a JSON object/i);
    expect(() => parseSimulationParams([])).toThrow(/expected a JSON object/i);
    expect(() => parseSimulationParams('bad')).toThrow(/expected a JSON object/i);
  });

  it('rejects missing or non-finite numeric fields', () => {
    const missingField = { ...INITIAL_SIMULATION_PARAMS } as Record<string, unknown>;
    delete missingField.annualSpendingCad;
    expect(() => parseSimulationParams(missingField)).toThrow(/annualSpendingCad/);

    const nanField = { ...INITIAL_SIMULATION_PARAMS, horizonYears: Number.NaN };
    expect(() => parseSimulationParams(nanField)).toThrow(/horizonYears/);

    const badReentry = {
      ...INITIAL_SIMULATION_PARAMS,
      drawdownExitReentryMonths: Number.NaN,
    };
    expect(() => parseSimulationParams(badReentry)).toThrow(/drawdownExitReentryMonths/);

    const badInitialPct = {
      ...INITIAL_SIMULATION_PARAMS,
      drawdownTranchesInitialPct: Number.NaN,
    };
    expect(() => parseSimulationParams(badInitialPct)).toThrow(/drawdownTranchesInitialPct/);

    const badGlidepathStep = {
      ...INITIAL_SIMULATION_PARAMS,
      glidepathStepMonths: Number.NaN,
    };
    expect(() => parseSimulationParams(badGlidepathStep)).toThrow(/glidepathStepMonths/);

    const badExitDropPct = {
      ...INITIAL_SIMULATION_PARAMS,
      drawdownExitDropPct: Number.NaN,
    };
    expect(() => parseSimulationParams(badExitDropPct)).toThrow(/drawdownExitDropPct/);

    const badExitSpread = {
      ...INITIAL_SIMULATION_PARAMS,
      drawdownExitSpreadMonths: Number.NaN,
    };
    expect(() => parseSimulationParams(badExitSpread)).toThrow(/drawdownExitSpreadMonths/);
  });

  it('rejects invalid enum values', () => {
    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        rebalanceMode: 'quarterly',
      }),
    ).toThrow(/rebalanceMode/);

    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        deploymentStrategy: 'martingale',
      }),
    ).toThrow(/deploymentStrategy/);

    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        withdrawalStrategy: 'magic',
      }),
    ).toThrow(/withdrawalStrategy/);

    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        cashReserveMode: 'hoard',
      }),
    ).toThrow(/cashReserveMode/);

    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        marketTimingStrategy: 'crystal_ball',
      }),
    ).toThrow(/marketTimingStrategy/);

    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        simulationGranularity: 'weekly',
      }),
    ).toThrow(/simulationGranularity/);

    const custom = parseSimulationParams({
      ...INITIAL_SIMULATION_PARAMS,
      marketTimingStrategy: 'dip_buy_ath_sell',
      simulationGranularity: 'daily',
    });
    expect(custom.marketTimingStrategy).toBe('dip_buy_ath_sell');
    expect(custom.simulationGranularity).toBe('daily');
  });
});
