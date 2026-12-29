# RALLYE — Tarmac & Dirt

A complete 3D point-to-point rally game built **directly on WebGPU** (raw WebGPU + WGSL + TypeScript, no 3D engine). Three original stages, three original cars, a weighty simcade driving model, a full bilingual (English / Français) interface, time attack with a local best-run ghost, and a three-round championship.

**Status:** complete single-player release, verified December 2026 in real Windows Chrome on an NVIDIA RTX 3050 Ti via WebGPU. See [Verification](#verification) for measurements and the one fullscreen-automation caveat.

![RALLYE title](shots/final/title-fr.png)

| | |
| --- | --- |
| ![Garage](shots/final/garage-fr.png) | ![Alpine stage](shots/final/race-alpine-ultra.png) |
| ![Snow stage](shots/final/race-snow-fr.png) | ![Photo mode](shots/final/photo-snow-fr.png) |

**Project docs:** [AGENTS.md](AGENTS.md) is the repository guide for coding agents (architecture, invariants, verification workflow). [PROMPT.md](PROMPT.md) is the complete product and engineering brief used to build and evolve the game.

## Play

Requires a desktop browser with **WebGPU** (recent Chrome or Edge) and hardware acceleration enabled. There is no WebGL fallback.

```bash
npm install
npm run dev            # Vite dev server → http://localhost:5173/
# or build and serve the static site:
npm run build          # tsc --noEmit && vite build → dist/
npm run serve          # http://localhost:4173/
npm run serve -- 8092  # explicit port
npm run serve:auto     # starts at 8092 and takes the next free port if busy
```

On first launch the UI follows the browser language (French browsers get French, everyone else English). The language can be changed from the title bar (`FR`/`EN` chip) or Settings; the choice is persisted.

### Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Accelerate | `W` / `↑` (physical `Z` on AZERTY) | RT |
| Brake / reverse at a standstill | `S` / `↓` | LT |
| Steer | `A` `D` / `←` `→` (physical `Q` `D` on AZERTY) | Left stick / D-pad |
| Handbrake | `Space` | A |
| Shift down / up (manual gearbox) | `Q` / `E` or `Ctrl` / `Shift` | LB / RB |
| Change camera (chase · bonnet · cockpit) | `C` | Y |
| Reset to the road | `R` | Back |
| Pause | `P` / `Esc` | Start |
| Mute | `M` | — |
| Enter / exit fullscreen (outside active driving, or while paused) | `F` | — |
| Photo mode | Pause → Photo mode | — |

Keyboard bindings use physical key positions (`event.code`), so WASD layouts work as ZQSD on AZERTY keyboards. In automatic mode, holding the brake at a standstill selects reverse within about 0.2 s, then the brake pedal accelerates in reverse; pressing forward brakes back to near standstill and selects first. In manual mode, shift down from first at a standstill to select reverse, then use throttle.

In **Photo mode**: `WASD` fly, `Q`/`E` down/up, `Shift` boost, drag the mouse to look, mouse wheel zoom/FOV, `H` hide the interface, `Enter` save a PNG, `Esc` return to pause.

Photo-mode PNGs are read back from the actual HDR-composited frame (not a DOM screenshot) and downloaded through the browser.

## What is in the game

### Stages

| # | Stage | Surface / mood | Length | Notes |
| --- | --- | --- | --- | --- |
| 01 | **Col de l'Aigle** | Alpine tarmac, golden hour | ~3.5 km | Switchbacks, damp patches and reflective puddles, stone walls and guardrails |
| 02 | **Forêt des Brumes** / Mistwood Forest | Nordic gravel, misty morning | ~3.8 km | Dense pines and birches, crests and jumps, dust and gravel roost |
| 03 | **Nuit de Givre** / Frostfall Pass | Blue-hour snow and ice | ~3.3 km | Packed snow, ice patches, wooden fences, snow poles, headlights, snowfall, frozen spray |

Every stage is generated deterministically from a curvature/elevation recipe into a continuous centreline with terrain cut/fill, barriers, chalets, gantries, sponsor flags, trees, rocks, grass, snow poles, physics colliders, a heightfield and automatic pacenotes. Worlds are cached in memory after their first load.

### Cars

All three cars are original fictional designs, modelled procedurally in Blender and exported as GLB (separate body, glass, interior, lamps, steering wheel and four independently rotating/steering wheels):

| Car | Layout | Power | Weight | Character |
| --- | --- | --- | --- | --- |
| **Aigle R4** | AWD turbo, 6-speed | 310 hp | 1230 kg | Wide-body all-rounder, planted and forgiving |
| **Nord 73** | RWD classic, 5-speed | 225 hp | 1080 kg | Loose-tail seventies coupé |
| **Vif S2** | FWD hot hatch, 6-speed | 265 hp | 1050 kg | Light, eager, handbrake-friendly |

Each car has three period-inspired liveries; dirt or snow builds up on the bodywork while driving. The physics chassis origin (`Vehicle.p`) sits at the suspension hardpoints, ~0.52–0.55 m above the road at rest, while the GLBs use a ground-origin model frame: `Vehicle.visualPose()` converts physics poses into that model frame and adds per-wheel visual suspension travel (`rawComp − nominal static compression`), so the body follows heave/pitch/roll and each tyre stays on its contact patch — on the road, in the title/garage (which sits in the road plane) and in ghost playback. The camera and headlights consume the same model-frame pose. Each car carries first-person anchors (`CarDef.views`: driver eye in the cabin, bonnet point ahead of the windscreen base). **Cockpit view** renders the real cabin: the hulls are opened over the cabin in Blender with interior-material inner walls, a real headliner and A/C-pillar trims (no runtime mesh cut); own glass is skipped so the dashboard, gauges, seats and floor are visible, cabin materials get a softened-sun + bounced-light fill, and the steering wheel turns about its tilted column axis (angle derived from the steering-wheel mesh). **Bonnet view** sits just above the hood looking ahead. Both first-person views use a stabilised mount: they turn with the car but never pan with steering input or sway with suspension roll/pitch, and a small driving-load camera shake (scaled by the existing Camera shake setting; zero disables it) adds lateral-g, acceleration and slide feedback.

### Modes and progression

- **Championship** — all three stages back-to-back, cumulative time, three rival benchmarks (Club / National / Elite), saved progress between rounds and a **Resume championship** card on the title screen. Final medals are gold / silver / bronze against the cumulative benchmark totals: **Club 12:44, National 11:15, Elite 9:57** (exact seconds in `src/config.ts`).
- **Time Attack** — any stage and car, medals against stage benchmarks, three sector splits with deltas against your best run, local records, and a locally saved **ghost** of the best run for each stage + car pair (IndexedDB).
- **Photo Mode** — pause during a race, fly a free camera, adjust FOV and framing, hide the interface and save a PNG of the rendered frame.

Stage benchmarks (gold / silver / bronze):

| Stage | Gold | Silver | Bronze |
| --- | --- | --- | --- |
| Col de l'Aigle | 02:56.00 | 03:18.00 | 03:44.00 |
| Forêt des Brumes | 03:16.00 | 03:42.00 | 04:10.00 |
| Nuit de Givre | 03:45.00 | 04:15.00 | 04:50.00 |

**Settings:** language, fullscreen, graphics quality (Low / Balanced / High / Ultra), dynamic resolution, FOV, camera shake, gearbox (automatic / manual sequential), default camera, ghost toggle and three audio volumes. Settings, records and championship progress persist in `localStorage`; ghosts are stored in the `rallye-ghosts` IndexedDB database.

## Graphics (raw WebGPU / WGSL)

- **HDR pipeline:** `rgba16float` colour + normal/roughness buffer + `depth32float`, forward PBR shading (metallic/roughness, clearcoat car paint), procedural atmosphere and analytic sky environment lighting.
- **Three-cascade cascaded shadow maps:** 2048² per cascade on High, 3072² on Ultra, light-space fitted and texel-snapped, 3×3 PCF comparison sampling with cascade blending; terrain, road, props, trees, rocks and cars cast shadows.
- **Screen-space reflections** (High / Ultra): ray marching against the depth buffer, weighted by the roughness buffer — puddles, wet tarmac, icy ruts and car paint reflect the scene.
- **Procedural sky:** zenith/horizon/ground gradient, sun disc and multi-lobe glow, animated fbm cloud deck, atmospheric horizon haze, stars and a violet dusk for the snow stage.
- **Procedural terrain:** least-squares elevation trend fitted to the stage centreline, multi-octave and ridged relief, cut/fill blended to the heightfield, four-layer texture array (grass, earth, rock, snow) with slope/altitude/noise splatting, snow line, stage palettes and near-field normal detail.
- **Roads:** spline ribbon with banked cross-section and textured shoulders:
  - tarmac — aggregate, cracks, wet sheen, ruts and smooth reflective puddles;
  - gravel — pebbles, compacted wheel tracks and dusty edges;
  - snow — packed snow, darker compacted wheel tracks, glossy blue ice and bright banks;
  - painted checkered start/finish bands.
- **Vegetation and props:** instanced snow-dusted pines, autumn birches, boulders and wind-animated grass; guardrails, stone walls, wooden fences, snow poles, chalets with emissive windows, lit start/finish gantries and sponsor flags using a runtime-drawn, localised banner atlas.
- **Particles and weather:** soft billboard pools for gravel roost, dust plumes, snow spray, tyre smoke, wet-road mist, landing bursts and chips; GPU-wrapped snowfall and sunlit dust motes.
- **Post-processing:** soft-threshold bloom (four-level downsample/upsample chain), SSR composite, ACES tonemap, gamma, saturation/contrast/warmth grading, cool shadow tint, vignette, speed-based radial blur, film grain and a final FXAA pass.
- **Adaptive quality:** four presets plus dynamic internal resolution. A slow window shrinks the scale after two consecutive readings below ~52 fps; three consecutive readings above ~58 fps raise it by 0.05 (within preset bounds). The render targets clamp at ~5.2M internal pixels.
- **UI:** HTML/CSS overlay (crisp at any DPR) with self-hosted Barlow Condensed / Barlow / IBM Plex Mono fonts, live 3D stage backdrops behind title/garage/results cards, and a full HUD (timer, progress, sector label, co-driver pacenotes, speed/gear/RPM, countdown, finish banner).

## Physics

The vehicle simulation is pure TypeScript (`src/physics.ts`), deterministic at a fixed **120 Hz** tick with two **240 Hz** substeps, independent of rendering, and exercised headlessly by Vitest.

- Rigid chassis with quaternion orientation, diagonal inertia tensor and world-space impulse collisions.
- Four-wheel ray-cast suspension against the exact road/heightfield surface used by rendering: springs, dampers, bump stops, anti-roll bars and static weight distribution (FWD nose-heavy, RWD rear-biased).
- Combined-slip, normalised Pacejka-style tyres with slip ratio, slip angle, load sensitivity and friction ellipse; per-surface peak slip and friction (tarmac > wet tarmac > gravel > snow/ice > shoulder > off-road).
- AWD / RWD / FWD drivetrains: torque curves, turbo spool, clutch slip, automatic or sequential manual gearbox, quick automatic reverse (the brake pedal revs and drives in R; the gearbox revs from the active reverse throttle), engine braking, viscous limited-slip differentials, ABS-style brake modulation, per-wheel traction control capped by wheel load, and a locked-rear handbrake.
- Lively rally balance: faster steering lock/countersteer, a more eager mid-speed rack, lower yaw inertia, per-car rear lateral grip (`rearGrip`) and drive-torque headroom (`tractionCap`) so Aigle and Vif rotate under power or lift-off while Nord stays the loosest; snow only applies part of those biases so it stays recoverable. Stronger slip cuts for tyre smoke, gravel roost, snow spray and surface audio make slides easier to read.
- Aerodynamic drag and downforce, low-speed lateral damping and a raised lateral force application point (roll-centre approximation) for expressive but stable body roll.
- Collisions with guardrails / walls / fences, spatial-hashed tree and rock colliders, chassis underside contacts for jumps and rollovers, automatic off-road and rollover recovery, and manual reset.
- Surface-aware particles and audio driven from the same wheel telemetry.

Automated scenarios in `tests/physics.test.ts` cover acceleration and shifting for all three cars, 100–0 km/h braking distance, constant-steering stability, handbrake rotation, surface grip ordering (≈1.10 g tarmac, ≈0.92 g gravel, ≈0.54 g snow), prompt automatic/manual reverse and forward transition, settling on a real generated stage, and model-frame grounding (model root on the road at rest, every rendered tyre bottom within 8 mm of the flat road while braking and cornering, with per-wheel suspension travel spread; ghost `modelPose` conversion). `tests/autopilot.test.ts` drives all nine stage/car combinations with a pure-pursuit + curvature-braking autopilot (`src/autopilot.ts`, with yaw countersteer, hysteresis slip-throttle control and unstick recovery) and asserts every run: all nine finish (about 198–211 s alpine, 221–233 s forest, 325–345 s snow — snow is deliberately conservative) with no off-road time and one initial reset event.

## Audio

Fully procedural Web Audio (`src/audio.ts`): layered saw/square engine harmonics + sub oscillator, rpm/load-dependent low-pass, intake/exhaust pulse noise, turbo whistle, tyre/surface noise that changes between tarmac, gravel and snow and rises with slip, wind, gear-shift and blow-off bursts, collision/landing thumps, countdown beeps, finish chime and a quiet generative pad. Audio starts after the first user gesture (browser autoplay policy); master, SFX and music volumes are persisted. Engine and effects are silenced in menus, paused to 18% under the pause overlay, and music ducks during a race.

## Project layout

```
index.html                 app shell + initial boot screen
src/main.ts                boot sequence, car/asset loading, fatal-error UI
src/game.ts                game state machine, race loop, ghost/records, photo mode, test API
src/ui.ts / src/style.css  DOM UI, HUD, menus, settings, results, localisation rendering
src/i18n.ts                complete English / French dictionary
src/storage.ts             settings, records, championship, IndexedDB ghosts
src/input.ts               keyboard + gamepad mapping, photo controls
src/audio.ts               WebAudio synthesis engine
src/config.ts              car/stage/quality/environment definitions and benchmarks
src/track.ts               deterministic stage generation, heightfield, surface queries, barriers, pacenotes
src/world.ts / src/geometry.ts  terrain/road meshes, procedural trees/rocks/grass, guardrails, chalets, gantries, banner atlas meshes
src/physics.ts             vehicle dynamics
src/autopilot.ts           verification/demo driver with unstick recovery
src/render/renderer.ts     WebGPU device, layouts, pipelines, passes, readback, adaptive-resolution target manager
src/render/camera.ts       chase / bonnet / cockpit camera rig (per-car first-person anchors)
src/render/particles.ts    particle pool
src/render/shaders/*.wgsl  WGSL modules (common, sky, terrain, road, prop, car, particles, weather, shadow, SSR, bloom, composite, FXAA)
src/gpu/textures.ts        procedural texture layers, mip generation, banner atlas drawing
src/gpu/gltf.ts            minimal GLB parser/loader + procedural fallback car
public/models/*.glb        original Blender-authored cars (+ cars.json contract metadata)
assets_src/blender/        generator scripts, .blend sources and GLB inspector for the cars
tests/                     Vitest suites (physics, track/world, autopilot, glTF, first-person camera) + helpers
tools/serve.mjs            production static server (dist/, optional port, --auto)
shots/final/               curated verification screenshots (see gallery below)
shots/models/              Blender preview renders of the three cars
AGENTS.md                  repository guide for coding agents
PROMPT.md                  full product + engineering build brief
```

Total car geometry is ~152k triangles across the three GLBs (49–53k each, wheels ~5k each; the Blender cabin pass added the inner hull walls, headliner and pillar trims). `dist/` and `node_modules/` are git-ignored; run a build before serving. The curated PNGs under `shots/final/` and `shots/models/` are tracked so the README gallery renders on GitHub, while other files under `shots/` are ignored. GitHub Actions CI runs `npm ci`, `npm test` and `npm run build` on Node 22 for pushes to `main` and pull requests (`.github/workflows/ci.yml`).

## Verification

### Automated tests and build

- `npm test` — **5 files, 18 tests, all passing** (Vitest): `physics.test.ts` (including prompt automatic/manual reverse), `track.test.ts` (also builds all three worlds), `autopilot.test.ts` (all nine stage/car combinations, now asserting finish, zero off-road and one initial reset), `gltf.test.ts` (GLB integrity) and `camera.test.ts` (per-car eye/bonnet anchors, steering-column axis, open hull with real headliner and no runtime cut buffer, fixed straight-ahead stabilised first-person mount, bounded dynamic shake disabled at 0). The autopilot suite is the slowest (~25 s total).
- `npm run build` — `tsc --noEmit` + Vite production build, passing; output in `dist/` (~5.6 MB including the three car GLBs and local fonts).
- The production build was served with `node tools/serve.mjs 8092` and tested at `http://localhost:8092/`; later passes used other free ports (`8103`, then `8117` when 8092/8103 were occupied by other projects).

### Real-browser verification

Verified in the Windows **Chrome 159** instance through the workspace `chrome-devtools` MCP server / `wsl-chrome-bridge` with a real **NVIDIA Ampere** adapter (`vendor: nvidia`, `architecture: ampere`, `software: false`), using the `chrome-webgpu-verify` workspace workflow. No page exceptions and no WebGPU validation errors; the only console message is Chrome's known `powerPreference` warning on Windows.

Checks covered:

- **cabin / handling pass (current build, 2026-12, served at `http://localhost:8117/`):** all three cabins re-exported from Blender and checked in real Chrome in cockpit view on alpine tarmac (Aigle, Nord, Vif) plus Nord on snow at night, and bonnet view for all three. The cabin shows the open hull, dashboard, seats, roll cage, dark headliner, inner A-pillar edges and striped hood, with no glass tint or blocking deck strips and no painted ribbons across the cabin. Exterior Photo Mode captures taken from a cockpit session for all three cars render the complete car (glass, roof, body, visible interior through the windows), and Aigle's chase view stays intact. With camera shake at 0, holding hard right/left at ~70 km/h kept the cockpit camera's lateral aim at 0.001–0.003 against the car heading (fixed straight ahead). Live reverse check: holding brake selected R and reached 23.8 km/h in reverse after 1.2 s, then forward input selected 1 and reached 29.4 km/h. Power-on gravel slide in Nord produced a visible dust roost. Console clean (only the known `powerPreference` warning). Cockpit High FPS: 59.95 avg / 16.9 ms p95, 2005×1255 internal, renderScale 1.0, 480 frames over 8 s with the window foreground.
- title, garage, race and results screens; all three stages in play (alpine, forest, snow); stage and final championship standings;
- ghost save, reload and successful playback (3,955 samples for the 197.8 s alpine run); stage records and championship bests persisted across reloads;
- championship flow from the garage through all three rounds to the final standings, including results → next-stage navigation and the final medal/benchmark summary; result retry in Time Attack reloading the saved ghost;
- pause/resume, opening Settings from pause and returning to pause, settings changes (quality, FOV, gearbox, camera, dynamic resolution, ghost, language), language switching with persistence and `<html lang>`/title/meta updates;
- keyboard driving (acceleration, steering direction, handbrake), camera cycling (`C`), pause (`P`);
- Photo Mode entered from the pause menu, HUD hidden, free-camera capture, and PNG readback (3.1–3.6 MB, 1712×1071 and 1803×1128 at internal resolution);
- High and Ultra quality with adaptive resolution; frame timing after resetting perf counters;
- model-frame grounding pass on the shipped build: title/garage for all three cars, chase view on alpine tarmac and snow, frozen low-angle Photo Mode close-ups of Aigle/Nord/Vif on the move (tyres in contact with the road, shadow at the tyre base), a 5.5%-banked corner (all four rendered tyres within 2 mm of the surface while cornering), after `reset()`, and ghost playback (loaded 3,955-sample alpine ghost seated on the road). FPS in the same session: 59.8 fps avg / 16.9 ms p95 at High, 1805×1130, renderScale 1.0.
- earlier full-pass first-person check (before the cabin/handling pass): bonnet view for all three cars (hood visible below, road ahead, wipers framing the lower edge) and cockpit view for all three on alpine tarmac plus snow at night (per-car eye height: Aigle/Vif show the gauge cluster behind the wheel, Nord shows its long striped hood; dashboard/gauges read in sun and at night, matte headliner above, cage and pillars framed, no glass tint, no hull deck covering the cabin). Steering held right at standstill turns the wheel clockwise about its tilted column without wobble; cycling `C` back to chase restores the exterior; Photo Mode from a cockpit session renders the normal exterior car (glass, full hull, no interior fill). Cockpit FPS: 59.1 fps avg / 16.9 ms p95 at High, 1805×1133, renderScale 1.0; console clean apart from the Chrome `powerPreference` warning.
- earlier gallery refresh (before the cabin/handling pass): all ten `shots/final/` screenshots captured from the then-current build with cleared `localStorage`/IndexedDB (fresh profile, 1602×1002 viewport): title FR/EN, garage FR (Nord 73 on Forêt des Brumes), alpine Ultra, forest FR, snow FR, two snow Photo Mode shots (HUD-less FR, chrome-visible EN), pause EN, results FR (silver, 03:17.75). All show grounded cars; Photo Mode keeps the full exterior; no console errors.

**Fullscreen caveat:** the fullscreen button (title bar, pause menu and Settings row), `F` shortcut and state sync are implemented with the standard Fullscreen API, requested only from a user gesture and with rejection/unsupported handling. In the automated bridge Chrome session, `requestFullscreen()` was rejected for lack of a trusted user gesture, so the graceful-failure path (localized toast and Settings error; `fullscreen` stays false) was verified there rather than a real mode change. `document.fullscreenEnabled` is true; entering/exiting from a direct user click or key press in a regular Chrome window still needs a manual confirmation pass.

### Measured performance

Real Windows Chrome 159, RTX 3050 Ti Laptop via WebGPU, 60 Hz display (vsync), game window foreground, `window.__rallye.perf()` after `resetPerf()`:

| Scene | Quality | Adaptive scale / internal size | Average FPS | p95 frame time |
| --- | --- | --- | --- | --- |
| Title backdrop | High | 0.95 → 1712×1071 | 59.95 | 16.8 ms |
| Col de l'Aigle (autopilot) | High | 0.95 → step up to 1.00 (1803×1128) after 3.3 s | 59.95 | 16.9 ms |
| Col de l'Aigle (autopilot, cockpit view, current build) | High | 1.00 → 2005×1255 | 59.95 | 16.9 ms |
| Col de l'Aigle (autopilot, cockpit view, original pass) | High | 1.00 → 1805×1133 | 59.1 | 16.9 ms |
| Col de l'Aigle (autopilot) | Ultra | 1.00 → steps up to 1.05, 1.10 (1983×1240) | 59.95 | 16.9 ms |

HUD is DOM, so it does not add to GPU frame cost. On first visit, non-discrete/software adapters default to the Balanced preset; dynamic resolution can drop the internal scale to 0.65 (High), 0.6 (Balanced) or 0.5 (Low) while the HUD stays sharp. Because `powerPreference` is ignored on Windows, Chrome must be set to High performance in Windows Graphics settings for the dGPU to be used on hybrid laptops.

### Known limitations and notes

- WebGPU-only and desktop-first: no WebGL fallback, no touch driving UI, no online multiplayer, and no recorded TV-style replay (the ghost is a sampled transform playback).
- The GLB car hulls are opened over the cabin in Blender (`cabin_cutter`), with interior-material inner walls, headliner and pillar trims; there is no runtime cockpit cut. Exterior meshes, shadows and Photo Mode always use the full exported hull; in cockpit view only the player's own glass is skipped (and cabin fill/lighting still applies) — the hull mesh is never swapped.
- Cockpit and bonnet views are verified from the driver seat on all three cars; a movable rear-view mirror or head-look camera is not implemented.
- Cars, liveries, sponsors, stages and sound are original and fictional; no real manufacturers or brands are represented.
- The test API `start({ ghost })` mutates the in-memory `settings.ghost` value for that session; the Settings UI persists it to `localStorage`.
- Clear `localStorage` and the `rallye-ghosts` IndexedDB database (or use a fresh origin/profile) for a clean first-run state; the bridge Chrome profile may keep previous test records.

### Screenshot gallery (`shots/final/`)

`title-fr.png`, `title-en.png`, `garage-fr.png`, `race-alpine-ultra.png`, `race-forest-fr.png`, `race-snow-fr.png`, `photo-mode-en.png`, `photo-snow-fr.png`, `pause-en.png`, `results-alpine-fr.png`.

All ten were captured from the production build on the real-GPU Chrome session with a fresh profile (`localStorage` + IndexedDB cleared) before the cabin/handling pass: cars sit on the road with tyres in contact in the title, garage, chase and Photo Mode views, and Photo Mode still renders the complete exterior car with glass. The current-build exterior spot checks (chase and Photo Mode on Aigle) and all first-person evidence are described under Real-browser verification; the gallery images were not regenerated for the latest pass. Car authoring previews remain in `shots/models/`.

### Test API

`window.__rallye` is exposed for automated verification (and `window.__game` for debugging):

```js
__rallye.ready                 // true once the title scene is live
__rallye.info()                // adapter fields, format, canvas/internal size, settings, language, screen, gamepad
__rallye.state()               // screen, race phase, telemetry summary, results, championship, ghost info
__rallye.perf()                // samples, fpsAvg/fpsMin, frameMsAvg/P95, renderScale, adaptiveSteps, adapter
__rallye.resetPerf()
__rallye.start({ mode, stage, car, livery, difficulty, ghost, autopilot, skipCountdown, testInput })
__rallye.control({ throttle, brake, steer, handbrake, shiftUp, shiftDown })  // virtual pedal input
__rallye.autopilot(true|false)
__rallye.skipCountdown()
__rallye.simulate(seconds)     // fast-forward the live race synchronously (autopilot / testInput)
__rallye.teleport(s, speedKmh, lateral)
__rallye.reset() / __rallye.setPaused(bool) / __rallye.setCamera('chase'|'hood'|'cockpit')
__rallye.openPhoto({ pos, yaw, pitch, fov, hideUI }) / __rallye.closePhoto() / __rallye.capture()
__rallye.setLanguage('auto'|'en'|'fr') / __rallye.setQuality('low'|'balanced'|'high'|'ultra')
__rallye.setSetting(key, value) / __rallye.ui() / __rallye.goTitle()
```

`state()` is the quickest way to inspect a run: `screen`, `phase`, `elapsed`, `finishTime`, `s`, `speedKmh`, `gear`, `rpm`, `lateral`, `onRoad`, `airborne`, `ghostLoaded`, `ghostSamples`, `results` and `championship` are all included. `capture()` returns `{ dataUrl, size, width, height }` from the rendered LDR texture.

## Credits & notes

- Design, code, procedural stages, UI, sound and shaders are original to this project.
- Cars were authored and rendered in Blender (Cycles/CUDA previews under `shots/models/`) with generator scripts kept in `assets_src/blender/`; `inspect_glb.py` validates the GLB contract and regenerates `public/models/cars.json`.
- Fonts are open-source packages (`@fontsource/barlow`, `@fontsource/barlow-condensed`, `@fontsource/ibm-plex-mono`).
- No external network requests are required at runtime; everything is served from the built site.
- Runtime dependencies are fonts only. Dev dependencies: Vite, TypeScript, Vitest, `@webgpu/types`, `@types/node` and `playwright-core`.

## License

MIT — see [`LICENSE`](LICENSE).
