import { t, getLang } from './i18n';
import { CARS, CAR_ORDER, STAGES, STAGE_ORDER, QUALITY, SPLIT_FRACTIONS, formatTime, formatDelta, DIFFICULTY_MEDAL, type CarId, type StageId, type QualityId, type DifficultyId, type ModeId } from './config';
import type { Game } from './game';
import type { ResultsData } from './results';
import type { Track } from './track';
import type { CarTelemetry } from './types';
import { weatherProfile } from './wipers';
import {
  PHOTO_FILTERS, PHOTO_SHUTTERS, PHOTO_EXPOSURE_MIN, PHOTO_EXPOSURE_MAX, PHOTO_EXPOSURE_STEP,
  PHOTO_FOCUS_MIN, PHOTO_FOCUS_MAX, shutterLabel,
} from './photo';
import {
  pickNavTarget, createRepeatState, updateRepeat, stepRange, cycleIndex, dirFromVector,
  type NavDir, type RepeatState, type NavRect,
} from './gamepadNav';
import { MAX_GALLERY_SHOTS, type GalleryMeta } from './storage';

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const colorCss = (c: [number, number, number]) => `rgb(${Math.round(Math.pow(Math.max(0, c[0]), 1 / 2.2) * 255)}, ${Math.round(Math.pow(Math.max(0, c[1]), 1 / 2.2) * 255)}, ${Math.round(Math.pow(Math.max(0, c[2]), 1 / 2.2) * 255)})`;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const ICONS = {
  fullscreen: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>`,
  exitFs: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>`,
  sound: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>`,
  muted: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12h15M13 6l6 6-6 6"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/></svg>`,
  trophy: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6"/></svg>`,
  flag: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 21V4M5 5h13l-2.5 3.5L18 12H5"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v11H4V8z"/><circle cx="12" cy="13" r="3.5"/></svg>`,
};

export class GameUI {
  game: Game;
  private root: HTMLElement;
  private hudCache: Record<string, HTMLElement> = {};
  private lastHud: Record<string, string> = {};
  private toastTimer = 0;
  private settingsScroll = 0;
  private mapCanvas: HTMLCanvasElement | null = null;
  private mapGeom: { track: Track; w: number; h: number; dpr: number } | null = null;
  private mapCtx: CanvasRenderingContext2D | null = null;
  /** Smoothed look-ahead distance (m) so zooming to the next corner eases instead of snapping. */
  private mapLook = 0;
  private lastFocusKey = '';
  private cdLights: HTMLElement[] = [];
  private lastCdLights = -1;
  private photoUi: HTMLElement | null = null;
  private recapRefs: { clock: HTMLElement; fill: HTMLElement; clip: HTMLElement; count: HTMLElement } | null = null;
  private lastRecapText: Record<string, string> = {};
  private photoTab: 'light' | 'lens' | 'scene' = 'light';
  private padMode = false;
  private padRepeat: RepeatState = createRepeatState();
  private padScopeKey = '';
  private padNeedNeutral = false;
  private lastPadHintKey = '';

  constructor(game: Game) {
    this.game = game;
    this.root = $('#app');
    this.buildShell();
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('change', (e) => this.onForm(e));
    this.root.addEventListener('input', (e) => this.onForm(e, true));
    window.addEventListener('pointerdown', () => this.setPadMode(false), true);
    window.addEventListener('keydown', () => this.setPadMode(false), true);
    this.hudCache = {
      hud: $('#hud'), time: $('#hud-time'), delta: $('#hud-delta'), pct: $('#hud-pct'), fill: $('#hud-fill'), dot: $('#hud-dot'),
      splitLabel: $('#hud-split-label'), lights: $('#hud-lights'), countdown: $('#hud-countdown'), cdText: $('#hud-cd-text'),
      finish: $('#hud-finish'), noteNum: $('#hud-note-num'), noteDir: $('#hud-note-dir'), noteMod: $('#hud-note-mod'), noteDist: $('#hud-note-dist'),
      noteNext: $('#hud-note-next'), noteLabel: $('#hud-note-label'), speed: $('#hud-speed'), gear: $('#hud-gear'), rpm: $('#hud-rpm-fill'),
      mode: $('#hud-mode-chip'), stageName: $('#hud-stage-name'), stageMeta: $('#hud-stage-meta'), stageNum: $('#hud-stage-num'), drive: $('#hud-drive'),
      hint: $('#hud-hint'), toasts: $('#toast'), mapDist: $('#hud-map-dist'),
      progName: $('#hud-prog-name'), gearLabel: $('#hud-gear-label'), mapLabel: $('#hud-map-label'),
      finishBig: $('#hud-finish-big'), finishSmall: $('#hud-finish-small'),
    };
    this.mapCanvas = $('#hud-map-canvas') as HTMLCanvasElement;
    this.cdLights = Array.from(this.root.querySelectorAll('#hud-countdown .cd-lights i')) as HTMLElement[];
    this.photoUi = $('#photo-ui');
  }

  private buildShell() {
    this.root.innerHTML = `
      <div id="screen-title" class="screen title-screen"></div>
      <div id="screen-garage" class="screen garage-screen"></div>
      <div id="screen-loading" class="screen loading-screen"></div>
      <div id="screen-results" class="screen results-screen"></div>
      <div id="hud" class="hud hidden">
        <div class="hud-top">
          <div class="hud-time panel-glass">
            <div class="hud-stage"><span class="hud-stagenum" id="hud-stage-num">01</span><div><b id="hud-stage-name">Col de l'Aigle</b><small id="hud-stage-meta">Tarmac</small></div></div>
            <div class="timer-row"><span class="timer-main" id="hud-time">00:00.00</span><span class="timer-delta" id="hud-delta"></span></div>
          </div>
          <div class="hud-right">
            <div class="hud-progress panel-glass">
              <div class="prog-head"><span id="hud-prog-name">Col de l'Aigle</span><span id="hud-pct">0%</span></div>
              <div class="prog-bar"><div class="prog-fill" id="hud-fill"></div><div class="prog-dot" id="hud-dot"></div><i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i></div>
              <div class="prog-meta"><span id="hud-split-label"></span><span id="hud-lights"></span></div>
            </div>
            <div class="hud-map panel-glass" id="hud-map">
              <div class="map-head"><span id="hud-map-label">MAP</span><span id="hud-map-dist">0.0 km</span></div>
              <canvas id="hud-map-canvas" role="img" aria-label="Stage map"></canvas>
            </div>
          </div>
        </div>
        <div class="hud-center">
          <div class="countdown" id="hud-countdown"><div class="cd-lights"><i></i><i></i><i></i></div><b id="hud-cd-text"></b></div>
          <div class="finish-banner" id="hud-finish"><small id="hud-finish-small">FINISH</small><b id="hud-finish-big">ARRIVÉE</b></div>
        </div>
        <div class="hud-bottom">
          <div class="pacenote panel-glass">
            <div class="note-label"><span id="hud-note-label">CO-DRIVER</span><i id="hud-mode-chip">AUTO</i></div>
            <div class="note-main"><span class="note-num" id="hud-note-num">4</span><div class="note-dirwrap"><b id="hud-note-dir">RIGHT</b><small id="hud-note-mod"></small></div><span class="note-dist" id="hud-note-dist">120 m</span></div>
            <div class="note-next" id="hud-note-next"></div>
          </div>
          <div class="speedo panel-glass">
            <div class="rpm-bar"><div class="rpm-fill" id="hud-rpm-fill"></div></div>
            <div class="speed-row"><div class="speed-val"><b id="hud-speed">0</b><span>km/h</span></div><div class="gear-box"><small id="hud-gear-label">GEAR</small><b id="hud-gear">1</b></div></div>
            <div class="speedo-foot"><span id="hud-drive">AWD</span><span id="hud-hint">C · camera</span></div>
          </div>
        </div>
      </div>
      <div id="pause" class="overlay hidden"></div>
      <div id="photo-ui" class="photo-ui hidden" tabindex="-1"></div>
      <div id="recap" class="recap-layer hidden" role="region" aria-label=""></div>
      <div id="ghost-modal" class="modal hidden"></div>
      <div id="gallery-modal" class="modal hidden"></div>
      <div id="settings-modal" class="modal hidden"></div>
      <div id="toast" class="toast" role="status" aria-live="polite" aria-atomic="true"></div>
      <div id="pad-hint" class="pad-hint hidden" aria-hidden="true"></div>
      <div id="screen-error" class="screen error-screen hidden"></div>
    `;
  }

  private topbarHTML(opts: { mode?: string; subtitle?: string; showBack?: boolean } = {}) {
    const g = this.game;
    const fsLabel = t(g.fullscreen ? 'settings.fullscreen.exit' : 'settings.fullscreen.enter');
    const brandInner = `<span class="brand-mark">R</span><div class="brand-text"><b>RALLYE</b><i>${esc(t('brand.tagline'))}</i></div>${opts.mode ? `<span class="top-mode">/ ${esc(opts.mode)}</span>` : ''}`;
    return `
      <header class="topbar">
        ${opts.showBack
          ? `<button type="button" class="brand clickable" data-action="go-title" aria-label="${esc(t('a11y.backMenu'))}">${brandInner}</button>`
          : `<div class="brand">${brandInner}</div>`}
        <div class="top-actions">
          <span class="season-chip">${esc(t('brand.season'))}</span>
          <button class="pill" data-action="cycle-lang" aria-label="${t('settings.language')}: ${getLang() === 'fr' ? 'Français' : 'English'}">${getLang().toUpperCase()}</button>
          <button class="icon-btn" data-action="toggle-mute" aria-label="${g.muted ? t('common.unmute') : t('common.mute')}" title="${g.muted ? t('common.unmute') : t('common.mute')}">${g.muted ? ICONS.muted : ICONS.sound}</button>
          <button class="pill fs-pill" data-action="toggle-fullscreen" aria-label="${esc(fsLabel)}" title="${esc(fsLabel)}">${g.fullscreen ? ICONS.exitFs : ICONS.fullscreen}<span>${esc(fsLabel)}</span></button>
        </div>
      </header>`;
  }

  private focusSelector(el: HTMLElement | null): string {
    if (!el) return '';
    if (el.id) return '#' + CSS.escape(el.id);
    const d = el.dataset;
    if (d.action) {
      let s = `[data-action="${CSS.escape(d.action)}"]`;
      if (d.act) s += `[data-act="${CSS.escape(d.act)}"]`;
      if (d.mode) s += `[data-mode="${CSS.escape(d.mode)}"]`;
      if (d.id) s += `[data-id="${CSS.escape(d.id)}"]`;
      if (d.i != null) s += `[data-i="${CSS.escape(d.i)}"]`;
      return s;
    }
    if (d.setting) {
      let s = `[data-setting="${CSS.escape(d.setting)}"]`;
      if (d.value != null) s += `[data-value="${CSS.escape(d.value)}"]`;
      if (d.stage) s += `[data-stage="${CSS.escape(d.stage)}"]`;
      return s;
    }
    return '';
  }

  private visibleMatch(sel: string): HTMLElement | null {
    if (!sel) return null;
    const list = Array.from(this.root.querySelectorAll(sel)) as HTMLElement[];
    for (const el of list) {
      if (el.closest('[inert]')) continue;
      if (el.classList.contains('hidden')) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }

  render() {
    const g = this.game;
    const activeEl = document.activeElement as HTMLElement | null;
    const prevFocusSel = activeEl && this.root.contains(activeEl) ? this.focusSelector(activeEl) : '';
    const title = $('#screen-title'), garage = $('#screen-garage'), loading = $('#screen-loading');
    const results = $('#screen-results'), error = $('#screen-error'), pause = $('#pause'), photo = $('#photo-ui');
    const recapEl = $('#recap'), ghostModal = $('#ghost-modal'), galleryModal = $('#gallery-modal');
    const hud = $('#hud');
    const recapInfo = g.getRecapInfo();
    const recapActive = !!recapInfo && g.screen === 'results';
    for (const el of [title, garage, loading, results, error]) el.classList.add('hidden');
    const inRace = g.screen === 'race';
    hud.classList.toggle('hidden', !(inRace && !g.photo.active));
    pause.classList.toggle('hidden', !(inRace && g.paused && !g.settingsOpen && !g.photo.active));
    if (inRace && g.paused && !g.photo.active) this.renderPause();
    else if (!g.paused) pause.innerHTML = '';
    photo.classList.toggle('hidden', !g.photo.active);
    if (g.photo.active) this.renderPhotoUI();
    recapEl.classList.toggle('hidden', !recapActive);
    if (recapActive) this.renderRecapStructure();
    else { recapEl.innerHTML = ''; this.recapRefs = null; }
    if (g.screen === 'title') { title.classList.remove('hidden'); this.renderTitle(); }
    else if (g.screen === 'garage') { garage.classList.remove('hidden'); this.renderGarage(); }
    else if (g.screen === 'loading') { loading.classList.remove('hidden'); this.renderLoading(); }
    else if (g.screen === 'results' && g.results && !recapActive) { results.classList.remove('hidden'); this.renderResults(g.results); }
    else if (g.screen === 'error') { error.classList.remove('hidden'); this.renderError(g.errorMessage); }
    this.renderGhostDialog();
    this.renderGallery();
    this.renderSettings();
    if (inRace && !g.photo.active) this.renderHudStructure();

    // Keep background content out of the tab order while a modal or the recap is active.
    const modalId = g.galleryOpen ? 'gallery-modal' : (g.settingsOpen ? 'settings-modal' : (g.ghostDialog ? 'ghost-modal' : ''));
    for (const el of Array.from(this.root.children) as HTMLElement[]) {
      if (el.id === 'toast' || el.id === 'pad-hint') continue;
      let blocked = false;
      if (g.galleryOpen) blocked = el.id !== 'gallery-modal';
      else if (recapActive) blocked = el.id !== 'recap';
      else if (modalId) blocked = el.id !== modalId;
      if ((el as any).inert !== blocked) (el as any).inert = blocked;
    }
    galleryModal.classList.toggle('hidden', !g.galleryOpen);

    // Preserve focus across re-renders and move it sensibly when overlays open.
    let target = this.visibleMatch(prevFocusSel);
    const galleryKey = g.galleryOpen ? `gallery-${g.galleryViewId ? 'view' : 'grid'}-${g.galleryConfirm ?? ''}` : '';
    const focusKey = `${g.screen}|${g.paused && !g.settingsOpen && !g.photo.active ? 'pause' : ''}|${recapActive ? 'recap' : ''}|${g.ghostDialog ? 'ghost-' + g.ghostDialog.mode : ''}|${g.settingsOpen ? 'settings' : ''}|${g.photo.active ? 'photo-' + this.photoTab : ''}|${galleryKey}`;
    if (!target && focusKey !== this.lastFocusKey) {
      if (g.galleryOpen) {
        if (g.galleryConfirm) target = this.visibleMatch('.gallery-confirm [data-action="gallery-cancel-confirm"]');
        else if (g.galleryViewId) target = this.visibleMatch('.gallery-lightbox [data-action="gallery-back"]');
        else target = this.visibleMatch('.gallery-card .close') ?? this.visibleMatch('.gallery-grid [data-action="gallery-open"]');
      }
      else if (recapActive) target = this.visibleMatch('.recap-skip');
      else if (g.ghostDialog) target = this.visibleMatch('#ghost-code-input') ?? this.visibleMatch('.ghost-card .close');
      else if (g.settingsOpen) target = this.visibleMatch('.settings-card .close');
      else if (g.photo.active) target = this.visibleMatch('#photo-ui');
      else if (g.screen === 'race' && g.paused) target = this.visibleMatch('#pause [data-action="resume"]');
      else if (g.screen === 'results') target = this.visibleMatch('.results-actions .btn.primary') ?? this.visibleMatch('.results-actions .btn');
      else if (g.screen === 'garage') target = this.visibleMatch('.garage-right .cta') ?? this.visibleMatch('.car-tab.active');
      else if (g.screen === 'title') target = this.visibleMatch('.title-menu .menu-card');
    }
    this.lastFocusKey = focusKey;
    if (g.galleryOpen && g.galleryConfirm) {
      const active = document.activeElement as HTMLElement | null;
      if (!active || !active.closest('.gallery-confirm')) {
        target = this.visibleMatch('.gallery-confirm [data-action="gallery-cancel-confirm"]');
      }
    }
    if (target) {
      try { target.focus({ preventScroll: true }); } catch { target.focus(); }
    }
    this.updatePadHint();
  }

  // ------------------------------------------------------------------ title
  private renderTitle() {
    const g = this.game;
    const el = $('#screen-title');
    const champ = g.championship;
    const records = g.records.best;
    const stageRecs = STAGE_ORDER.map(id => {
      // show best across cars for this stage
      let best: { time: number; car: CarId } | null = null;
      for (const car of CAR_ORDER) {
        const r = records[`${id}|${car}`];
        if (r && (!best || r.time < best.time)) best = { time: r.time, car };
      }
      return { id, best };
    });
    const champBest = g.champBest;
    const bestLines = Object.entries(champBest).filter(([, v]) => v).map(([d, v]) => `${t('diff.' + d)} ${formatTime(v!.total)}`);
    el.innerHTML = `
      <div class="screen-veil title-veil"></div>
      ${this.topbarHTML()}
      <main class="title-main">
        <section class="hero">
          <div class="kicker"><span class="kicker-line"></span>${esc(t('title.kicker'))}</div>
          <h1 class="wordmark">RALLYE<span>.</span></h1>
          <h2 class="headline">${esc(t('title.headline1'))}<br><em>${esc(t('title.headline2'))}</em></h2>
          <p class="hero-sub">${esc(t('title.sub'))}</p>
          <div class="hero-badges">
            <div><b>03</b><span>${esc(t('title.statStages'))}</span></div>
            <div><b>03</b><span>${esc(t('title.statCars'))}</span></div>
            <div><b>WebGPU</b><span>${esc(t('title.statEngine'))}</span></div>
          </div>
        </section>
        <section class="title-menu">
          ${champ ? `
          <button class="menu-card resume" data-action="resume-championship">
            <span class="menu-icon">${ICONS.flag}</span>
            <div class="menu-copy"><b>${esc(t('title.championshipResume'))}</b><small>${esc(t('title.championshipResumeDesc', { n: champ.stageIndex + 1, stage: t(STAGES[STAGE_ORDER[champ.stageIndex]].nameKey) }))}</small></div>
            <span class="menu-arrow">${ICONS.arrow}</span>
          </button>` : ''}
          <button class="menu-card primary" data-action="open-garage" data-mode="championship">
            <span class="menu-index">01</span>
            <div class="menu-copy"><b>${esc(t('title.championship'))}</b><small>${esc(t('title.championshipDesc'))}</small></div>
            <span class="menu-arrow">${ICONS.arrow}</span>
          </button>
          <button class="menu-card" data-action="open-garage" data-mode="timeattack">
            <span class="menu-index">02</span>
            <div class="menu-copy"><b>${esc(t('title.timeattack'))}</b><small>${esc(t('title.timeattackDesc'))}</small></div>
            <span class="menu-arrow">${ICONS.arrow}</span>
          </button>
          <button class="menu-card slim" data-action="open-gallery">
            <span class="menu-icon">${ICONS.camera}</span>
            <div class="menu-copy"><b>${esc(t('title.gallery'))}</b><small>${esc(t('title.galleryDesc', { n: g.gallery.length }))}</small></div>
            <span class="menu-arrow">${ICONS.arrow}</span>
          </button>
          <button class="menu-card slim" data-action="settings">
            <span class="menu-icon">${ICONS.gear}</span>
            <div class="menu-copy"><b>${esc(t('title.settings'))}</b><small>${esc(t('settings.display'))} · ${esc(t('settings.audio'))} · ${esc(t('settings.gameplay'))}</small></div>
            <span class="menu-arrow">${ICONS.arrow}</span>
          </button>
        </section>
      </main>
      <footer class="title-footer">
        <div class="records-strip panel-glass">
          <div class="rec-title"><span>${ICONS.trophy}</span>${esc(t('title.stageRecords'))}</div>
          ${stageRecs.map(s => `<div class="rec-item"><small>0${STAGES[s.id].number} · ${esc(t(STAGES[s.id].nameKey))}</small><b>${s.best ? formatTime(s.best.time) : '—'}</b><i>${s.best ? esc(t(CARS[s.best.car].nameKey)) : esc(t('title.noRecord'))}</i></div>`).join('')}
          <div class="rec-item champ"><small>${esc(t('title.bestTotal'))}</small><b>${Object.keys(champBest).length ? formatTime(Math.min(...Object.values(champBest).filter(Boolean).map(v => v!.total))) : '—'}</b><i>${bestLines.length ? esc(bestLines.join(' · ')) : esc(t('title.noRecord'))}</i></div>
        </div>
        <div class="footer-hint">${esc(t('title.footer'))}</div>
      </footer>`;
  }

  // ------------------------------------------------------------------ garage
  private renderGarage() {
    const g = this.game;
    const el = $('#screen-garage');
    const sel = g.selection;
    const car = CARS[sel.car];
    const livery = car.liveries[sel.livery] ?? car.liveries[0];
    const modeTitle = t(g.mode === 'championship' ? 'garage.entry.championship' : 'garage.entry.timeattack');
    const stage = STAGES[sel.stage];

    const statBar = (label: string, v: number, key: string) => `<div class="stat"><div class="stat-head"><span>${esc(t(key))}</span><i>${Math.round(v * 100)}</i></div><div class="bar"><div style="width:${Math.round(v * 100)}%"></div></div></div>`;
    const carTabs = CAR_ORDER.map(id => {
      const c = CARS[id];
      const active = id === sel.car;
      return `<button class="car-tab ${active ? 'active' : ''}" data-action="select-car" data-id="${id}" aria-pressed="${active}">
        <span class="car-tab-idx">0${CAR_ORDER.indexOf(id) + 1}</span>
        <span class="car-tab-body"><b>${esc(t(c.nameKey))}</b><small>${esc(t(c.classKey))}</small></span>
        <i class="drive-badge">${esc(t('garage.drive.' + c.drive))}</i>
      </button>`;
    }).join('');
    const liverySwatches = car.liveries.map((lv, i) => `<button class="swatch ${i === sel.livery ? 'active' : ''}" data-action="select-livery" data-i="${i}" title="${esc(t('livery.' + lv.id))}" aria-label="${esc(t('livery.' + lv.id))}" aria-pressed="${i === sel.livery}">
        <span class="sw-p" style="background:${colorCss(lv.primary)}"></span><span class="sw-s" style="background:${colorCss(lv.secondary)}"></span><span class="sw-r" style="background:${colorCss(lv.rim)}"></span>
      </button>`).join('');
    const liveryName = t('livery.' + livery.id);

    const todPill = (id: StageId) => {
      const night = g.timeOfDayFor(id) === 'night';
      const timeLabel = t(night ? 'time.night' : 'time.day');
      const next = night ? 'day' : 'night';
      const label = t('garage.todSwitch', { stage: t(STAGES[id].nameKey), time: timeLabel });
      return `<button type="button" id="tod-${id}" class="tod-pill ${night ? 'night' : ''}" data-setting="timeOfDay" data-value="${next}" data-stage="${id}" role="switch" aria-checked="${night}" aria-label="${esc(label)}" title="${esc(label)}"><span class="tod-icon" aria-hidden="true">${night ? '☾' : '☀'}</span><span>${esc(timeLabel)}</span></button>`;
    };
    const stageCards = g.mode === 'timeattack'
      ? STAGE_ORDER.map(id => {
        const s = STAGES[id];
        const active = id === sel.stage;
        return `<div class="stage-row ${active ? 'active' : ''}">
          <button class="stage-card ${active ? 'active' : ''}" data-action="select-stage" data-id="${id}" aria-pressed="${active}">
            <span class="stage-num">0${s.number}</span>
            <span class="stage-copy"><b>${esc(t(s.nameKey))}</b><small>${esc(t(s.shortKey))} · ${(s.lengthTarget / 1000).toFixed(1)} km</small></span>
            <span class="surface-dot surface-${s.surface}"></span>
          </button>${todPill(id)}
        </div>`;
      }).join('')
      : STAGE_ORDER.map((id, i) => {
        const s = STAGES[id];
        return `<div class="stage-row">
          <div class="stage-card locked ${i === 0 ? 'first' : ''}">
            <span class="stage-num">0${i + 1}</span>
            <span class="stage-copy"><b>${esc(t(s.nameKey))}</b><small>${esc(t(s.shortKey))} · ${(s.lengthTarget / 1000).toFixed(1)} km</small></span>
            <span class="surface-dot surface-${s.surface}"></span>
          </div>${todPill(id)}
        </div>`;
      }).join('');

    const rec = g.records.best[`${sel.stage}|${sel.car}`];
    const bestTxt = rec ? formatTime(rec.time) : '—';
    const gold = formatTime(stage.benchmarks.gold), silver = formatTime(stage.benchmarks.silver), bronze = formatTime(stage.benchmarks.bronze);
    const diff = sel.difficulty;
    const clubT = STAGE_ORDER.reduce((a, id) => a + STAGES[id].benchmarks.bronze, 0);
    const natT = STAGE_ORDER.reduce((a, id) => a + STAGES[id].benchmarks.silver, 0);
    const eliteT = STAGE_ORDER.reduce((a, id) => a + STAGES[id].benchmarks.gold, 0);
    const diffButtons = (['club', 'national', 'elite'] as DifficultyId[]).map(d => `<button class="seg ${d === diff ? 'active' : ''}" data-setting="difficulty" data-value="${d}" aria-pressed="${d === diff}">${esc(t('diff.' + d))}</button>`).join('');
    const goLabel = t(g.mode === 'championship' ? 'garage.go.championship' : 'garage.go.timeattack');

    const ghost = g.ghostChoices(sel.stage, sel.car);
    const ghostPick = g.ghostPick(sel.stage, sel.car);
    const ghostSelected = ghost.runs.find(r => r.id === ghostPick) ?? null;
    const fmtGhostDate = (ms: number) => {
      try { return new Date(ms).toLocaleDateString(getLang() === 'fr' ? 'fr-FR' : 'en-GB', { day: '2-digit', month: 'short' }); }
      catch { return ''; }
    };
    const ghostOptions = [
      `<option value="best" ${ghostPick === 'best' ? 'selected' : ''}>${esc(t('ghost.optBest', { time: bestTxt }))}</option>`,
      ...ghost.runs.map(r => `<option value="${esc(r.id)}" ${ghostPick === r.id ? 'selected' : ''}>${esc(r.source === 'archive'
        ? t('ghost.optArchive', { time: formatTime(r.time), date: fmtGhostDate(r.date) })
        : t('ghost.optImport', { car: t(CARS[r.car].nameKey), time: formatTime(r.time) }))}</option>`),
    ].join('');
    const ghostHasAny = ghost.hasBest || ghost.runs.length > 0;

    el.innerHTML = `
      <div class="screen-veil garage-veil"></div>
      ${this.topbarHTML({ mode: modeTitle, showBack: true })}
      <main class="garage-grid">
        <section class="panel garage-left">
          <div class="panel-kicker">${esc(t('garage.car'))}</div>
          <div class="car-tabs">${carTabs}</div>
          <div class="car-headline">
            <div><h2>${esc(t(car.nameKey))}</h2><span class="car-class">${esc(t(car.classKey))}</span></div>
            <span class="drive-badge big">${esc(t('garage.drive.' + car.drive))}</span>
          </div>
          <p class="car-desc">${esc(t(car.descKey))}</p>
          <div class="spec-row">
            <div><small>${esc(t('garage.stat.power'))}</small><b>${car.power} <i>${esc(t('garage.unit.hp'))}</i></b></div>
            <div><small>${esc(t('garage.stat.weight'))}</small><b>${car.weight} <i>${esc(t('garage.unit.kg'))}</i></b></div>
          </div>
          <div class="stats">${statBar('speed', car.stats.speed, 'garage.stat.speed')}${statBar('accel', car.stats.accel, 'garage.stat.accel')}${statBar('grip', car.stats.grip, 'garage.stat.grip')}${statBar('drift', car.stats.drift, 'garage.stat.drift')}</div>
          <div class="livery-block">
            <div class="livery-head"><span>${esc(t('garage.livery'))}</span><b>${esc(liveryName)}</b></div>
            <div class="swatches">${liverySwatches}</div>
          </div>
        </section>

        <section class="garage-center">
          <div class="center-tag"><span class="live-dot"></span>RALLYE · ${esc(t(car.nameKey)).toUpperCase()}</div>
          <p class="garage-tip">${esc(t('garage.tip'))}</p>
        </section>

        <section class="panel garage-right">
          <div class="panel-kicker">${esc(t('garage.stage'))}</div>
          ${g.mode === 'championship' ? `<div class="sub-kicker">${esc(t('garage.championshipStages'))}</div>` : ''}
          <div class="stage-list">${stageCards}</div>
          <div class="field-note tod-note">${esc(t('garage.todNote'))}</div>
          ${g.mode === 'championship' ? `
            <div class="champ-note">${esc(t('garage.championshipNote'))}</div>
            <div class="diff-block">
              <div class="field-label">${esc(t('garage.difficulty'))}</div>
              <div class="segmented">${diffButtons}</div>
              <div class="field-note">${esc(t('garage.difficultyNote', { club: formatTime(clubT), national: formatTime(natT), elite: formatTime(eliteT) }))}</div>
            </div>
          ` : `
            <div class="stage-detail">
              <div class="stage-detail-head"><b>${esc(t(stage.nameKey))}</b><span>${esc(t('stage.' + stage.id + '.short'))}</span></div>
              <p>${esc(t(stage.descKey))}</p>
              <div class="targets-mini">
                <div><small>${esc(t('garage.gold'))}</small><b class="gold">${gold}</b></div>
                <div><small>${esc(t('garage.silver'))}</small><b class="silver">${silver}</b></div>
                <div><small>${esc(t('garage.bronze'))}</small><b class="bronze">${bronze}</b></div>
              </div>
            </div>
            <div class="ghost-panel">
              <div class="ghost-row">
                <div><b>${esc(t('garage.ghost'))}</b><small>${esc(t('garage.ghostNote'))}</small></div>
                <button class="switch ${g.settings.ghost ? 'on' : ''}" data-action="toggle-ghost" role="switch" aria-checked="${g.settings.ghost}" aria-label="${esc(t('garage.ghost'))}"><i></i></button>
              </div>
              <div class="ghost-tools">
                <label class="sr-only" for="ghost-pick">${esc(t('garage.ghostPickAria'))}</label>
                <select id="ghost-pick" class="ghost-pick" data-setting="ghostSelection" aria-label="${esc(t('garage.ghostPickAria'))}">${ghostOptions}</select>
                <div class="ghost-buttons">
                  <button type="button" class="btn small-btn" data-action="ghost-export" ${ghostHasAny ? '' : 'disabled'}>${esc(t('garage.ghostExport'))}</button>
                  <button type="button" class="btn small-btn" data-action="ghost-import">${esc(t('garage.ghostImport'))}</button>
                  ${ghostSelected ? `<button type="button" class="btn small-btn danger" data-action="ghost-delete" data-id="${esc(ghostSelected.id)}" aria-label="${esc(t('garage.ghostDeleteAria'))}">${esc(t('garage.ghostDelete'))}</button>` : ''}
                </div>
                ${ghost.runs.length ? '' : `<small class="field-note">${esc(t('garage.ghostEmpty'))}</small>`}
              </div>
            </div>
          `}
          <div class="best-row"><span>${esc(t('garage.stageBest'))}</span><b>${bestTxt}</b></div>
          <button class="cta" data-action="start-selected"><span>${esc(goLabel)}</span>${ICONS.arrow}</button>
        </section>
      </main>`;
  }

  // ------------------------------------------------------------------ loading
  private renderLoading() {
    const g = this.game;
    const el = $('#screen-loading');
    const id = g.loadingStage;
    const s = STAGES[id];
    const todLabel = t(g.timeOfDayFor(id) === 'night' ? 'time.night' : 'time.day');
    const tipKey = `loading.tip${(Math.floor(Math.random() * 4) + 1)}`;
    const ctrls: [string, string][] = [
      ['loading.ctrl.throttle', 'W / ↑'], ['loading.ctrl.brake', 'S / ↓'], ['loading.ctrl.steer', 'Q D / A D / ← →'],
      ['loading.ctrl.handbrake', 'Space'], ['loading.ctrl.shift', 'Q / E · Shift / Ctrl'], ['loading.ctrl.reset', 'R'], ['loading.ctrl.camera', 'C'], ['loading.ctrl.pause', 'P / Esc'],
    ];
    const keyLabel = (k: string) => k.replace('Q D / A D', getLang() === 'fr' ? 'Q D / ← →' : 'A D / ← →');
    el.innerHTML = `
      <div class="loading-wrap">
        <div class="loading-top">
          <div class="brand"><span class="brand-mark">R</span><div class="brand-text"><b>RALLYE</b><i>${esc(t('brand.tagline'))}</i></div></div>
          <span class="season-chip">${esc(t('brand.season'))}</span>
        </div>
        <div class="loading-main">
          <div class="kicker"><span class="kicker-line"></span>${esc(t('loading.title'))} · 0${s.number}</div>
          <h1>${esc(t(s.nameKey))}</h1>
          <div class="loading-meta"><span class="surface-dot surface-${s.surface}"></span>${esc(t(s.shortKey))} · ${(s.lengthTarget / 1000).toFixed(1)} km · ${esc(todLabel)} · ${esc(t(CARS[g.selection.car].nameKey))}</div>
          <p class="loading-desc">${esc(t(s.descKey))}</p>
          <div class="loadbar"><i></i></div>
          <div class="loading-tip panel-glass"><small>${esc(t('loading.controls'))} · TIP</small><span>${esc(t(tipKey))}</span></div>
        </div>
        <div class="loading-controls panel-glass">
          <div class="panel-kicker">${esc(t('loading.controls'))}</div>
          <div class="ctrl-grid">
            ${ctrls.map(([k, v]) => `<div><span>${esc(t(k))}</span><kbd>${esc(keyLabel(v))}</kbd></div>`).join('')}
          </div>
          <small class="pad-hint">${esc(t('loading.gamepad'))}</small>
        </div>
      </div>`;
  }

  // ------------------------------------------------------------------ HUD
  private resetMap() {
    this.mapGeom = null; this.mapCtx = null; this.mapLook = 0;
  }

  /**
   * Locate the next real corner (non-crest pacenote still ahead or being driven)
   * and measure where it exits. k > 0 bends toward +X = a left turn (dir -1).
   */
  private nextCorner(track: Track, s: number): { dir: -1 | 1; startS: number; apexS: number; endS: number } | null {
    const ss = track.samples;
    for (const { note } of track.upcomingNotes(Math.max(0, s - 4), 8)) {
      if (note.crest) continue;
      const sign = note.dir < 0 ? 1 : -1;
      const i0 = Math.max(0, Math.min(ss.length - 1, Math.round(note.s)));
      let apexS = note.s, peak = 0, endS = Math.min(track.finishS, note.s + 14), calm = 0;
      for (let i = i0; i < ss.length && i <= i0 + 120 && ss[i].s <= track.finishS; i++) {
        const bend = ss[i].k * sign;
        if (i > i0 + 2 && bend > peak) { peak = bend; apexS = ss[i].s; }
        if (i > i0 + 7 && bend < 1 / 160) {
          calm++;
          if (calm >= 5) { endS = ss[i - 3].s; break; }
        } else calm = 0;
        endS = ss[i].s;
      }
      if (endS > s + 1.5) return { dir: note.dir, startS: note.s, apexS, endS: Math.min(endS, track.finishS) };
    }
    return null;
  }

  /**
   * Local "roadbook" minimap: heading-up view of the road ahead only. The
   * look-ahead eases so the next corner and its exit fill the card; at the
   * start/finish there is no full-stage outline any more.
   */
  private updateMap(tel: CarTelemetry, dt = 1 / 60) {
    const canvas = this.mapCanvas, track = this.game.track;
    if (!canvas || !track) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width), h = Math.round(rect.height);
    if (w < 8 || h < 8) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    if (this.mapGeom && (this.mapGeom.track !== track || this.mapGeom.w !== w || this.mapGeom.h !== h || this.mapGeom.dpr !== dpr)) this.resetMap();
    let ctx = this.mapCtx;
    if (!ctx || !this.mapGeom) {
      ctx = canvas.getContext('2d');
      if (!ctx) return;
      this.mapCtx = ctx;
      this.mapGeom = { track, w, h, dpr };
    }

    const ss = track.samples;
    const si = Math.max(0, Math.min(ss.length - 1, Math.round(tel.s)));
    const sp = ss[si];
    const corner = this.nextCorner(track, tel.s);

    // Target look-ahead: through the next corner's exit plus breathing room, or
    // a local straight window when the next bend is still far away.
    let targetLook = 92;
    if (corner) {
      const cornerEnd = corner.endS - tel.s;
      if (cornerEnd > 6 && cornerEnd < 172) targetLook = cornerEnd + 26;
      else if (cornerEnd >= 172) targetLook = 150;
    }
    const toFinish = track.finishS + 8 - tel.s;
    targetLook = Math.max(34, Math.min(targetLook, toFinish, 196));
    if (this.mapLook <= 0) this.mapLook = targetLook;
    else this.mapLook += (targetLook - this.mapLook) * (1 - Math.exp(-Math.max(0, dt) * 3.4));
    const look = this.mapLook;

    const s0 = Math.max(0, tel.s - 16), s1 = Math.min(ss.length - 1, tel.s + look);
    const stepM = look < 78 ? 1 : 2;
    const idx: number[] = [];
    for (let s = s0; s < s1; s += stepM) idx.push(Math.round(s));
    idx.push(Math.round(s1));
    // Heading-up transform: world relative to the car, forward -> up, left -> left.
    const raw: { x: number; y: number; s: number; hw: number }[] = [];
    let maxAbsX = 0;
    for (const i of idx) {
      const p = ss[i];
      const dx = p.x - sp.x, dz = p.z - sp.z;
      const x = -dx * sp.fz + dz * sp.fx;
      const y = -(dx * sp.fx + dz * sp.fz);
      if (x > maxAbsX) maxAbsX = x; else if (-x > maxAbsX) maxAbsX = -x;
      raw.push({ x, y, s: p.s, hw: p.halfWidth });
    }
    const ax = w * 0.5, ay = h * 0.74;
    const topPad = 10;
    const scaleY = (ay - topPad) / Math.max(24, look + 4);
    const scaleX = (w * 0.5 - 15) / Math.max(7, maxAbsX);
    const scale = Math.max(0.25, Math.min(scaleY, scaleX));
    const proj = (x: number, y: number) => ({ x: ax + x * scale, y: ay + y * scale });

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();

    // Road ribbon: dark casing + light road surface, so width reads at a glance.
    const roadW = Math.max(4.6, Math.min(24, 2 * ss[si].halfWidth * scale));
    const trace = (from: number, to: number) => {
      ctx!.beginPath();
      let started = false;
      for (const p of raw) {
        if (p.s < from || p.s > to) continue;
        const q = proj(p.x, p.y);
        if (!started) { ctx!.moveTo(q.x, q.y); started = true; } else ctx!.lineTo(q.x, q.y);
      }
      return started;
    };
    if (trace(s0, s1)) {
      ctx.strokeStyle = 'rgba(9, 12, 10, .94)'; ctx.lineWidth = roadW + 4.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(244, 239, 227, .92)'; ctx.lineWidth = roadW; ctx.stroke();
    }

    // Start ring (only visible around the start line).
    if (track.startS >= s0 - 2 && track.startS <= s1 + 2) {
      const p = ss[Math.max(0, Math.min(ss.length - 1, Math.round(track.startS)))];
      const q = proj(-(p.x - sp.x) * sp.fz + (p.z - sp.z) * sp.fx, -((p.x - sp.x) * sp.fx + (p.z - sp.z) * sp.fz));
      ctx.beginPath(); ctx.arc(q.x, q.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#0b0e0c'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(244, 239, 227, .95)'; ctx.stroke();
    }
    // Finish diamond when it is inside the local window.
    if (track.finishS >= s0 - 2 && track.finishS <= s1 + 2) {
      const p = ss[Math.max(0, Math.min(ss.length - 1, Math.round(track.finishS)))];
      const dx = p.x - sp.x, dz = p.z - sp.z;
      const q = proj(-dx * sp.fz + dz * sp.fx, -(dx * sp.fx + dz * sp.fz));
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ff5a1f'; ctx.strokeStyle = '#0b0e0c'; ctx.lineWidth = 1.5;
      ctx.fillRect(-3.6, -3.6, 7.2, 7.2); ctx.strokeRect(-3.6, -3.6, 7.2, 7.2); ctx.restore();
    }

    // Highlight the upcoming corner: accent ribbon over its entry-to-exit arc and
    // a direction chevron at the apex (kept inside the canvas).
    if (corner && corner.endS > s0 && corner.startS < s1) {
      const c0 = Math.max(s0, corner.startS - 2), c1 = Math.min(s1, corner.endS);
      if (trace(c0, c1)) {
        ctx.strokeStyle = 'rgba(9, 12, 10, .85)'; ctx.lineWidth = Math.max(5, roadW * 0.46) + 2; ctx.stroke();
        ctx.strokeStyle = '#ff5a1f'; ctx.lineWidth = Math.max(3.2, roadW * 0.46); ctx.stroke();
      }
      const ap = ss[Math.max(0, Math.min(ss.length - 1, Math.round(corner.apexS)))] ?? ss[si];
      const dx = ap.x - sp.x, dz = ap.z - sp.z;
      const q = proj(-dx * sp.fz + dz * sp.fx, -(dx * sp.fx + dz * sp.fz));
      const bx = Math.max(11, Math.min(w - 11, q.x + (corner.dir < 0 ? 14 : -14)));
      const by = Math.max(12, Math.min(h - 11, q.y - 7));
      ctx.beginPath(); ctx.arc(bx, by, 7.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(9, 12, 10, .94)'; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#ff5a1f'; ctx.stroke();
      const side = corner.dir < 0 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(bx - side * 1.8, by - 3.8); ctx.lineTo(bx + side * 2.6, by); ctx.lineTo(bx - side * 1.8, by + 3.8);
      ctx.strokeStyle = '#f4efe3'; ctx.lineWidth = 1.8; ctx.stroke();
    }
    ctx.restore();

    // Car marker: heading is up by construction; lateral offset shows lane position.
    const shift = Math.max(-roadW * 0.7, Math.min(roadW * 0.7, -tel.lateral * scale));
    const px = ax + shift, py = ay;
    ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255, 90, 31, .22)'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(px, py - 8.2); ctx.lineTo(px + 4.9, py + 5.2); ctx.lineTo(px, py + 2.6); ctx.lineTo(px - 4.9, py + 5.2); ctx.closePath();
    ctx.fillStyle = '#ff5a1f'; ctx.strokeStyle = '#0b0e0c'; ctx.lineWidth = 1.4; ctx.fill(); ctx.stroke();
  }

  renderHudStructure() {
    const g = this.game;
    if (!g.track) return;
    const def = g.track.def;
    const id = def.id;
    const tod = g.timeOfDayFor(id);
    this.lastHud = {};
    this.lastCdLights = -1;
    this.setText('stageNum', String(def.number).padStart(2, '0'));
    this.setText('stageName', t(def.nameKey));
    const wx = weatherProfile(id, tod === 'night');
    this.setText('stageMeta', `${t('surface.' + def.surface)} · ${(def.lengthTarget / 1000).toFixed(1)} km · ${t(tod === 'night' ? 'time.night' : 'time.day')}${wx.rain > 0.01 ? ` · ${t('weather.rain')}` : ''}`);
    this.setText('progName', t(def.nameKey));
    this.setText('noteLabel', t('hud.coDriver'));
    this.setText('gearLabel', t('hud.gear').toUpperCase());
    this.setText('drive', t('garage.drive.' + CARS[g.selection.car].drive).toUpperCase());
    this.setText('hint', g.input.gamepadConnected ? t('hud.gamepadHint') : t('hud.cameraPause'));
    this.setText('mapLabel', t('hud.map').toUpperCase());
    this.mapCanvas?.setAttribute('aria-label', t('hud.mapAria'));
  }

  private setText(key: string, text: string) {
    const el = this.hudCache[key];
    if (!el) return;
    if (this.lastHud[key] !== text) { el.textContent = text; this.lastHud[key] = text; }
  }

  updateHUD(dt: number) {
    const g = this.game;
    if (g.screen !== 'race' || !g.track || !g.vehicle || g.photo.active) return;
    const el = this.hudCache;
    const tel = g.vehicle.telemetry;
    const def = g.track.def;
    const race = g.race;
    // timer
    this.setText('time', formatTime(g.paused || race.phase === 'countdown' ? 0 : g.race.elapsed, false));
    // progress
    const prog = Math.max(0, Math.min(1, (tel.s - g.track.startS) / (g.track.finishS - g.track.startS)));
    const progPct = `${(prog * 100).toFixed(1)}%`;
    if (this.lastHud.progWidth !== progPct) {
      el.fill.style.width = progPct;
      el.dot.style.left = progPct;
      this.lastHud.progWidth = progPct;
    }
    this.setText('pct', `${Math.round(prog * 100)}%`);
    const nextFrac = g.race.splitIndex < 3 ? SPLIT_FRACTIONS[g.race.splitIndex] : 1;
    this.setText('splitLabel', g.race.splitIndex < 3 ? `${t('results.sector', { n: g.race.splitIndex + 1 })} · ${Math.round(nextFrac * 100)}%` : t('hud.finish'));
    this.setText('lights', g.envForStage(def.id).headlights ? `● ${t('hud.lights')}` : '');
    // minimap + distance to finish
    this.setText('mapDist', `${Math.max(0, (g.track.finishS - tel.s) / 1000).toFixed(1)} km`);
    this.updateMap(tel, dt);
    // speedo
    const kmh = Math.max(0, Math.round(tel.speed * 3.6));
    this.setText('speed', String(kmh));
    this.setText('gear', tel.gear === -1 ? 'R' : String(tel.gear));
    const rpmPct = Math.max(0, Math.min(1, (tel.rpm - 700) / 6900));
    const rpmWidth = `${(rpmPct * 100).toFixed(1)}%`;
    if (this.lastHud.rpmWidth !== rpmWidth) { el.rpm.style.width = rpmWidth; this.lastHud.rpmWidth = rpmWidth; }
    const redline = tel.rpm > g.vehicle.cfg.redline - 350;
    if (this.lastHud.redline !== String(redline)) { el.rpm.classList.toggle('redline', redline); this.lastHud.redline = String(redline); }
    this.setText('mode', g.vehicle.autoTransmission ? t('hud.auto') : t('hud.manual'));
    // countdown
    const cd = g.getCountdownDisplay();
    if (this.lastHud.cdShow !== String(cd.visible)) { el.countdown.classList.toggle('show', cd.visible); this.lastHud.cdShow = String(cd.visible); }
    if (this.lastHud.cdGo !== String(cd.go)) { el.countdown.classList.toggle('go', cd.go); this.lastHud.cdGo = String(cd.go); }
    this.setText('cdText', cd.text);
    const lit = cd.visible ? cd.lights : 0;
    if (this.lastCdLights !== lit) {
      for (let i = 0; i < this.cdLights.length; i++) this.cdLights[i].classList.toggle('on', i < lit);
      this.lastCdLights = lit;
    }
    // finish banner
    const showFinish = race.phase === 'coasting' || (race.phase === 'racing' && race.finished);
    if (this.lastHud.finishShow !== String(showFinish)) { el.finish.classList.toggle('show', showFinish); this.lastHud.finishShow = String(showFinish); }
    this.setText('finishBig', t('hud.finish').toUpperCase());
    this.setText('finishSmall', g.mode === 'championship' ? `${t('diff.' + g.selection.difficulty)} · ${t('garage.round', { n: (g.championship?.stageIndex ?? 0) + 1 })}` : t('hud.timeAttack').toUpperCase());
    // checkpoint delta: persists next to the timer until the next checkpoint
    if (race.splitDeltaText) {
      if (this.lastHud.deltaText !== race.splitDeltaText) { el.delta.textContent = race.splitDeltaText; this.lastHud.deltaText = race.splitDeltaText; }
      const cls = `timer-delta show ${race.splitDeltaCls}`;
      if (this.lastHud.deltaCls !== cls) { el.delta.className = cls; this.lastHud.deltaCls = cls; }
    } else {
      if (this.lastHud.deltaText !== '') { el.delta.textContent = ''; this.lastHud.deltaText = ''; }
      if (this.lastHud.deltaCls !== 'timer-delta') { el.delta.className = 'timer-delta'; this.lastHud.deltaCls = 'timer-delta'; }
    }
    // notes
    const notes = g.track.upcomingNotes(tel.s, 3);
    let num = '—', dir = '', mod = '', dist = '';
    if (notes.length) {
      const n = notes[0].note;
      dist = notes[0].dist < 8 ? t('note.now').toUpperCase() : `${Math.round(notes[0].dist / 5) * 5} m`;
      if (n.crest) { num = '⌒'; dir = t('note.crest'); mod = ''; }
      else {
        num = String(n.num);
        dir = t(n.dir > 0 ? 'note.right' : 'note.left').toUpperCase();
        const mods: string[] = [];
        if (n.tightens) mods.push(t('note.tightens')); if (n.opens) mods.push(t('note.opens')); if (n.long) mods.push(t('note.long'));
        mod = mods.join(' · ');
      }
    } else {
      num = '↑'; dir = t('note.flatout').toUpperCase(); mod = ''; dist = '';
    }
    const nextNotes = notes.slice(1, 3);
    const nextKey = nextNotes.map(x => `${x.note.s}:${Math.round(x.dist / 5)}`).join('|');
    if (this.lastHud.noteNextKey !== nextKey) {
      el.noteNext.innerHTML = nextNotes.map((x, i) => {
        const nn = x.note;
        return `<span><i>${i === 0 ? '›' : '›'}</i>${nn.crest ? esc(t('note.crest')) : `${nn.num} ${esc(t(nn.dir > 0 ? 'note.right' : 'note.left'))}`}<em>${Math.round(x.dist / 5) * 5} m</em></span>`;
      }).join('');
      this.lastHud.noteNextKey = nextKey;
    }
    this.setText('noteNum', num); this.setText('noteDir', dir); this.setText('noteMod', mod); this.setText('noteDist', dist);
    const crest = notes.length > 0 && notes[0].note.crest;
    if (this.lastHud.noteCrest !== String(crest)) { el.noteNum.classList.toggle('crest', crest); this.lastHud.noteCrest = String(crest); }
    // offroad / reset hint: dim speedo when off road
    const offroad = !tel.onRoad && !tel.airborne;
    if (this.lastHud.offroad !== String(offroad)) { el.hud.classList.toggle('offroad', offroad); this.lastHud.offroad = String(offroad); }
  }

  setSplitDelta(text: string, cls: 'good' | 'bad' | 'neutral') {
    const g = this.game;
    g.race.splitDeltaText = text; g.race.splitDeltaCls = cls;
    this.lastHud.deltaText = '';
    this.lastHud.deltaCls = '';
  }

  // ------------------------------------------------------------------ pause
  private renderPause() {
    const g = this.game;
    const el = $('#pause');
    const fsLabel = t(g.fullscreen ? 'settings.fullscreen.exit' : 'settings.fullscreen.enter');
    const stage = g.track ? t(g.track.def.nameKey) : '';
    el.innerHTML = `
      <div class="pause-card panel" role="dialog" aria-modal="true" aria-labelledby="pause-title">
        <div class="pause-head"><div class="panel-kicker">RALLYE · ${esc(stage)}</div><h2 id="pause-title">${esc(t('pause.title'))}</h2></div>
        <div class="pause-list">
          <button class="btn primary" data-action="resume">${ICONS.arrow}<span>${esc(t('pause.resume'))}</span></button>
          <button class="btn" data-action="restart">${esc(t('pause.restart'))}</button>
          <button class="btn" data-action="photo">${ICONS.camera}<span>${esc(t('pause.photo'))}</span></button>
          <button class="btn" data-action="settings">${ICONS.gear}<span>${esc(t('pause.settings'))}</span></button>
          <button class="btn" data-action="toggle-fullscreen">${g.fullscreen ? ICONS.exitFs : ICONS.fullscreen}<span>${esc(fsLabel)}</span></button>
          <button class="btn danger" data-action="quit-race">${esc(t('pause.quit'))}</button>
        </div>
        <p class="pause-hint pause-keys">${esc(t('pause.keyHint'))}</p>
        <p class="pause-hint">${esc(t('pause.controls'))}</p>
      </div>`;
  }

  // ------------------------------------------------------------------ photo
  private photoClock(hour: number): string {
    const h = ((hour % 24) + 24) % 24;
    const hh = Math.floor(h);
    const mm = Math.round((h - hh) * 60) % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  private photoEv(ev: number): string {
    return `${ev >= 0 ? '+' : '−'}${Math.abs(ev).toFixed(2)} EV`;
  }

  private photoFilterLabel(index: number): string {
    const id = PHOTO_FILTERS[index] ?? 'none';
    return t('photo.filters.' + id);
  }

  private photoMetaText(): string {
    const g = this.game, l = g.photo.look;
    return `${Math.round(g.photo.fovDeg)}° · ${this.photoEv(l.exposureEv)} · ${this.photoClock(l.hour)} · ${this.photoFilterLabel(l.filter)}`;
  }

  private renderPhotoUI() {
    const g = this.game;
    const el = this.photoUi ?? $('#photo-ui');
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', t('a11y.photoRegion'));
    el.classList.toggle('photo-hidden', g.photo.hideUI);
    const l = g.photo.look;
    const tabBtn = (id: 'light' | 'lens' | 'scene') => `<button type="button" role="tab" id="photo-tab-${id}" class="photo-tab ${this.photoTab === id ? 'active' : ''}" data-photo-action="tab" data-tab="${id}" aria-selected="${this.photoTab === id}" aria-controls="photo-tab-body">${esc(t('photo.tab.' + id))}</button>`;
    const rangeField = (id: string, label: string, min: number, max: number, step: number, value: number, out: string, attrs: string) => `
      <div class="photo-field">
        <div class="photo-field-head"><label for="${id}">${esc(label)}</label><output data-photo-out="${id}">${esc(out)}</output></div>
        <input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" ${attrs} />
      </div>`;
    const switchRow = (id: string, label: string, on: boolean, action: string) => `
      <div class="photo-switch-row">
        <span class="photo-switch-label">${esc(label)}</span>
        <button type="button" id="${id}" class="switch ${on ? 'on' : ''}" data-photo-action="${action}" role="switch" aria-checked="${on}" aria-label="${esc(label)}"><i></i></button>
      </div>`;

    let body = '';
    if (this.photoTab === 'light') {
      const filters = PHOTO_FILTERS.map((f, i) => `<button type="button" id="photo-filter-${i}" class="photo-filter ${i === l.filter ? 'active' : ''}" data-photo-action="filter" data-value="${i}" aria-pressed="${i === l.filter}">${esc(t('photo.filters.' + f))}</button>`).join('');
      body = `
        ${rangeField('photo-exposure', t('photo.exposure'), PHOTO_EXPOSURE_MIN, PHOTO_EXPOSURE_MAX, PHOTO_EXPOSURE_STEP, +l.exposureEv.toFixed(2), this.photoEv(l.exposureEv), 'data-photo-setting="exposureEv"')}
        ${rangeField('photo-hour', t('photo.time'), 0, 23.75, 0.25, l.hour, this.photoClock(l.hour), 'data-photo-setting="hour"')}
        <div class="photo-field">
          <div class="photo-field-head"><span>${esc(t('photo.filter'))}</span></div>
          <div class="photo-filters" role="group" aria-label="${esc(t('photo.filter'))}">${filters}</div>
        </div>`;
    } else if (this.photoTab === 'lens') {
      const shutterOpts = PHOTO_SHUTTERS.map(s => `<option value="${s}" ${Math.abs(s - l.shutter) < 1e-6 ? 'selected' : ''}>${esc(s === 0 ? t('photo.shutterOff') : shutterLabel(s))}</option>`).join('');
      const parked = g.photo.motionSpeed < 0.2;
      body = `
        ${rangeField('photo-fov', t('photo.fov'), 22, 100, 1, Math.round(g.photo.fovDeg), `${Math.round(g.photo.fovDeg)}°`, 'data-photo-fov="1"')}
        ${switchRow('photo-dof', t('photo.dof'), l.dof, 'toggle-dof')}
        ${rangeField('photo-focus', t('photo.focus'), PHOTO_FOCUS_MIN, PHOTO_FOCUS_MAX, 0.5, +l.dofFocus.toFixed(1), `${l.dofFocus.toFixed(1)} m`, 'data-photo-setting="dofFocus"')}
        ${rangeField('photo-blur', t('photo.blur'), 0, 1, 0.05, l.dofStrength, `${Math.round(l.dofStrength * 100)}%`, 'data-photo-setting="dofStrength"')}
        <button type="button" class="btn small-btn photo-wide-btn" id="photo-focus-car" data-photo-action="focus-car">${esc(t('photo.focusCar'))}</button>
        <div class="photo-field">
          <div class="photo-field-head"><label for="photo-shutter">${esc(t('photo.shutter'))}</label></div>
          <select id="photo-shutter" class="photo-select" data-photo-setting="shutter">${shutterOpts}</select>
          <small class="field-note">${esc(parked ? t('photo.shutterParked') : t('photo.shutterNote'))}</small>
        </div>`;
    } else {
      body = `
        ${switchRow('photo-hide-car', t('photo.hideCar'), l.hideCar, 'toggle-hide-car')}
        <small class="field-note photo-note">${esc(t('photo.hideCarNote'))}</small>
        ${switchRow('photo-hide-ui', t('photo.hideUI'), g.photo.hideUI, 'toggle-hide-ui')}
        <button type="button" class="btn small-btn photo-wide-btn" id="photo-reset" data-photo-action="reset-photo">${esc(t('photo.reset'))}</button>`;
    }

    el.innerHTML = `
      <div class="photo-top">
        <span class="photo-rec"><i></i>${esc(t('photo.title')).toUpperCase()}</span>
        <span class="photo-meta">${esc(this.photoMetaText())}</span>
      </div>
      <div class="photo-panel-wrap">
        <section class="photo-panel panel" aria-label="${esc(t('a11y.photoRegion'))}">
          <div class="photo-tabs" role="tablist" aria-label="${esc(t('photo.tabsAria'))}">${tabBtn('light')}${tabBtn('lens')}${tabBtn('scene')}</div>
          <div class="photo-tab-body" id="photo-tab-body" role="tabpanel">${body}</div>
        </section>
      </div>
      <div class="photo-bottom panel-glass">
        <div class="photo-hints"><span>${esc(t('photo.hint1'))}</span><span>${esc(t('photo.hint2'))}</span><span>${esc(t('photo.hint3'))}</span></div>
        <div class="photo-actions">
          <button type="button" class="btn primary" id="photo-save" data-action="save-photo" ${g.photo.captureBusy ? 'disabled' : ''}>${esc(t('photo.capture'))}</button>
          <button type="button" class="btn" id="photo-gallery-btn" data-action="open-gallery">${esc(t('photo.gallery'))} <b data-gallery-count>${g.gallery.length}</b></button>
          <button type="button" class="btn" id="photo-back-btn" data-action="exit-photo">${esc(t('photo.back'))}</button>
        </div>
      </div>`;
  }

  private switchPhotoTab(tab: 'light' | 'lens' | 'scene') {
    if (this.photoTab === tab) return;
    this.photoTab = tab;
    this.game.audio.click();
    this.renderPhotoUI();
    this.updatePhotoUI();
    this.updatePadHint();
    const el = document.querySelector<HTMLElement>(`#photo-tab-${tab}`);
    try { el?.focus({ preventScroll: true }); } catch { el?.focus(); }
  }

  updatePhotoUI() {
    const g = this.game;
    if (!g.photo.active) return;
    const el = this.photoUi;
    if (!el || el.classList.contains('hidden')) return;
    const l = g.photo.look;
    el.classList.toggle('photo-hidden', g.photo.hideUI);
    const meta = $('.photo-meta', el);
    if (meta) meta.textContent = this.photoMetaText();
    const setRange = (id: string, value: number) => {
      const input = document.getElementById(id) as HTMLInputElement | null;
      if (input) { const s = String(+value.toFixed(3)); if (input.value !== s) input.value = s; }
    };
    const setOut = (id: string, text: string) => { const out = el.querySelector(`[data-photo-out="${id}"]`) as HTMLElement | null; if (out) out.textContent = text; };
    setRange('photo-exposure', l.exposureEv); setOut('photo-exposure', this.photoEv(l.exposureEv));
    setRange('photo-hour', l.hour); setOut('photo-hour', this.photoClock(l.hour));
    setRange('photo-fov', Math.round(g.photo.fovDeg)); setOut('photo-fov', `${Math.round(g.photo.fovDeg)}°`);
    setRange('photo-focus', l.dofFocus); setOut('photo-focus', `${l.dofFocus.toFixed(1)} m`);
    setRange('photo-blur', l.dofStrength); setOut('photo-blur', `${Math.round(l.dofStrength * 100)}%`);
    for (const b of Array.from(el.querySelectorAll<HTMLButtonElement>('[data-photo-action="filter"]'))) {
      const on = Number(b.dataset.value) === l.filter;
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
    }
    const setSwitch = (id: string, on: boolean) => { const b = document.getElementById(id); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); } };
    setSwitch('photo-dof', l.dof); setSwitch('photo-hide-car', l.hideCar); setSwitch('photo-hide-ui', g.photo.hideUI);
    const select = document.getElementById('photo-shutter') as HTMLSelectElement | null;
    if (select) { const want = String(l.shutter); if (select.value !== want) { const opt = Array.from(select.options).find(o => Math.abs(Number(o.value) - l.shutter) < 1e-6); if (opt) select.value = opt.value; } }
    const save = document.getElementById('photo-save') as HTMLButtonElement | null;
    if (save) save.disabled = g.photo.captureBusy;
    for (const c of Array.from(el.querySelectorAll<HTMLElement>('[data-gallery-count]'))) c.textContent = String(g.gallery.length);
    const toast = $('.photo-toast', el);
    if (g.photo.savedT > 0) {
      if (!toast) { const d = document.createElement('div'); d.className = 'photo-toast'; d.setAttribute('role', 'status'); d.textContent = t('photo.saved'); el.appendChild(d); }
    } else if (toast && toast.parentNode) toast.remove();
    this.updatePadHint();
  }

  // ------------------------------------------------------------------ gallery
  private galleryDate(ms: number): string {
    try { return new Date(ms).toLocaleDateString(getLang() === 'fr' ? 'fr-FR' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch { return ''; }
  }

  private galleryDetail(m: GalleryMeta): string {
    const filter = t('photo.filters.' + (PHOTO_FILTERS.includes(m.filter as any) ? m.filter : 'none'));
    const ev = `${m.exposureEv >= 0 ? '+' : '−'}${Math.abs(m.exposureEv).toFixed(1)}`;
    const clock = this.photoClock(m.hour);
    const fov = Math.round(m.fov);
    if (m.shutter > 0) return t('gallery.detail', { filter, ev, clock, fov, shutter: Math.round(1 / m.shutter) });
    return t('gallery.detailShutterOff', { filter, ev, clock, fov });
  }

  private renderGallery() {
    const g = this.game;
    const modal = $('#gallery-modal');
    if (!g.galleryOpen) { modal.classList.add('hidden'); modal.innerHTML = ''; return; }
    modal.classList.remove('hidden');
    const shot = g.galleryViewId ? g.galleryViewMeta : null;
    const url = g.galleryViewUrlPublic();
    let body = '';
    if (shot && url) {
      const stage = t(STAGES[shot.stage].nameKey), car = t(CARS[shot.car].nameKey), date = this.galleryDate(shot.date);
      body = `
        <div class="gallery-lightbox">
          <div class="gallery-stage"><img class="gallery-full" src="${esc(url)}" alt="${esc(t('gallery.shotAria', { stage, car, date }))}" draggable="false"></div>
          <div class="gallery-info">
            <b>${esc(stage)} · ${esc(car)}</b>
            <span>${esc(this.galleryDetail(shot))}</span>
            <span>${esc(`${shot.width} × ${shot.height} · ${date}`)}</span>
          </div>
          <div class="gallery-lightbox-actions">
            <button type="button" class="btn primary" id="gallery-download-btn" data-action="gallery-download" data-id="${esc(shot.id)}">${esc(t('gallery.download'))}</button>
            <button type="button" class="btn danger" id="gallery-delete-btn" data-action="gallery-ask-delete">${esc(t('gallery.delete'))}</button>
            <button type="button" class="btn" id="gallery-back-btn" data-action="gallery-back">${esc(t('common.back'))}</button>
          </div>
        </div>`;
    } else if (g.galleryBusy && !g.gallery.length) {
      body = `<div class="gallery-empty"><b>${esc(t('gallery.loading'))}</b></div>`;
    } else if (!g.gallery.length) {
      body = `<div class="gallery-empty"><b>${esc(t('gallery.empty'))}</b><span>${esc(t('gallery.emptyHint'))}</span></div>`;
    } else {
      const cells = g.gallery.map((m) => {
        const stage = t(STAGES[m.stage].nameKey), car = t(CARS[m.car].nameKey), date = this.galleryDate(m.date);
        const thumb = g.galleryThumbs[m.id];
        const label = t('gallery.shotAria', { stage, car, date });
        return `<button type="button" class="gallery-thumb" id="gallery-shot-${esc(m.id)}" data-action="gallery-open" data-id="${esc(m.id)}" aria-label="${esc(label)}">
          ${thumb ? `<img src="${esc(thumb)}" alt="" draggable="false" />` : `<i class="gallery-thumb-fallback">R</i>`}
          <span class="gallery-thumb-meta"><b>${esc(stage)}</b><small>${esc(car)} · ${esc(date)}</small></span>
        </button>`;
      }).join('');
      body = `<div class="gallery-grid">${cells}</div>`;
    }
    const confirm = g.galleryConfirm ? `
      <div class="gallery-confirm" role="alertdialog" aria-modal="true" aria-label="${esc(t('gallery.confirm'))}">
        <p>${esc(g.galleryConfirm === 'clear' ? t('gallery.confirmClear', { n: g.gallery.length }) : t('gallery.confirmDelete'))}</p>
        <div class="gallery-confirm-actions">
          <button type="button" class="btn danger" id="gallery-confirm-btn" data-action="gallery-confirm">${esc(t('gallery.confirm'))}</button>
          <button type="button" class="btn" id="gallery-cancel-btn" data-action="gallery-cancel-confirm">${esc(t('gallery.cancel'))}</button>
        </div>
      </div>` : '';
    const footer = shot ? '' : `
      <footer class="gallery-foot">
        <button type="button" class="btn small-btn danger" id="gallery-clear-btn" data-action="gallery-ask-clear" ${g.gallery.length && !g.galleryBusy ? '' : 'disabled'}>${esc(t('gallery.clear'))}</button>
        <button type="button" class="btn small-btn" data-action="gallery-close" data-nav-skip>${esc(t('common.close'))}</button>
      </footer>`;
    modal.innerHTML = `
      <div class="gallery-card panel" role="dialog" aria-modal="true" aria-labelledby="gallery-title">
        <header class="gallery-head">
          <div><div class="panel-kicker">RALLYE</div><h2 id="gallery-title">${esc(t('gallery.title'))}</h2><p class="gallery-sub">${esc(t('gallery.subtitle', { max: MAX_GALLERY_SHOTS }))}</p></div>
          <button type="button" class="icon-btn close" data-action="gallery-close" aria-label="${esc(t('common.close'))}">✕</button>
        </header>
        <div class="gallery-body">${body}</div>
        ${footer}
        ${confirm}
      </div>`;
  }

  // ------------------------------------------------------------------ controller menu navigation
  private setPadMode(on: boolean) {
    if (this.padMode === on) return;
    this.padMode = on;
    document.body.classList.toggle('pad-nav', on);
    this.updatePadHint();
  }

  private navScope(): { root: HTMLElement; key: string; allowStick: boolean; kind: string } | null {
    const g = this.game;
    const el = (id: string) => document.getElementById(id);
    if (g.galleryOpen) {
      if (g.galleryConfirm) {
        const confirm = document.querySelector<HTMLElement>('.gallery-confirm');
        if (confirm) return { root: confirm, key: 'gallery-confirm', allowStick: true, kind: 'gallery-confirm' };
      }
      const modal = el('gallery-modal');
      return modal ? { root: modal, key: 'gallery', allowStick: true, kind: 'gallery' } : null;
    }
    if (g.settingsOpen) { const m = el('settings-modal'); return m ? { root: m, key: 'settings', allowStick: true, kind: 'settings' } : null; }
    if (g.ghostDialog) { const m = el('ghost-modal'); return m ? { root: m, key: 'ghost', allowStick: true, kind: 'ghost' } : null; }
    if (g.getRecapInfo() && g.screen === 'results') { const r = el('recap'); return r ? { root: r, key: 'recap', allowStick: true, kind: 'recap' } : null; }
    if (g.photo.active) { const p = el('photo-ui'); return p ? { root: p, key: 'photo', allowStick: false, kind: 'photo' } : null; }
    if (g.screen === 'race' && g.paused) { const p = el('pause'); return p ? { root: p, key: 'pause', allowStick: true, kind: 'pause' } : null; }
    if (g.screen === 'title' || g.screen === 'garage' || (g.screen === 'results' && g.results)) {
      const sc = el('screen-' + g.screen);
      return sc ? { root: sc, key: g.screen, allowStick: true, kind: g.screen } : null;
    }
    return null;
  }

  private navCandidates(root: HTMLElement): HTMLElement[] {
    const all = Array.from(root.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]'));
    const out: HTMLElement[] = [];
    for (const el of all) {
      if ((el as HTMLButtonElement).disabled) continue;
      if (el instanceof HTMLInputElement && el.type !== 'range' && el.tabIndex < 0) continue;
      if (el.tabIndex < 0 && !(el instanceof HTMLInputElement)) continue;
      if (el.closest('[inert], .hidden, .photo-hidden, [data-nav-skip]')) continue;
      if (el.getAttribute('aria-hidden') === 'true') continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      out.push(el);
    }
    return out;
  }

  private focusNavEl(el: HTMLElement) {
    try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* ignore */ }
  }

  private navStepRange(el: HTMLInputElement, dir: -1 | 1): boolean {
    const min = Number(el.min), max = Number(el.max), step = Number(el.step) || 1;
    const next = stepRange(Number(el.value), Number.isFinite(min) ? min : 0, Number.isFinite(max) ? max : 100, step, dir);
    if (next === Number(el.value)) return false;
    el.value = String(next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  private navCycleSelect(el: HTMLSelectElement, dir: -1 | 1) {
    if (!el.options.length) return;
    el.selectedIndex = cycleIndex(el.selectedIndex, el.options.length, dir);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  private activateNavEl(el: HTMLElement) {
    const g = this.game;
    if (el instanceof HTMLInputElement) {
      if (el.type === 'range') { this.navStepRange(el, 1); return; }
      if (el.type === 'text' || el.type === 'search' || el.type === 'url') { this.toast(t('pad.textHint'), 'info'); return; }
      el.click(); return;
    }
    if (el instanceof HTMLSelectElement) { this.navCycleSelect(el, 1); return; }
    if (el instanceof HTMLTextAreaElement) {
      if (el.readOnly) return;
      this.toast(t('pad.textHint'), 'info');
      return;
    }
    el.click();
  }

  private navHintKey(): string {
    const g = this.game, sc = this.navScope();
    if (!sc) return '';
    return `${g.lang}|${sc.key}|${sc.kind === 'gallery' && g.galleryViewId ? 'view' : 'list'}|${sc.kind === 'photo' ? `${g.photo.hideUI ? 'hidden' : 'shown'}-${this.photoTab}` : ''}|${g.galleryConfirm ?? ''}`;
  }

  private updatePadHint() {
    const el = document.getElementById('pad-hint');
    if (!el) return;
    const g = this.game, sc = this.navScope();
    const hiddenPhoto = sc?.kind === 'photo' && g.photo.hideUI;
    if (!this.padMode || !sc || hiddenPhoto) {
      el.classList.add('hidden');
      el.innerHTML = '';
      this.lastPadHintKey = '';
      return;
    }
    const key = this.navHintKey();
    if (key === this.lastPadHintKey) { el.classList.remove('hidden'); return; }
    this.lastPadHintKey = key;
    const items: [string, string][] = [];
    const add = (k: string, label: string) => items.push([k, label]);
    const backLabel = sc.kind === 'pause' ? t('pad.resume') : t('pad.back');
    if (sc.kind === 'photo') {
      add('A', t('pad.select')); add('B', t('pad.back')); add('✥', t('pad.move')); add('◀ ▶', t('pad.adjust'));
      add('LB RB', t('pad.tab')); add('X', t('pad.capture')); add('Y', t('pad.hideUi'));
    } else if (sc.kind === 'gallery' && g.galleryViewId) {
      add('A', t('pad.select')); add('B', t('pad.back')); add('X', t('gallery.download')); add('✥', t('pad.move'));
    } else {
      add('A', t('pad.select'));
      if (g.galleryConfirm) add('B', t('pad.back'));
      else if (sc.kind === 'title') { /* title has no back */ }
      else add('B', backLabel);
      add('✥', t('pad.move'));
    }
    el.innerHTML = items.map(([k, label]) => `<span><kbd>${esc(k)}</kbd>${esc(label)}</span>`).join('');
    el.classList.remove('hidden');
  }

  /** Polls the standard gamepad for menu focus navigation; driving uses InputManager directly. */
  tickGamepadNav(dt: number) {
    const g = this.game, input = g.input;
    const sc = this.navScope();
    if (!sc) {
      updateRepeat(this.padRepeat, null, dt);
      this.padScopeKey = ''; this.padNeedNeutral = false;
      return;
    }
    if (sc.key !== this.padScopeKey) {
      this.padScopeKey = sc.key;
      this.padRepeat = createRepeatState();
      this.padNeedNeutral = true;
    }
    const pressed = (i: number) => input.consumePadButton(i);
    const a = pressed(0), b = pressed(1), x = pressed(2), y = pressed(3), lb = pressed(4), rb = pressed(5);
    let vx = (input.padButtonDown(15) ? 1 : 0) - (input.padButtonDown(14) ? 1 : 0);
    let vy = (input.padButtonDown(13) ? 1 : 0) - (input.padButtonDown(12) ? 1 : 0);
    if (sc.allowStick) {
      const st = input.padLeftStick();
      vx += st.x; vy += st.y;
    }
    let dir: NavDir | null = dirFromVector(vx, vy, 0.52);
    if (dir && this.padNeedNeutral) dir = null;
    if (!dir) this.padNeedNeutral = false;
    const steps = updateRepeat(this.padRepeat, dir, dt);
    const any = a || b || x || y || lb || rb || steps > 0;
    if (!any) return;
    this.setPadMode(true);

    if (b) {
      g.gamepadBack();
      this.padRepeat = createRepeatState();
      return;
    }
    if (sc.kind === 'photo') {
      if (g.photo.hideUI) {
        if (y) {
          g.photo.hideUI = false; g.ui.updatePhotoUI();
          const c = this.navCandidates(sc.root); if (c.length) this.focusNavEl(c[0]);
        } else if (x) { void g.savePhoto(); }
        return;
      }
      if (lb || rb) {
        const order: ('light' | 'lens' | 'scene')[] = ['light', 'lens', 'scene'];
        const i = order.indexOf(this.photoTab);
        this.switchPhotoTab(order[(i + (rb ? 1 : -1) + order.length) % order.length]);
        return;
      }
      if (x) { void g.savePhoto(); return; }
      if (y) { g.photo.hideUI = true; g.ui.updatePhotoUI(); return; }
    } else if (sc.kind === 'gallery' && g.galleryViewId && x) {
      void g.downloadGalleryShot();
      return;
    }

    const cands = this.navCandidates(sc.root);
    if (!cands.length) return;
    let cur = cands.find(el => el === document.activeElement) ?? null;
    if (!cur) {
      // First navigation input establishes focus on the first control.
      cur = cands[0];
      this.focusNavEl(cur);
      if (!a && steps === 0) return;
      if (a) this.activateNavEl(cur);
      return;
    }
    if (steps > 0 && dir) {
      if ((dir === 'left' || dir === 'right') && cur instanceof HTMLInputElement && cur.type === 'range') {
        this.navStepRange(cur, dir === 'right' ? 1 : -1);
        return;
      }
      if ((dir === 'left' || dir === 'right') && cur instanceof HTMLSelectElement) {
        this.navCycleSelect(cur, dir === 'right' ? 1 : -1);
        return;
      }
      const items = cands.map(el => {
        const r = el.getBoundingClientRect();
        return { el, x: r.left, y: r.top, w: r.width, h: r.height };
      });
      const curItem = items.find(i => i.el === cur);
      if (curItem) {
        const next = pickNavTarget(items, curItem, dir);
        if (next) this.focusNavEl(next.el);
      }
      return;
    }
    if (a) this.activateNavEl(cur);
  }

  // ------------------------------------------------------------------ results
  private renderResults(r: ResultsData) {
    const g = this.game;
    const el = $('#screen-results');
    const isFinal = r.kind === 'final';
    const car = CARS[r.car];
    const stage = STAGES[r.stageId];
    const ch = r.championship;
    const medalTxt = (m: string) => m === 'none' ? t('results.medal.none') : t('results.medal.' + m);
    const fmtGap = (a: number, b: number) => formatDelta(a - b);
    let body = '';
    if (!isFinal) {
      body = `
        <div class="results-main">
          <div class="time-block">
            <small>${esc(t('results.stageTime'))}</small>
            <b class="big-time">${formatTime(r.time)}</b>
            <div class="time-tags">
              ${r.isNewBest ? `<span class="tag good">${esc(t('results.newRecord'))}</span>` : ''}
              ${r.prevBest != null ? `<span class="tag">${esc(t('results.previousBest'))} ${formatTime(r.prevBest)}</span>` : ''}
              ${r.ghostSaved && g.mode === 'timeattack' ? `<span class="tag ghost">${esc(t('results.ghostSaved'))}</span>` : ''}
            </div>
          </div>
          <div class="medal-col">
            <div class="medal-badge ${r.medal ?? 'none'}">${ICONS.trophy}<span>${esc(medalTxt(r.medal ?? 'none'))}</span></div>
            <div class="target-list">
              <div class="${(r.time ?? 0) <= stage.benchmarks.gold ? 'hit' : ''}"><small>${esc(t('results.goldTarget'))}</small><b>${formatTime(stage.benchmarks.gold)}</b><i>${fmtGap(r.time ?? 0, stage.benchmarks.gold)}</i></div>
              <div class="${(r.time ?? 0) <= stage.benchmarks.silver ? 'hit' : ''}"><small>${esc(t('results.silverTarget'))}</small><b>${formatTime(stage.benchmarks.silver)}</b><i>${fmtGap(r.time ?? 0, stage.benchmarks.silver)}</i></div>
              <div class="${(r.time ?? 0) <= stage.benchmarks.bronze ? 'hit' : ''}"><small>${esc(t('results.bronzeTarget'))}</small><b>${formatTime(stage.benchmarks.bronze)}</b><i>${fmtGap(r.time ?? 0, stage.benchmarks.bronze)}</i></div>
            </div>
          </div>
        </div>
        ${ch ? `<div class="champ-line"><span>${esc(t('garage.round', { n: (ch.stageIndex ?? 0) + 1 }))} / 3</span><b>${esc(t('results.total'))}: ${formatTime(ch.total)}</b><small>${esc(t('diff.' + ch.difficulty))} · ${esc(t('results.rivalTarget', { level: t('diff.' + ch.difficulty) }))} ${formatTime(ch.target)}</small></div>` : ''}
        <div class="splits-row">
          ${r.splits.map((s, i) => `<div class="split-cell"><small>${esc(t('results.sector', { n: i + 1 }))}</small><b>${formatTime(s)}</b></div>`).join('')}
        </div>`;
    } else {
      const fc = r.championship!;
      body = `
        <div class="results-main final">
          <div class="time-block">
            <small>${esc(t('results.total'))}</small>
            <b class="big-time">${formatTime(fc.total)}</b>
            <div class="time-tags">
              ${fc.newChampBest ? `<span class="tag good">${esc(t('results.newChampRecord'))}</span>` : ''}
              ${fc.bestPrev != null ? `<span class="tag">${esc(t('results.champBest', { level: t('diff.' + fc.difficulty) }))} ${formatTime(fc.bestPrev)}</span>` : ''}
            </div>
          </div>
          <div class="medal-col">
            <div class="medal-badge ${fc.finalMedal}">${ICONS.trophy}<span>${esc(medalTxt(fc.finalMedal))}</span></div>
            <div class="target-list">
              <div class="${fc.total <= fc.target ? 'hit' : ''}"><small>${esc(t('results.rivalTarget', { level: t('diff.' + fc.difficulty) }))}</small><b>${formatTime(fc.target)}</b><i>${fmtGap(fc.total, fc.target)}</i></div>
              <div class="${fc.total <= fc.target ? 'hit' : ''}"><small>${esc(t('diff.' + fc.difficulty))}</small><b>${esc(fc.total <= fc.target ? t('results.rivalBeat') : t('results.rivalLost'))}</b><i>${fmtGap(fc.total, fc.target)}</i></div>
            </div>
          </div>
        </div>
        <div class="rounds-list">
          ${fc.times.map((tm, i) => {
            const sid = STAGE_ORDER[i];
            return `<div class="round-row"><span class="round-num">0${i + 1}</span><span class="round-name"><b>${esc(t(STAGES[sid].nameKey))}</b><small>${esc(t('stage.' + sid + '.short'))}${fc.splits[i] ? ' · ' + fc.splits[i].map(x => formatTime(x)).join(' / ') : ''}</small></span><b class="round-time">${formatTime(tm)}</b></div>`;
          }).join('')}
        </div>`;
    }
    el.innerHTML = `
      <div class="screen-veil results-veil"></div>
      ${this.topbarHTML({ mode: isFinal ? t('results.champTitle') : t('results.stageTitle') })}
      <main class="results-wrap">
        <div class="results-card panel">
          <div class="results-head">
            <div class="panel-kicker">${esc(isFinal ? t('results.champTitle') : t('results.stageTitle'))}${isFinal ? '' : ' · 0' + stage.number}</div>
            <h1>${esc(isFinal ? t('results.toResults') : t(stage.nameKey))}</h1>
            <p>${esc(t(car.nameKey))} · ${esc(t('livery.' + r.liveryId))}${isFinal && ch ? ` · ${esc(t('diff.' + ch.difficulty))}` : ''}</p>
          </div>
          ${body}
          <div class="results-actions">
            ${g.lastReplay ? `<button class="btn" data-action="watch-recap">${ICONS.camera}<span>${esc(t('results.watchRecap'))}</span></button>` : ''}
            ${r.ghostSaved ? `<button class="btn" data-action="share-ghost">${esc(t('results.shareGhost'))}</button>` : ''}
            ${r.buttons.map(b => `<button class="btn ${b.primary ? 'primary' : ''}" data-action="results-action" data-act="${b.action}">${esc(t(b.labelKey))}${b.primary ? ICONS.arrow : ''}</button>`).join('')}
          </div>
        </div>
      </main>`;
  }

  // ------------------------------------------------------------------ ghost code dialog / recap
  private renderGhostDialog() {
    const g = this.game;
    const modal = $('#ghost-modal');
    const d = g.ghostDialog;
    if (!d) { modal.classList.add('hidden'); modal.innerHTML = ''; return; }
    modal.classList.remove('hidden');
    const isExport = d.mode === 'export';
    const msg = d.msgKey ? t(d.msgKey, d.msgVars) : '';
    modal.innerHTML = `
      <div class="ghost-card panel" role="dialog" aria-modal="true" aria-labelledby="ghost-title">
        <header class="settings-head">
          <div><div class="panel-kicker">RALLYE</div><h2 id="ghost-title">${esc(t(isExport ? 'ghost.titleExport' : 'ghost.titleImport'))}</h2></div>
          <button type="button" class="icon-btn close" data-action="ghost-close" aria-label="${esc(t('common.close'))}">✕</button>
        </header>
        <div class="ghost-body">
          <p class="ghost-hint">${esc(t(isExport ? 'ghost.exportHint' : 'ghost.importHint'))}</p>
          <textarea id="ghost-code-input" class="ghost-code" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="${esc(t('ghost.codeAria'))}" ${isExport ? 'readonly' : `placeholder="${esc(t('ghost.importPlaceholder'))}"`}>${esc(d.code)}</textarea>
          ${msg ? `<p class="ghost-msg ${d.error ? 'bad' : 'good'}" role="${d.error ? 'alert' : 'status'}">${esc(msg)}</p>` : ''}
        </div>
        <footer class="ghost-foot">
          ${isExport
            ? `<button type="button" class="btn primary" data-action="ghost-copy">${esc(t('ghost.copy'))}</button>`
            : `<button type="button" class="btn primary" data-action="ghost-import-submit" ${d.busy ? 'disabled' : ''}>${esc(t('ghost.importAction'))}</button>`}
          <button type="button" class="btn" data-action="ghost-close">${esc(t('common.close'))}</button>
        </footer>
      </div>`;
  }

  private renderRecapStructure() {
    const g = this.game;
    const info = g.getRecapInfo();
    const el = $('#recap');
    if (!info) { el.innerHTML = ''; this.recapRefs = null; return; }
    const stage = STAGES[info.stage];
    const car = CARS[info.car];
    el.setAttribute('aria-label', t('recap.aria'));
    el.innerHTML = `
      <div class="recap-bar recap-bar-top" aria-hidden="true"></div>
      <div class="recap-bar recap-bar-bottom" aria-hidden="true"></div>
      <div class="recap-shade recap-shade-top" aria-hidden="true"></div>
      <div class="recap-shade recap-shade-bottom" aria-hidden="true"></div>
      <div class="recap-top">
        <div class="recap-bug"><span class="recap-dot"></span>RALLYE TV<i>·</i>${esc(t('recap.title'))}</div>
        <div class="recap-event">${esc(t(stage.nameKey))} · ${esc(t(car.nameKey))}</div>
      </div>
      <div class="recap-clockbox"><small>${esc(t('recap.clock'))}</small><b id="recap-clock">${formatTime(info.replayTime)}</b></div>
      <div class="recap-bottom">
        <div class="recap-caption">
          <small>${esc(t('recap.kicker'))} · ${esc(t(car.nameKey))}</small>
          <b>${esc(t(stage.nameKey))}</b>
          <span id="recap-clip">${esc(t('recap.clip.' + info.clipKind))}</span>
        </div>
        <div class="recap-progress" aria-hidden="true">
          <div class="recap-track"><i id="recap-fill"></i></div>
          <div class="recap-count" id="recap-count"></div>
        </div>
        <button type="button" class="btn recap-skip" data-action="skip-recap">${esc(t('recap.skip'))}<kbd>${esc(t('recap.skipHint'))}</kbd></button>
      </div>`;
    this.recapRefs = {
      clock: $('#recap-clock', el), fill: $('#recap-fill', el),
      clip: $('#recap-clip', el), count: $('#recap-count', el),
    };
    this.lastRecapText = {};
    this.updateRecapUI();
  }

  updateRecapUI() {
    const info = this.game.getRecapInfo();
    const refs = this.recapRefs;
    if (!info || !refs) return;
    const clock = formatTime(info.replayTime);
    const clip = t('recap.clip.' + info.clipKind);
    const count = `${info.clipIndex + 1}/${info.clipCount}`;
    if (this.lastRecapText.clock !== clock) { refs.clock.textContent = clock; this.lastRecapText.clock = clock; }
    if (this.lastRecapText.clip !== clip) { refs.clip.textContent = clip; this.lastRecapText.clip = clip; }
    if (this.lastRecapText.count !== count) { refs.count.textContent = count; this.lastRecapText.count = count; }
    const pct = `${Math.round(info.progress * 1000) / 10}%`;
    if (this.lastRecapText.fill !== pct) { refs.fill.style.width = pct; this.lastRecapText.fill = pct; }
  }

  // ------------------------------------------------------------------ settings
  renderSettings() {
    const g = this.game;
    const modal = $('#settings-modal');
    if (!g.settingsOpen) { modal.classList.add('hidden'); modal.innerHTML = ''; return; }
    modal.classList.remove('hidden');
    const s = g.settings;
    const scrollEl = $('.settings-scroll', modal);
    if (scrollEl) this.settingsScroll = scrollEl.scrollTop;
    const fsLabel = t(g.fullscreen ? 'settings.fullscreen.exit' : 'settings.fullscreen.enter');
    const seg = (key: string, options: [string, string][], value: string) => `<div class="segmented">${options.map(([v, l]) => `<button class="seg ${v === value ? 'active' : ''}" data-setting="${key}" data-value="${v}" aria-pressed="${v === value}">${esc(l)}</button>`).join('')}</div>`;
    const range = (key: string, label: string, value: number, min: number, max: number, step: number, fmt: (v: number) => string) => `
      <div class="set-row range-row">
        <label for="set-${key}">${esc(label)}</label>
        <div class="range-wrap"><input id="set-${key}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-setting="${key}" /><output data-out="${key}">${fmt(value)}</output></div>
      </div>`;
    modal.innerHTML = `
      <div class="settings-card panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header class="settings-head"><div><div class="panel-kicker">RALLYE</div><h2 id="settings-title">${esc(t('settings.title'))}</h2></div><button class="icon-btn close" data-action="close-settings" aria-label="${esc(t('common.close'))}">✕</button></header>
        <div class="settings-scroll">
          <section>
            <h3>${esc(t('settings.display'))}</h3>
            <div class="set-row"><label for="set-lang">${esc(t('settings.language'))}</label>
              <select id="set-lang" data-setting="lang"><option value="auto" ${s.lang === 'auto' ? 'selected' : ''}>${esc(t('settings.langAuto'))}</option><option value="en" ${s.lang === 'en' ? 'selected' : ''}>English</option><option value="fr" ${s.lang === 'fr' ? 'selected' : ''}>Français</option></select>
            </div>
            <div class="set-row"><span class="set-label">${esc(t('settings.fullscreen'))}</span><button class="btn small-btn" data-action="toggle-fullscreen">${g.fullscreen ? ICONS.exitFs : ICONS.fullscreen}<span>${esc(fsLabel)}</span></button></div>
            ${g.fullscreenError ? `<div class="set-error">${esc(g.fullscreenError)}</div>` : ''}
            <div class="set-row col" role="group" aria-labelledby="set-quality-label"><span class="set-label" id="set-quality-label">${esc(t('settings.quality'))}</span>${seg('quality', (['low', 'balanced', 'high', 'ultra'] as QualityId[]).map(q => [q, t(QUALITY[q].nameKey)]), s.quality)}<small class="set-note">${esc(t('settings.qualityNote'))}</small></div>
            <div class="set-row"><span class="set-label">${esc(t('settings.dynamicRes'))}</span><button id="set-dynamicRes" class="switch ${s.dynamicRes ? 'on' : ''}" data-setting="dynamicRes" data-value="${s.dynamicRes ? 'off' : 'on'}" role="switch" aria-checked="${s.dynamicRes}" aria-label="${esc(t('settings.dynamicRes'))}"><i></i></button></div>
            <small class="set-note">${esc(t('settings.dynamicResNote'))}</small>
          </section>
          <section>
            <h3>${esc(t('settings.gameplay'))}</h3>
            ${range('fov', t('settings.fov'), s.fov, 50, 82, 1, v => `${v}°`)}
            ${range('shake', t('settings.shake'), s.shake, 0, 1.5, 0.1, v => `${Math.round(v * 100)}%`)}
            <div class="set-row" role="group" aria-labelledby="set-transmission-label"><span class="set-label" id="set-transmission-label">${esc(t('settings.transmission'))}</span>${seg('transmission', [['auto', t('settings.trans.auto')], ['manual', t('settings.trans.manual')]], s.transmission)}</div>
            <div class="set-row" role="group" aria-labelledby="set-camera-label"><span class="set-label" id="set-camera-label">${esc(t('settings.camera'))}</span>${seg('camera', [['chase', t('settings.cam.chase')], ['hood', t('settings.cam.hood')], ['cockpit', t('settings.cam.cockpit')]], s.camera)}</div>
            <div class="set-row"><span class="set-label">${esc(t('garage.ghost'))}</span><button id="set-ghost" class="switch ${s.ghost ? 'on' : ''}" data-setting="ghost" data-value="${s.ghost ? 'off' : 'on'}" role="switch" aria-checked="${s.ghost}" aria-label="${esc(t('garage.ghost'))}"><i></i></button></div>
            <div class="set-row"><span class="set-label">${esc(t('settings.stageRecap'))}</span><button id="set-stageRecap" class="switch ${s.stageRecap ? 'on' : ''}" data-setting="stageRecap" data-value="${s.stageRecap ? 'off' : 'on'}" role="switch" aria-checked="${s.stageRecap}" aria-label="${esc(t('settings.stageRecap'))}"><i></i></button></div>
            <small class="set-note">${esc(t('settings.stageRecapNote'))}</small>
            <div class="set-row"><span class="set-label">${esc(t('settings.windshieldFx'))}</span><button id="set-windshieldFx" class="switch ${s.windshieldFx ? 'on' : ''}" data-setting="windshieldFx" data-value="${s.windshieldFx ? 'off' : 'on'}" role="switch" aria-checked="${s.windshieldFx}" aria-label="${esc(t('settings.windshieldFx'))}"><i></i></button></div>
            <small class="set-note">${esc(t('settings.windshieldFxNote'))}</small>
            <div class="set-row"><span class="set-label">${esc(t('settings.noddingDog'))}</span><button id="set-noddingDog" class="switch ${s.noddingDog ? 'on' : ''}" data-setting="noddingDog" data-value="${s.noddingDog ? 'off' : 'on'}" role="switch" aria-checked="${s.noddingDog}" aria-label="${esc(t('settings.noddingDog'))}"><i></i></button></div>
            <small class="set-note">${esc(t('settings.noddingDogNote'))}</small>
            <div class="set-row"><span class="set-label">${esc(t('settings.gamepadRumble'))}</span><button id="set-gamepadRumble" class="switch ${s.gamepadRumble ? 'on' : ''}" data-setting="gamepadRumble" data-value="${s.gamepadRumble ? 'off' : 'on'}" role="switch" aria-checked="${s.gamepadRumble}" aria-label="${esc(t('settings.gamepadRumble'))}"><i></i></button></div>
            <small class="set-note">${esc(t('settings.gamepadRumbleNote'))}</small>
            <small class="set-note">${esc(t('settings.assists'))}</small>
          </section>
          <section>
            <h3>${esc(t('settings.audio'))}</h3>
            ${range('volumeMaster', t('settings.volume.master'), s.volumeMaster, 0, 1, 0.05, v => `${Math.round(v * 100)}%`)}
            ${range('volumeSfx', t('settings.volume.sfx'), s.volumeSfx, 0, 1, 0.05, v => `${Math.round(v * 100)}%`)}
            ${range('volumeMusic', t('settings.volume.music'), s.volumeMusic, 0, 1, 0.05, v => `${Math.round(v * 100)}%`)}
          </section>
          <p class="credits">${esc(t('settings.credits'))}</p>
        </div>
        <footer class="settings-foot"><button class="btn primary" data-action="close-settings">${esc(t('common.close'))}</button></footer>
      </div>`;
    const sc = $('.settings-scroll', modal);
    if (sc) sc.scrollTop = this.settingsScroll;
  }

  // ------------------------------------------------------------------ error
  renderError(msg?: string) {
    const el = $('#screen-error');
    el.innerHTML = `
      <div class="error-card panel" role="alert">
        <div class="brand-mark big">!</div>
        <div class="panel-kicker">RALLYE · WebGPU</div>
        <h1>${esc(t('error.webgpuTitle'))}</h1>
        <p>${esc(msg || t('error.webgpuBody'))}</p>
        <p class="error-hint">${esc(t('error.webgpuBody'))}</p>
      </div>`;
  }

  showError(msg: string) {
    const el = $('#screen-error');
    el.classList.remove('hidden');
    el.innerHTML = `<div class="error-card panel" role="alert"><div class="brand-mark big">!</div><div class="panel-kicker">RALLYE</div><h1>${esc(t('error.deviceLost'))}</h1><p>${esc(msg)}</p></div>`;
  }

  toast(text: string, cls = '') {
    const el = this.hudCache.toasts;
    if (!el) return;
    el.textContent = text;
    el.className = `toast show ${cls}`;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { el.className = 'toast'; }, 2600);
  }

  // ------------------------------------------------------------------ events
  private onClick(e: Event) {
    const target = (e.target as HTMLElement).closest('[data-action],[data-setting],[data-photo-action]') as HTMLElement | null;
    if (!target) return;
    const g = this.game;
    if (target.dataset.photoAction) {
      g.audio.click(); g.audio.resume();
      switch (target.dataset.photoAction) {
        case 'tab': this.switchPhotoTab(target.dataset.tab as 'light' | 'lens' | 'scene'); break;
        case 'filter': g.setPhotoLook({ filter: Number(target.dataset.value) }); break;
        case 'toggle-dof': g.setPhotoLook({ dof: !g.photo.look.dof }); break;
        case 'focus-car': g.focusPhotoOnCar(); break;
        case 'toggle-hide-car': g.setPhotoLook({ hideCar: !g.photo.look.hideCar }); break;
        case 'toggle-hide-ui': g.photo.hideUI = !g.photo.hideUI; g.ui.updatePhotoUI(); break;
        case 'reset-photo': g.resetPhotoLook(); break;
      }
      return;
    }
    const action = target.dataset.action;
    if (!action && target.dataset.setting && target.tagName === 'BUTTON') {
      if (target.dataset.setting === 'timeOfDay') {
        g.changeSetting('timeOfDay', { stage: target.dataset.stage as StageId, tod: target.dataset.value });
      } else {
        g.changeSetting(target.dataset.setting, target.dataset.value);
      }
      return;
    }
    if (!action) return;
    g.audio.click(); g.audio.resume();
    switch (action) {
      case 'open-garage': g.openGarage(target.dataset.mode as ModeId); break;
      case 'resume-championship': g.resumeChampionship(); break;
      case 'settings': g.openSettings('current'); break;
      case 'close-settings': g.closeSettings(); break;
      case 'toggle-fullscreen': g.toggleFullscreen(); break;
      case 'toggle-mute': g.toggleMute(); break;
      case 'cycle-lang': g.cycleQuickLanguage(); break;
      case 'select-car': g.selectCar(target.dataset.id as CarId); break;
      case 'select-livery': g.selectLivery(Number(target.dataset.i)); break;
      case 'select-stage': if (g.mode === 'timeattack') g.selectStage(target.dataset.id as StageId); break;
      case 'toggle-ghost': g.changeSetting('ghost', g.settings.ghost ? 'off' : 'on'); break;
      case 'ghost-export': void g.openGhostExport('selected'); break;
      case 'ghost-import': g.openGhostImport(); break;
      case 'ghost-close': g.ghostDialog = null; g.ui.render(); break;
      case 'ghost-copy': void g.copyGhostCode(); break;
      case 'ghost-import-submit': {
        const ta = $('#ghost-code-input') as HTMLTextAreaElement | null;
        void g.submitGhostImport(ta?.value ?? '');
        break;
      }
      case 'ghost-delete': void g.deleteGhostRun(target.dataset.id || ''); break;
      case 'watch-recap': g.watchRecap(); break;
      case 'skip-recap': g.skipRecap(); break;
      case 'share-ghost': void g.openResultsGhostExport(); break;
      case 'start-selected': g.startSelected(); break;
      case 'go-title': g.goTitle(); break;
      case 'resume': g.setPaused(false); break;
      case 'restart': g.restartRace(); break;
      case 'photo': g.enterPhoto(); break;
      case 'exit-photo': g.exitPhoto(); break;
      case 'save-photo': void g.savePhoto(); break;
      case 'open-gallery': void g.openGallery(); break;
      case 'gallery-close': g.closeGallery(); break;
      case 'gallery-open': void g.openGalleryShot(target.dataset.id || ''); break;
      case 'gallery-back': g.galleryBack(); break;
      case 'gallery-download': void g.downloadGalleryShot(target.dataset.id || undefined); break;
      case 'gallery-ask-delete': g.askGalleryDelete(); break;
      case 'gallery-ask-clear': g.askGalleryClear(); break;
      case 'gallery-cancel-confirm': g.cancelGalleryConfirm(); break;
      case 'gallery-confirm': void g.confirmGalleryAction(); break;
      case 'quit-race': g.quitToTitle(); break;
      case 'results-action': g.resultsAction(target.dataset.act || ''); break;
    }
  }

  private onForm(e: Event, live = false) {
    const target = e.target as HTMLInputElement | HTMLSelectElement;
    const g = this.game;
    if (target?.dataset?.photoFov != null) {
      g.photo.fovDeg = Math.max(22, Math.min(100, Number(target.value)));
      g.ui.updatePhotoUI();
      return;
    }
    const photoKey = target?.dataset?.photoSetting;
    if (photoKey) {
      const v = Number(target.value);
      g.setPhotoLook({ [photoKey]: v } as any);
      return;
    }
    if (!target?.dataset?.setting) return;
    const key = target.dataset.setting;
    let value: any = target.value;
    if (target.type === 'range') value = Number(target.value);
    if (key === 'quality' && target.tagName === 'SELECT') return;
    if (live) {
      const out = this.root.querySelector(`[data-out="${key}"]`) as HTMLOutputElement | null;
      if (out) out.textContent = key === 'fov' ? `${value}°` : `${Math.round(Number(value) * 100)}%`;
      g.applyLiveRange(key, Number(value));
      return;
    }
    g.changeSetting(key, value);
  }
}
