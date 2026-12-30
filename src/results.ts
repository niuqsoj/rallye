// Pure championship / results helpers (no DOM or WebGPU dependencies).

import { STAGES, STAGE_ORDER, type CarId, type DifficultyId, type ModeId, type StageId } from './config';
import type { ChampionshipProgress } from './storage';

export type Medal = 'gold' | 'silver' | 'bronze' | 'none';

export interface ChampionshipResultsData {
  difficulty: DifficultyId;
  times: number[];
  splits: number[][];
  total: number;
  target: number;
  stageIndex?: number;
  bestPrev?: number | null;
  newChampBest?: boolean;
  finalMedal: Medal;
}

export interface ResultsData {
  kind: 'stage' | 'final';
  stageId: StageId;
  car: CarId;
  liveryId: string;
  mode: ModeId;
  time?: number;
  prevBest?: number | null;
  isNewBest?: boolean;
  medal?: Medal;
  splits: number[];
  ghostSaved?: boolean;
  championship?: ChampionshipResultsData;
  buttons: { labelKey: string; action: string; primary?: boolean }[];
}

export interface StageBase {
  stageId: StageId;
  car: CarId;
  liveryId: string;
  time: number;
  prevBest: number | null;
  isNewBest: boolean;
  medal: Medal;
  splits: number[];
  ghostSaved: boolean;
}

export function stageMedal(time: number, benchmarks: { gold: number; silver: number; bronze: number }): Medal {
  return time <= benchmarks.gold ? 'gold' : time <= benchmarks.silver ? 'silver' : time <= benchmarks.bronze ? 'bronze' : 'none';
}

/** Records within 0.5 ms of the old best are treated as ties, not new bests. */
export function isNewBestTime(time: number, prevBest: number | null | undefined): boolean {
  return prevBest == null || time < prevBest - 0.0005;
}

export function champTarget(difficulty: DifficultyId): number {
  const tier = difficulty === 'elite' ? 'gold' : difficulty === 'national' ? 'silver' : 'bronze';
  return STAGE_ORDER.reduce((sum, id) => sum + STAGES[id].benchmarks[tier], 0);
}

export function championshipFinalMedal(total: number): Medal {
  return total <= champTarget('elite') ? 'gold' : total <= champTarget('national') ? 'silver' : total <= champTarget('club') ? 'bronze' : 'none';
}

/** Deep-copy a championship snapshot without sharing its time/split arrays. */
export function cloneChampionship(ch: ChampionshipProgress): ChampionshipProgress {
  return {
    ...ch,
    times: [...(ch.times || [])],
    splits: (ch.splits || []).map(s => [...(s || [])]),
  };
}

/** Record a completed stage in the championship progress (returns a new object). */
export function recordChampionshipRun(ch: ChampionshipProgress, time: number, splits: number[]): ChampionshipProgress {
  const next = cloneChampionship(ch);
  next.times[next.stageIndex] = time;
  next.splits[next.stageIndex] = [...splits];
  next.stageIndex++;
  return next;
}

export function championshipTotal(ch: ChampionshipProgress): number {
  return ch.times.reduce((sum, t) => sum + (t || 0), 0);
}

function copyBase(base: StageBase): StageBase {
  return { ...base, splits: [...base.splits] };
}

export function buildTimeAttackResults(base: StageBase): ResultsData {
  return {
    kind: 'stage', ...copyBase(base), mode: 'timeattack',
    buttons: [{ labelKey: 'results.retry', action: 'retry' }, { labelKey: 'results.toGarage', action: 'toGarage', primary: true }, { labelKey: 'results.toMenu', action: 'toMenu' }],
  };
}

export function buildChampionshipStageResults(
  base: StageBase,
  ch: { difficulty: DifficultyId; times: number[]; splits: number[][]; total: number; target: number; stageIndex: number; finalMedal: Medal },
): ResultsData {
  return {
    kind: 'stage', ...copyBase(base), mode: 'championship',
    championship: { ...ch, times: [...ch.times], splits: ch.splits.map(s => [...(s || [])]) },
    buttons: [{ labelKey: 'results.next', action: 'next', primary: true }, { labelKey: 'results.retry', action: 'retry' }, { labelKey: 'results.toMenu', action: 'toMenu' }],
  };
}

export function buildChampionshipFinalResults(
  base: StageBase,
  ch: ChampionshipResultsData,
): ResultsData {
  return {
    kind: 'final', ...copyBase(base), mode: 'championship',
    championship: { ...ch, times: [...ch.times], splits: ch.splits.map(s => [...(s || [])]) },
    buttons: [{ labelKey: 'results.toGarage', action: 'toGarage', primary: true }, { labelKey: 'results.toMenu', action: 'toMenu' }],
  };
}
