import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/barlow-condensed/700-italic.css';
import '@fontsource/barlow-condensed/800-italic.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './style.css';

import { CARS, CAR_ORDER, QUALITY } from './config';
import { loadSettings, loadRecords, resolveLang } from './storage';
import { setLang, t } from './i18n';
import { Renderer } from './render/renderer';
import { loadCarModel } from './gpu/gltf';
import { InputManager } from './input';
import { SoundEngine } from './audio';
import { Game } from './game';

async function boot() {
  const app = document.getElementById('app')!;
  const canvas = document.getElementById('gpu') as HTMLCanvasElement;
  const { settings, existed } = loadSettings();
  setLang(resolveLang(settings.lang));
  try {
    if (!navigator.gpu) {
      showFatal(app, 'no-webgpu');
      return;
    }
    const quality = QUALITY[settings.quality] ?? QUALITY.high;
    const renderer = new Renderer(canvas, quality);
    await renderer.init();

    // Make sure fonts for the canvas-drawn gantry banners are ready.
    try {
      await Promise.race([
        Promise.all([
          document.fonts.load('italic 800 96px "Barlow Condensed"'),
          document.fonts.load('600 20px "IBM Plex Mono"'),
        ]),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    } catch { /* fall back to system fonts */ }

    const models = await Promise.all(CAR_ORDER.map(id => loadCarModel(id, `./models/${CARS[id].model}`)));
    for (const m of models) renderer.registerCarModel(m);

    const input = new InputManager(canvas);
    const audio = new SoundEngine();
    const records = loadRecords();
    const game = new Game({ canvas, renderer, input, audio, settings, settingsExisted: existed, records });
    (window as any).__game = game;
    await game.boot();
    game.start();
  } catch (e: any) {
    console.error('[rallye] boot failed', e);
    showFatal(app, e?.message || String(e));
  }
}

function showFatal(app: HTMLElement, reason: string) {
  const lang = resolveLang(loadSettings().settings.lang);
  const fr = lang === 'fr';
  const title = fr ? 'WebGPU est requis' : 'WebGPU is required';
  const body = fr
    ? 'Ce jeu fonctionne directement sur WebGPU, sans repli WebGL. Ouvrez-le dans un Chrome ou Edge récent sur ordinateur, avec l’accélération matérielle activée.'
    : 'This game runs directly on WebGPU with no WebGL fallback. Open it in a recent desktop Chrome or Edge with hardware acceleration enabled.';
  document.title = `RALLYE — ${title}`;
  app.innerHTML = `
    <div class="error-screen">
      <div class="error-card panel">
        <div class="brand-mark big">!</div>
        <div class="panel-kicker">RALLYE · WebGPU</div>
        <h1>${title}</h1>
        <p>${body}</p>
        <code>${String(reason).slice(0, 240)}</code>
      </div>
    </div>`;
  void t;
}

boot();
