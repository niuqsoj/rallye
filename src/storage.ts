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
  /** Plush nodding dog on the dashboard in cockpit view (spring-animated). */
  noddingDog: boolean;
  /** Automatic 15–20 s TV-style recap after finishing a run. */
  stageRecap: boolean;
  /** Per stage|car rival choice: 'best' (default) or a saved ghost run id. */
  ghostSelection: Record<string, string>;
  /** Per-circuit time of day chosen in the race menu (persisted). */
  timeOfDay: Record<StageId, TimeOfDay>;
  volumeMaster: number;
  volumeSfx: number;
  volumeMusic: number;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'auto', quality: 'high', dynamicRes: true, fov: 62, shake: 1.0,
  transmission: 'auto', camera: 'chase', ghost: true, gamepadRumble: true, windshieldFx: true,
  noddingDog: true, stageRecap: true, ghostSelection: {},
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
    const ghostSelection: Record<string, string> = {};
    if (parsed.ghostSelection && typeof parsed.ghostSelection === 'object') {
      for (const [k, v] of Object.entries(parsed.ghostSelection)) {
        if (typeof v === 'string' && v.length > 0 && v.length <= 160) ghostSelection[k] = v;
      }
    }
    return {
      settings: {
        ...DEFAULT_SETTINGS, ...parsed, timeOfDay, ghostSelection,
        gamepadRumble: parsed.gamepadRumble !== false,
        windshieldFx: parsed.windshieldFx !== false,
        noddingDog: parsed.noddingDog !== false,
        stageRecap: parsed.stageRecap !== false,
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
  samples: Float32Array; // 9 floats per sample @20Hz: x y z qx qy qz qw steer speed(m/s)
  splitTimes: number[];
  /** Optional save date (ms); legacy best-slot records may omit it. */
  date?: number;
}

export type GhostRunSource = 'archive' | 'import';
export interface GhostRun extends GhostRecord {
  id: string;
  date: number;
  source: GhostRunSource;
}

export const MAX_ARCHIVED_GHOSTS = 8;
export const MAX_IMPORTED_GHOSTS = 30;

const DB_NAME = 'rallye-ghosts';
const DB_VERSION = 2;
const STORE = 'ghosts';
const RUNS = 'runs';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(RUNS)) db.createObjectStore(RUNS, { keyPath: 'id' });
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

function makeRunId(prefix: GhostRunSource): string {
  try {
    const uuid = (globalThis as any).crypto?.randomUUID?.();
    if (uuid) return `${prefix}-${uuid}`;
  } catch { /* fall through */ }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function putRun(run: GhostRun): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(RUNS, 'readwrite');
      tx.objectStore(RUNS).put(run);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch { return false; }
}

async function deleteRun(id: string): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(RUNS, 'readwrite');
      tx.objectStore(RUNS).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch { return false; }
}

/** All saved archive/imported ghosts, newest first. */
export async function listGhostRuns(): Promise<GhostRun[]> {
  try {
    const db = await openDb();
    const all = await new Promise<GhostRun[]>((resolve) => {
      const tx = db.transaction(RUNS, 'readonly');
      const req = tx.objectStore(RUNS).getAll();
      req.onsuccess = () => resolve((req.result as GhostRun[]) ?? []);
      req.onerror = () => resolve([]);
    });
    return all.filter(r => r && typeof r.id === 'string' && r.samples && typeof r.time === 'number')
      .sort((a, b) => b.date - a.date);
  } catch { return []; }
}

async function trimRuns(source: GhostRunSource, stage: StageId, car: CarId, keep: number) {
  const all = await listGhostRuns();
  const matching = all.filter(r => r.source === source && r.stage === stage && (source === 'archive' ? r.car === car : true));
  for (const old of matching.slice(keep)) await deleteRun(old.id);
}

/**
 * Save a new best ghost. The previous best for this stage|car is archived as a
 * local rival first; older archives beyond the cap are pruned. Never rejects.
 */
export async function saveBestGhost(key: string, rec: GhostRecord): Promise<{ archived: GhostRun | null }> {
  const stage = rec.stage, car = rec.car;
  let archived: GhostRun | null = null;
  const prev = await getGhost(key);
  if (prev && prev.samples && prev.samples.length >= 18 && (prev.stage ?? stage) === stage) {
    archived = {
      ...prev,
      stage: prev.stage ?? stage,
      car: prev.car ?? car,
      splitTimes: Array.isArray(prev.splitTimes) ? prev.splitTimes : [],
      samples: prev.samples instanceof Float32Array ? prev.samples : new Float32Array(prev.samples),
      id: makeRunId('archive'),
      date: prev.date ?? Date.now(),
      source: 'archive',
    };
    if (!(await putRun(archived))) archived = null;
    else await trimRuns('archive', stage, car, MAX_ARCHIVED_GHOSTS);
  }
  await putGhost(key, { ...rec, date: rec.date ?? Date.now() });
  return { archived };
}

/** Store an imported rival ghost. Returns the saved run or null when storage failed. */
export async function addImportedGhost(rec: GhostRecord, labelDate = Date.now()): Promise<GhostRun | null> {
  // Reject importing the exact same trace twice (idempotent paste of a shared code).
  const existing = await listGhostRuns();
  const sameSamples = (a: Float32Array, b: Float32Array) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  };
  const dup = existing.find(r => r.source === 'import' && r.stage === rec.stage && r.car === rec.car
    && r.livery === rec.livery && r.time === rec.time && sameSamples(r.samples, rec.samples));
  if (dup) return dup;
  const run: GhostRun = {
    ...rec,
    samples: rec.samples instanceof Float32Array ? rec.samples : new Float32Array(rec.samples),
    splitTimes: [...(rec.splitTimes ?? [])],
    id: makeRunId('import'),
    date: labelDate,
    source: 'import',
  };
  if (!(await putRun(run))) return null;
  await trimRuns('import', rec.stage, rec.car, MAX_IMPORTED_GHOSTS);
  return run;
}

export async function removeGhostRun(id: string): Promise<boolean> {
  return deleteRun(id);
}

/** A saved run is selectable for the player's stage/car: archives match both, imports match the stage. */
export function ghostRunFits(run: Pick<GhostRun, 'stage' | 'car' | 'source'>, stage: StageId, car: CarId): boolean {
  if (run.stage !== stage) return false;
  return run.source === 'import' ? true : run.car === car;
}

/** Resolve the persisted pick for a stage|car against the library; unknown picks fall back to Best. */
export function resolveGhostPick(runs: GhostRun[], stage: StageId, car: CarId, pick: string | undefined): GhostRun | null {
  if (!pick || pick === 'best') return null;
  const run = runs.find(r => r.id === pick);
  return run && ghostRunFits(run, stage, car) ? run : null;
}

// ---- Photo gallery (IndexedDB, separate database from ghosts) ----
export const MAX_GALLERY_SHOTS = 12;
export const MAX_GALLERY_BYTES = 48 * 1024 * 1024;

export interface GalleryMeta {
  id: string;
  date: number;
  stage: StageId;
  car: CarId;
  livery: number;
  width: number;
  height: number;
  /** Bytes of the full PNG blob. */
  size: number;
  fov: number;
  exposureEv: number;
  hour: number;
  filter: string;
  shutter: number;
  hideCar: boolean;
}

export interface GalleryShot extends GalleryMeta {
  blob: Blob;
  thumb: Blob;
}

const GALLERY_DB = 'rallye-gallery';
const GALLERY_VERSION = 1;
const GALLERY_META = 'meta';
const GALLERY_FILES = 'files';

interface GalleryFile { id: string; blob: Blob; thumb: Blob; }

function openGalleryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(GALLERY_DB, GALLERY_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(GALLERY_META)) db.createObjectStore(GALLERY_META, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(GALLERY_FILES)) db.createObjectStore(GALLERY_FILES, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Oldest-first ids to remove so that adding a shot of `incomingSize` bytes keeps
 * the library within count and byte caps. Pure for unit tests.
 */
export function selectGalleryEvictions(metas: readonly Pick<GalleryMeta, 'id' | 'date' | 'size'>[], incomingSize: number, maxShots = MAX_GALLERY_SHOTS, maxBytes = MAX_GALLERY_BYTES): string[] {
  const old = metas.slice().sort((a, b) => a.date - b.date);
  const removed: string[] = [];
  let count = old.length;
  let bytes = old.reduce((a, m) => a + Math.max(0, m.size || 0), 0);
  let i = 0;
  while (i < old.length && (count + 1 > maxShots || bytes + incomingSize > maxBytes)) {
    const m = old[i++];
    removed.push(m.id);
    count--;
    bytes -= Math.max(0, m.size || 0);
  }
  return removed;
}

/** Saved photo metadata, newest first. Never rejects. */
export async function listGalleryMetas(): Promise<GalleryMeta[]> {
  try {
    const db = await openGalleryDb();
    const all = await new Promise<GalleryMeta[]>((resolve) => {
      const tx = db.transaction(GALLERY_META, 'readonly');
      const req = tx.objectStore(GALLERY_META).getAll();
      req.onsuccess = () => resolve((req.result as GalleryMeta[]) ?? []);
      req.onerror = () => resolve([]);
    });
    return all.filter(m => m && typeof m.id === 'string' && typeof m.date === 'number')
      .sort((a, b) => b.date - a.date);
  } catch { return []; }
}

/** Load one full shot with its PNG and thumbnail blobs. */
export async function loadGalleryShot(id: string): Promise<GalleryShot | null> {
  try {
    const db = await openGalleryDb();
    return await new Promise<GalleryShot | null>((resolve) => {
      const tx = db.transaction([GALLERY_META, GALLERY_FILES], 'readonly');
      const metaReq = tx.objectStore(GALLERY_META).get(id);
      const fileReq = tx.objectStore(GALLERY_FILES).get(id);
      tx.oncomplete = () => {
        const meta = metaReq.result as GalleryMeta | undefined;
        const file = fileReq.result as GalleryFile | undefined;
        if (meta && file?.blob) resolve({ ...meta, blob: file.blob, thumb: file.thumb ?? file.blob });
        else resolve(null);
      };
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });
  } catch { return null; }
}

/** Store a shot, evicting oldest entries to stay within caps. Returns stored meta or null. */
export async function addGalleryShot(shot: GalleryShot, maxShots = MAX_GALLERY_SHOTS, maxBytes = MAX_GALLERY_BYTES): Promise<GalleryMeta | null> {
  if (!(shot.size > 0) || shot.size > maxBytes) return null;
  try {
    const metas = await listGalleryMetas();
    const evict = selectGalleryEvictions(metas, shot.size, maxShots, maxBytes);
    const { blob, thumb, ...meta } = shot;
    const db = await openGalleryDb();
    const ok = await new Promise<boolean>((resolve) => {
      const tx = db.transaction([GALLERY_META, GALLERY_FILES], 'readwrite');
      const metaStore = tx.objectStore(GALLERY_META);
      const fileStore = tx.objectStore(GALLERY_FILES);
      for (const id of evict) { metaStore.delete(id); fileStore.delete(id); }
      metaStore.put(meta);
      fileStore.put({ id: shot.id, blob, thumb } satisfies GalleryFile);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
    return ok ? meta : null;
  } catch { return null; }
}

export async function deleteGalleryShot(id: string): Promise<boolean> {
  try {
    const db = await openGalleryDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction([GALLERY_META, GALLERY_FILES], 'readwrite');
      tx.objectStore(GALLERY_META).delete(id);
      tx.objectStore(GALLERY_FILES).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch { return false; }
}

export async function clearGallery(): Promise<boolean> {
  try {
    const db = await openGalleryDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction([GALLERY_META, GALLERY_FILES], 'readwrite');
      tx.objectStore(GALLERY_META).clear();
      tx.objectStore(GALLERY_FILES).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch { return false; }
}

export type { LiveryDef };
