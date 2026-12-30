import type { CarId, DifficultyId, StageId, QualityId, LiveryDef, TimeOfDay } from './config';
import { detectBrowserLang, type Lang } from './i18n';

export type LangSetting = 'auto' | Lang;
export type CameraSetting = 'chase' | 'hood' | 'cockpit';

export interface Settings {
  lang: LangSetting;
  quality: QualityId;
  dynamicRes: boolean;
  fov: number;
  shake: number;
  transmission: 'auto' | 'manual';
  camera: CameraSetting;
  ghost: boolean;
  gamepadRumble: boolean;
  /** Cockpit windscreen dust, spray and collision cracks. */
  windshieldFx: boolean;
  /** Per-circuit time of day chosen in the race menu (persisted). */
  timeOfDay: Record<StageId, TimeOfDay>;
  volumeMaster: number;
  volumeSfx: number;
  volumeMusic: number;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'auto', quality: 'high', dynamicRes: true, fov: 62, shake: 1.0,
  transmission: 'auto', camera: 'chase', ghost: true, gamepadRumble: true, windshieldFx: true,
  timeOfDay: { alpine: 'day', forest: 'day', snow: 'day' },
  volumeMaster: 0.8, volumeSfx: 0.85, volumeMusic: 0.42,
};

const SETTINGS_KEY = 'rallye.settings.v1';
const RECORDS_KEY = 'rallye.records.v1';
const CHAMP_KEY = 'rallye.championship.v1';
const CHAMPBEST_KEY = 'rallye.champbest.v1';

export function resolveLang(setting: LangSetting): Lang {
  return setting === 'auto' ? detectBrowserLang() : setting;
}

export function loadSettings(): { settings: Settings; existed: boolean } {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { settings: { ...DEFAULT_SETTINGS }, existed: false };
    const parsed = JSON.parse(raw) ?? {};
    const timeOfDay: Record<StageId, TimeOfDay> = { ...DEFAULT_SETTINGS.timeOfDay };
    if (parsed.timeOfDay && typeof parsed.timeOfDay === 'object') {
      for (const id of ['alpine', 'forest', 'snow'] as StageId[]) {
        const v = parsed.timeOfDay[id];
        if (v === 'day' || v === 'night') timeOfDay[id] = v;
      }
    }
    return {
      settings: {
        ...DEFAULT_SETTINGS, ...parsed, timeOfDay,
        gamepadRumble: parsed.gamepadRumble !== false,
        windshieldFx: parsed.windshieldFx !== false,
      },
      existed: true,
    };
  } catch {
    return { settings: { ...DEFAULT_SETTINGS }, existed: false };
  }
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export interface StageRecord { time: number; splits: number[]; date: number; car: CarId; livery: number; ghost?: boolean }
export interface Records {
  best: Record<string, StageRecord>; // `${stage}|${car}`
}
export function loadRecords(): Records {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    if (raw) { const p = JSON.parse(raw); if (p && p.best) return p as Records; }
  } catch { /* ignore */ }
  return { best: {} };
}
export function saveRecords(r: Records) {
  try { localStorage.setItem(RECORDS_KEY, JSON.stringify(r)); } catch { /* ignore */ }
}
export const recKey = (stage: StageId, car: CarId) => `${stage}|${car}`;

export interface ChampionshipProgress {
  car: CarId;
  livery: number;
  difficulty: DifficultyId;
  stageIndex: number; // next stage to drive (0..2)
  times: number[]; // completed stage times
  splits: number[][];
  startedAt: number;
}
export function loadChampionship(): ChampionshipProgress | null {
  try {
    const raw = localStorage.getItem(CHAMP_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && typeof p.stageIndex === 'number' && p.stageIndex >= 0 && p.stageIndex < 3) return p as ChampionshipProgress;
  } catch { /* ignore */ }
  return null;
}
export function saveChampionship(p: ChampionshipProgress | null) {
  try {
    if (p) localStorage.setItem(CHAMP_KEY, JSON.stringify(p));
    else localStorage.removeItem(CHAMP_KEY);
  } catch { /* ignore */ }
}

export type ChampBest = Partial<Record<DifficultyId, { total: number; date: number; car: CarId }>>;
export function loadChampBest(): ChampBest {
  try {
    const raw = localStorage.getItem(CHAMPBEST_KEY);
    if (raw) return JSON.parse(raw) as ChampBest;
  } catch { /* ignore */ }
  return {};
}
export function saveChampBest(b: ChampBest) {
  try { localStorage.setItem(CHAMPBEST_KEY, JSON.stringify(b)); } catch { /* ignore */ }
}

// ---- Ghost storage (IndexedDB) ----
export interface GhostRecord {
  car: CarId;
  livery: number;
  stage: StageId;
  time: number;
  samples: Float32Array; // 9 floats per sample @20Hz: x y z qx qy qz qw steer wheelSpin
  splitTimes: number[];
}

const DB_NAME = 'rallye-ghosts';
const STORE = 'ghosts';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getGhost(key: string): Promise<GhostRecord | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as GhostRecord) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}

export async function putGhost(key: string, rec: GhostRecord): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(rec, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch { /* ignore */ }
}

export type { LiveryDef };
