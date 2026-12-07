import { INITIAL_SIMULATION_PARAMS, parseSimulationParams } from './config';
import type { SimulationParams } from './types';

export interface ExportedModel {
  selectedStartYm?: string;
  params: SimulationParams;
}

const YM_REGEX = /^\d{4}-\d{2}$/;

/** Serializes SimulationParams (and optional Era Replay start month) as pretty JSON. */
export function serializeModelJson(
  params: SimulationParams,
  selectedStartYm?: string,
): string {
  const payload: ExportedModel =
    selectedStartYm && YM_REGEX.test(selectedStartYm)
      ? { selectedStartYm, params }
      : { params };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses an exported model JSON string ({ params, selectedStartYm? }) or bare
 * SimulationParams object, filling any omitted fields from `defaults`.
 */
export function parseModelJson(
  rawText: string,
  defaults: SimulationParams = INITIAL_SIMULATION_PARAMS,
): ExportedModel {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(
      `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid model JSON: expected a JSON object.');
  }

  const obj = parsed as Record<string, unknown>;
  let selectedStartYm: string | undefined;
  let rawParams: unknown = obj;

  if ('params' in obj && obj.params !== undefined) {
    if (
      typeof obj.params !== 'object' ||
      obj.params === null ||
      Array.isArray(obj.params)
    ) {
      throw new Error('Invalid model JSON: "params" must be an object.');
    }
    rawParams = obj.params;

    if (obj.selectedStartYm !== undefined) {
      if (
        typeof obj.selectedStartYm !== 'string' ||
        !YM_REGEX.test(obj.selectedStartYm)
      ) {
        throw new Error(
          'Invalid model JSON: "selectedStartYm" must be in YYYY-MM format.',
        );
      }
      selectedStartYm = obj.selectedStartYm;
    }
  }

  const merged = {
    ...defaults,
    ...(rawParams as Record<string, unknown>),
  };

  return {
    ...(selectedStartYm ? { selectedStartYm } : {}),
    params: parseSimulationParams(merged),
  };
}
