import { describe, expect, it } from 'vitest';
import rawSimulationConfig from '../../../simulation.config.json';
import { INITIAL_SIMULATION_PARAMS, parseSimulationParams } from './config';

describe('simulation.config.json loader & validator', () => {
  it('loads baseline defaults cleanly from simulation.config.json', () => {
    expect(INITIAL_SIMULATION_PARAMS).toEqual(rawSimulationConfig);
    expect(INITIAL_SIMULATION_PARAMS.simulationGranularity).toBe('daily');
    expect(INITIAL_SIMULATION_PARAMS.withdrawalOrder).toEqual(['non_reg', 'rrsp', 'tfsa']);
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
      simulationGranularity: 'monthly',
      withdrawalOrder: ['tfsa', 'non_reg', 'rrsp'],
    });
    expect(custom.marketTimingStrategy).toBe('dip_buy_ath_sell');
    expect(custom.simulationGranularity).toBe('monthly');
    expect(custom.withdrawalOrder).toEqual(['tfsa', 'non_reg', 'rrsp']);
  });

  it('rejects invalid withdrawalOrder arrays', () => {
    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        withdrawalOrder: ['non_reg', 'tfsa'],
      }),
    ).toThrow(/withdrawalOrder/);

    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        withdrawalOrder: ['non_reg', 'non_reg', 'tfsa'],
      }),
    ).toThrow(/withdrawalOrder/);

    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        withdrawalOrder: ['non_reg', 'fhsa', 'tfsa'],
      }),
    ).toThrow(/withdrawalOrder/);

    expect(() =>
      parseSimulationParams({
        ...INITIAL_SIMULATION_PARAMS,
        withdrawalOrder: 'non_reg',
      }),
    ).toThrow(/withdrawalOrder/);
  });
});
