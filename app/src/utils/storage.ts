import { parseSimulationParams } from '../engine/config';
import type { SimulationParams } from '../engine/types';

export const PARAMS_STORAGE_KEY = 'two-talents.simulationParams.v1';

export function loadSavedParams(defaults: SimulationParams): SimulationParams {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return defaults;
    }
    const raw = window.localStorage.getItem(PARAMS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return defaults;
    }
    return parseSimulationParams({ ...defaults, ...(parsed as Record<string, unknown>) });
  } catch {
    return defaults;
  }
}

export function saveParams(params: SimulationParams, defaults: SimulationParams): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    if (JSON.stringify(params) === JSON.stringify(defaults)) {
      window.localStorage.removeItem(PARAMS_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(PARAMS_STORAGE_KEY, JSON.stringify(params));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearSavedParams(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.removeItem(PARAMS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
