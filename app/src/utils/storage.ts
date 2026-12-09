import { INITIAL_SIMULATION_PARAMS, parseSimulationParams } from '../engine/config';
import type {
  GridIndexScope,
  SimulationParams,
  YearStrategyResult,
} from '../engine/types';

export const PARAMS_STORAGE_KEY = 'two-talents.simulationParams.v1';
export const GRID_SEARCH_STORAGE_KEY = 'two-talents.gridSearchResult.v1';

export interface SavedGridSearch {
  year: number;
  indexScope?: GridIndexScope;
  status: 'stopped' | 'done';
  evaluated: number;
  total: number;
  survivedCount: number;
  elapsedMs: number;
  survivingTop: YearStrategyResult[];
  depletedTop: YearStrategyResult[];
  runParams: SimulationParams;
  savedAt: string;
}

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

export function loadSavedGridSearch(): SavedGridSearch | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const raw = window.localStorage.getItem(GRID_SEARCH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj.year !== 'number' ||
      (obj.status !== 'stopped' && obj.status !== 'done') ||
      typeof obj.evaluated !== 'number' ||
      typeof obj.total !== 'number' ||
      typeof obj.survivedCount !== 'number' ||
      typeof obj.elapsedMs !== 'number' ||
      !Array.isArray(obj.survivingTop) ||
      !Array.isArray(obj.depletedTop)
    ) {
      return null;
    }
    if (
      typeof obj.runParams !== 'object' ||
      obj.runParams === null ||
      Array.isArray(obj.runParams)
    ) {
      return null;
    }
    const runParams = parseSimulationParams({
      ...INITIAL_SIMULATION_PARAMS,
      ...(obj.runParams as Record<string, unknown>),
    });
    const indexScope: GridIndexScope =
      obj.indexScope === 'sp500' ||
      obj.indexScope === 'nasdaq' ||
      obj.indexScope === 'both'
        ? obj.indexScope
        : 'both';
    return {
      year: obj.year,
      indexScope,
      status: obj.status,
      evaluated: obj.evaluated,
      total: obj.total,
      survivedCount: obj.survivedCount,
      elapsedMs: obj.elapsedMs,
      survivingTop: obj.survivingTop as YearStrategyResult[],
      depletedTop: obj.depletedTop as YearStrategyResult[],
      runParams,
      savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : '',
    };
  } catch {
    return null;
  }
}

export function saveGridSearch(data: SavedGridSearch): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(GRID_SEARCH_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearSavedGridSearch(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.removeItem(GRID_SEARCH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
