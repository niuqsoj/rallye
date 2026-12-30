import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CARS, STAGES, STAGE_ORDER } from '../src/config';
import { getTranslations } from '../src/i18n';
import {
  stageMedal, isNewBestTime, champTarget, championshipFinalMedal, cloneChampionship,
  recordChampionshipRun, championshipTotal, buildTimeAttackResults,
  buildChampionshipStageResults, buildChampionshipFinalResults, type StageBase,
} from '../src/results';
import type { ChampionshipProgress } from '../src/storage';

const benchmarks = { gold: 100, silver: 120, bronze: 150 };

describe('stage and championship scoring', () => {
  it('awards stage medals at the exact benchmark boundaries', () => {
    expect(stageMedal(99.99, benchmarks)).toBe('gold');
    expect(stageMedal(100, benchmarks)).toBe('gold');
    expect(stageMedal(100.001, benchmarks)).toBe('silver');
    expect(stageMedal(120, benchmarks)).toBe('silver');
    expect(stageMedal(120.001, benchmarks)).toBe('bronze');
    expect(stageMedal(150, benchmarks)).toBe('bronze');
    expect(stageMedal(150.001, benchmarks)).toBe('none');
  });

  it('treats near-ties as not a new best', () => {
    expect(isNewBestTime(100, null)).toBe(true);
    expect(isNewBestTime(100, undefined)).toBe(true);
    expect(isNewBestTime(100, 100)).toBe(false);
    expect(isNewBestTime(99.9998, 100)).toBe(false); // inside the 0.5 ms tie window
    expect(isNewBestTime(99.9994, 100)).toBe(true);
    expect(isNewBestTime(101, 100)).toBe(false);
  });

  it('sums championship targets per difficulty', () => {
    const sum = (k: 'gold' | 'silver' | 'bronze') => STAGE_ORDER.reduce((a, id) => a + STAGES[id].benchmarks[k], 0);
    expect(champTarget('elite')).toBe(sum('gold'));
    expect(champTarget('national')).toBe(sum('silver'));
    expect(champTarget('club')).toBe(sum('bronze'));
  });

  it('maps final championship totals to medals using the elite/national/club targets', () => {
    expect(championshipFinalMedal(champTarget('elite') - 0.001)).toBe('gold');
    expect(championshipFinalMedal(champTarget('national') - 0.001)).toBe('silver');
    expect(championshipFinalMedal(champTarget('club') - 0.001)).toBe('bronze');
    expect(championshipFinalMedal(champTarget('club') + 0.001)).toBe('none');
  });
});

describe('championship progress helpers', () => {
  const base = (): ChampionshipProgress => ({
    car: 'aigle', livery: 0, difficulty: 'national', stageIndex: 1,
    times: [110], splits: [[36, 72, 100]], startedAt: 1234,
  });

  it('deep-clones snapshots so retries cannot mutate the saved state', () => {
    const original = base();
    const copy = cloneChampionship(original);
    expect(copy).toEqual(original);
    expect(copy).not.toBe(original);
    expect(copy.times).not.toBe(original.times);
    expect(copy.splits).not.toBe(original.splits);
    expect(copy.splits[0]).not.toBe(original.splits[0]);
    copy.times[0] = 999;
    copy.splits[0][0] = 1;
    expect(original.times[0]).toBe(110);
    expect(original.splits[0][0]).toBe(36);
  });

  it('records a run immutably and advances the round index', () => {
    const before = base();
    const after = recordChampionshipRun(before, 115.5, [37, 73, 101]);
    expect(before.stageIndex).toBe(1);
    expect(before.times).toEqual([110]);
    expect(before.splits).toEqual([[36, 72, 100]]);
    expect(after.stageIndex).toBe(2);
    expect(after.times).toEqual([110, 115.5]);
    expect(after.splits[1]).toEqual([37, 73, 101]);
    expect(after.splits[1]).not.toBe(after.splits[0]);
    expect(championshipTotal(after)).toBeCloseTo(225.5, 6);
    // A sparse progress from an older save contributes 0 for missing rounds.
    const sparse: ChampionshipProgress = { ...base(), stageIndex: 2, times: [110], splits: [[36], []] };
    expect(championshipTotal(recordChampionshipRun(sparse, 120, []))).toBeCloseTo(230, 6);
  });
});

describe('results builders', () => {
  const stageBase = (): StageBase => ({
    stageId: 'alpine', car: 'nord', liveryId: CARS.nord.liveries[0].id, time: 112.34,
    prevBest: 114, isNewBest: true, medal: 'silver', splits: [28, 56, 84], ghostSaved: true,
  });

  it('builds time attack results with retry/garage/menu actions', () => {
    const base = stageBase();
    const r = buildTimeAttackResults(base);
    expect(r.kind).toBe('stage');
    expect(r.mode).toBe('timeattack');
    expect(r.medal).toBe('silver');
    expect(r.isNewBest).toBe(true);
    expect(r.splits).toEqual([28, 56, 84]);
    expect(r.buttons.map(b => b.action)).toEqual(['retry', 'toGarage', 'toMenu']);
    expect(r.buttons.find(b => b.primary)?.action).toBe('toGarage');
    // Mutating the result doesn't mutate the caller's split array.
    r.splits.push(999);
    expect(base.splits).toEqual([28, 56, 84]);
  });

  it('builds championship stage and final results with defensive copies', () => {
    const base = stageBase();
    const stage = buildChampionshipStageResults(base, {
      difficulty: 'national', times: [112.34], splits: [base.splits], total: 112.34, target: 300, stageIndex: 0, finalMedal: 'gold',
    });
    expect(stage.kind).toBe('stage');
    expect(stage.mode).toBe('championship');
    expect(stage.championship?.stageIndex).toBe(0);
    expect(stage.championship?.times).toEqual([112.34]);
    expect(stage.buttons.map(b => b.action)).toEqual(['next', 'retry', 'toMenu']);
    expect(stage.buttons.find(b => b.primary)?.action).toBe('next');

    const final = buildChampionshipFinalResults(base, {
      difficulty: 'national', times: [112.34, 120, 130], splits: [base.splits, [], []], total: 362.34, target: 300,
      bestPrev: 370, newChampBest: true, finalMedal: 'silver',
    });
    expect(final.kind).toBe('final');
    expect(final.championship?.newChampBest).toBe(true);
    expect(final.championship?.bestPrev).toBe(370);
    expect(final.championship?.finalMedal).toBe('silver');
    expect(final.buttons.map(b => b.action)).toEqual(['toGarage', 'toMenu']);
    expect(final.buttons.find(b => b.primary)?.action).toBe('toGarage');
  });
});

describe('translations', () => {
  const entries = Object.entries(getTranslations());

  it('has non-empty English and French copy with matching placeholders', () => {
    expect(entries.length).toBeGreaterThan(150);
    for (const [key, entry] of entries) {
      expect(entry.en.trim().length, `${key}.en`).toBeGreaterThan(0);
      expect(entry.fr.trim().length, `${key}.fr`).toBeGreaterThan(0);
      const placeholders = (s: string) => (s.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');
      expect(placeholders(entry.fr), `${key} placeholders`).toBe(placeholders(entry.en));
    }
  });

  it('defines every literal t(\'key\') used in the source', () => {
    const root = join(__dirname, '..', 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, name.name);
        if (name.isDirectory()) walk(full);
        else if (name.name.endsWith('.ts')) files.push(full);
      }
    };
    walk(root);
    const dict = getTranslations();
    const missing: string[] = [];
    for (const file of files) {
      if (file.endsWith('i18n.ts')) continue;
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/\bt\(\s*'([^']+)'\s*[,)]/g)) {
        if (!(m[1] in dict)) missing.push(`${file}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
