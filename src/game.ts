import {
  STAGES, STAGE_ORDER, CARS, CAR_ORDER, QUALITY, SPLIT_FRACTIONS, formatTime, formatDelta, stageEnv,
  type CarId, type StageId, type ModeId, type DifficultyId, type QualityId, type TimeOfDay, type EnvDef,
} from './config';
import { Track, type SurfaceResult } from './track';
import { generateWorld, NIGHT_CROWD_ZONE, type WorldData, type BannerSpec } from './world';
import { Vehicle, modelPose, modelRideHeight, type VehicleInput } from './physics';
import { autopilot, resetAutopilot } from './autopilot';
import { quatRotate, quatMul, quatNorm, quatSlerp, quatFromMat, m4basis, v3norm, v3cross, clamp, lerp, type V3, type Quat } from './math';
import type { CarModel } from './gpu/gltf';
import { Renderer, type RenderCar, type RenderFrame, type RenderLight } from './render/renderer';
import { DrivingCamera, buildCamera, type CameraState, type CameraMode } from './render/camera';
import { buildReplayCamera } from './render/replayCamera';
import { ParticleSystem } from './render/particles';
import {
  ReplayRecorder, planRecap, recapAt, sampleReplay, REPLAY_SAMPLE_DT, REPLAY_SAMPLE_HZ,
  type StageReplay, type RecapPlan, type RecapPlayback, type ReplaySample,
} from './replay';
import { InputManager } from './input';
import { SoundEngine, type AudioState } from './audio';
import { createRumbleMemory, updateRumble, type RumbleMemory, type RumbleTargets } from './rumble';
import { createWindshieldState, tickWindshield, addWindshieldImpact, type WindshieldState } from './windshield';
import { weatherProfile, createWiperState, updateWipers, type WiperState } from './wipers';
import { createSkidState, clearSkidState, resetSkidTrail, updateSkidMarks } from './skidmarks';
import { createNoddingDogState, resetNoddingDog, updateNoddingDog, type NoddingDogState } from './noddingDog';
import { GameUI } from './ui';
import {
  stageMedal, isNewBestTime, champTarget, championshipFinalMedal, cloneChampionship,
  recordChampionshipRun, championshipTotal, buildTimeAttackResults, buildChampionshipStageResults,
  buildChampionshipFinalResults, type Medal, type ResultsData, type ChampionshipResultsData,
} from './results';
import { t, setLang } from './i18n';
import {
  loadSettings, saveSettings, loadRecords, saveRecords, recKey, loadChampionship, saveChampionship,
  loadChampBest, saveChampBest, getGhost, putGhost, resolveLang, saveBestGhost, listGhostRuns, addImportedGhost,
  removeGhostRun, resolveGhostPick, ghostRunFits,
  listGalleryMetas, loadGalleryShot, addGalleryShot, deleteGalleryShot, clearGallery,
  MAX_GALLERY_SHOTS, MAX_GALLERY_BYTES,
  type Settings, type Records, type ChampionshipProgress, type ChampBest, type GhostRecord, type GhostRun, type LangSetting, type CameraSetting,
  type GalleryMeta, type GalleryShot,
} from './storage';
import { encodeGhostCode, decodeGhostCode, GhostCodeError, type GhostCodeErrorCode } from './ghostCode';
import {
  PHOTO_FILTERS, DEFAULT_PHOTO_SETTINGS, clampPhotoSettings, photoEnv, clamp as clampPhoto,
  PHOTO_EXPOSURE_MIN, PHOTO_EXPOSURE_MAX, PHOTO_FOCUS_MIN, PHOTO_FOCUS_MAX,
  type PhotoSettings,
} from './photo';

const FIXED_DT = 1 / 120;
const COUNTDOWN = 3.9;
const MAX_PARTICLES = 1400;

export interface PhotoState {
  active: boolean; hideUI: boolean; pos: V3; yaw: number; pitch: number; fovDeg: number; savedT: number; dragging: boolean; frozenTime: number;
  /** Photo-only look settings (exposure, photo clock, filter, lens effects, hide car). */
  look: PhotoSettings;
  /** Camera-to-subject distance and motion captured when Photo Mode opened. */
  subjectDist: number; motionSpeed: number; motionDir: V3;
  captureBusy: boolean;
}

export interface RecapState {
  plan: RecapPlan;
  elapsed: number;
}

export interface GhostDialogState {
  mode: 'export' | 'import';
  code: string;
  msgKey: string;
  msgVars?: Record<string, string | number>;
  error: boolean;
  busy: boolean;
}

export interface RaceState {
  phase: 'countdown' | 'racing' | 'coasting' | 'done';
  elapsed: number;
  countdownT: number;
  countdownLast: number;
  goT: number;
  finished: boolean;
  finishTime: number;
  coastT: number;
  splitIndex: number;
  splitTimes: number[];
  /** Delta shown next to the timer at the last checkpoint (persists until the next one). */
  splitDeltaText: string;
  splitDeltaCls: 'good' | 'bad' | 'neutral';
  recording: number[];
  recTimer: number;
  ghostRec: GhostRecord | null;
  ghostSpin: number;
  wheelSpin: number[];
  resets: number;
  dirt: number;
  windshield: WindshieldState;
  wipers: WiperState;
  noddingDog: NoddingDogState;
}

interface WorldEntry { track: Track; world: WorldData }
interface MenuPose { p: V3; q: Quat; s: number; fx: number; fz: number; rx: number; rz: number; y: number }

function nextPaint(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = () => reject(fr.error); fr.readAsDataURL(blob); });
}

export class Game {
  renderer: Renderer;
  input: InputManager;
  audio: SoundEngine;
  ui: GameUI;
  canvas: HTMLCanvasElement;

  settings: Settings;
  records: Records;
  champBest: ChampBest;
  championship: ChampionshipProgress | null;
  private champSnapshot: ChampionshipProgress | null = null;
  lang: 'en' | 'fr';

  screen: 'boot' | 'title' | 'garage' | 'loading' | 'race' | 'results' | 'error' = 'boot';
  mode: ModeId = 'timeattack';
  selection: { car: CarId; livery: number; stage: StageId; difficulty: DifficultyId } = { car: 'aigle', livery: 0, stage: 'alpine', difficulty: 'national' };
  loadingStage: StageId = 'alpine';
  loadingMenu = false;
  errorMessage = '';
  ready = false;

  // overlays
  paused = false;
  settingsOpen = false;
  private settingsReturn: 'none' | 'current' = 'none';
  fullscreen = false;
  fullscreenError = '';
  muted = false;
  private reduceMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // world / race
  worldCache = new Map<StageId, WorldEntry>();
  track: Track | null = null;
  world: WorldData | null = null;
  currentWorldId: StageId | null = null;
  vehicle: Vehicle | null = null;
  cam: DrivingCamera = new DrivingCamera();
  particles = new ParticleSystem();
  race: RaceState = this.freshRace();
  results: ResultsData | null = null;
  ghost: GhostRecord | null = null;
  /** Archive + imported rival ghosts (newest first); best slots stay in the legacy store. */
  ghostRuns: GhostRun[] = [];
  ghostDialog: GhostDialogState | null = null;
  lastReplay: StageReplay | null = null;
  recap: RecapState | null = null;
  private replayRec: ReplayRecorder | null = null;
  private replayStep = 0;
  private replaySpins: [number, number, number, number] = [0, 0, 0, 0];
  private replayFinishMarked = false;
  private pendingReplayReset = false;
  /** Pending best-ghost archive + save; UI reads await this so a just-saved best is exportable immediately. */
  private bestGhostSave: Promise<void> | null = null;
  private finishLamp: { x: number; y: number; z: number; rx: number; rz: number } | null = null;
  private menuPose: MenuPose | null = null;
  private menuT = 0;
  private currentCamera: CameraState | null = null;
  private finishLampStart: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };
  readonly skid = createSkidState();
  private lastAlpha = 0;
  simAccum = 0;
  lastRumble: RumbleTargets = { strong: 0, weak: 0 };
  private rumbleMemory: RumbleMemory = createRumbleMemory();

  // test hooks
  testInput: VehicleInput | null = null;
  autoDrive = false;
  autoDriveSpeed = 1;

  // photo
  photo: PhotoState = {
    active: false, hideUI: false, pos: [0, 2, 0], yaw: 0, pitch: 0, fovDeg: 60, savedT: 0, dragging: false, frozenTime: 0,
    look: { ...DEFAULT_PHOTO_SETTINGS }, subjectDist: 8, motionSpeed: 0, motionDir: [0, 0, 1], captureBusy: false,
  };
  lastCaptureDataUrl: string | null = null;

  // gallery (IndexedDB stored PNG shots)
  galleryOpen = false;
  gallery: GalleryMeta[] = [];
  galleryThumbs: Record<string, string> = {};
  galleryViewId: string | null = null;
  galleryViewMeta: GalleryMeta | null = null;
  galleryConfirm: 'clear' | 'delete' | null = null;
  galleryBusy = false;
  private galleryViewUrl: string | null = null;
  private galleryThumbUrls: string[] = [];

  // perf / dynamic res
  private frameRing: number[] = [];
  private frameHead = 0;
  adaptiveSteps: { t: number; scale: number; fps: number; dir: 'up' | 'down' }[] = [];
  private adaptAccum = 0; private adaptFrames: number[] = []; private goodStreak = 0; private badStreak = 0;
  cssW = 1; cssH = 1; dpr = 1; renderScale = 1;
  private perfT0 = performance.now();

  constructor(opts: { canvas: HTMLCanvasElement; renderer: Renderer; input: InputManager; audio: SoundEngine; settings: Settings; settingsExisted: boolean; records: Records; }) {
    this.canvas = opts.canvas;
    this.renderer = opts.renderer;
    this.input = opts.input;
    this.audio = opts.audio;
    this.settings = opts.settings;
    this.records = opts.records;
    this.champBest = loadChampBest();
    this.championship = loadChampionship();
    this.lang = resolveLang(this.settings.lang);
    // quality default: if first visit, prefer balanced on integrated GPUs
    if (!opts.settingsExisted) {
      const info = this.renderer.adapterInfo;
      const low = info.software || (!/nvidia|amd|radeon/i.test(info.vendor + info.architecture));
      if (low) this.settings.quality = 'balanced';
    }
    setLang(this.lang);
    this.renderScale = QUALITY[this.settings.quality].baseScale;
    this.cssW = window.innerWidth; this.cssH = window.innerHeight; this.dpr = window.devicePixelRatio || 1;
    this.particles.budget = QUALITY[this.settings.quality].particleBudget;
    this.ui = new GameUI(this);
    this.cam.mode = this.settings.camera;
    this.cam.baseFov = this.settings.fov;
    this.cam.shakeAmount = this.settings.shake * this.shakeScale();
    try {
      const rm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      rm?.addEventListener?.('change', (ev) => { this.reduceMotion = ev.matches; });
    } catch { /* older browsers */ }

    this.renderer.onError = (msg) => { this.errorMessage = msg; this.screen = 'error'; this.input.setCapturing(false); this.ui.render(); };
    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('fullscreenchange', () => {
      this.fullscreen = !!document.fullscreenElement; this.fullscreenError = '';
      this.onResize();
      this.ui.render();
    });
    const unlockAudio = () => { this.audio.resume(); };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);
    this.bindPhotoMouse();
    this.renderer.resize(this.cssW, this.cssH, this.dpr, this.renderScale);
    this.applyAudioVolumes();
    this.installTestApi();
  }

  private freshRace(): RaceState {
    return {
      phase: 'countdown', elapsed: 0, countdownT: COUNTDOWN, countdownLast: 4, goT: 0, finished: false, finishTime: 0, coastT: 0,
      splitIndex: 0, splitTimes: [], splitDeltaText: '', splitDeltaCls: 'neutral', recording: [], recTimer: 0,
      ghostRec: null, ghostSpin: 0, wheelSpin: [0, 0, 0, 0], resets: 0, dirt: 0.05,
      windshield: createWindshieldState(),
      wipers: createWiperState(),
      noddingDog: createNoddingDogState(),
    };
  }

  // ------------------------------------------------------------------ boot
  async boot() {
    this.loadingStage = this.selection.stage; this.loadingMenu = true;
    this.screen = 'loading'; this.ui.render();
    await nextPaint();
    await this.loadWorldForStage(this.selection.stage);
    await this.refreshGhostLibrary();
    await this.refreshGalleryMeta();
    this.menuPose = null;
    this.refreshMenuPose();
    this.currentWorldId = this.selection.stage;
    this.menuT = 0;
    this.screen = 'title';
    this.ready = true;
    this.ui.render();
  }

  private ensureWorld(stageId: StageId): WorldEntry {
    let entry = this.worldCache.get(stageId);
    if (!entry) {
      const def = STAGES[stageId];
      const track = new Track(def);
      const world = generateWorld(track, def, this.bannerLabels(stageId));
      entry = { track, world };
      this.worldCache.set(stageId, entry);
    }
    return entry;
  }

  private async loadWorldForStage(stageId: StageId) {
    const entry = this.ensureWorld(stageId);
    if (this.world !== entry.world) {
      this.renderer.setWorld(entry.world);
      this.applyBanners();
    }
    this.track = entry.track; this.world = entry.world; this.currentWorldId = stageId;
  }

  private bannerLabels(stageId: StageId): BannerSpec {
    const sponsors: [string, string, string] = this.lang === 'fr' ? ['AIGLE PNEUS', 'NORD CARBURANT', 'GARAGE DU COL'] : ['AIGLE TYRES', 'NORD FUEL', 'COL GARAGE'];
    return { startLabel: t('banner.start'), finishLabel: t('banner.finish'), stageName: t(STAGES[stageId].nameKey), sponsors, numbers: `0${STAGES[stageId].number}` };
  }

  private applyBanners() {
    if (this.currentWorldId) this.renderer.updateBanners(this.bannerLabels(this.currentWorldId));
  }

  private refreshMenuPose() {
    if (!this.track) return;
    const s = this.track.startS + 26;
    const c = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
    this.track.centerAt(s, c);
    // Model-frame pose: GLB origin is the ground-contact plane (tyre bottoms at y = 0),
    // so the menu car sits directly on the road surface and lies in the road plane
    // (grade + bank) instead of floating at the physics chassis height.
    const fwd = v3norm([c.fx, c.fy, c.fz]);
    const left = v3norm(v3cross([c.nx, c.ny, c.nz], fwd));
    const up = v3norm(v3cross(fwd, left));
    const q = quatFromMat(m4basis(left, up, fwd, [0, 0, 0]));
    const p: V3 = [c.x, c.y, c.z];
    this.menuPose = { p, q, s, fx: c.fx, fz: c.fz, rx: c.rx, rz: c.rz, y: c.y };
  }

  // ------------------------------------------------------------------ time of day / env
  timeOfDayFor(stageId: StageId): TimeOfDay {
    return this.settings.timeOfDay?.[stageId] === 'night' ? 'night' : 'day';
  }

  currentTimeOfDay(): TimeOfDay {
    return this.timeOfDayFor(this.selection.stage);
  }

  envForStage(stageId: StageId): EnvDef {
    return stageEnv(STAGES[stageId], this.timeOfDayFor(stageId));
  }

  currentEnv(): EnvDef {
    return this.envForStage(this.selection.stage);
  }

  private stopRumble() {
    if (this.lastRumble.strong !== 0 || this.lastRumble.weak !== 0) this.lastRumble = { strong: 0, weak: 0 };
    this.rumbleMemory = createRumbleMemory();
    this.input.stopRumble();
  }

  // ------------------------------------------------------------------ navigation
  async goTitle() {
    if (this.screen === 'title') { if (this.galleryOpen) this.closeGallery(); return; }
    this.resetGalleryState();
    this.paused = false; this.photo.active = false; this.settingsOpen = false;
    this.recap = null; this.ghostDialog = null; this.lastReplay = null; this.replayRec = null;
    if (this.bestGhostSave) { await this.bestGhostSave; this.bestGhostSave = null; }
    this.input.setCapturing(false); this.autoDrive = false; this.testInput = null;
    if (this.currentWorldId !== this.selection.stage || !this.world) {
      this.loadingStage = this.selection.stage; this.loadingMenu = true; this.screen = 'loading'; this.ui.render(); await nextPaint();
      await this.loadWorldForStage(this.selection.stage); this.menuPose = null;
    }
    this.refreshMenuPose(); this.menuT = 0;
    this.screen = 'title'; this.ui.render();
  }

  async openGarage(mode: ModeId) {
    this.resetGalleryState();
    this.mode = mode;
    this.recap = null; this.ghostDialog = null; this.lastReplay = null; this.replayRec = null;
    if (this.bestGhostSave) { await this.bestGhostSave; this.bestGhostSave = null; }
    if (mode === 'championship') {
      const resumeStage = this.championship ? STAGE_ORDER[this.championship.stageIndex] : null;
      const stageToShow = resumeStage ?? this.selection.stage;
      if (this.currentWorldId !== stageToShow) {
        this.loadingStage = stageToShow; this.loadingMenu = true; this.screen = 'loading'; this.ui.render(); await nextPaint();
        await this.loadWorldForStage(stageToShow); this.menuPose = null; this.refreshMenuPose();
      }
    } else if (this.currentWorldId !== this.selection.stage) {
      await this.selectStage(this.selection.stage, false);
    }
    this.refreshMenuPose();
    this.screen = 'garage'; this.ui.render();
  }

  selectCar(id: CarId) {
    if (!CARS[id]) return;
    this.selection.car = id; this.selection.livery = 0;
    this.refreshMenuPose();
    this.ui.render();
  }

  selectLivery(i: number) {
    const lv = CARS[this.selection.car].liveries;
    this.selection.livery = clamp(Math.floor(i), 0, lv.length - 1);
    this.ui.render();
  }

  async selectStage(id: StageId, renderAfter = true) {
    if (!STAGES[id]) return;
    const changed = id !== this.selection.stage;
    this.selection.stage = id;
    if (changed || this.currentWorldId !== id) {
      this.loadingStage = id; this.loadingMenu = true; this.screen = 'loading'; this.ui.render(); await nextPaint();
      await this.loadWorldForStage(id); this.menuPose = null; this.refreshMenuPose();
      this.screen = 'garage';
    }
    if (renderAfter) this.ui.render();
  }

  resumeChampionship() {
    const ch = this.championship;
    if (!ch) { this.openGarage('championship'); return; }
    this.mode = 'championship';
    this.selection.car = ch.car; this.selection.livery = ch.livery; this.selection.difficulty = ch.difficulty;
    this.selection.stage = STAGE_ORDER[clamp(ch.stageIndex, 0, 2)];
    this.champSnapshot = cloneChampionship(ch);
    this.beginStage(this.selection.stage);
  }

  startSelected() {
    if (this.mode === 'championship') {
      const ch: ChampionshipProgress = {
        car: this.selection.car, livery: this.selection.livery, difficulty: this.selection.difficulty,
        stageIndex: 0, times: [], splits: [], startedAt: Date.now(),
      };
      this.championship = ch; saveChampionship(ch);
      this.champSnapshot = cloneChampionship(ch);
      this.selection.stage = STAGE_ORDER[0];
      this.beginStage(this.selection.stage);
    } else {
      this.beginStage(this.selection.stage);
    }
  }

  // ------------------------------------------------------------------ stage start
  async beginStage(stageId: StageId) {
    this.resetGalleryState();
    this.screen = 'loading'; this.loadingStage = stageId; this.loadingMenu = false; this.paused = false; this.settingsOpen = false; this.photo.active = false;
    this.recap = null; this.ghostDialog = null; this.lastReplay = null; this.replayRec = null;
    if (this.bestGhostSave) { await this.bestGhostSave; this.bestGhostSave = null; }
    this.errorMessage = '';
    this.input.setCapturing(false);
    this.ui.render();
    await nextPaint();
    const entry = this.ensureWorld(stageId);
    if (this.world !== entry.world) {
      this.renderer.setWorld(entry.world);
      this.applyBanners();
    }
    this.track = entry.track; this.world = entry.world; this.currentWorldId = stageId;
    this.selection.stage = stageId;
    const track = this.track!;
    const car = CARS[this.selection.car];
    this.vehicle = new Vehicle(car, track);
    this.vehicle.autoTransmission = this.settings.transmission === 'auto';
    this.vehicle.resetToTrack(track, 8.5, 0);
    this.vehicle.consumeEvents();
    this.cam = new DrivingCamera();
    this.cam.baseFov = this.settings.fov; this.cam.shakeAmount = this.settings.shake * this.shakeScale(); this.cam.mode = this.settings.camera;
    this.particles.budget = QUALITY[this.settings.quality].particleBudget;
    this.particles.clear();
    clearSkidState(this.skid);
    resetAutopilot(this.vehicle);
    this.race = this.freshRace();
    this.simAccum = 0;
    this.cheerCooldown = 0;
    this.lastRumble = { strong: 0, weak: 0 };
    this.rumbleMemory = createRumbleMemory();
    this.input.stopRumble();
    // finish gantry lights
    const c = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
    track.centerAt(track.finishS, c);
    this.finishLamp = { x: c.x, y: c.y, z: c.z, rx: c.rx, rz: c.rz };
    track.centerAt(track.startS, c);
    this.finishLampStart = { x: c.x, y: c.y, z: c.z };
    // ghost: selected local rival/import, falling back to the best-run ghost for this car
    this.ghost = null; this.race.ghostRec = null;
    if (this.mode === 'timeattack' && this.settings.ghost) {
      try {
        const key = recKey(stageId, this.selection.car);
        const picked = resolveGhostPick(this.ghostRuns, stageId, this.selection.car, this.settings.ghostSelection?.[key]);
        this.race.ghostRec = picked ?? await getGhost(key);
      } catch { this.race.ghostRec = null; }
    }
    this.input.scanGamepads();
    this.input.setCapturing(true);
    this.screen = 'race';
    this.lastAlpha = 0;
    this.ui.render();
    this.ui.renderHudStructure();
    this.audio.resume();
  }

  // ------------------------------------------------------------------ pause / overlays
  setPaused(v: boolean) {
    if (this.screen !== 'race' || this.photo.active) return;
    this.paused = v; this.settingsOpen = false;
    if (v) this.stopRumble();
    this.input.setCapturing(!v);
    this.ui.render();
  }

  openSettings(_returnTo: string) {
    this.settingsOpen = true; this.fullscreenError = '';
    if (this.screen === 'race') { this.paused = true; this.input.setCapturing(false); }
    this.ui.render();
  }

  /** Controller B / gallery Escape: close the topmost layer without risking accidental quits. */
  gamepadBack() {
    if (this.galleryOpen) { this.galleryBack(); return; }
    if (this.settingsOpen) { this.closeSettings(); return; }
    if (this.ghostDialog) { this.ghostDialog = null; this.ui.render(); return; }
    if (this.recap) { this.skipRecap(); return; }
    if (this.photo.active) { this.exitPhoto(); return; }
    if (this.screen === 'race' && this.paused) { this.setPaused(false); return; }
    if (this.screen === 'garage' || this.screen === 'results') { void this.goTitle(); return; }
  }

  closeSettings() {
    this.settingsOpen = false; this.fullscreenError = '';
    this.ui.render();
  }

  async toggleFullscreen() {
    const el = document.documentElement as any;
    if (!document.fullscreenEnabled && !el.webkitRequestFullscreen) {
      this.fullscreenError = t('settings.fullscreen.unsupported'); this.ui.render(); return;
    }
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      } else {
        if (document.exitFullscreen) await document.exitFullscreen();
      }
      this.fullscreenError = '';
    } catch {
      this.fullscreenError = t('settings.fullscreen.denied');
      this.ui.toast(this.fullscreenError, 'bad');
    }
    this.fullscreen = !!document.fullscreenElement;
    this.ui.render();
    // some browsers resize after a tick
    setTimeout(() => this.onResize(), 120);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    if (this.screen === 'race') this.ui.renderHudStructure();
    this.ui.render();
  }

  cycleQuickLanguage() {
    this.changeSetting('lang', this.lang === 'fr' ? 'en' : 'fr');
  }

  // ------------------------------------------------------------------ settings
  private applyAudioVolumes() {
    this.audio.setVolumes(this.settings.volumeMaster, this.settings.volumeSfx, this.settings.volumeMusic);
  }

  private applyLanguage() {
    this.lang = resolveLang(this.settings.lang);
    setLang(this.lang);
    this.applyBanners();
    if (this.screen === 'race') { this.ui.renderHudStructure(); }
    this.ui.render();
  }

  private applyQuality() {
    const q = QUALITY[this.settings.quality];
    this.renderer.setQuality(q);
    this.particles.budget = q.particleBudget;
    this.renderScale = q.baseScale;
    this.goodStreak = 0; this.badStreak = 0; this.adaptAccum = 0; this.adaptFrames = [];
    this.renderer.resize(this.cssW, this.cssH, this.dpr, this.renderScale);
  }

  applyLiveRange(key: string, value: number) {
    if (key === 'fov') { this.settings.fov = value; this.cam.baseFov = value; }
    else if (key === 'shake') { this.settings.shake = value; this.cam.shakeAmount = value; }
    else if (key === 'volumeMaster') { this.settings.volumeMaster = value; this.audio.setVolumes(value, this.settings.volumeSfx, this.settings.volumeMusic); return; }
    else if (key === 'volumeSfx') { this.settings.volumeSfx = value; this.audio.setVolumes(this.settings.volumeMaster, value, this.settings.volumeMusic); return; }
    else if (key === 'volumeMusic') { this.settings.volumeMusic = value; this.audio.setVolumes(this.settings.volumeMaster, this.settings.volumeSfx, value); return; }
    saveSettings(this.settings);
  }

  changeSetting(key: string, value: any) {
    switch (key) {
      case 'lang': {
        this.settings.lang = value as LangSetting;
        saveSettings(this.settings);
        this.applyLanguage();
        return;
      }
      case 'quality': {
        if (!QUALITY[value as QualityId]) return;
        this.settings.quality = value as QualityId;
        saveSettings(this.settings);
        this.applyQuality();
        this.ui.render();
        return;
      }
      case 'dynamicRes': {
        this.settings.dynamicRes = value === 'on' || value === true;
        if (!this.settings.dynamicRes) { const q = QUALITY[this.settings.quality]; this.renderScale = q.baseScale; this.renderer.resize(this.cssW, this.cssH, this.dpr, this.renderScale); }
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'fov': case 'shake': case 'volumeMaster': case 'volumeSfx': case 'volumeMusic': {
        this.applyLiveRange(key, Number(value));
        saveSettings(this.settings); this.ui.renderSettings();
        return;
      }
      case 'transmission': {
        this.settings.transmission = value === 'manual' ? 'manual' : 'auto';
        if (this.vehicle) this.vehicle.autoTransmission = this.settings.transmission === 'auto';
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'camera': {
        this.settings.camera = (['chase', 'hood', 'cockpit'].includes(value) ? value : 'chase') as CameraSetting;
        this.cam.mode = this.settings.camera;
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'ghost': {
        this.settings.ghost = value === 'on' || value === true;
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'stageRecap': {
        this.settings.stageRecap = value === 'on' || value === true;
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'ghostSelection': {
        const key = recKey(this.selection.stage, this.selection.car);
        const id = String(value ?? 'best');
        const valid = id === 'best' || !!resolveGhostPick(this.ghostRuns, this.selection.stage, this.selection.car, id);
        if (!this.settings.ghostSelection) this.settings.ghostSelection = {};
        if (valid) this.settings.ghostSelection[key] = id; else delete this.settings.ghostSelection[key];
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'gamepadRumble': {
        this.settings.gamepadRumble = value === 'on' || value === true;
        if (!this.settings.gamepadRumble) this.stopRumble();
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'windshieldFx': {
        this.settings.windshieldFx = value === 'on' || value === true;
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'noddingDog': {
        this.settings.noddingDog = value === 'on' || value === true;
        if (!this.settings.noddingDog) resetNoddingDog(this.race.noddingDog);
        saveSettings(this.settings); this.ui.render();
        return;
      }
      case 'timeOfDay': {
        const stage = (value && typeof value === 'object' ? value.stage : this.selection.stage) as StageId;
        const tod = (value && typeof value === 'object' ? value.tod : value) as TimeOfDay;
        if (!STAGES[stage] || (tod !== 'day' && tod !== 'night')) return;
        this.settings.timeOfDay[stage] = tod;
        saveSettings(this.settings);
        if (this.screen === 'race') this.ui.renderHudStructure();
        this.ui.render();
        return;
      }
      case 'difficulty': {
        if (['club', 'national', 'elite'].includes(value)) this.selection.difficulty = value as DifficultyId;
        this.ui.render();
        return;
      }
    }
  }

  onResize() {
    this.cssW = Math.max(1, window.innerWidth); this.cssH = Math.max(1, window.innerHeight); this.dpr = window.devicePixelRatio || 1;
    this.renderer.resize(this.cssW, this.cssH, this.dpr, this.renderScale);
  }

  // ------------------------------------------------------------------ race control
  restartRace() {
    if (this.screen !== 'race') return;
    if (this.mode === 'championship' && this.champSnapshot) {
      this.championship = cloneChampionship(this.champSnapshot); saveChampionship(this.championship);
    }
    this.paused = false; this.settingsOpen = false; this.photo.active = false;
    this.beginStage(this.selection.stage);
  }

  quitToTitle() {
    this.paused = false; this.settingsOpen = false; this.photo.active = false;
    this.goTitle();
  }

  private resetVehicle() {
    const v = this.vehicle, tr = this.track;
    if (!v || !tr || this.screen !== 'race' || this.race.finished) return;
    v.resetToTrack(tr, clamp(v.s, tr.startS, tr.finishS - 10), 0);
    this.race.resets++;
    this.race.phase = this.race.phase === 'countdown' ? 'countdown' : 'racing';
    resetSkidTrail(this.skid);
    this.pendingReplayReset = true;
    this.cam.reset(); resetAutopilot(v);
    this.audio.beep(330, 0.1, 0.1);
  }

  resultsAction(act: string) {
    if (this.screen !== 'results') return;
    this.audio.click();
    if (act === 'retry') {
      if (this.mode === 'championship' && this.champSnapshot) {
        this.championship = cloneChampionship(this.champSnapshot); saveChampionship(this.championship);
      }
      this.beginStage(this.selection.stage);
    } else if (act === 'next') {
      const ch = this.championship;
      if (ch && ch.stageIndex < 3) {
        this.selection.stage = STAGE_ORDER[ch.stageIndex];
        saveChampionship(ch);
        if (this.champSnapshot) this.champSnapshot = cloneChampionship(ch);
        this.beginStage(this.selection.stage);
      } else this.goTitle();
    } else if (act === 'toGarage') {
      this.openGarage(this.mode === 'championship' && !this.championship ? 'timeattack' : this.mode);
    } else if (act === 'toMenu') {
      this.goTitle();
    }
  }

  // ------------------------------------------------------------------ ghost library / codes
  async refreshGhostLibrary() {
    this.ghostRuns = await listGhostRuns();
  }

  ghostChoices(stage: StageId, car: CarId): { hasBest: boolean; runs: GhostRun[] } {
    const rec = this.records.best[recKey(stage, car)];
    return { hasBest: !!rec?.ghost, runs: this.ghostRuns.filter(r => ghostRunFits(r, stage, car)) };
  }

  /** Persisted pick, validated against the current library; unknown ids fall back to 'best'. */
  ghostPick(stage: StageId, car: CarId): string {
    const key = recKey(stage, car);
    const pick = this.settings.ghostSelection?.[key] ?? 'best';
    if (pick === 'best') return 'best';
    return resolveGhostPick(this.ghostRuns, stage, car, pick)?.id ?? 'best';
  }

  private ghostErrorKey(code: GhostCodeErrorCode | 'storage' | 'encode'): string {
    return code === 'storage' ? 'ghost.err.storage' : code === 'encode' ? 'ghost.err.encode' : `ghost.err.${code}`;
  }

  openGhostImport() {
    this.ghostDialog = { mode: 'import', code: '', msgKey: '', error: false, busy: false };
    this.ui.render();
  }

  private async resolveExportRecord(stage: StageId, car: CarId, target: 'selected' | 'best'): Promise<GhostRecord | null> {
    if (this.bestGhostSave) await this.bestGhostSave;
    let rec: GhostRecord | null = null;
    if (target === 'selected') {
      const id = this.ghostPick(stage, car);
      if (id !== 'best') rec = this.ghostRuns.find(r => r.id === id) ?? null;
    }
    if (!rec) rec = await getGhost(recKey(stage, car));
    return rec;
  }

  async exportGhostCode(stage: StageId = this.selection.stage, car: CarId = this.selection.car, target: 'selected' | 'best' = 'selected'): Promise<string | null> {
    const rec = await this.resolveExportRecord(stage, car, target);
    return rec ? encodeGhostCode(rec) : null;
  }

  async openGhostExport(target: 'selected' | 'best' = 'selected') {
    const stage = this.selection.stage, car = this.selection.car;
    const rec = await this.resolveExportRecord(stage, car, target);
    if (!rec) { this.ui.toast(t('ghost.noGhost'), 'bad'); return; }
    try {
      const code = await encodeGhostCode(rec);
      this.ghostDialog = { mode: 'export', code, msgKey: '', error: false, busy: false };
      this.ui.render();
    } catch (err) {
      const code = err instanceof GhostCodeError ? err.code : 'encode';
      this.ui.toast(t(this.ghostErrorKey(code)), 'bad');
    }
  }

  async openResultsGhostExport() {
    if (this.screen !== 'results') return;
    await this.openGhostExport('best');
  }

  async copyGhostCode() {
    const d = this.ghostDialog;
    if (!d || d.mode !== 'export') return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        // The async clipboard can stay pending when a browser blocks the permission;
        // don't leave the dialog stuck — fall back to the textarea copy path.
        const write = navigator.clipboard.writeText(d.code).then(() => true, () => false);
        ok = await Promise.race([write, new Promise<boolean>(resolve => setTimeout(() => resolve(false), 700))]);
      }
    } catch { ok = false; }
    if (!ok) {
      const ta = document.querySelector('#ghost-code-text') as HTMLTextAreaElement | null;
      if (ta) {
        ta.focus(); ta.select();
        try { ok = !!(document as any).execCommand?.('copy'); } catch { ok = false; }
      }
    }
    d.msgKey = ok ? 'ghost.copied' : 'ghost.copyManual';
    d.error = false;
    this.ui.render();
  }

  /** Decode + validate + persist an imported rival. Never touches records or best slots. */
  async importGhostCode(text: string): Promise<{ ok: boolean; error?: GhostCodeErrorCode | 'storage'; run?: GhostRun }> {
    let rec: GhostRecord;
    try { rec = await decodeGhostCode(text); }
    catch (err) { return { ok: false, error: err instanceof GhostCodeError ? err.code : 'corrupt' }; }
    const run = await addImportedGhost(rec);
    if (!run) return { ok: false, error: 'storage' };
    await this.refreshGhostLibrary();
    // Preselect the rival for the imported ghost's stage with the player's current car;
    // the garage picker can still switch back to My best or another saved run.
    if (!this.settings.ghostSelection) this.settings.ghostSelection = {};
    this.settings.ghostSelection[recKey(run.stage, this.selection.car)] = run.id;
    saveSettings(this.settings);
    return { ok: true, run };
  }

  async submitGhostImport(text: string) {
    const d = this.ghostDialog;
    if (!d || d.mode !== 'import' || d.busy) return;
    d.code = text; d.busy = true; d.msgKey = ''; d.error = false;
    const res = await this.importGhostCode(text);
    if (res.ok && res.run) {
      this.ghostDialog = null;
      const key = res.run.stage === this.selection.stage ? 'ghost.imported' : 'ghost.importedOther';
      this.ui.toast(t(key, { stage: t(STAGES[res.run.stage].nameKey), car: t(CARS[res.run.car].nameKey) }), 'good');
      this.ui.render();
      return;
    }
    const cur = this.ghostDialog;
    if (cur) {
      cur.busy = false; cur.error = true;
      cur.msgKey = this.ghostErrorKey(res.error ?? 'corrupt');
      this.ui.render();
    }
  }

  async deleteGhostRun(id: string) {
    const run = this.ghostRuns.find(r => r.id === id);
    if (!run) return;
    const ok = await removeGhostRun(id);
    if (!ok) { this.ui.toast(t('ghost.err.storage'), 'bad'); return; }
    await this.refreshGhostLibrary();
    let changed = false;
    for (const [k, v] of Object.entries(this.settings.ghostSelection ?? {})) {
      if (v === id) { this.settings.ghostSelection[k] = 'best'; changed = true; }
    }
    if (changed) saveSettings(this.settings);
    this.ui.toast(t('ghost.deleted'), 'info');
    this.ui.render();
  }

  // ------------------------------------------------------------------ stage recap
  recapPlayback(): RecapPlayback | null {
    return this.recap ? recapAt(this.recap.plan, this.recap.elapsed) : null;
  }

  getRecapInfo() {
    if (!this.recap || !this.lastReplay) return null;
    const pb = this.recapPlayback()!;
    return {
      stage: this.lastReplay.stage, car: this.lastReplay.car, livery: this.lastReplay.livery,
      clipKind: pb.clip.kind, clipIndex: pb.clipIndex, clipCount: this.recap.plan.clips.length,
      shotKind: pb.shot.kind, shotIndex: pb.shotIndex, replayTime: pb.replayTime, elapsed: pb.elapsed,
      duration: pb.duration, progress: pb.progress,
    };
  }

  /** Start the auto/rewatch recap from the Results screen. Returns false if no usable replay. */
  watchRecap(silent = false): boolean {
    if (this.screen !== 'results' || !this.lastReplay || !this.track) return false;
    const plan = planRecap(this.lastReplay, { reduceMotion: this.reduceMotion });
    if (!plan) { if (!silent) this.ui.toast(t('recap.unavailable'), 'info'); return false; }
    this.recap = { plan, elapsed: 0 };
    this.ghostDialog = null;
    this.particles.clear();
    this.input.setCapturing(false);
    this.stopRumble();
    this.ui.render();
    return true;
  }

  skipRecap() {
    if (!this.recap) return;
    this.recap = null;
    this.input.setCapturing(false);
    this.stopRumble();
    this.ui.render();
  }

  private updateRecap(dt: number) {
    if (!this.recap) return;
    this.recap.elapsed = Math.min(this.recap.plan.duration, this.recap.elapsed + clamp(dt, 0, 0.1));
    if (this.recap.elapsed >= this.recap.plan.duration - 1e-4) { this.skipRecap(); return; }
    this.audio.update(this.audioState());
  }

  private initReplayRecording() {
    const tr = this.track;
    if (!tr) return;
    this.replayRec = new ReplayRecorder(this.selection.stage, this.selection.car, this.selection.livery);
    this.replayStep = 0;
    this.replaySpins = [0, 0, 0, 0];
    this.replayFinishMarked = false;
    this.pendingReplayReset = false;
    this.captureReplaySample(0, true);
  }

  private captureReplaySample(t: number, zeroInputs = false) {
    const v = this.vehicle, rec = this.replayRec;
    if (!v || !rec) return;
    const pose = v.visualPose(1);
    const tel = v.telemetry;
    rec.add({
      t,
      p: [pose.p[0], pose.p[1], pose.p[2]],
      q: [pose.q[0], pose.q[1], pose.q[2], pose.q[3]],
      travel: [pose.travel[0], pose.travel[1], pose.travel[2], pose.travel[3]],
      steer: -v.wheelSteerAngle,
      wheelSpin: [this.replaySpins[0], this.replaySpins[1], this.replaySpins[2], this.replaySpins[3]],
      throttle: zeroInputs ? 0 : v.throttle,
      brake: zeroInputs ? 0 : v.brake,
      steerInput: zeroInputs ? 0 : v.steer,
      handbrake: zeroInputs ? 0 : v.handbrake,
      gear: v.gear,
      speed: Math.abs(tel.speed),
      rpm: tel.rpm,
      s: v.s,
      lateral: tel.lateral,
      slip: tel.slipRear + tel.slipFront,
      onRoad: tel.onRoad,
    });
  }

  private recordReplayStep(collisionHard: number, landed: number) {
    const v = this.vehicle, rec = this.replayRec;
    if (!v || !rec) return;
    this.replayStep++;
    const t = this.replayStep * FIXED_DT;
    const map = [1, 0, 3, 2]; // GLB order FL, FR, RL, RR
    for (let i = 0; i < 4; i++) this.replaySpins[i] += v.wheelOmega[map[i]] * FIXED_DT;
    if (this.pendingReplayReset) { rec.addEvent(t, 'reset'); this.pendingReplayReset = false; }
    if (collisionHard > 250) rec.addEvent(t, 'collision', collisionHard);
    if (landed > 2.4) rec.addEvent(t, 'landing', landed);
    if (this.race.finished && !this.replayFinishMarked) {
      rec.markFinish(t, this.race.finishTime);
      this.replayFinishMarked = true;
    }
    if (this.replayStep % 4 === 0) this.captureReplaySample(t, false);
  }

  // ------------------------------------------------------------------ countdown / HUD helpers
  getCountdownDisplay(): { visible: boolean; go: boolean; text: string; lights: number } {
    const r = this.race;
    if (r.phase === 'countdown') {
      const rem = r.countdownT - 0.6;
      if (rem > 0) return { visible: true, go: false, text: String(Math.min(3, Math.ceil(rem))), lights: Math.min(3, Math.ceil(rem)) };
      return { visible: true, go: true, text: t('hud.go'), lights: 3 };
    }
    if (r.phase === 'racing' && r.goT > 0) return { visible: true, go: true, text: t('hud.go'), lights: 3 };
    return { visible: false, go: false, text: '', lights: 0 };
  }

  /** Reduce camera shake dramatically when the OS asks for reduced motion. */
  private shakeScale(): number { return this.reduceMotion ? 0.15 : 1; }

  private crowdLevelAt(s: number): number {
    const tr = this.track;
    if (!tr) return 0;
    const ss = tr.samples;
    if (!ss.length) return 0;
    const toFin = tr.finishS - s;
    if (this.timeOfDayFor(tr.def.id) === 'night') {
      // At night only the start/finish public is present, so ambience/cheers follow it.
      const dStart = s - tr.startS;
      const inStart = s <= tr.startS + NIGHT_CROWD_ZONE && dStart >= -25;
      const inFinish = toFin >= -25 && toFin <= NIGHT_CROWD_ZONE;
      if (!inStart && !inFinish) return 0;
      const startLvl = inStart ? 0.25 + 0.7 * clamp(1 - Math.abs(dStart) / NIGHT_CROWD_ZONE, 0, 1) : 0;
      const finLvl = inFinish ? 0.35 + 0.65 * clamp(1 - Math.abs(toFin) / NIGHT_CROWD_ZONE, 0, 1) : 0;
      return clamp(Math.max(startLvl, finLvl), 0, 1);
    }
    const sm = ss[clamp(Math.round(s), 0, ss.length - 1)];
    let lvl = (sm.barrierL || sm.barrierR) ? 0.78 : 0;
    const start = Math.max(0, s - tr.startS);
    if (start < 55) lvl = Math.max(lvl, 0.35 + 0.6 * (1 - start / 55));
    if (toFin > -25 && toFin < 95) lvl = Math.max(lvl, 0.55 + 0.45 * clamp(1 - Math.abs(toFin) / 95, 0, 1));
    return clamp(lvl, 0, 1);
  }

  private audioState(): AudioState {
    const v = this.vehicle, tr = this.track;
    if (this.screen === 'results' && this.recap && this.lastReplay && tr) {
      const pb = this.recapPlayback();
      const s = pb ? sampleReplay(this.lastReplay, pb.replayTime) : null;
      if (s) {
        const rep = this.lastReplay;
        return {
          rpm: s.rpm, throttle: s.throttle, speed: s.speed, gear: s.gear, surface: tr.def.surface,
          zone: s.onRoad ? 0 : 2, slipRear: s.slip * 0.5, slipFront: s.slip * 0.5, airborne: false,
          braking: s.brake, shifting: false, boost: 0, paused: false, inRace: true,
          crowdLevel: this.crowdLevelAt(s.s), stage: rep.stage, night: this.timeOfDayFor(rep.stage) === 'night',
        };
      }
    }
    if (this.screen !== 'race' || !v || !tr) {
      return { rpm: 900, throttle: 0, speed: 0, gear: 1, surface: 'tarmac', zone: 0, slipRear: 0, slipFront: 0, airborne: false, braking: 0, shifting: false, boost: 0, paused: false, inRace: false, crowdLevel: 0, stage: this.selection.stage, night: false };
    }
    const tel = v.telemetry;
    const ws = v.wheelSurface[2];
    return {
      rpm: tel.rpm, throttle: tel.throttle, speed: Math.abs(tel.speed), gear: tel.gear, surface: tr.def.surface,
      zone: v.wheelContact[2] ? ws.zone : (v.wheelContact[0] ? v.wheelSurface[0].zone : 2),
      slipRear: tel.slipRear, slipFront: tel.slipFront, airborne: tel.airborne, braking: v.brake,
      shifting: tel.shifting, boost: v.boost, paused: this.paused || this.settingsOpen, inRace: true,
      crowdLevel: this.crowdLevelAt(tel.s),
      stage: tr.def.id, night: this.timeOfDayFor(tr.def.id) === 'night',
    };
  }

  // ------------------------------------------------------------------ main tick
  tick(dt: number) {
    this.input.update();
    this.ui.tickGamepadNav(dt);
    this.handleGlobalKeys();
    if (this.screen === 'error') return;
    if (this.photo.active) {
      // The gallery overlays Photo Mode; keep the camera frozen while browsing it.
      if (!this.galleryOpen) this.updatePhoto(dt);
      this.stopRumble();
      this.audio.update(this.audioState());
      return;
    }
    if (this.settingsOpen) {
      // simulation frozen while the settings sheet is open over a stage
      this.stopRumble();
      this.audio.update({ ...this.audioState(), paused: true });
      return;
    }
    if (this.screen === 'results' && this.recap) {
      this.updateRecap(dt);
      return;
    }
    if (this.screen === 'title' || this.screen === 'garage' || this.screen === 'loading') {
      this.menuT += dt;
      for (const p of this.particles.particles) p.active = false;
      this.stopRumble();
      this.audio.update(this.audioState());
      return;
    }
    if (this.screen === 'race') {
      if (this.vehicle && this.track) {
        this.updateRace(dt);
        if (!this.paused && !this.settingsOpen) {
          const surf = this.track.def.surface;
          this.particles.update(dt, surf === 'snow' ? 1.1 : surf === 'gravel' ? 0.55 : 0.7, surf === 'snow' ? -0.35 : 0.18);
        }
      } else this.audio.update(this.audioState());
      return;
    }
    if (this.screen === 'results') {
      this.stopRumble();
      this.audio.update(this.audioState());
    }
  }

  private handleGlobalKeys() {
    const input = this.input;
    // Fullscreen shortcut F works on every screen, including active driving.
    if (input.consume('KeyF')) { this.toggleFullscreen(); return; }
    if (this.galleryOpen) {
      if (input.consume('Escape')) { this.galleryBack(); }
      return;
    }
    if (this.recap) {
      if (input.consume('Escape') || input.consume('Enter') || input.consume('Space') || input.consume('GamepadPause')) this.skipRecap();
      return;
    }
    if (this.ghostDialog) {
      if (input.consume('Escape')) { this.ghostDialog = null; this.ui.render(); }
      return;
    }
    if (this.photo.active) {
      if (input.consume('Escape') || input.consume('KeyP') || input.consume('GamepadPause')) { this.exitPhoto(); return; }
      if (input.consume('KeyH')) { this.photo.hideUI = !this.photo.hideUI; this.ui.updatePhotoUI(); }
      if (input.consume('Enter')) { this.savePhoto(); }
      return;
    }
    if (this.settingsOpen) {
      if (input.consume('Escape')) this.closeSettings();
      return;
    }
    if (this.screen === 'race') {
      if (this.paused) {
        // Esc backs out of the pause menu to the main menu; P / Start resume driving.
        if (input.consume('Escape')) { this.quitToTitle(); return; }
        if (input.consume('KeyP') || input.consume('GamepadPause')) this.setPaused(false);
        return;
      }
      if (input.consume('Escape') || input.consume('KeyP') || input.consume('GamepadPause')) { this.setPaused(true); return; }
      if (input.consume('KeyM')) { this.toggleMute(); }
      const v = this.vehicle, tr = this.track;
      if (!v || !tr) return;
      if (input.consume('KeyC') || input.consume('GamepadCamera')) {
        const m = this.cam.cycle();
        this.ui.toast(t('settings.cam.' + m), 'info');
      }
      if (this.race.phase !== 'countdown' && (input.consume('KeyR') || input.consume('GamepadReset'))) this.resetVehicle();
    } else if (this.screen === 'title' || this.screen === 'garage' || this.screen === 'results') {
      if (input.consume('KeyM')) this.toggleMute();
      // Esc backs out of the garage and results screens to the main menu.
      if (this.screen !== 'title' && input.consume('Escape')) { this.goTitle(); return; }
    }
  }

  private updateRace(dt: number) {
    const v = this.vehicle!, tr = this.track!;
    const race = this.race;
    if (this.paused) { this.stopRumble(); this.audio.update(this.audioState()); return; }
    const aspect = this.cssW / this.cssH;
    let frameCollision = 0, frameLanding = 0, frameRumbleCollision = 0;

    if (race.phase === 'countdown') {
      this.stopRumble();
      race.countdownT -= dt;
      const rem = race.countdownT - 0.6;
      const light = rem > 0 ? Math.min(3, Math.ceil(rem)) : 0;
      if (light !== race.countdownLast && light >= 1 && light <= 3) { this.audio.beep(470, 0.15, 0.15); race.countdownLast = light; }
      this.simAccum += dt;
      let n = 0;
      while (this.simAccum >= FIXED_DT && n < 6) {
        v.fixedStep({ throttle: 0, brake: 0, steer: 0, handbrake: 1 }, FIXED_DT);
        v.consumeEvents(); this.simAccum -= FIXED_DT; n++;
      }
      const carI = v.visualPose(Math.min(1, Math.max(0, this.simAccum / FIXED_DT)));
      this.currentCamera = this.cam.update(dt, carI, v.telemetry, tr, 0, 0, aspect, CARS[this.selection.car].views);
      if (rem <= 0) {
        // GO!
        race.phase = 'racing'; race.goT = 0.95; race.elapsed = 0; race.countdownLast = 0;
        this.audio.beep(920, 0.3, 0.2);
        this.audio.crowdCheer(0.65); this.cheerCooldown = 4.5;
        v.v = [0, 0, 0]; v.w = [0, 0, 0];
        for (let i = 0; i < 4; i++) { v.wheelOmega[i] = 0; }
        race.wheelSpin = [0, 0, 0, 0];
        race.ghostSpin = 0; race.recTimer = 0; race.recording = [];
        this.initReplayRecording();
        this.simAccum = 0; resetAutopilot(v);
      }
      this.audio.update(this.audioState());
      return;
    }

    race.goT = Math.max(0, race.goT - dt);
    const padShift = this.input.padShiftEdges();
    let shiftUpQueued = this.input.consume('KeyE') || this.input.consume('ShiftLeft') || this.input.consume('ShiftRight') || padShift.up;
    let shiftDownQueued = this.input.consume('KeyQ') || this.input.consume('ControlLeft') || this.input.consume('ControlRight') || padShift.down;

    this.simAccum += dt;
    if (this.simAccum > 0.1) this.simAccum = 0.1;
    let steps = 0;
    while (this.simAccum >= FIXED_DT && steps < 10) {
      let input: VehicleInput;
      if (race.phase === 'coasting') {
        input = { throttle: 0, brake: 0.3, steer: 0, handbrake: 0 };
      } else if (this.autoDrive) {
        input = autopilot(v, tr);
      } else if (this.testInput) {
        input = { ...this.testInput };
      } else {
        input = this.input.drivingInput(!v.autoTransmission);
        input.shiftUp = steps === 0 ? shiftUpQueued : false;
        input.shiftDown = steps === 0 && !v.autoTransmission ? shiftDownQueued : false;
      }
      v.fixedStep(input, FIXED_DT);
      this.simAccum -= FIXED_DT;
      const ev = v.consumeEvents();
      if (ev.shifted) this.audio.shift(ev.shifted);
      if (ev.boostOff > 0.2) this.audio.boostOff();
      if (ev.collision > 0) frameRumbleCollision += ev.collision;
      if (ev.collisionHard > 250) {
        frameCollision += ev.collisionHard;
        this.audio.impact(Math.min(1, ev.collisionHard / 5200));
      }
      tickWindshield(this.race.windshield, FIXED_DT);
      if (this.settings.windshieldFx && ev.collisionHard > 0) {
        addWindshieldImpact(this.race.windshield, ev.collisionHard, CARS[this.selection.car].windshield);
      }
      if (ev.landed > 2.4) {
        frameLanding = Math.max(frameLanding, ev.landed);
        this.audio.landing(Math.min(1, ev.landed / 8));
        this.emitLanding(ev.landed);
      }
      // Dashboard nodding dog: spring-damped head driven by accelerations, bumps and impacts.
      updateNoddingDog(race.noddingDog, FIXED_DT, {
        gLong: v.telemetry.gLong, gLat: v.telemetry.gLat,
        wheelCompression: v.telemetry.wheelCompression,
        landing: ev.landed, collision: ev.collisionHard,
      });
      if (ev.reset > 0) {
        race.resets++; this.cam.reset(); resetAutopilot(v);
        this.pendingReplayReset = true;
        if (race.phase === 'coasting') { race.phase = 'done'; break; }
      }
      this.emitParticles(FIXED_DT, input);
      // dirt / snow build-up
      const tel = v.telemetry;
      const spN = Math.min(1, Math.abs(tel.speed) / 38);
      const surfWear = tr.def.surface === 'tarmac' ? 0.18 : tr.def.surface === 'gravel' ? 1.0 : 0.85;
      const dirtRate = spN * (tel.onRoad ? 0.006 * surfWear : 0.02) + Math.min(0.02, (tel.slipRear + tel.slipFront) * 0.0035) * surfWear;
      race.dirt = clamp(race.dirt + dirtRate * FIXED_DT, 0, 1);

      if (race.phase === 'racing' && !race.finished) {
        race.elapsed += FIXED_DT;
        race.recTimer += FIXED_DT;
        if (race.recTimer >= 0.05 && race.recording.length < 9 * 20 * 60 * 12) {
          race.recTimer -= 0.05;
          const avgOmega = (v.wheelOmega[0] + v.wheelOmega[1] + v.wheelOmega[2] + v.wheelOmega[3]) * 0.25;
          race.recording.push(v.p[0], v.p[1], v.p[2], v.q[0], v.q[1], v.q[2], v.q[3], -v.wheelSteerAngle, avgOmega * v.wheelRadius);
        }
        // sector splits
        if (race.splitIndex < 3) {
          const fracs = SPLIT_FRACTIONS;
          const splitS = tr.startS + (tr.finishS - tr.startS) * fracs[race.splitIndex];
          if (v.s >= splitS) {
            const tn = race.elapsed;
            race.splitTimes.push(tn);
            const rec = this.records.best[recKey(this.selection.stage, this.selection.car)];
            if (rec && rec.splits && rec.splits[race.splitIndex] != null) {
              const d = tn - rec.splits[race.splitIndex];
              this.ui.setSplitDelta(formatDelta(d), d < 0 ? 'good' : 'bad');
            } else this.ui.setSplitDelta(formatTime(tn), 'neutral');
            if (this.replayRec) this.replayRec.addEvent((this.replayStep + 1) * FIXED_DT, 'split', race.splitIndex);
            race.splitIndex++;
          }
        }
        if (v.s >= tr.finishS && race.elapsed > 4) {
          race.finished = true; race.finishTime = race.elapsed; race.phase = 'coasting'; race.coastT = 1.7;
          const bestRec = this.records.best[recKey(this.selection.stage, this.selection.car)];
          if (bestRec && typeof bestRec.time === 'number') {
            const d = race.finishTime - bestRec.time;
            this.ui.setSplitDelta(formatDelta(d), d < 0 ? 'good' : 'bad');
          } else {
            this.ui.setSplitDelta('', 'neutral');
          }
          this.audio.finishChime();
          this.audio.crowdCheer(1.0);
          if (v.gear < 0) { v.gear = 1; }
        }
      } else if (race.phase === 'coasting') {
        race.coastT -= FIXED_DT;
        if (v.s >= tr.finishS + 28) race.coastT = Math.min(race.coastT, 0.15);
        if (race.coastT <= 0) { race.phase = 'done'; break; }
      }
      if (this.replayRec && (race.phase === 'racing' || race.phase === 'coasting')) {
        this.recordReplayStep(ev.collisionHard, ev.landed);
      }
      steps++;
    }

    this.cheerCooldown = Math.max(0, this.cheerCooldown - dt);
    if (race.phase === 'racing' && !race.finished && this.cheerCooldown <= 0) {
      const speed = Math.abs(v.telemetry.speed);
      const lvl = this.crowdLevelAt(v.telemetry.s);
      if (speed > 9 && lvl > 0.55) {
        this.audio.crowdCheer(0.45 + Math.min(0.45, speed / 42));
        this.cheerCooldown = 6.5;
      }
    }

    // visual wheel spin accumulation (GLB order is FL, FR, RL, RR = physics FR, FL, RR, RL)
    const map = [1, 0, 3, 2];
    for (let i = 0; i < 4; i++) race.wheelSpin[i] += v.wheelOmega[map[i]] * dt;

    // Tyre marks from per-wheel slip/contact telemetry (racing/coasting only).
    if (race.phase === 'racing' || race.phase === 'coasting') updateSkidMarks(this.skid, tr, v.telemetry, v.wheelRadius);

    // Gamepad rumble: only off-road roughness and one pulse per barrier/tree impact
    // (on/off via Settings). On-road driving and landings stay silent.
    if (this.screen === 'race' && race.phase !== 'done') {
      const tel = v.telemetry;
      const targets = updateRumble(this.rumbleMemory, {
        speed: tel.speed, throttle: tel.throttle, brake: tel.brake, handbrake: tel.handbrake ? 1 : 0,
        slipFront: tel.slipFront, slipRear: tel.slipRear, surface: tr.def.surface,
        onRoad: tel.onRoad, airborne: tel.airborne, collision: frameRumbleCollision, landing: frameLanding,
      }, dt);
      this.lastRumble = targets;
      this.input.applyRumble(targets.strong, targets.weak, dt, this.settings.gamepadRumble);
    } else {
      this.stopRumble();
    }

    // Automatic wipers follow the light weather profile (rain on forest, snow clearing on snow).
    const wWeather = weatherProfile(tr.def.id, this.timeOfDayFor(tr.def.id) === 'night');
    if (updateWipers(race.wipers, dt, wWeather, CARS[this.selection.car].wipers.sweep)) this.audio.wiperSweep();

    this.lastAlpha = Math.min(1, Math.max(0, this.simAccum / FIXED_DT));
    const carI = v.visualPose(this.lastAlpha);
    this.cam.baseFov = this.settings.fov; this.cam.shakeAmount = this.settings.shake * this.shakeScale();
    this.currentCamera = this.cam.update(dt, carI, v.telemetry, tr, frameCollision, frameLanding, aspect, CARS[this.selection.car].views);
    this.audio.update(this.audioState());
    if (race.phase === 'done') this.finalizeStage();
  }

  // ------------------------------------------------------------------ particles
  private emitParticles(dt: number, _input: VehicleInput) {
    const v = this.vehicle, tr = this.track;
    if (!v || !tr) return;
    const tel = v.telemetry;
    const surf = tr.def.surface;
    const budget = this.particles.budget;
    const speed = Math.abs(tel.speed);
    const env = this.envForStage(tr.def.id);
    const rain = weatherProfile(tr.def.id, this.timeOfDayFor(tr.def.id) === 'night').rain;
    const vel = v.v;
    const rnd = () => Math.random();
    const emitDust = (x: number, y: number, z: number, color: [number, number, number], alpha: number, s0: number, s1: number, life: number, vy: number, back: number, spread: number, grav: number, drag: number) => {
      const f = quatRotate(v.q, [0, 0, 1]);
      this.particles.spawn({
        x: x + (rnd() - 0.5) * 0.35, y: y + rnd() * 0.12, z: z + (rnd() - 0.5) * 0.35,
        vx: vel[0] * 0.28 - f[0] * back + (rnd() - 0.5) * spread, vy: vy + rnd() * vy * 0.6, vz: vel[2] * 0.28 - f[2] * back + (rnd() - 0.5) * spread,
        life: life * (0.75 + rnd() * 0.5), size0: s0, size1: s1, color, alpha, gravity: grav, drag, floorY: y - 0.3,
      });
    };
    const chip = (x: number, y: number, z: number, color: [number, number, number], alpha: number, upMin: number, upMax: number, back: number, spread: number) => {
      const f = quatRotate(v.q, [0, 0, 1]);
      this.particles.spawn({
        x: x + (rnd() - 0.5) * 0.3, y: y + 0.08, z: z + (rnd() - 0.5) * 0.3,
        vx: vel[0] * 0.3 - f[0] * back * (0.6 + rnd() * 0.8) + (rnd() - 0.5) * spread, vy: upMin + rnd() * (upMax - upMin), vz: vel[2] * 0.3 - f[2] * back * (0.6 + rnd() * 0.8) + (rnd() - 0.5) * spread,
        life: 0.45 + rnd() * 0.35, size0: 0.045 + rnd() * 0.04, size1: 0.035, color, alpha, gravity: -11, drag: 0.35, floorY: y - 0.25,
      });
    };
    for (let w = 0; w < 4; w++) {
      if (!v.wheelContact[w]) continue;
      const wx = tel.wheelX[w], wy = tel.wheelY[w] - v.wheelRadius, wz = tel.wheelZ[w];
      const ws = v.wheelSurface[w];
      const isRear = w >= 2;
      const isDriven = CARS[this.selection.car].drive === 'awd' || (CARS[this.selection.car].drive === 'fwd' && !isRear) || (CARS[this.selection.car].drive === 'rwd' && isRear);
      const slip = tel.wheelSlip[w];
      const speedN = clamp(speed / 28, 0, 1.2);
      const off = ws.zone > 0;
      if (surf === 'snow') {
        const p = clamp((0.16 + speedN * 0.34 + (off ? 0.3 : 0) + Math.min(0.5, slip * 0.18)) * budget * (isRear ? 1.15 : 0.55) * (isDriven ? 1.2 : 0.7), 0, 0.95) * dt * 60;
        if (speed > 2.5 && rnd() < p) {
          const col: [number, number, number] = off ? [0.72, 0.78, 0.9] : [0.74, 0.8, 0.93];
          emitDust(wx, wy, wz, col, off ? 0.5 : 0.36, 0.2 + rnd() * 0.2, off ? 1.5 + rnd() * 0.8 : 1.0 + rnd() * 0.7, 0.55 + rnd() * 0.45, 1.0 + speedN * 1.6, 1.6 + rnd() * 2.4, 0.9 + speedN, -1.6, 1.5);
        }
        if (speed > 6 && rnd() < p * 0.5) {
          chip(wx, wy, wz, [0.85, 0.9, 1.0], 0.8, 1.4, 3.2, 2.0 + rnd() * 2.0, 1.6);
        }
      } else if (surf === 'gravel') {
        const wet = rain * 0.68;
        const p = clamp((0.1 + speedN * 0.24 + (off ? 0.35 : 0) + Math.min(0.58, slip * 0.28) + (tel.throttle > 0.3 && isDriven ? 0.16 : 0)) * budget * (isRear ? 1.25 : 0.55), 0, 0.95) * dt * 60;
        if (speed > 2.5 && rnd() < p) {
          const dryCol: [number, number, number] = off ? [0.4, 0.35, 0.26] : [0.48, 0.41, 0.31];
          const wetCol: [number, number, number] = off ? [0.66, 0.7, 0.75] : [0.72, 0.76, 0.82];
          const col: [number, number, number] = [lerp(dryCol[0], wetCol[0], wet), lerp(dryCol[1], wetCol[1], wet), lerp(dryCol[2], wetCol[2], wet)];
          emitDust(wx, wy, wz, col, (off ? 0.42 : 0.3) * (1 - rain * 0.22), 0.24 + rnd() * 0.2, off ? 1.5 + rnd() * 0.8 : 1.05 + rnd() * 0.8, 0.65 + rnd() * 0.55, 1.1 + speedN * 1.3, 1.4 + rnd() * 2.2, 1.0 + speedN, -0.9, 1.3);
        }
        // Light-rain rooster tails: pale fine mist kicked up by the rear tyres.
        if (rain > 0.01 && speed > 4.5 && isRear && rnd() < clamp((0.11 + speedN * 0.26 + Math.min(0.4, slip * 0.16)) * budget * rain * (isDriven ? 1.12 : 0.7), 0, 0.95) * dt * 60) {
          emitDust(wx, wy, wz, [0.77, 0.82, 0.9], 0.10 + 0.10 * rain, 0.24, 1.15 + speedN * 0.85, 0.42 + rnd() * 0.34, 0.7 + speedN * 0.75, 2.2 + rnd() * 1.6, 1.15 + speedN, -1.7, 1.35);
        }
        const pc = clamp((0.07 + speedN * 0.2 + Math.min(0.5, slip * 0.25) + (tel.throttle > 0.35 && isDriven ? 0.15 : 0) + (off ? 0.2 : 0)) * budget * (isRear ? 1.2 : 0.65), 0, 0.9) * dt * 60;
        if (speed > 3.5 && rnd() < pc) {
          chip(wx, wy, wz, off ? [0.36, 0.31, 0.24] : [0.44, 0.4, 0.34], 0.95, 1.4 + speedN * 2.0, 3.2 + speedN * 2.4, 2.2 + rnd() * 2.6, 2.2);
        }
      } else {
        // tarmac
        if (off) {
          const p = clamp((0.15 + speedN * 0.2) * budget * (isRear ? 1.2 : 0.6), 0, 0.9) * dt * 60;
          if (speed > 3 && rnd() < p) {
            emitDust(wx, wy, wz, [0.46, 0.4, 0.3], 0.33, 0.22, 1.05 + rnd() * 0.6, 0.6 + rnd() * 0.4, 1.1, 1.6, 0.9, -1.0, 1.4);
            if (rnd() < 0.6) chip(wx, wy, wz, [0.5, 0.43, 0.34], 0.9, 1.2, 2.8, 2.0, 1.8);
          }
        } else {
          if (speed > 4 && slip > 0.85 && isRear && rnd() < clamp(0.42 * budget * (slip - 0.7), 0, 0.95) * dt * 60) {
            emitDust(wx, wy, wz, [0.64, 0.64, 0.65], 0.34, 0.24, 1.55 + rnd() * 0.8, 0.7 + rnd() * 0.5, 0.85, 1.5, 0.7, -0.5, 1.6);
          }
          // damp-road mist
          if (speed > 11 && env.wetness > 0.25 && isRear && rnd() < 0.22 * budget * env.wetness * 2 * dt * 60) {
            emitDust(wx, wy, wz, [0.72, 0.74, 0.78], 0.11, 0.15, 0.9 + rnd() * 0.5, 0.5 + rnd() * 0.3, 0.5, 2.0, 0.5, -0.4, 2.0);
          }
        }
      }
    }
  }

  private emitLanding(impact: number) {
    const v = this.vehicle, tr = this.track;
    if (!v || !tr) return;
    const tel = v.telemetry;
    const surf = tr.def.surface;
    const col: [number, number, number] = surf === 'snow' ? [0.76, 0.82, 0.94] : surf === 'gravel' ? [0.48, 0.42, 0.33] : [0.52, 0.51, 0.5];
    const n = Math.min(16, Math.round(impact * 2.2));
    for (let i = 0; i < n; i++) {
      for (let w = 0; w < 4; w += 2) {
        const a = (i / n) * Math.PI * 2;
        this.particles.spawn({
          x: tel.wheelX[w] + Math.cos(a) * 0.4, y: tel.wheelY[w] - v.wheelRadius + 0.1, z: tel.wheelZ[w] + Math.sin(a) * 0.4,
          vx: Math.cos(a) * (1.2 + Math.random() * 1.6), vy: 0.8 + Math.random() * 1.5, vz: Math.sin(a) * (1.2 + Math.random() * 1.6),
          life: 0.55 + Math.random() * 0.4, size0: 0.22, size1: 1.05 + Math.random() * 0.6, color: col, alpha: 0.36, gravity: -1.0, drag: 1.6,
        });
      }
    }
  }

  // ------------------------------------------------------------------ finalize
  private async finalizeStage() {
    const stageId = this.selection.stage, carId = this.selection.car, livery = this.selection.livery;
    const time = this.race.finishTime;
    const def = STAGES[stageId];
    const key = recKey(stageId, carId);
    const prevBest = this.records.best[key]?.time ?? null;
    const isNewBest = isNewBestTime(time, prevBest);
    const splits = [...this.race.splitTimes];
    const medal = stageMedal(time, def.benchmarks);
    this.lastReplay = this.replayRec?.finish() ?? null;
    this.replayRec = null;
    let ghostSaved = false;
    if (isNewBest) {
      const date = Date.now();
      this.records.best[key] = { time, splits, date, car: carId, livery, ghost: true };
      saveRecords(this.records);
      const rec: GhostRecord = { car: carId, livery, stage: stageId, time, samples: new Float32Array(this.race.recording), splitTimes: splits, date };
      // Archives the previous best as a local rival, then stores this run as the new best.
      this.bestGhostSave = saveBestGhost(key, rec).then(() => this.refreshGhostLibrary()).catch(() => {});
      ghostSaved = true;
    }
    const liveryId = CARS[carId].liveries[livery]?.id ?? CARS[carId].liveries[0].id;
    const base = { stageId, car: carId, liveryId, time, prevBest, isNewBest, medal, splits, ghostSaved };
    let results: ResultsData;
    const ch = this.championship;
    if (this.mode === 'championship' && ch) {
      const next = recordChampionshipRun(ch, time, splits);
      const total = championshipTotal(next);
      const target = champTarget(next.difficulty);
      const finalMedal: Medal = championshipFinalMedal(total);
      if (next.stageIndex >= 3) {
        const prevBestC = this.champBest[next.difficulty]?.total ?? null;
        const newChampBest = prevBestC == null || total < prevBestC;
        if (newChampBest) { this.champBest[next.difficulty] = { total, date: Date.now(), car: carId }; saveChampBest(this.champBest); }
        saveChampionship(null); this.championship = null; this.champSnapshot = null;
        const championship: ChampionshipResultsData = {
          difficulty: next.difficulty, times: next.times, splits: next.splits, total, target, bestPrev: prevBestC, newChampBest, finalMedal,
        };
        results = buildChampionshipFinalResults(base, championship);
      } else {
        this.championship = next;
        saveChampionship(next);
        results = buildChampionshipStageResults(base, {
          difficulty: next.difficulty, times: next.times, splits: next.splits, total, target, stageIndex: next.stageIndex - 1, finalMedal,
        });
      }
    } else {
      results = buildTimeAttackResults(base);
    }
    this.results = results;
    this.screen = 'results';
    this.recap = null; this.ghostDialog = null;
    this.paused = false; this.settingsOpen = false; this.photo.active = false;
    this.input.setCapturing(false);
    this.autoDrive = false; this.testInput = null;
    // Refresh menu pose in case the car/stage world is reused
    if (this.currentWorldId === stageId) this.refreshMenuPose();
    this.ui.render();
    if (this.settings.stageRecap && this.lastReplay) this.watchRecap(true);
  }

  // ------------------------------------------------------------------ photo mode
  private photoSubjectDistance(): number {
    const v = this.vehicle;
    if (!v) return this.photo.look.dofFocus;
    const vp = v.visualPose(1);
    const c = quatRotate(vp.q, [0, 0.62, 0]);
    return Math.hypot(this.photo.pos[0] - (vp.p[0] + c[0]), this.photo.pos[1] - (vp.p[1] + c[1]), this.photo.pos[2] - (vp.p[2] + c[2]));
  }

  private defaultPhotoLook(): PhotoSettings {
    const hour = this.timeOfDayFor(this.selection.stage) === 'night' ? 0 : 12;
    return clampPhotoSettings({
      ...DEFAULT_PHOTO_SETTINGS,
      hour,
      dofFocus: clampPhoto(this.photoSubjectDistance(), PHOTO_FOCUS_MIN, PHOTO_FOCUS_MAX),
    });
  }

  enterPhoto() {
    if (this.screen !== 'race' || !this.vehicle) return;
    const cam = this.currentCamera ?? this.cam.update(0.016, this.vehicle.visualPose(1), this.vehicle.telemetry, this.track!, 0, 0, this.cssW / this.cssH, CARS[this.selection.car].views);
    this.paused = true; this.settingsOpen = false;
    this.photo.active = true; this.photo.hideUI = false; this.photo.savedT = 0; this.photo.dragging = false;
    this.photo.pos = [...cam.pos] as V3;
    this.photo.yaw = Math.atan2(cam.forward[0], cam.forward[2]);
    this.photo.pitch = Math.asin(clamp(cam.forward[1], -1, 1));
    this.photo.fovDeg = clamp(this.settings.fov, 24, 100);
    this.photo.frozenTime = this.timeAbs;
    // Capture the car's speed/direction at pause for the synthetic panning shutter.
    const v = this.vehicle;
    const sp = Math.abs(v.telemetry.speed);
    this.photo.motionSpeed = sp > 0.4 ? sp : 0;
    this.photo.motionDir = this.photo.motionSpeed > 0 ? v3norm(v.v) : quatRotate(v.q, [0, 0, 1]);
    this.photo.subjectDist = this.photoSubjectDistance();
    this.photo.look = this.defaultPhotoLook();
    this.photo.captureBusy = false;
    this.input.setCapturing(true);
    this.ui.render();
  }

  exitPhoto() {
    if (!this.photo.active) return;
    this.photo.active = false; this.photo.dragging = false; this.photo.hideUI = false; this.photo.captureBusy = false;
    this.resetGalleryState();
    this.paused = true;
    this.input.setCapturing(false);
    this.ui.render();
  }

  /** Update a photo-only look setting (clamped). Does not touch race settings or physics. */
  setPhotoLook(patch: Partial<PhotoSettings>) {
    if (!this.photo.active) return;
    this.photo.look = clampPhotoSettings({ ...this.photo.look, ...patch });
    this.ui.updatePhotoUI();
  }

  resetPhotoLook() {
    if (!this.photo.active) return;
    this.photo.look = this.defaultPhotoLook();
    this.ui.updatePhotoUI();
  }

  focusPhotoOnCar() {
    if (!this.photo.active) return;
    this.photo.subjectDist = this.photoSubjectDistance();
    this.setPhotoLook({ dof: true, dofFocus: clampPhoto(this.photo.subjectDist, PHOTO_FOCUS_MIN, PHOTO_FOCUS_MAX) });
  }

  private photoLastX = 0;
  private photoLastY = 0;

  private bindPhotoMouse() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.photo.active || (e.pointerType === 'mouse' && e.button !== 0)) return;
      this.photo.dragging = true;
      this.photoLastX = e.clientX;
      this.photoLastY = e.clientY;
      try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.photo.active || !this.photo.dragging) return;
      // movementX/Y is reliable with pointer capture, but fall back to client
      // deltas for browsers/input paths that report zero movement outside pointer lock.
      const dx = e.movementX || (e.clientX - this.photoLastX);
      const dy = e.movementY || (e.clientY - this.photoLastY);
      this.photoLastX = e.clientX;
      this.photoLastY = e.clientY;
      if (!dx && !dy) return;
      this.photo.yaw -= dx * 0.0022;
      this.photo.pitch = clamp(this.photo.pitch - dy * 0.0022, -1.35, 1.35);
    });
    const stopDrag = () => { this.photo.dragging = false; };
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    window.addEventListener('blur', stopDrag);
    this.canvas.addEventListener('pointercancel', stopDrag);
  }

  private updatePhoto(dt: number) {
    if (!this.photo.active || !this.track) return;
    const ax = this.input.photoAxes();
    const fwd: V3 = [Math.sin(this.photo.yaw) * Math.cos(this.photo.pitch), Math.sin(this.photo.pitch), Math.cos(this.photo.yaw) * Math.cos(this.photo.pitch)];
    // screen right of the view: forward x up
    const right: V3 = [-fwd[2], 0, fwd[0]];
    // normalize horizontal right
    const rl = Math.hypot(right[0], right[2]) || 1; right[0] /= rl; right[2] /= rl;
    const speed = (ax.fast ? 22 : 7.5) * dt;
    const p = this.photo.pos;
    p[0] += (fwd[0] * ax.fwd + right[0] * ax.strafe) * speed;
    p[2] += (fwd[2] * ax.fwd + right[2] * ax.strafe) * speed;
    p[1] += (ax.up + fwd[1] * ax.fwd) * speed;
    // Right stick looks around without leaving Photo Mode (left stick/triggers fly).
    const look = this.input.padRightStick();
    if (Math.abs(look.x) > 0.15 || Math.abs(look.y) > 0.15) {
      const lx = Math.abs(look.x) > 0.15 ? look.x : 0;
      const ly = Math.abs(look.y) > 0.15 ? look.y : 0;
      this.photo.yaw -= lx * 2.1 * dt;
      this.photo.pitch = clamp(this.photo.pitch - ly * 1.5 * dt, -1.35, 1.35);
    }
    const w = this.input.consumeWheel();
    if (w) { this.photo.fovDeg = clamp(this.photo.fovDeg + w * 2.2, 22, 100); }
    // keep the camera inside the world and above ground
    const tr = this.track;
    const maxX = tr.originX + (tr.cols - 1) * tr.cell - 4, maxZ = tr.originZ + (tr.rows - 1) * tr.cell - 4;
    p[0] = clamp(p[0], tr.originX + 4, maxX); p[2] = clamp(p[2], tr.originZ + 4, maxZ);
    const gy = Math.max(tr.heightAt(p[0], p[2]), 0) + 0.4;
    if (p[1] < gy) p[1] = gy;
    if (p[1] > gy + 180) p[1] = gy + 180;
    this.photo.subjectDist = this.photoSubjectDistance();
    if (this.photo.savedT > 0) this.photo.savedT -= dt;
  }

  private nextGalleryId(): string {
    try {
      const uuid = (globalThis as any).crypto?.randomUUID?.();
      if (uuid) return `shot-${uuid}`;
    } catch { /* fall through */ }
    return `shot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  private downloadBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  private async makePhotoThumb(blob: Blob): Promise<Blob> {
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, 420 / Math.max(1, bmp.width));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * scale));
      c.height = Math.max(1, Math.round(bmp.height * scale));
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close?.();
      const thumb = await new Promise<Blob | null>(resolve => c.toBlob(resolve, 'image/jpeg', 0.82));
      if (thumb) return thumb;
    } catch { /* fall back to the full image */ }
    return blob;
  }

  async savePhoto() {
    if (!this.photo.active || this.photo.captureBusy) return;
    this.photo.captureBusy = true;
    try {
      this.renderNow(0, true);
      const blob = await this.renderer.capturePNG();
      const now = Date.now();
      const filename = `rallye-${this.selection.stage}-${this.selection.car}-${now}.png`;
      this.downloadBlob(blob, filename);
      this.lastCaptureDataUrl = await blobToDataURL(blob);
      // Also keep a small local gallery copy; download already succeeded if storage fails.
      let stored = false;
      try {
        const thumb = await this.makePhotoThumb(blob);
        const look = this.photo.look;
        const meta = await addGalleryShot({
          id: this.nextGalleryId(), date: now, stage: this.selection.stage, car: this.selection.car,
          livery: this.selection.livery, width: this.renderer.internalW, height: this.renderer.internalH, size: blob.size,
          fov: this.photo.fovDeg, exposureEv: look.exposureEv, hour: look.hour,
          filter: PHOTO_FILTERS[look.filter] ?? 'none', shutter: look.shutter, hideCar: look.hideCar,
          blob, thumb,
        });
        stored = !!meta;
        if (stored) await this.refreshGalleryMeta();
      } catch (e) { console.warn('[rallye] gallery save failed', e); }
      this.photo.savedT = 2.0;
      this.ui.toast(t(stored ? 'photo.saved' : 'photo.savedNoGallery'), stored ? 'good' : 'info');
      this.ui.updatePhotoUI();
    } catch (e) {
      console.error(e);
      this.ui.toast(t('error.load'), 'bad');
    } finally {
      this.photo.captureBusy = false;
    }
  }

  // ------------------------------------------------------------------ gallery
  async refreshGalleryMeta() {
    this.gallery = await listGalleryMetas();
  }

  private revokeGalleryThumbs() {
    for (const u of this.galleryThumbUrls) { try { URL.revokeObjectURL(u); } catch { /* ignore */ } }
    this.galleryThumbUrls = [];
    this.galleryThumbs = {};
  }

  private clearGalleryView() {
    if (this.galleryViewUrl) { try { URL.revokeObjectURL(this.galleryViewUrl); } catch { /* ignore */ } }
    this.galleryViewUrl = null; this.galleryViewId = null; this.galleryViewMeta = null;
  }

  /** Drop gallery overlay state/URLs without triggering a render (for screen transitions). */
  private resetGalleryState() {
    this.galleryOpen = false; this.galleryBusy = false; this.galleryConfirm = null;
    this.revokeGalleryThumbs();
    this.clearGalleryView();
  }

  galleryViewUrlPublic(): string | null { return this.galleryViewUrl; }

  async openGallery() {
    if (this.galleryOpen) return;
    this.galleryOpen = true; this.galleryConfirm = null; this.galleryBusy = true;
    this.clearGalleryView();
    this.revokeGalleryThumbs();
    this.ui.render();
    const metas = await listGalleryMetas();
    const thumbs: Record<string, string> = {};
    const urls: string[] = [];
    for (const m of metas) {
      try {
        const shot = await loadGalleryShot(m.id);
        if (shot) { const u = URL.createObjectURL(shot.thumb); thumbs[m.id] = u; urls.push(u); }
      } catch { /* skip missing thumbnail */ }
    }
    if (!this.galleryOpen) { for (const u of urls) URL.revokeObjectURL(u); return; }
    this.gallery = metas; this.galleryThumbs = thumbs; this.galleryThumbUrls = urls; this.galleryBusy = false;
    this.ui.render();
  }

  closeGallery() {
    if (!this.galleryOpen) return;
    this.resetGalleryState();
    this.ui.render();
  }

  /** B / Escape inside gallery: cancel confirmation, leave lightbox, or close the gallery. */
  galleryBack() {
    if (!this.galleryOpen) return;
    if (this.galleryConfirm) { this.galleryConfirm = null; this.ui.render(); return; }
    if (this.galleryViewId) { this.clearGalleryView(); this.ui.render(); return; }
    this.closeGallery();
  }

  async openGalleryShot(id: string) {
    if (!this.galleryOpen) return;
    const shot = await loadGalleryShot(id);
    if (!shot || !this.galleryOpen) return;
    this.clearGalleryView();
    this.galleryViewUrl = URL.createObjectURL(shot.blob);
    this.galleryViewId = id;
    this.galleryViewMeta = shot;
    this.galleryConfirm = null;
    this.ui.render();
  }

  closeGalleryShot() {
    this.clearGalleryView();
    this.galleryConfirm = null;
    this.ui.render();
  }

  async downloadGalleryShot(id = this.galleryViewId) {
    if (!id) return;
    const shot = this.galleryViewId === id && this.galleryViewMeta ? this.galleryViewMeta as GalleryShot : await loadGalleryShot(id);
    if (!shot) return;
    this.downloadBlob(shot.blob, `rallye-${shot.stage}-${shot.car}-${shot.date}.png`);
    this.ui.toast(t('gallery.downloaded'), 'good');
  }

  askGalleryClear() { if (this.gallery.length) { this.galleryConfirm = 'clear'; this.ui.render(); } }
  askGalleryDelete() { if (this.galleryViewId) { this.galleryConfirm = 'delete'; this.ui.render(); } }
  cancelGalleryConfirm() { this.galleryConfirm = null; this.ui.render(); }

  async confirmGalleryAction() {
    const action = this.galleryConfirm;
    if (!action) return;
    this.galleryConfirm = null;
    if (action === 'delete' && this.galleryViewId) {
      await deleteGalleryShot(this.galleryViewId);
      this.clearGalleryView();
      await this.refreshGalleryMeta();
      this.ui.render();
      this.ui.toast(t('gallery.deleted'), 'good');
    } else if (action === 'clear') {
      await clearGallery();
      this.clearGalleryView();
      await this.refreshGalleryMeta();
      this.ui.render();
      this.ui.toast(t('gallery.cleared'), 'good');
    }
  }

  // ------------------------------------------------------------------ world → render frame
  private menuCamera(aspect: number): CameraState {
    const pose = this.menuPose!;
    const t = this.menuT;
    const inTitle = this.screen === 'title';
    const R = inTitle ? 7.6 : 7.7;
    const h = (inTitle ? 1.85 : 1.78) + Math.sin(t * 0.11) * 0.16;
    const a = (inTitle ? 0.78 : 0.7) + Math.sin(t * 0.065) * 0.22;
    const pos: V3 = [
      pose.p[0] + pose.rx * Math.sin(a) * R - pose.fx * Math.cos(a) * R,
      pose.p[1] + h,
      pose.p[2] + pose.rz * Math.sin(a) * R - pose.fz * Math.cos(a) * R,
    ];
    const minY = (this.track?.heightAt(pos[0], pos[2]) ?? 0) + 0.65;
    if (pos[1] < minY) pos[1] = minY;
    // Title: aim to the right of the car so it sits left of the menu cards.
    // Garage: keep the car centred between the two side panels.
    const shift = inTitle ? -2.15 : -0.65;
    const look: V3 = [
      pose.p[0] + pose.fx * (inTitle ? 2.0 : 0.85) + pose.rx * (0.1 + shift),
      pose.p[1] + 0.48,
      pose.p[2] + pose.fz * (inTitle ? 2.0 : 0.85) + pose.rz * (0.1 + shift),
    ];
    return buildCamera(pos, [look[0] - pos[0], look[1] - pos[1], look[2] - pos[2]], [0, 1, 0], inTitle ? 37 : 36, aspect, 0.25, 1800);
  }

  /** Player render pose in the GLB model frame (ground origin + per-wheel travel). */
  private carPoseRace(): { p: V3; q: Quat; travel: number[] } {
    if (this.screen === 'race' && this.vehicle) {
      const vp = this.vehicle.visualPose(this.photo.active ? 1 : this.lastAlpha);
      return { p: vp.p, q: vp.q, travel: vp.travel };
    }
    const pose = this.menuPose;
    if (pose) return { p: pose.p, q: pose.q, travel: [0, 0, 0, 0] };
    return { p: [0, 0, 0], q: [0, 0, 0, 1], travel: [0, 0, 0, 0] };
  }

  private ghostCar(): RenderCar | null {
    const g = this.race.ghostRec;
    if (!g || this.screen !== 'race' || this.photo.active) return null;
    const samples = g.samples;
    const count = Math.floor(samples.length / 9);
    if (count < 2) return null;
    const tt = this.race.elapsed;
    if (this.race.phase === 'countdown' || tt > g.time + 0.25) return null;
    const u = clamp(tt / 0.05 - 1, 0, count - 1.0001);
    const i0 = Math.floor(u), i1 = Math.min(count - 1, i0 + 1), f = u - i0;
    const a = i0 * 9, b = i1 * 9;
    const p: V3 = [lerp(samples[a], samples[b], f), lerp(samples[a + 1], samples[b + 1], f), lerp(samples[a + 2], samples[b + 2], f)];
    const q = quatSlerp([samples[a + 3], samples[a + 4], samples[a + 5], samples[a + 6]], [samples[b + 3], samples[b + 4], samples[b + 5], samples[b + 6]], f);
    const steer = lerp(samples[a + 7], samples[b + 7], f);
    const speed = lerp(samples[a + 8], samples[b + 8], f);
    // Ghost samples are stored in the physics chassis frame; convert to the
    // model frame with the car's nominal static ride height.
    const ghostCar = CARS[g.car];
    const model = modelPose(p, q, modelRideHeight(ghostCar.physics));
    // integrate wheel spin smoothly from recorded wheel speed
    if (this.race.phase === 'racing' && !this.race.finished) this.race.ghostSpin += (speed / Math.max(0.2, ghostCar.physics.wheelRadius)) * this.lastDt;
    return {
      modelId: g.car, livery: ghostCar.liveries[g.livery] ?? ghostCar.liveries[0], p: model.p, q: model.q, steer,
      wheels: [0, 1, 2, 3].map(() => ({ steer: 0, spin: this.race.ghostSpin })),
      travel: [0, 0, 0, 0],
    };
  }

  private buildLights(pose: { p: V3; q: Quat }, env: { headlights: boolean }, night = false, anchor: V3 = pose.p): RenderLight[] {
    const lights: RenderLight[] = [];
    if (env.headlights) {
      const f = quatRotate(pose.q, [0, 0, 1]);
      const up = quatRotate(pose.q, [0, 1, 0]);
      // The spot attenuation in common.wgsl is tuned for these values; night beams
      // run a touch brighter/further so the road stays readable without washing out
      // the roadside.
      const intensity = night ? 140 : 115;
      const range = night ? 72 : 64;
      for (const sx of [-0.56, 0.56]) {
        const off = quatRotate(pose.q, [sx, 0.66, 1.95]);
        const pos: V3 = [pose.p[0] + off[0], pose.p[1] + off[1], pose.p[2] + off[2]];
        const dir: V3 = [f[0] - up[0] * 0.12, f[1] - up[1] * 0.12, f[2] - up[2] * 0.12];
        lights.push({ pos, color: [1.0, 0.86, 0.64], intensity, range, dir, type: 2 });
      }
    }
    // Tunnel ceiling lamps: the two closest fixtures stay lit around the car
    // both during the day and at night (their fixtures are emissive geometry).
    const tun = this.track?.tunnel;
    if (tun && tun.lamps.length) {
      const near = tun.lamps
        .map(l => ({ l, d: (l.x - anchor[0]) ** 2 + (l.y - anchor[1]) ** 2 + (l.z - anchor[2]) ** 2 }))
        .filter(o => o.d < 36 * 36)
        .sort((a, b) => a.d - b.d)
        .slice(0, Math.max(0, 5 - lights.length));
      for (const { l } of near) {
        lights.push({ pos: [l.x, l.y, l.z], color: [1.0, 0.8, 0.52], intensity: 135, range: 35, dir: [0, -1, 0], type: 1 });
      }
    }
    if (lights.length < 6 && this.finishLamp) {
      const fl = this.finishLamp;
      for (const s of [-1, 1]) {
        if (lights.length >= 6) break;
        lights.push({
          pos: [fl.x + fl.rx * 2.4 * s, fl.y + 5.1, fl.z + fl.rz * 2.4 * s],
          color: [1.0, 0.68, 0.4], intensity: 170, range: 32, dir: [0, -1, 0], type: 1,
        });
      }
    } else if (lights.length < 6 && this.finishLampStart) {
      lights.push({ pos: [this.finishLampStart.x, this.finishLampStart.y + 5.2, this.finishLampStart.z], color: [1.0, 0.68, 0.4], intensity: 150, range: 28, dir: [0, -1, 0], type: 1 });
    }
    return lights.slice(0, 6);
  }

  private timeAbs = 0;
  private lastDt = 1 / 60;
  private cheerCooldown = 0;
  private updateFrameTime(dt: number) { this.timeAbs += dt; this.lastDt = dt; }

  private renderNow(dt: number, forcePhoto = false) {
    if (!this.track || !this.world) return;
    const tr = this.track, def = tr.def;
    const tod = this.timeOfDayFor(def.id);
    const raceNight = tod === 'night';
    // Photo Mode uses a photo-only environment/clock; gameplay day/night is untouched.
    const pe = this.photo.active ? photoEnv(def, this.photo.look.hour) : null;
    const env = pe ? pe.env : stageEnv(def, tod);
    const night = pe ? pe.night : raceNight;
    const weather = weatherProfile(def.id, raceNight);
    const aspect = this.cssW / Math.max(1, this.cssH);
    const q = QUALITY[this.settings.quality];
    let camera: CameraState;
    let player: RenderCar;
    let ghost: RenderCar | null = null;
    let lights: RenderLight[] = [];
    let dirt = 0.12, speedNorm = 0, braking = 0, stageTime = 0, snow = env.snowfall * q.weatherMul, dust = env.dustMotes * q.weatherMul, rain = weather.rain * q.weatherMul, noBlur = false;
    const isRace = this.screen === 'race' && !!this.vehicle;
    const recapPb = this.screen === 'results' && this.recap && this.lastReplay ? this.recapPlayback() : null;
    const recapSample = recapPb && this.lastReplay ? sampleReplay(this.lastReplay, recapPb.replayTime) : null;
    const isRecap = !!recapPb && !!recapSample && !!this.lastReplay;
    const carId = isRecap ? this.lastReplay!.car : this.selection.car;
    const liveryIdx = isRecap ? this.lastReplay!.livery : this.selection.livery;
    const livery = CARS[carId].liveries[liveryIdx] ?? CARS[carId].liveries[0];
    const views = CARS[carId].views;

    if (this.photo.active) {
      const fwd: V3 = [Math.sin(this.photo.yaw) * Math.cos(this.photo.pitch), Math.sin(this.photo.pitch), Math.cos(this.photo.yaw) * Math.cos(this.photo.pitch)];
      camera = buildCamera(this.photo.pos, fwd, [0, 1, 0], this.photo.fovDeg, aspect, 0.06, 1800);
    } else if (isRace) {
      camera = this.currentCamera ?? this.menuCamera(aspect);
    } else if (isRecap && recapPb) {
      camera = buildReplayCamera(recapPb.shot, this.lastReplay!, recapPb.replayTime, tr, aspect);
    } else {
      if (!this.menuPose) this.refreshMenuPose();
      camera = this.menuCamera(aspect);
    }
    if (this.photo.active) this.photo.subjectDist = this.photoSubjectDistance();

    if (isRace && this.vehicle) {
      const v = this.vehicle;
      const pose = this.carPoseRace();
      player = {
        modelId: carId, livery, p: pose.p, q: pose.q, steer: -v.wheelSteerAngle,
        wheels: [0, 1, 2, 3].map(i => ({ steer: 0, spin: this.race.wheelSpin[i] })),
        travel: pose.travel,
        windshieldClip: [CARS[carId].windshield.clipZ, CARS[carId].windshield.clipY],
        wipers: this.race.wipers.angles,
        noddingDog: this.settings.noddingDog && !this.photo.active && this.cam.mode === 'cockpit'
          ? { nod: this.race.noddingDog.nod, tilt: this.race.noddingDog.tilt } : null,
      };
      ghost = this.ghostCar();
      lights = this.buildLights({ p: pose.p, q: pose.q }, env, night, camera.pos);
      if (this.photo.active && this.photo.look.hideCar) lights = lights.filter(l => l.type !== 2);
      dirt = this.race.dirt; speedNorm = clamp(Math.abs(v.telemetry.speed) / 42, 0, 1); braking = clamp(v.brake, 0, 1);
      stageTime = this.race.elapsed; noBlur = this.photo.active || this.race.phase === 'countdown';
    } else if (isRecap && recapSample) {
      const sp = recapSample;
      player = {
        modelId: carId, livery, p: sp.p, q: sp.q, steer: sp.steer,
        wheels: [0, 1, 2, 3].map(i => ({ steer: 0, spin: sp.wheelSpin[i] })),
        travel: sp.travel,
      };
      lights = this.buildLights({ p: sp.p, q: sp.q }, env, night, camera.pos);
      dirt = 0.22; speedNorm = clamp(sp.speed / 42, 0, 1); braking = clamp(sp.brake, 0, 1);
      stageTime = sp.t; noBlur = true;
    } else {
      const pose = this.menuPose!;
      player = {
        modelId: carId, livery, p: pose.p, q: pose.q, steer: 0.22,
        wheels: [0, 1, 2, 3].map(() => ({ steer: 0, spin: 0 })),
      };
      lights = this.buildLights({ p: pose.p, q: pose.q }, env, night, camera.pos);
      snow = env.snowfall * q.weatherMul * 0.75; dust = env.dustMotes * q.weatherMul; rain = weather.rain * q.weatherMul * 0.75;
    }

    // No shipped stage uses the terrain snow-line path: snow stages use snowCover,
    // and alpine's old maxY+120 line was never reached by terrain (it only kept
    // the shader's snowline fbm4 branch hot on every alpine pixel). Keep it off.
    const snowLineY = 9999;
    const interiorView = isRace && !this.photo.active && this.cam.mode === 'cockpit';
    const frame: RenderFrame = {
      camera, aspect, env, stage: def, snowLineY,
      time: this.photo.active ? this.photo.frozenTime : this.timeAbs,
      stageTime, startS: tr.startS, finishS: tr.finishS,
      car: this.photo.active && this.photo.look.hideCar ? null : player, ghost, dirt, speedNorm: noBlur && this.photo.active ? 0 : speedNorm, braking,
      headlights: env.headlights && (this.screen === 'race' || this.screen === 'title' || this.screen === 'garage' || isRecap),
      lights, particles: this.particles, weatherSnow: snow, weatherDust: dust, weatherRain: rain, noSpeedBlur: noBlur,
      rain: weather.rain, mist: weather.mist, wipers: isRace ? this.race.wipers : null,
      tunnel: tr.tunnel ? { points: tr.tunnel.points as [V3, V3, V3, V3], radius: 7.4, startS: tr.tunnel.startS, endS: tr.tunnel.endS } : null,
      skid: this.screen === 'race' ? { data: this.skid.data, count: this.skid.count } : null,
      interiorView, night,
      mirror: interiorView ? { anchor: views.mirror, eye: views.eye } : null,
      windshield: interiorView ? this.race.windshield.impacts : null,
      windshieldFx: this.settings.windshieldFx,
      photo: this.photo.active ? {
        exposureEv: this.photo.look.exposureEv, filter: this.photo.look.filter,
        dof: this.photo.look.dof, focusDist: this.photo.look.dofFocus, dofStrength: this.photo.look.dofStrength,
        shutter: this.photo.look.shutter, speed: this.photo.motionSpeed, motion: this.photo.motionDir,
        subjectDist: this.photo.subjectDist, hideCar: this.photo.look.hideCar,
      } : null,
    };
    this.renderer.render(frame);
  }

  // ------------------------------------------------------------------ frame loop
  private lastNow = 0;
  private running = false;

  start() {
    if (this.running) return;
    this.running = true; this.lastNow = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.frame(now);
    };
    requestAnimationFrame(loop);
  }

  private frame(now: number) {
    const rawDtMs = now - this.lastNow;
    this.lastNow = now;
    const dt = Math.min(0.1, Math.max(0.0005, rawDtMs / 1000));
    this.updateFrameTime(dt);
    this.tick(dt);
    this.renderNow(dt);
    this.ui.updateHUD(dt);
    this.ui.updateRecapUI();
    this.ui.updatePhotoUI();
    this.input.endFrame();
    // perf + adaptive resolution
    if (document.visibilityState === 'visible' && rawDtMs > 0.1 && rawDtMs < 2000) {
      if (this.frameRing.length < 900) this.frameRing.push(rawDtMs);
      else { this.frameRing[this.frameHead] = rawDtMs; this.frameHead = (this.frameHead + 1) % 900; }
      if (this.screen === 'race' && !this.photo.active && !this.paused && !this.settingsOpen) {
        this.adaptFrames.push(rawDtMs);
        this.adaptAccum += rawDtMs;
        if (this.adaptAccum > 1100 && this.adaptFrames.length > 20) this.evaluateAdaptive();
      } else { this.adaptFrames = []; this.adaptAccum = 0; }
    }
  }

  private evaluateAdaptive() {
    if (!this.settings.dynamicRes) { this.adaptFrames = []; this.adaptAccum = 0; return; }
    const frames = this.adaptFrames.filter(f => f < 120);
    this.adaptFrames = []; this.adaptAccum = 0;
    if (frames.length < 15) return;
    const avgMs = frames.reduce((a, b) => a + b, 0) / frames.length;
    const fps = 1000 / Math.max(0.1, avgMs);
    const q = QUALITY[this.settings.quality];
    if (fps < 52) { this.badStreak++; this.goodStreak = 0; } else if (fps > 58) { this.goodStreak++; this.badStreak = 0; } else { this.badStreak = 0; this.goodStreak = 0; }
    if (this.badStreak >= 2 && this.renderScale > q.minScale + 0.004) {
      const ns = Math.max(q.minScale, this.renderScale - (this.renderScale > 0.86 ? 0.1 : 0.06));
      this.setRenderScale(ns);
      this.adaptiveSteps.push({ t: (performance.now() - this.perfT0) / 1000, scale: +ns.toFixed(3), fps: +fps.toFixed(1), dir: 'down' });
      this.badStreak = 0; this.goodStreak = 0;
    } else if (this.goodStreak >= 3 && this.renderScale < q.maxScale - 0.004) {
      const ns = Math.min(q.maxScale, this.renderScale + 0.05);
      this.setRenderScale(ns);
      this.adaptiveSteps.push({ t: (performance.now() - this.perfT0) / 1000, scale: +ns.toFixed(3), fps: +fps.toFixed(1), dir: 'up' });
      this.goodStreak = 0; this.badStreak = 0;
    }
  }

  private setRenderScale(scale: number) {
    this.renderScale = scale;
    this.renderer.resize(this.cssW, this.cssH, this.dpr, this.renderScale);
  }

  /** Fast-forward the live race (used by automated verification). */
  fastSimulate(seconds: number) {
    const dt = 1 / 60;
    let n = Math.floor(seconds / dt);
    while (n-- > 0 && this.screen === 'race' && this.race.phase !== 'done') {
      this.updateRace(dt);
    }
    return this.getStateSummary();
  }

  // ------------------------------------------------------------------ perf/state
  getPerf() {
    const arr = this.frameRing.slice();
    const n = arr.length;
    if (!n) return { samples: 0, fpsAvg: 0, fpsMin: 0, frameMsAvg: 0, frameMsP95: 0, maxMs: 0, internal: [this.renderer.internalW, this.renderer.internalH], renderScale: this.renderScale, quality: this.settings.quality, adaptiveSteps: this.adaptiveSteps.slice(), adapter: this.renderer.adapterInfo };
    const sum = arr.reduce((a, b) => a + b, 0);
    const sorted = arr.slice().sort((a, b) => a - b);
    const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
    return {
      samples: n, fpsAvg: 1000 / (sum / n), fpsMin: 1000 / Math.max(0.001, sorted[n - 1]),
      frameMsAvg: sum / n, frameMsP95: p95, maxMs: sorted[n - 1],
      internal: [this.renderer.internalW, this.renderer.internalH], renderScale: +this.renderScale.toFixed(3), quality: this.settings.quality,
      adaptiveSteps: this.adaptiveSteps.slice(), adapter: this.renderer.adapterInfo,
    };
  }

  getStateSummary() {
    const v = this.vehicle, tr = this.track;
    const tel = v?.telemetry;
    const wx = weatherProfile(this.selection.stage, this.currentTimeOfDay() === 'night');
    return {
      screen: this.screen, mode: this.mode, stage: this.selection.stage, car: this.selection.car, livery: this.selection.livery, difficulty: this.selection.difficulty,
      paused: this.paused, settingsOpen: this.settingsOpen, photo: this.photo.active, photoHidden: this.photo.hideUI,
      photoLook: this.photo.active ? { ...this.photo.look, fov: this.photo.fovDeg } : null,
      subjectDist: +this.photo.subjectDist.toFixed(2), motionSpeed: +this.photo.motionSpeed.toFixed(2),
      galleryOpen: this.galleryOpen, galleryCount: this.gallery.length, galleryView: this.galleryViewId, galleryConfirm: this.galleryConfirm,
      phase: this.race.phase, elapsed: this.race.elapsed, finishTime: this.race.finishTime, finished: this.race.finished,
      splitIndex: this.race.splitIndex, splitDelta: this.race.splitDeltaText ? { text: this.race.splitDeltaText, cls: this.race.splitDeltaCls } : null,
      skidSegments: this.skid.count, tunnel: this.track?.tunnel ? { startS: this.track.tunnel.startS, endS: this.track.tunnel.endS } : null,
      s: tel?.s ?? 0, finishS: tr?.finishS ?? 0, startS: tr?.startS ?? 0, lateral: tel?.lateral ?? 0,
      speedKmh: (tel?.speed ?? 0) * 3.6, gear: tel?.gear ?? 1, rpm: tel?.rpm ?? 0, redline: v?.cfg.redline ?? 0,
      throttle: tel?.throttle ?? 0, brake: tel?.brake ?? 0, steer: tel?.steer ?? 0, handbrake: tel?.handbrake ?? 0,
      airborne: tel?.airborne ?? false, onRoad: tel?.onRoad ?? true, autoTransmission: v?.autoTransmission ?? true,
      timeOfDay: this.currentTimeOfDay(),
      gamepadRumble: this.settings.gamepadRumble, gamepadHaptics: this.input.gamepadHaptics, rumble: { strong: +this.lastRumble.strong.toFixed(3), weak: +this.lastRumble.weak.toFixed(3) },
      windshieldFx: this.settings.windshieldFx,
      noddingDog: this.settings.noddingDog,
      noddingDogPose: { nod: +this.race.noddingDog.nod.toFixed(3), tilt: +this.race.noddingDog.tilt.toFixed(3) },
      windshield: { dirt: +this.race.dirt.toFixed(3), impacts: this.race.windshield.impacts.map(p => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3), strength: +p.strength.toFixed(3), seed: +p.seed.toFixed(3) })) },
      weather: { rain: +wx.rain.toFixed(2), mist: +wx.mist.toFixed(2), wiper: wx.wiper },
      wipers: {
        active: this.race.wipers.active, phase: +this.race.wipers.phase.toFixed(3), sweeps: this.race.wipers.sweeps,
        angle0: +this.race.wipers.angles[0].toFixed(3), angle1: +this.race.wipers.angles[1].toFixed(3), wipeAge: +this.race.wipers.wipeAge.toFixed(2),
      },
      language: this.lang, quality: this.settings.quality, renderScale: this.renderScale, internal: [this.renderer.internalW, this.renderer.internalH],
      canvas: [this.canvas.width, this.canvas.height], fullscreen: this.fullscreen, ghostLoaded: !!this.race.ghostRec, ghostSamples: this.race.ghostRec ? Math.floor(this.race.ghostRec.samples.length / 9) : 0,
      ghostPick: this.ghostPick(this.selection.stage, this.selection.car),
      ghostRuns: this.ghostRuns.map(r => ({ id: r.id, source: r.source, stage: r.stage, car: r.car, livery: r.livery, time: r.time, date: r.date, samples: Math.floor(r.samples.length / 9) })),
      ghostDialog: this.ghostDialog ? { mode: this.ghostDialog.mode, msgKey: this.ghostDialog.msgKey, error: this.ghostDialog.error, codeLength: this.ghostDialog.code.length } : null,
      stageRecap: this.settings.stageRecap, recapActive: !!this.recap, recapAvailable: !!this.lastReplay, recap: this.getRecapInfo(),
      results: this.results ? { kind: this.results.kind, time: this.results.time, medal: this.results.medal, newBest: this.results.isNewBest, championship: this.results.championship ? { total: this.results.championship.total, difficulty: this.results.championship.difficulty, finalMedal: this.results.championship.finalMedal, newChampBest: this.results.championship.newChampBest } : undefined } : null,
      championship: this.championship ? { stageIndex: this.championship.stageIndex, times: this.championship.times, difficulty: this.championship.difficulty } : null,
      hudVisible: this.screen === 'race' && !(this.paused && !this.photo.active),
      cameraMode: this.cam.mode, gamepad: this.input.gamepadConnected, adapter: this.renderer.adapterInfo,
    };
  }

  // ------------------------------------------------------------------ test API
  installTestApi() {
    const g = this;
    (window as any).__rallye = {
      get ready() { return g.ready; },
      info: () => ({ ...g.renderer.getInfo(), ...g.renderer.adapterInfo, language: g.lang, settings: { ...g.settings }, screen: g.screen, gamepad: g.input.gamepadConnected, fullscreen: g.fullscreen }),
      state: () => g.getStateSummary(),
      perf: () => g.getPerf(),
      resetPerf: () => { g.frameRing.length = 0; g.frameHead = 0; g.adaptiveSteps.length = 0; g.adaptFrames = []; g.adaptAccum = 0; g.goodStreak = 0; g.badStreak = 0; g.perfT0 = performance.now(); },
      start: async (opts: any = {}) => {
        const { mode = 'timeattack', stage = 'alpine', car = 'aigle', livery = 0, difficulty = 'national', ghost = false, autopilot: auto = false, skipCountdown = false, testInput = null, timeOfDay = null } = opts;
        g.settings.ghost = !!ghost;
        if (timeOfDay === 'day' || timeOfDay === 'night') g.settings.timeOfDay[stage as StageId] = timeOfDay;
        g.mode = mode; g.selection = { car, livery, stage, difficulty };
        g.ui.render(); // ensure ui exists
        if (mode === 'championship') {
          g.championship = { car, livery, difficulty, stageIndex: 0, times: [], splits: [], startedAt: Date.now() };
          g.champSnapshot = cloneChampionship(g.championship);
          g.selection.stage = stage;
        }
        await g.beginStage(stage);
        g.autoDrive = !!auto; g.testInput = testInput;
        if (skipCountdown && g.race) { g.race.countdownT = 0.65; }
        return true;
      },
      control: (inp: any) => { g.testInput = inp ? { ...inp } : null; g.autoDrive = false; },
      autopilot: (on: boolean) => { g.autoDrive = !!on; g.testInput = null; if (g.vehicle) resetAutopilot(g.vehicle); },
      skipCountdown: () => { if (g.race.phase === 'countdown') g.race.countdownT = 0.65; },
      reset: () => g.resetVehicle(),
      setCamera: (mode: CameraMode) => { if (mode) { g.cam.mode = mode; if (g.settings.camera !== mode) g.settings.camera = mode; } },
      teleport: (s: number, speedKmh = 0, lateral = 0) => {
        if (!g.vehicle || !g.track) return false;
        g.vehicle.resetToTrack(g.track, clamp(s, 8, g.track.finishS - 5), lateral);
        if (speedKmh > 0) {
          const f = quatRotate(g.vehicle.q, [0, 0, 1]);
          g.vehicle.v = [f[0] * speedKmh / 3.6, f[1] * speedKmh / 3.6, f[2] * speedKmh / 3.6];
          for (let i = 0; i < 4; i++) g.vehicle.wheelOmega[i] = (speedKmh / 3.6) / g.vehicle.wheelRadius;
          g.vehicle.gear = 3;
        }
        g.cam.reset(); resetAutopilot(g.vehicle);
        return true;
      },
      setPaused: (v: boolean) => g.setPaused(!!v),
      simulate: (seconds: number) => g.fastSimulate(seconds),
      openPhoto: (opts: any = {}) => {
        if (!g.photo.active) g.enterPhoto();
        if (opts.pos) g.photo.pos = [...opts.pos] as V3;
        if (opts.yaw != null) g.photo.yaw = opts.yaw;
        if (opts.pitch != null) g.photo.pitch = opts.pitch;
        if (opts.fov != null) g.photo.fovDeg = opts.fov;
        const lookKeys = ['exposureEv', 'hour', 'filter', 'dof', 'dofFocus', 'dofStrength', 'shutter', 'hideCar'] as const;
        const patch: any = {};
        for (const k of lookKeys) if (opts[k] !== undefined) patch[k] = opts[k];
        if (Object.keys(patch).length) g.photo.look = clampPhotoSettings({ ...g.photo.look, ...patch });
        if (opts.hideUI !== undefined) g.photo.hideUI = !!opts.hideUI;
        g.ui.updatePhotoUI();
        return g.photo.active;
      },
      closePhoto: () => g.exitPhoto(),
      photo: () => ({ ...g.photo.look, fov: g.photo.fovDeg, subjectDist: g.photo.subjectDist, motionSpeed: g.photo.motionSpeed, hideUI: g.photo.hideUI, captureBusy: g.photo.captureBusy }),
      setPhoto: (patch: any = {}) => {
        if (!g.photo.active) return null;
        if (patch.fov != null) g.photo.fovDeg = clamp(Number(patch.fov), 22, 100);
        g.setPhotoLook(patch);
        return { ...g.photo.look, fov: g.photo.fovDeg };
      },
      resetPhoto: () => g.resetPhotoLook(),
      focusPhoto: () => g.focusPhotoOnCar(),
      savePhoto: () => g.savePhoto(),
      capture: async () => { if (g.photo.active) g.renderNow(0, true); const blob = await g.renderer.capturePNG(); const dataUrl = await blobToDataURL(blob); g.lastCaptureDataUrl = dataUrl; return { dataUrl, size: blob.size, width: g.renderer.internalW, height: g.renderer.internalH }; },
      openGallery: () => g.openGallery(),
      closeGallery: () => g.closeGallery(),
      galleryMetas: () => g.gallery.slice(),
      openGalleryShot: (id: string) => g.openGalleryShot(id),
      closeGalleryShot: () => g.closeGalleryShot(),
      downloadGalleryShot: (id?: string) => g.downloadGalleryShot(id),
      deleteGalleryShot: (id: string) => { g.galleryViewId = id; g.galleryViewMeta = null; g.galleryConfirm = 'delete'; return g.confirmGalleryAction(); },
      clearGalleryAll: () => { g.galleryConfirm = 'clear'; return g.confirmGalleryAction(); },
      refreshGallery: () => g.refreshGalleryMeta(),
      setTestPad: (pad: any) => {
        if (!pad) { g.input.setTestPad(null); return; }
        const buttons = (pad.buttons ?? []).map((b: any) => typeof b === 'object'
          ? { pressed: !!b.pressed, touched: !!b.pressed, value: b.value ?? (b.pressed ? 1 : 0) }
          : { pressed: !!b, touched: !!b, value: b ? 1 : 0 });
        g.input.setTestPad({
          id: 'Xbox Test Pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0,
          axes: pad.axes ?? [0, 0, 0, 0], buttons,
          vibrationActuator: undefined,
        } as unknown as Gamepad);
      },
      setLanguage: (l: LangSetting) => g.changeSetting('lang', l),
      setQuality: (q: QualityId) => g.changeSetting('quality', q),
      setSetting: (k: string, v: any) => g.changeSetting(k, v),
      setTimeOfDay: (stage: StageId, tod: TimeOfDay) => g.changeSetting('timeOfDay', { stage, tod }),
      ui: () => ({ screen: g.screen, paused: g.paused, settingsOpen: g.settingsOpen, ghostDialog: g.ghostDialog?.mode ?? null, photo: g.photo.active, fullscreen: g.fullscreen, muted: g.muted, toast: document.querySelector('#toast')?.textContent || '', title: document.title, lang: document.documentElement.lang }),
      skipRecap: () => g.skipRecap(),
      watchRecap: () => g.watchRecap(),
      recap: () => g.getRecapInfo(),
      seekRecap: (t: number) => { if (g.recap) g.recap.elapsed = clamp(t, 0, g.recap.plan.duration - 0.01); },
      exportGhostCode: (opts: any = {}) => g.exportGhostCode(opts.stage ?? g.selection.stage, opts.car ?? g.selection.car, opts.target ?? 'selected'),
      importGhostCode: (code: string) => g.importGhostCode(code),
      openGhostImport: () => g.openGhostImport(),
      openGhostExport: (target: 'selected' | 'best' = 'selected') => g.openGhostExport(target),
      selectGhost: (id: string) => g.changeSetting('ghostSelection', id),
      deleteGhost: (id: string) => g.deleteGhostRun(id),
      refreshGhosts: () => g.refreshGhostLibrary(),
      goTitle: () => g.goTitle(),
    };
  }
}


