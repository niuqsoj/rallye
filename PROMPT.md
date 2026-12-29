# PROMPT.md — RALLYE build brief

> **How to use this file:** paste its contents into a capable coding agent, or tell the agent
> “Read `PROMPT.md`, `AGENTS.md` and `README.md`, then build or extend RALLYE.”
> It is a complete product + engineering brief for recreating this game from an empty directory
> or evolving the existing repository without losing its look, feel or verified contracts.

**Related docs:** [`README.md`](README.md) — play, controls, architecture summary, screenshots and measured results. [`AGENTS.md`](AGENTS.md) — repository map, code invariants, pitfalls and the real-browser verification workflow.

**Repository:** [github.com/niuqsoj/rallye](https://github.com/niuqsoj/rallye) (public, `main`, MIT, GitHub Actions CI) · **Play online:** [niuqsoj.github.io/rallye](https://niuqsoj.github.io/rallye/) (GitHub Pages).

**Current delivery snapshot (December 2026):** the game described below is implemented and verified. See [Current delivery snapshot](#current-delivery-snapshot) at the end for exact test counts, measured performance, known caveats and asset locations.

---

## 1. Original request and confirmed scope

The user's original request, verbatim:

> Make a rallye game in webgpu, graphics should be very good, physic also. game have to be in 3d

During planning the user confirmed the recommended options:

- **Handling:** simcade — weighty, slidey, fun on keyboard and gamepad, backed by real tyre, suspension and drivetrain physics.
- **Scope:** 3 stages (alpine tarmac, Nordic gravel, blue-hour snow) × 3 fictional cars (AWD, RWD, FWD), Championship and Time Attack.
- **Extras:** Photo Mode with free camera and PNG capture, plus a translucent ghost of the best Time Attack run.

Global product requirements applied to every user-facing web project also apply here: **English + French** support and a **fullscreen option**.

## 2. Mission

Build **RALLYE — Tarmac & Dirt**: a complete, polished 3D point-to-point rally game running entirely in the browser on **raw WebGPU**. The player picks a car and stage, reads co-driver pacenotes, and drives flat-out against the clock across three distinct surfaces and moods. The two headline requirements are **excellent graphics** and **excellent physics**; everything else exists to make the car feel good, make the world look alive, and get the player from title screen to finish line without friction.

The game must be playable start-to-finish, look like a deliberate racing product rather than a tech demo, and be verified in a real browser on a real GPU. Subjective qualities ("very good graphics", "good physics") are made concrete through measurable targets, automated scenarios, screenshot review and tuning passes.

## 3. Non-negotiable pillars

1. **Raw WebGPU, no cheat** — render directly with WebGPU + WGSL; no Three.js/Babylon/Unity/Godot, no Canvas-2D fake-3D, no WebGL fallback. A browser without WebGPU gets a readable error card, never a black screen.
2. **Triple-A feel, browser budget** — HDR PBR, cascaded shadows, reflections, atmospheric sky/fog, dense vegetation, particles, bloom, tonemapping and grading; must hold 60 fps on the verification laptop at High/Ultra with adaptive resolution.
3. **Simcade handling with real physics underneath** — fixed-step rigid chassis, ray-cast suspension, combined-slip tyres, per-surface grip, AWD/RWD/FWD drivetrains, ABS, traction control and handbrake. Keyboard-friendly, gamepad-rewarding, driftable, stable.
4. **Three stages × three cars** — alpine tarmac at golden hour, misty Nordic gravel forest, blue-hour snow pass; Aigle R4 (AWD turbo), Nord 73 (RWD classic), Vif S2 (FWD hot hatch), each with three liveries and distinct handling.
5. **Complete game loop** — title → garage → loading → countdown → racing → results; Championship with saved progress, Time Attack with medals/splits/ghost, records and settings persisted locally.
6. **Bilingual and fullscreen-ready** — every player-facing string in English and French with browser-language default and persisted explicit choice; visible fullscreen toggle outside active gameplay plus Settings row and `F` shortcut on every screen (including while driving), with graceful rejection handling.
7. **Verified, not assumed** — automated simulation tests, type-check/build, and real Windows Chrome verification through the workspace MCP/bridge on a real adapter; report metrics and caveats honestly.

## 4. Platform and stack

- **Browser game, desktop-first.** Recent Chrome or Edge with WebGPU and hardware acceleration. WebGL is not supported as a fallback.
- **Vite + TypeScript (strict) + raw WebGPU / WGSL.** No UI framework, no 3D engine, no backend, no runtime network calls.
- **DOM/CSS UI overlay** on top of the WebGPU canvas — crisp HUD text at any DPR, accessible buttons, easy localisation.
- **Procedural Web Audio** for all sound (synthesised engine, tyres, wind, turbo, impacts, countdown, chime, ambient pad, roadside crowd ambience and cheer swells). No audio files.
- **Local storage:** `localStorage` for settings/records/championship state, IndexedDB for ghost runs.
- **Assets:** original car models authored in Blender and exported as GLB; procedural textures, terrain, vegetation, props, crowds, flags, camera-flash billboards, banners and crowd/engine/ambient audio generated at runtime on CPU/Canvas/Web Audio. Fonts are self-hosted Fontsource packages (`@fontsource/barlow`, `@fontsource/barlow-condensed`, `@fontsource/ibm-plex-mono`). No external image, audio or model downloads at runtime.
- **Dev/preview:** `npm ci` for a reproducible install from `package-lock.json`; `npm run dev` → `http://localhost:5173/`; `npm test` → 5 Vitest files / 18 tests; `npm run build` → `dist/`; `npm run serve` → static server on 4173, `npm run serve -- 8092` explicit, `npm run serve:auto` starts at 8092. GitHub Actions CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm test` and `npm run build` on Node 22 for pushes to `main` and pull requests; `.github/workflows/pages.yml` deploys `dist/` to GitHub Pages (`https://niuqsoj.github.io/rallye/`) on pushes to `main`.

## 5. Mandatory product requirements

### English + French

- Default to the browser language: French browsers get French, everything else English. Provide `auto`, `English`, `Français` in Settings and a quick `FR`/`EN` chip in the title bar; persist explicit choices.
- Localise **everything** the player sees: title/menu, garage copy, car classes/names/descriptions, livery names, stage names/short descriptions/long descriptions, surface names, difficulty names, loading tips and controls, HUD labels and pacenote words, countdown/finish, pause, photo hints, results/medals, settings, errors, tooltips, ARIA labels, document title and meta description, and the runtime-drawn gantry/flag banner text.
- Update `<html lang>`, `document.title`, meta and the canvas `aria-label` on switch. Re-render visible screens, HUD structure and banner textures when the language changes. Keep simulation/internal IDs stable.
- Verify both languages in a real browser, including the longest French strings for wrapping/overflow and accented glyphs.

### Accessibility

- Keep controls keyboard-reachable with visible `:focus-visible` outlines; move focus into pause, Settings, Photo Mode and results when they open, preserve it across re-renders, and make background content inert behind the Settings dialog.
- Use semantic dialog roles/labels, `aria-checked`/`aria-pressed` on switches and segmented buttons, `role="status"`/`aria-live` for toasts, and localized descriptions for the 3D canvas.
- Honour `prefers-reduced-motion` (disable UI animation/transitions, scale camera shake down) and `prefers-contrast: more` (stronger text/line contrast). Never solve a Photo Mode hit-testing bug by leaving a full-screen overlay intercepting pointer/wheel events over the canvas.

### Fullscreen

- Provide a visible fullscreen toggle in title/garage/pause/Settings (outside active driving), a Settings row, and the `F` shortcut available on every screen including active driving. Request fullscreen only from a real user gesture; never auto-enter on load.
- Sync UI state from `fullscreenchange`; reconfigure/resize canvas and render targets after layout changes; handle unsupported browsers and rejected requests with localized feedback without leaving state out of sync.
- Verify entering/exiting via button, shortcut and browser exit, and confirm the viewport/canvas resize. Report honestly if automation blocks the actual request.

## 6. Target experience and flow

**Fantasy:** a compact, stylish European rally championship at the golden hour, in deep pine forest, and on a frozen pass at dusk. The tone is editorial motorsport: warm cream panels, carbon-green glass, signal-orange accents, tall condensed italic display type, monospaced timing data.

**Screens:**

1. **Title** — live 3D backdrop of the selected car and stage; huge `RALLYE.` wordmark, bilingual headline, menu cards (Championship, Time Attack, Settings, plus Resume championship when progress exists), stage-record strip and championship best.
2. **Garage/setup** — car list and stats on the left, live 3D car between the panels, stage list/detail on the right. Time Attack: choose any stage, see car-specific best and benchmarks, toggle ghost, start. Championship: fixed three-round route, rival level (Club/National/Elite), benchmark note, start.
3. **Loading** — stage name, short description, animated bar, rotating tip and a controls card (keyboard + gamepad).
4. **Race** — HUD with timer/split popup, stage progress bar and sector label, stage minimap (route outline, start/finish markers, live car arrow, remaining km), co-driver pacenotes (current + next two), speed/gear/RPM and drive layout; countdown lights + 3-2-1-GO; finish banner during coastdown.
5. **Results** — stage time, medal, targets and gaps, sector splits, championship round line or final rounds list, retry/next/garage/menu actions.
6. **Pause / Settings / Photo Mode** — pause card over blurred HUD; Settings modal scrollable with Display/Driving/Audio sections; Photo Mode minimal chrome with Save PNG and Back to pause, `H` hides interface.

**Controls (exact defaults):** `W`/`↑` throttle, `S`/`↓` brake/reverse, `A`/`D` or `←`/`→` steer, `Space` handbrake, `Q`/`Ctrl` shift down, `E`/`Shift` shift up, `C` camera, `R` reset, `P`/`Esc` pause, `M` mute, `F` fullscreen (any screen, including while driving). Bindings use physical `event.code`, so AZERTY uses physical ZQSD. **Esc back-out:** while paused `Esc` quits to the main menu (`P` / gamepad Start resume), `Esc` closes Settings, leaves Photo Mode back to pause, and returns from the garage or results screen to the title. Gamepad: RT throttle, LT brake, left stick/D-pad steer, A handbrake, LB/RB shift, Y camera, Back reset, Start pause. Photo Mode: WASD fly, Q/E down/up, Shift fast, mouse drag look, wheel FOV, H hide UI, Enter save PNG, Esc/P back.

**Persistence:** settings, stage records (per stage+car), championship progress and championship bests in `localStorage`; ghost runs in IndexedDB keyed `${stage}|${car}`. A fresh visit has no times, default `auto` language, quality High on discrete GPUs and Balanced on integrated/software adapters.

## 7. Game design specification

### 7.1 Stages

| # | Internal id | Name (EN / FR) | Surface | Length | Benchmarks (G/S/B) |
| --- | --- | --- | --- | --- | --- |
| 01 | `alpine` | Col de l'Aigle / Col de l'Aigle | Alpine tarmac, golden hour | ~3.45 km | 2:56 / 3:18 / 3:44 |
| 02 | `forest` | Mistwood Forest / Forêt des Brumes | Nordic gravel, misty morning | ~3.82 km | 3:16 / 3:42 / 4:10 |
| 03 | `snow` | Frostfall Pass / Nuit de Givre | Packed snow + ice, blue hour | ~3.28 km | 3:45 / 4:15 / 4:50 |

- Stage geometry is generated deterministically from a seed into a 1 m-resolution centreline: switchback legs of slaloming sweepers, technical corners and solid 180° switchbacks (two tight corners separated by a short shelf straight), with seed retries until non-adjacent legs stay ≥23 m apart.
- Elevation follows grade profiles (alpine climbs, forest rolling with crests/jumps, snow rolling climbs); crest pieces create real jumps at speed.
- Each stage has terrain params, tree/rock/grass budgets, environment palette and lighting, surface type and benchmark times in `src/config.ts`.
- **Alpine:** golden-hour sky with deep blue zenith and warm horizon, golden grass, scattered pines and birches, rocks, guardrails/stone walls, chalets with glowing windows.
- **Forest:** pale morning mist, dense snowless pines and golden birches, gravel road with dust, guardrails, a barn, high fog density and light shafts.
- **Snow:** violet/pink dusk sky with stars, snow-laden pines, bright snow terrain with rock on steep faces, snow poles, wooden fences and guardrails, headlights on the car, snowfall, snow spray, two warm gantry lamps at the finish.
- All stages line barrier sections with deterministic clusters of low-poly spectators (three cheering poses, varied outfits), waving two-tone flags, camera-flash points and a procedural crowd ambience bed + cheer swells; terrain relief is domain-warped with two blended ridge families and a layered distant skyline (snow caps on alpine/snow).

### 7.2 Cars

| id | Name | Layout | Power / weight | Models | Character |
| --- | --- | --- | --- | --- | --- |
| `aigle` | Aigle R4 | AWD turbo, 6-speed | 310 hp / 1230 kg | `aigle_r4.glb` | Wide-body rally hatch with roof wing, white 5-spoke rims, blue/white/red livery; planted and forgiving. |
| `nord` | Nord 73 | RWD classic, 5-speed | 225 hp / 1080 kg | `nord_73.glb` | Boxy 1970s coupé, round headlights, chrome bumpers, ducktail; loose-tail character. |
| `vif` | Vif S2 | FWD hot hatch, 6-speed | 265 hp / 1050 kg | `vif_s2.glb` | Compact 1990s-style hatch, wide arches, roof scoop/spoiler, white multi-spoke rims; eager and handbrake-friendly. |

Each car has three liveries (primary/secondary/rim colours), UI stat bars (speed/accel/grip/drift) plus power/weight, first-person anchors `views: { eye, hood, mirror }` in model space (driver eye inside the cabin; bonnet camera above the hood ahead of the windscreen base; interior rear-view mirror centre at the centreline under the windscreen header; values in `src/config.ts`), and a complete physics config. GLB contract: metres, +Y up, +Z front, +X car-left, origin on ground between axles, nodes `body, glass, trim, interior, steering_wheel, lamp_front, lamp_rear, plate_front, plate_rear, wheel_FL/FR/RL/RR` (wheel origins at wheel centres, identity rotation; `interior`/`steering_wheel` parts are recognised as cabin parts by the loader). The hull deck is opened over the cabin in Blender with interior-material inner walls, headliner and A/C-pillar trims (no runtime mesh cut). Cars are fictional; no real brands.

### 7.3 Modes and progression

- **Championship** — configured from garage: car, livery, rival level (Club/National/Elite). Three rounds in order; stage times accumulate. Each finished round saves progress (next stage index, times, splits) so quitting to title leaves a Resume card. From a round's results: Next stage (primary), Retry (restores the pre-stage snapshot so progress isn't double-counted), Main menu. Final results show total, rival benchmark for the chosen level, gap, rounds/splits, cumulative medal (gold/silver/bronze/none against derived sums) and saved championship best per difficulty. Targets: Club 764 s (12:44), National 675 s (11:15), Elite 597 s (9:57).
- **Time Attack** — choose any stage/car/livery; medals against stage benchmarks; three sector splits at 25/50/75% with delta vs. the saved record's splits for that stage+car; best run saves records + ghost. Results: Retry, Back to garage, Main menu.
- **Ghost** — 20 Hz samples `[x,y,z,qx,qy,qz,qw, steerRightPositive, wheelSpeed]` recorded during racing, saved when a new best time is set, loaded when Time Attack starts with ghost enabled, interpolated with slerp, rendered as a translucent cyan scanline car. Show ghost only while `elapsed` is within its run time.
- **Medals:** gold if time ≤ gold, else silver, else bronze, else none; show targets with signed gaps and hit styling.
- **Records:** per stage+car in `rallye.records.v1` (`{time, splits, date, car, livery, ghost}`), plus championship best per difficulty in `rallye.champbest.v1`.

### 7.4 HUD and pacenotes

- HUD regions: top-left stage number/name/surface/length, big timer, transient split delta; top-right progress bar with sector markers and lights indicator, plus a **stage minimap card** directly below it (cached full-route outline with start ring and accent finish diamond, live car arrow positioned by track sample + lateral offset and rotated to the stage heading, remaining distance in km, localised header/ARIA label); bottom-left co-driver card with big note number, LOCALISED direction, modifiers (tightens/opens/long), distance, and next two notes; bottom-right RPM bar, speed in km/h, gear (R for reverse), drive layout and camera/pause hint; center countdown lights/number/GO and finish banner.
- Pacenotes are auto-generated from smoothed curvature: corner groups `|k| > 1/115` for ≥12 m; severity 1–6 from minimum radius thresholds (9.6, 13.5, 20, 31, 50 m); modifiers via entry-vs-exit curvature; long if >58 m; crest notes for grade transitions plus explicit jump crests. The HUD keeps a note until shortly after its corner starts. Remember sign mapping: `k > 0` is a left turn visually.
- All labels and note words come from `src/i18n.ts`.

### 7.5 Settings, pause, Photo Mode

- Settings (modal over title/garage/pause): Language (auto/en/fr), Fullscreen button + error line, Graphics quality (Low/Balanced/High/Ultra) with explanatory note, Dynamic resolution switch, FOV (50–82°), Camera shake (0–150%), Gearbox (Auto/Manual sequential), Default camera (Chase/Bonnet/Cockpit), Ghost switch, Master/SFX/Music volume sliders, credits line. Range inputs update live and show values; changes persist.
- Pause: Resume, Restart stage, Photo mode, Settings, Fullscreen, Quit to menu; key hint (`P · resume — Esc · main menu`, localised) and controls hint. `Esc` while paused quits to the main menu; `P` / gamepad Start resume; `Esc` also backs out of the garage and results screens to the title.
- Photo Mode: entered only from pause; freezes simulation and time-of-day/weather; camera floats above terrain within heightfield bounds; HUD hidden; mouse-drag look on the WebGPU canvas; wheel adjusts FOV 22–100°; `H` hides/shows photo chrome; `Enter` reads back the LDR frame and downloads `rallye-<stage>-<car>-<timestamp>.png`; `Esc` returns to pause. Overlay layers must leave the canvas hit-testable for pointer drag and wheel (only action buttons re-enable events). PNG capture must come from GPU readback (not `canvas.toDataURL` hacks).

## 8. Handling and physics specification

### 8.1 Model

- Fixed step **120 Hz**, two **240 Hz** substeps per tick, interpolation for rendering (`prevP/prevQ`, nlerp/slerp). Physics imports no rendering/DOM code and runs in Node/Vitest.
- **Chassis:** mass, diagonal inertia tensor (local axes converted through quaternion), world-space forces/torques, semi-implicit integration, angular damping cap, quaternion normalisation.
- **Suspension:** four raycasts from hardpoints along the body down vector, ray length `restLength + wheelRadius + maxTravel`; compression `restLength + R − rayLength`; spring + damper + bump stop + anti-roll bars; per-axle static weight preload (FWD 62% front, RWD 46% front, AWD 50%); spring/damper/ARB per car. Forces act along contact normal; static sag settles the body.
- **Physics frame vs model frame (grounding):** `Vehicle.p` is the chassis/hardpoint origin (~0.52–0.55 m above the road at rest); the GLBs use a ground origin (tyre bottoms at y = 0). Physics is untouched: `modelRideHeight(cfg) = R + restLength − mean(0.25·m·g/springF, 0.25·m·g/springR)`, `Vehicle.rideHeight` the same per instance, and `Vehicle.visualPose(alpha)` returns the model-frame root (`p − up·rideHeight`) plus per-wheel `travel = rawComp − rideCompNominal` in GLB order `[FL, FR, RL, RR]` (physics wheel order `[1, 0, 3, 2]`). `Renderer.buildCarDraws` shifts each wheel pivot along model +Y by `RenderCar.travel`. Game uses `visualPose()` for the player pose, `DrivingCamera.update`, `buildLights`, Photo Mode and ghost (`modelPose(p, q, modelRideHeight(...))`); the title/garage menu pose is placed directly on the road centreline aligned to road normal/grade. Ghost samples stay in physics coordinates (no format change). Models/animations inherit the GLB ground-origin contract.
- **Tyres:** Pacejka-style normalised magic formula (`B=2.8, C=1.5, E=0.35`) normalised so its peak is 1; nominal peak slip values per surface (`KAPPA_PEAK`: tarmac 0.17, gravel 0.225, snow 0.165; `ALPHA_PEAK`: 0.195/0.205/0.185) with peak actually near s≈0.7. Combined slip `s = hypot(κ/κp, tanα/αp)`, force along the combined slip vector, friction coefficient = `ROAD_MU[surface] * stage.grip * car.gripMul * zone.gripMul * ice * load sensitivity`. Road μ: tarmac 1.2, gravel 1.0, snow 0.86; shoulder/off-road zone multipliers 0.72–0.82 / 0.52–0.62; snow stage road grip 0.6 with noise-driven ice patches cutting grip 50%. Lateral damping when nearly stopped; lateral forces applied 0.2 m above the contact patch as a roll-centre approximation, longitudinal at ground.
- **Drivetrain:** WOT torque curves interpolated by rpm, turbo boost spool, engine braking, rev limiter, clutch slip on launch (`slipRpm`/`lock` blend; `slipRpm` uses the active throttle, which is `brake` in automatic reverse), sequential gearbox with shift cut and cooldown, automatic up/downshift (outRpm guard prevents early upshifts while wheel-spinning) or manual sequential shifting, AWD torque split 34/66, viscous LSD transfer on driven axles, automatic reverse after holding brake near standstill for 0.16 s, manual reverse via downshift below 2 m/s, per-wheel drive ceiling `cfg.tractionCap * μ_eff * Fz * R + 20` (snow uses 15% of the extra headroom above 1.0), ABS-style wheel-speed regulation under normal braking, handbrake locking rear wheels. Rear-axle lateral force is scaled by `cfg.rearGrip` (snow applies 35% of the looseness bias) so slide balance is tuned separately from braking/longitudinal traction. Steering rack: speed-sensitive factor `0.30 + 0.70 / (1 + (|v|/16)^1.8)`, `steerRate` 4.4–4.6/s, reversal 2×.
- **Aero:** drag and light downforce.
- **Collisions:** wall limits derived from barrier flags (lateral limit `halfWidth + 0.16`, body pad 0.38) with impulse + Coulomb friction and yaw response; spatial-hashed cylinder obstacles for near-road trees/rocks; six chassis corner contacts for jumps/rollovers; automatic recovery after 0.45 s far off-road (>hw+15 m or below terrain−3.5 m) or 0.9 s upside-down below 3.5 m/s; manual reset to nearest centreline. `events.reset` must be cleared by `consumeEvents()`.

### 8.2 Reference measurements (flat-road helper in `tests/helpers.ts`)

| Scenario | Reference result |
| --- | --- |
| 0–100 km/h tarmac (automatic) | ~3.4 s Aigle, ~5.3 s Nord, ~7.5 s Vif |
| 100–0 km/h braking, Aigle tarmac | ~41 m, straight |
| Peak lateral grip in test scenario | ~1.10 g tarmac, ~0.92 g gravel, ~0.54 g snow (ordering tarmac > gravel > snow is asserted) |
| Handbrake rotation | ≳ 80° yaw change in the test, car remains upright |
| Reverse/forward | automatic R selected in ~0.21 s; all cars exceed 18 km/h in reverse within 1.8 s, then brake and launch forward cleanly; manual downshift-to-R path also tested |
| Turn-in + slide (70 km/h tarmac, steer 0.7, 0.8 s, throttle 0.25) | yaw ≈ 23.8–27.2°; max rear slip ≈ 0.52 Nord / 0.71 Vif / 0.94 Aigle; all three exceed the test thresholds and stay upright |
| Long-run stability | 10–15 s sweeps and autopilot runs show no NaN, no tunneling; resets only on genuine off-road/rollover |

These are regression anchors, not absolute realism claims; tune with tests and play feel together. Avoid settings that cause wheelspin runaway or pitch/wheel-hop oscillations.

### 8.3 Stage generation and surface query

- Generate a curvature/grade profile piecewise (straights, turns with smooth curvature ramps, sharp crest pieces), integrate to 1 m samples, validate self-clearance and span, retry seeds, then compute tangents, bank, half-width, barriers, pacenotes and the finish line (`length − 48 m`), start line at `s = 18 m`, and a 48 m run-off after the flying finish.
- Barrier spans on the outside of corners: alpine walls for tight hairpins and rails otherwise; forest rails/walls; snow fence/rail combinations. Barrier flags are per sample.
- Fit a least-squares plane through centreline elevation; build a 301×301 heightfield by splatting road samples toward road elevation inside `flattenOut` (115/78/95 m) over natural relief that grows with road distance (macro noise, rough noise, ridged peaks, outland rise + alpine/forest extras); this avoids cliff walls near the road.
- `locate()` by spatial buckets (global) or ±42-sample window (hint) returns interpolated centre, right vector, bank, half-width, normal, `s`, `lateral`; `surfaceAt()` returns height, normal, zone, grip multiplier, ice and nearest sample. Road, shoulder, off-road zones must match the rendered ribbon and shoulder.
- Build world props before constructing `Vehicle` because `generateWorld()` populates `track.obstacles`.

### 8.4 Benchmarks and autopilot

- `src/autopilot.ts`: pure-pursuit steering with stronger countersteer-derived yaw damping and edge avoidance, curvature-based corner speed planning with braking distance, per-surface lateral grip budgets (0.58 g tarmac, 0.43 g gravel, 0.16 g snow) and deceleration (4.2/3.4/2.2 m/s²), top speeds 36/30/17 m/s, hysteresis slip throttle control (countersteer dominates when sliding; low-speed wheelspin is cut with hold so it cannot pulse or stall launch) and reverse-out unstick logic. `tests/autopilot.test.ts` asserts all nine stage/car combinations finish in Node with zero off-road time and exactly one initial reset; current times ≈198–211 s alpine, 221–233 s forest, 325–345 s snow. Use it for regression, automated screenshots and fast-forwards, not as the definition of human fun.
- Benchmarks (see table above) were calibrated before the handling pass around human/autopilot pace so a clean automatic run could earn roughly silver/silver/bronze, with gold for a skilled human. They were not retuned after loosening the cars: the current autopilot now runs the snow stage deliberately conservatively (~325–345 s, slower than the 290 s bronze benchmark), while alpine/forest remain close to the original pace. Treat benchmarks as product targets and the autopilot suite as a stability/finish regression, not a parity check.

## 9. Presentation specification

### 9.1 3D renderer

- **Device:** request adapter with `powerPreference: 'high-performance'` (ignored on Windows, harmless), record `adapter.info`, reject/flag software adapters in the test API, handle `device.lost` with an error screen, log `uncapturederror`.
- **Targets:** internal resolution = CSS size × min(DPR, 1.5) × render scale, clamped to ~5.2M pixels; canvas backing size = CSS × DPR (capped 2). Persistent targets: `sceneColor`, `sceneColor2`, `aux` (all rgba16float), `depth` (depth32float), `ldr` (rgba8unorm), bloom chain at half/quarter/eighth/sixteenth (rgba16float). Shadow array depth32float × 3 layers at preset resolution (1024/1536/2048/3072).
- **Shadow pass:** per-cascade orthographic fit to camera-frustum splits (3 cascades High/Ultra/Balanced, 2 Low; furthest 215 m High/Ultra) with texel-snapped extents, WebGPU depth [0,1] ortho, depth bias + normal bias, PCF 3×3 via `textureSampleCompareLevel`; render terrain, road, banners, props, cast-shadow trees/rocks and car body. Shadow shaders use a compact `ShadowFrame { viewProj, camPosTime }` + `Object`.
- **Main scene pass (MRT):** sky full-screen first; terrain; road; static props; instanced nature; gantry/flag banners; instanced roadside crowd; car opaque parts; ghost; glass; particles; weather; additive camera-flash billboards. Crowd is also drawn in the mirror pass and skipped in shadows. Opaque pipelines output colour + aux; sky/transparent pipelines write only colour and mask aux. Depth test on, depth write on for opaque/sky, off for transparents.
- **SSR pass (High/Ultra):** full-res ray march (≤18 steps, jittered) using `sceneColor`, `depth`, `aux`; output `sceneColor` + reflection to `sceneColor2`. Weighted by roughness (≤~0.56) and Fresnel, edge fade.
- **Bloom:** soft-threshold extraction from final scene colour, 4 downsample passes (box/bilinear) and 3 additive 9-tap tent upsamples.
- **Composite:** optional subtle radial speed blur using `carDyn.x`; bloom added; exposure, warmth shift, ACES tonemap, gamma, saturation/contrast, cool-shadow tint, vignette, film grain; outputs `ldr`.
- **Finalize:** FXAA 3.11-style luma/directional blur using internal resolution texels, optional toggle via tiny uniform buffer; blits to swapchain.
- **Capture:** `copyTextureToBuffer` of `ldr` with 256-byte row alignment; ImageData → canvas → PNG blob.

### 9.2 Materials and world shading

- **PBR lighting (`common.wgsl`):** GGX specular, Schlick-GGX geometry, Fresnel-Schlick, Lambert diffuse, clearcoat lobe, direct sun with cascaded shadows, hemispheric ambient + analytic sky reflection with roughness, up to six dynamic lights (omni/spot) with inverse-square-ish falloff, exponential height fog with sun tint. Water/ice/paint get strong env reflections.
- **Sky (`sky.wgsl` + `skyFull`/`envColor`):** gradient horizon→zenith, ground below horizon, sun halo/disc, fbm clouds on a projected plane with coverage/sharpness and drift, star cells, horizon haze, plus layered distant mountain silhouettes (two ridge families, sun-side shading, ragged snow caps allowed on alpine/snow stages). Environment colour approximates the same sky with roughness-dependent cloud detail and sun lobe width. Stage env params drive everything (sun dir/colour/intensity, zenith, horizon, ground, glow, fog colour/density/falloff/base height, ambient sky/ground, clouds, stars, exposure, saturation, contrast, warmth, wetness, snow cover, headlights, snowfall, dust motes, grass tint, snow line).
- **Terrain:** texture-array layers [grass, dirt, rock, snow]; warped + rotated dual-scale sampling per layer to break repeating tiles, with regional tint/strata variation; steep faces project rock vertically (no stretched cliff tiling); weights from slope, macro noise, height/snow line or full snow cover, dirt patches; stage palette tinting; near-field normal breakup. Heightfield relief uses domain-warped macro hills and two blended ridge families (primary + rotated cross-range). Normals from heightfield gradient. Outputs aux.
- **Road:** single spline ribbon (7 lateral columns: −1.7,−1,−0.5,0,0.5,1,1.7 × half-width, shoulders blended to terrain height and normals); uv.x = lateral/halfWidth, uv.y = arc length. Texture-array layers [asphalt, gravel, snow, dirtShoulder]. Tarmac: aggregate, wet sheen, wheel ruts, noisy smooth puddles. Gravel: pebbles, compacted wheel tracks, loose patches, dusty shoulder. Snow: packed snow, darker compacted tracks, glossy blue ice patches controlled by ice-patches param, bright snow shoulders. Painted checkered bands at start/finish across road width.
- **Props (`prop.wgsl`):** vertex-coloured PBR-ish material with per-vertex roughness/metallic/snow response/emissive; snow accumulates on upward-facing faces according to snow cover; emissive colours >0 (windows 2.4/1.45/0.55, reflectors) bloom; two-sided normal flip toward camera; wind sway weighted by vertex alpha and instance phase/scale. Static and instanced vertex entry points.
- **Crowd, flags & flashes (`crowd.wgsl`, `flash.wgsl`, `src/world.ts`):** instanced low-poly spectators (three poses) behind barrier spans with per-instance outfit tint, bobbing and arm-wave motion; waving two-tone roadside flags in the static prop mesh; additive camera-flash billboards firing deterministic pseudo-random pulses from `WorldData.flashes` (time-frozen in Photo Mode); procedural crowd ambience + `crowdCheer` swells in `src/audio.ts`.
- **Cars (`car.wgsl`):** opaque body (livery colours for paint/secondary/rim, clearcoat, dirt/snow overlay by height/noise/`dirt` amount, lamp emissive: headlights on at 0.55+8.5×, tail lamps 0.85+7.5×brake), glass (env reflection, Fresnel alpha, tinted dark), ghost (cyan scanline, Fresnel alpha, env tint). Material mapping in `Renderer.buildCarDraws`. Dirt/snow accumulates with distance/slip/off-road. **Cockpit mode** (`interiorView` while actually driving in cockpit camera): own glass is skipped; the full exported hull is drawn because the cabin is opened in Blender (`cabin_cutter`, real interior-material inner walls, headliner and A/C-pillar trims — no runtime index cut); `Object.extra = [clearcoat, lamp, cabin?2:1, cockpit?1:0]`; `fsOpaque` uses `@builtin(front_facing)` so any remaining inside faces of the exterior shell get fallback matte headliner shading, softens sunlight (`lit*0.55`) and adds a hemi fill on cabin parts so dashboard/gauges/cage/steering wheel stay readable day and night. Exterior/Photo/ghost rendering is unchanged (`extra.w = 0`, full hull, glass on).
- **First-person cameras:** `CarDef.views` carries per-car model-space anchors `eye` (inside the cabin, below the headliner, above the seat), `hood` (above the hood, ahead of the windscreen base) and `mirror` (interior mirror glass centre at the centreline under the windscreen header). `DrivingCamera` uses `eye`/`hood` in the ground-origin model frame: cockpit FOV `baseFov + 2 + speedNorm*8`, near 0.03; bonnet `baseFov + 6 + speedNorm*12`, near 0.08. Both use a stabilised mount built from car heading projected onto the road normal, with a fixed straight-ahead aim (tiny constant pitch, no steering-input yaw) and anchors placed in that basis, so body roll/pitch and steering input do not sway or pan the view. Dynamic shake from lateral/longitudinal g, steering at speed and slip is layered on top (scaled by the Camera shake setting; 0 disables it, with smaller first-person amplitude). The steering wheel is part of the GLB (`steering_wheel` node) and rotates about its true tilted column axis (`CarModel.steerAxis`, derived from the steering-wheel mesh plane) with the correct right-turn sign (`+car.steer * 2.4`).
- **Interior rear-view mirror (`mirror.wgsl`, cockpit only):** when `RenderFrame.mirror` is set (only while driving in cockpit view), `buildMirrorCamera` places a rear-facing camera at `views.mirror` (26° vertical FOV, 650 m far, slight downward tilt) and a mirror pass renders the scene behind into a fixed 512×144 `rgba16float` target (`mirror-color`/`mirror-aux`/`mirror-depth`) with shadows disabled (`shadowParams.y = 0`), the player's own car hidden, ghost and weather drawn, and a copy of the main frame uniform (`mirrorFrameBuffer`) carrying only camera/shadow/resolution overrides. In the main scene pass a procedural rounded bezel, stem and glass are drawn at the mirror anchor oriented toward the driver (`pMirror`, `mirror.wgsl`); the glass samples the rear target horizontally flipped (`1 - uv.x`) like a real mirror, applies a rounded-rect SDF mask and writes aux roughness 0.92 so main-pass SSR ignores it. Chase, bonnet and Photo Mode never draw the mirror; exterior door mirrors stay static.
- **Particles (`particle.wgsl`):** camera-facing instanced billboards, soft radial noise disc, near-camera fade, premultiplied blending. Pool of 1400, size/alpha over lifetime, gravity/drag/floor bounce, sorted far→near in `pack()`. Stage emission profiles: gravel dust + chips, snow plumes/spray + chips, tarmac off-road dust/chips, tyre smoke on slip, damp-road mist, landing bursts. Budget follows quality preset.
- **Weather (`weather.wgsl`):** vertex-shader flakes/dust procedurally wrapped around the camera; snowfall for snow stage, sunlit dust motes otherwise; deterministic per-index randomness; depth-tested, soft discs, premultiplied. Flakes/motes are world-anchored: the camera position is subtracted inside the `fract` terms (`(t*wind − cam.xz)/area`, y `(t*speed + cam.y)/height`), so relative motion = drift − camera velocity and snow streams backwards past a fast car (never forwards with it; issue #1 regression).
- **Post shaders:** see pipeline above; all sampling in post is unconditional or uses explicit LOD/`textureLoad`.

### 9.3 Art direction and UI

- **Palette:** ink `#090c0a`, panel rgba(12,16,13,.82), paper/cream `#f4efe3`, muted grey-green `#a4ac9f`, line rgba(244,239,227,.14), signal orange `#ff5a1f`, good mint `#3ee6a4`, bad coral `#ff5f4a`, medal gold/silver/bronze.
- **Type:** Barlow Condensed 600–800 + italics for display/headlines/buttons; Barlow 400–700 for body; IBM Plex Mono 400–600 for timers, kickers, labels, telemetry. Uppercase italic display for big titles, generous letter-spacing in mono kickers.
- **Motifs:** editorial motorsport timing sheet; skewed brand mark with orange offset shadow; glass panels with 1 px warm borders and backdrop blur; orange underline/left-border accents; checkered strips on banners; numbered sections; small live dot indicator.
- **Layout targets:** designed at 1280×720 through 1920×1080; CSS breakpoints at 1280, 1040, 860 and short-height 760 to keep title/garage/HUD/result cards usable. The 3D scene must always show behind transparent title/garage/results overlays via gradient veils, never an opaque background.
- **Title:** dark left veil, giant wordmark, two-line headline (second line orange), paragraph, three badges (03 stages, 03 cars, WebGPU renderer), right-hand menu cards with hover/focus states, bottom records strip + footer hint. Camera orbits the parked hero car at `startS+26` looking ahead, shifted so the car sits left of the cards.
- **Garage:** left panel car tabs, headline, class, description, power/weight boxes, four stat bars, livery swatches + name; right panel stage cards (interactive in Time Attack; locked round list in Championship), selected stage detail/targets or championship note/difficulty pills/field note, ghost toggle, best time, big orange CTA; center open for the 3D car with a tip pill at the bottom. Camera at 7.7 m, ~1.8 m high, FOV 36, looking slightly ahead/right of the car.
- **HUD:** thin glass cards top and bottom, center countdown/finish overlays; speed digits ~54 px mono; co-driver number ~50 px condensed orange; orange accents on stage number, gear badge, rpm high range; off-road state highlights speedo border.
- **Results:** large centered panel over dimmed 3D backdrop; stage title, huge mono time, tags (new record, previous best, ghost updated), medal badge, target rows with hit state/gaps, championship line, split cells, actions row. Final: total time, cumulative medal, benchmark row, rounds list with splits.
- **Loading/Error:** loading screen opaque-ish radial gradient with stage title huge, tip card and control grid; error card explains WebGPU requirement or device loss, never a blank canvas.

### 9.4 Audio

- Lazy `AudioContext` created/resumed after first user gesture; master → compressor → destination, SFX and music buses; three persisted volumes; mute toggle on title bar and `M`.
- Engine: saw/square/sub oscillators at firing frequency rpm/60×2, load/rpm-controlled low-pass, intake band-passed pink-ish noise, idle rounding; volume fades in menus and lowers when paused. Surface loop: band-passed noise with gain from speed/slip/zone and frequency/gain changes across tarmac/gravel/snow. Wind low-pass noise, turbo sine whistle driven by boost×load, gear-shift and blow-off noise bursts, collision/landing thumps, countdown beeps, finish chime, UI click. Quiet generative four-voice pad with a four-chord progression (`Dm9 → B♭maj7 → Fmaj7 → Cadd9`) ticks every 7.5 s; ducks to 55% in races.
- All sound synthesised; no audio assets.

## 10. Technical architecture requirements

- **Renderer class** owns device, context, format, adapter info, quality, targets, shadow map, pipelines, layouts, bind groups, object slots, unit meshes, car geometry cache, world GPU meshes (incl. crowd instance buffers and flash billboards) and banner texture. `init()` compiles all shader modules and throws readable errors with WGSL line numbers; `setWorld` uploads terrain/road/props/banners/instances/crowd/flashes and banner atlas; `registerCarModel` uploads the parts and stores `steerAxis`; `setQuality` marks shadow/FXAA dirty; `resize(cssW,cssH,dpr,scale)` marks targets dirty; `render(frame)` builds cascades, slots, uniforms, passes and submits (`frame.interiorView` switches the player car to cockpit material lift/fill while drawing the same hull; `frame.mirror` adds the mirror rear-view pass, `mirrorFrameBuffer`/`bg0Mirror`, the 512×144 mirror targets and the `pMirror` bezel/stem/glass draws; `pCrowd` draws spectators in main + mirror passes and `pFlash` adds flash billboards); `capturePNG()` reads `ldr` back; `updateBanners` replaces the banner texture/bind group.
- **Game class** owns settings, records, champ best/progress, selection/mode, screen, paused/settings/photo flags, world cache/current world/track/vehicle/camera/particles/race/results/ghost, fullscreen/mute, performance ring/adaptive resolution, test API. State machine and stage load flow as described. Game exposes `window.__rallye` and `window.__game`.
- **Test API contract** (keep stable; update docs with changes): `ready`, `info()`, `state()`, `perf()`, `resetPerf()`, `start(opts)`, `control(input)`, `autopilot(bool)`, `skipCountdown()`, `simulate(seconds)`, `teleport(s, speedKmh, lateral)`, `reset()`, `setPaused(bool)`, `setCamera(mode)`, `openPhoto(opts)`, `closePhoto()`, `capture()`, `setLanguage(lang)`, `setQuality(q)`, `setSetting(key, value)`, `ui()`, `goTitle()`. `GET /` static, no network. `window.__rallye.start({ghost})` may mutate in-memory settings; document.
- **Determinism:** identical fixed-step inputs produce identical physics; stage seeds produce identical layouts (given the same retry count); ghost playback is interpolation only.
- **Robustness:** malformed/missing GLB falls back to procedural boxes (logs warn, game still runs); WebGPU absence shows error card; device loss triggers error screen; no uncaught exceptions on empty storage/corrupt JSON (storage helpers catch); staging/other inputs guarded; canvas resize handled by window resize and fullscreenchange.
- **Assets:** GLBs generated by Blender scripts in `assets_src/blender/` (rlib helpers, separate builder per car, CUDA Cycles preview renders into `shots/models/`), validated with `inspect_glb.py` which checks node names, wheel origins, forward +Z, ground origin, glass alphaMode, materials, triangle counts, the open cabin aperture and writes `public/models/cars.json`. Triangle budget ~49–53k per car (~152k total including the real cabin headliner/trim geometry).
- **Dependencies:** runtime only Fontsource fonts. Dev: Vite, TypeScript, Vitest, `@webgpu/types`, `@types/node`, `playwright-core` (available for tooling; main verification uses MCP).

## 11. Testing and verification requirements

### Automated

- `npm ci` → clean lockfile install; `npm test` → 5 Vitest files / 18 tests: physics scenarios (including eager turn-in/rear slip, prompt automatic/manual reverse and model-frame grounding: model root on the road at rest, tyre bottoms within 8 mm while braking/cornering, per-wheel travel, ghost `modelPose`), track+world generation for all stages (incl. asserting deterministic crowds and camera flashes), autopilot all nine combos (asserting finish, zero off-road, one initial reset), GLB parsing integrity, and first-person camera/cockpit geometry (per-car anchors inside bounds incl. `views.mirror`, steering-axis tilts 22/24/21°, open hull with no runtime cut buffer, real interior headliner, fixed straight-ahead stabilised mount, bounded dynamic shake, rear-view mirror camera pose). Tests must stay deterministic and under ~30 s.
- GitHub Actions CI (`.github/workflows/ci.yml`, Node 22) runs `npm ci`, `npm test` and `npm run build`; the initial pushed commit passed the workflow (run `52586118987`). GitHub Pages deploy (`.github/workflows/pages.yml`, Node 22) runs the same steps and publishes `dist/` to https://niuqsoj.github.io/rallye/ (first deploy run `52605432159`; live title screen verified in Windows Chrome 159, all requests 200 from the `/rallye/` subpath).
- `npm run build` → `tsc --noEmit && vite build`; no errors.
- `tests/helpers.ts` `flatTrack(surface)` stub is the canonical repeatable surface for physics metrics.

### Real browser

- Use the global `chrome-devtools` MCP backed by `wsl-chrome-bridge` (Windows Chrome) and load the `chrome-webgpu-verify` skill; run preflight. Do not launch `chrome.exe` directly from `/mnt/c`. Never report real-GPU FPS from headless/SwiftShader.
- Build and serve `dist/` over `http://localhost` on a free port (verification used 8092, 8103 and 8117 when earlier ports were occupied by other projects). Confirm page identity via title and `window.__rallye.ready/info`.
- Check adapter (`software:false`, real Nvidia/AMD/Intel hardware; on this machine Nvidia Ampere), console messages (only Windows `powerPreference` warning allowed), WebGPU validation clean, and `device.lost` handling.
- Exercise: title; language switch + persistence; settings controls; garage selections; start stage; countdown skip or real countdown; keyboard driving (accel, steering direction, handbrake); camera cycle (chase → bonnet → cockpit, wheel turns clockwise for right lock about its tilted column, live interior mirror visible in cockpit and hidden in chase/bonnet, Photo Mode from cockpit still renders the exterior car without the mirror); HUD stage minimap moves with the car and switches labels with language; Esc navigation (race Esc → pause, paused Esc → title, paused P → resume, garage/results Esc → title); pause overlay; Photo Mode entry/pointer-drag look/wheel FOV/capture/exit with canvas hit-test check; crowds/flags/flashes/mountains screenshot review on all three stages; focus placement/preservation, modal `inert`, localized canvas label, `role="status"` toast and no Chrome form-label issues; fast-forward to stage results; retry; time-attack ghost reload (`ghostLoaded`, `ghostSamples`); championship rounds → next → final; records persistence across reload.
- Grounding checks: rendered car root and tyre bottoms vs `surfaceAt` at rest, in braking/cornering, on a banked corner, after `reset()` and for the ghost; screenshots must show tyre contact, not hovering cars. Check low-angle Photo Mode close-ups for all three cars.
- Capture real screenshots of title, garage, each stage, photo mode, pause, results, settings; inspect visually for non-blank output, readable text, correct banner orientation, no upside-down/float anomalies, no obvious GPU glitches. Store curated evidence under `shots/final/`.
- **Performance:** foreground the game Chrome window (find via window title; `SetForegroundWindow`), `resetPerf()`, wait 5–8 s in-page, read `perf()`. Report adapter, resolution/scale, adaptive steps, avg FPS and p95 ms; verify 60 Hz vsync cap on the RTX 3050 Ti (High/Ultra ~59.95 fps, p95 ~16.8–16.9 ms). Test the highest preset as well as default, and confirm dynamic resolution steps and internal buffer sizes.
- **Bilingual:** verify default language follows browser (fr on this machine), explicit switch persists across reload, `<html lang>`, title/meta and visible copy update everywhere including banners and HUD; check longest French strings (settings labels, results/garage) do not overflow/truncate badly.
- **Fullscreen:** verify button/Settings/`F` exist and call the standard API only from user gesture (`F` is enabled on every screen including active driving); check state sync and resize logic; confirm graceful rejection/unsupported messages. If automation cannot grant user activation, document that the real enter/exit path needs manual confirmation instead of claiming it passed.
- **Fresh state:** clear localStorage and delete `rallye-ghosts` before clean-run screenshots/measurements; `dist/` and `node_modules/` are ignored by git, and only curated PNGs in `shots/final/` + `shots/models/` are tracked (other `shots/` files are ignored).

## 12. Suggested build order

1. **Scaffold & docs:** Vite + TypeScript strict, fonts, index shell, static server, test setup. Set up `README.md`, `AGENTS.md`, `PROMPT.md`.
2. **Math/noise/config/track:** vector/matrix/quaternion helpers, deterministic noise, stage definitions & car physics config, Track generation/heightfield/surface query/pacenotes; tests for generated tracks.
3. **Physics:** Vehicle model, drivetrain, tyres, collisions; `flatTrack` test harness; tune acceleration, braking, cornering, handbrake, surface grip and reverse; keep tests green.
4. **World data:** terrain/road meshes, procedural nature/props, barriers, roadside crowds/flags/flashes, chalets, gantries/banner mesh/spec, obstacle colliders; world test.
5. **Blender cars:** rlib + build scripts, preview renders, GLB contract inspector + `cars.json`; iterate shapes/materials.
6. **WebGPU foundation:** Renderer with device init, layouts, basic pipelines, sky/terrain/road, shadows, camera, GLB loader; smoke-render a stage in Chrome via MCP and fix WGSL errors.
7. **Full scene:** props/instances/crowd/flashes/banners/car parts/glass/particles/weather, SSR/bloom/composite/FXAA, post pass, readback capture, adaptive targets.
8. **Game layer:** state machine, UI templates/CSS, i18n, storage, audio, input, ghost, championship/time attack, results, pause, settings, photo mode, dynamic resolution, test API.
9. **Surface polish:** composite, grading, stage palettes, particles, snow road contrast, garage/title cameras, flags/banner readability, HUD details, French strings/layout.
10. **Verification & bug hunt:** run unit tests, build, real Chrome flow, keyboard tests, ghost/championship, photo capture, perf measurements, visual review; fix sign/reset/pacenote/UI bugs; curate screenshots and docs.

## 13. Guardrails / non-goals

- No real licensed cars, brands, tracks, logos, liveries or copied assets; all names/content original. No external runtime requests or trackers.
- No WebGL fallback or alternate fake-3D renderer; no headless-SwiftShader claims of real-GPU performance.
- No online multiplayer, backend, accounts, cloud saves, level editor, mobile/touch driving UI, open world, recorded TV-style replay or car tuning/upgrade system in v1.
- Do not hand-edit `dist/`; do not leave test Chrome profiles/processes or servers belonging to other projects running; do not add project-local `chrome-devtools` MCP config.
- Do not let documentation drift: counts (3 stages, 3 cars, 3 liveries, 3 sectors, 4 quality presets), test counts, benchmarks, storage keys, controls and known caveats must match the code.
- Do not weaken tests or hide failing screenshots; fix defects and report unresolved limitations explicitly.

## 14. Definition of done

- [ ] Title, garage, all three stages, both modes, results, pause, settings and Photo Mode work in a WebGPU browser with no console/validation errors.
- [ ] All three original GLBs load, sit on the road (tyres touching, per-wheel suspension travel, model-frame pose) and animate correctly (wheels spin/steer, steering wheel turns about its tilted column axis, lamps glow, brakes light up, glass reflects, livery/dirt vary). Chase, bonnet and cockpit views work on every car; the cockpit shows a readable interior (dashboard, gauges, cage, headliner) without glass tint or hull skin covering the cabin, a live interior rear-view mirror fully in frame (including at 4:3), and Photo Mode still renders the full exterior without the mirror; the HUD stage minimap shows the route, start/finish and live car position; Esc backs out of pause/garage/results to the main menu.
- [ ] Physics regression tests and autopilot suite pass; all nine stage/car autopilot runs finish; handling remains stable and fun with keyboard and gamepad.
- [ ] English and French are complete, default to browser language, switch live (including banners/HUD/title/meta/canvas label) and persist.
- [ ] Accessibility: keyboard focus moves into overlays/results, is preserved across re-renders, backgrounds are inert behind Settings, dialogs/labels/ARIA roles are localized, and reduced-motion/contrast preferences are honoured.
- [ ] Fullscreen controls exist (`F` works on every screen including active driving) and the graceful failure path works; any unverified real-mode path is documented honestly.
- [ ] `npm test` and `npm run build` pass; production build verified in real Windows Chrome on a real adapter; High and Ultra performance measured and recorded; screenshots reviewed and curated.
- [ ] `README.md`, `AGENTS.md`, `PROMPT.md` are in sync with the shipped game.

## 15. Current delivery snapshot

- **Repository & delivery:** public GitHub repo [niuqsoj/rallye](https://github.com/niuqsoj/rallye), default branch `main`, MIT license (`LICENSE`, `package.json`), CI + license badges in `README.md`, `.gitattributes`, `.gitignore`, `package-lock.json` synchronized with `package.json`, and `.github/workflows/ci.yml` (Node 22: `npm ci`, `npm test`, `npm run build`). Initial push CI run `52586118987` passed in 43 s. **Live site:** https://niuqsoj.github.io/rallye/ — deployed from `dist/` by `.github/workflows/pages.yml` on every push to `main` (Pages source: GitHub Actions; Vite `base: './'` keeps assets and `./models/*.glb` relative to the `/rallye/` subpath).
- **Files:** see the project layout in `README.md`; `src/` has 21 TS modules (16 top-level + 5 under `render/` and `gpu/`) + 20 WGSL shader files (including `crowd.wgsl` and `flash.wgsl`); `public/models/` has three GLBs + `cars.json`; `assets_src/blender/` has builder scripts, `.blend` files and `inspect_glb.py`; `shots/final/` holds ten curated gallery screenshots (captured before the cabin/handling pass; grounded cars, fresh profile) and `shots/models/` holds Blender previews; both PNG sets are tracked for the GitHub README.
- **Tests:** `npm ci` passes; 5 files / 18 tests pass (track/world also asserts crowds + camera flashes per stage); `npm run build` passes; production bundle ~311.5 KB JS (100.8 KB gzip) + 57.0 KB CSS (10.1 KB gzip) + local fonts + ~4.2 MB GLBs (~5.6 MB total `dist/`). `npm audit --omit=dev` reports zero production vulnerabilities; dev-only advisories remain in the Vitest 3.x toolchain (`tinypool`, `@vitest/mocker`).
- **Autopilot:** all nine stage/car combos complete in Node and are asserted (alpine 198.3–211.3 s, forest 220.7–233.0 s, snow 325.3–345.1 s), zero off-road, one initial reset event. Earlier fast-forwarded live runs (before the handling pass) gave stage times like 197.8 s (alpine Aigle, silver) and 200.2/219.2/293.0 s for a National championship; stage benchmarks were not retuned in this pass.
- **Measured on RTX 3050 Ti Laptop / Chrome 159 / 60 Hz:** Earlier full pass: High title 59.95 fps avg, p95 16.8 ms; High alpine 59.95 fps, p95 16.9 ms; Ultra alpine 59.95 fps, p95 16.9 ms. Cabin/handling cockpit recheck (High, alpine, autopilot, window foreground, 8 s): 59.95 fps avg, p95 16.9 ms, 2005×1255 internal, renderScale 1.0, 480 frames. Issues #1–#4 pass with the mirror pass active (High, alpine, autopilot, cockpit, window foreground, 8 s, viewport 1602×902 at DPR 1.25): 59.95 fps avg, p95 16.9 ms, 2003×1128 internal, renderScale 1.0, 480 frames, adaptiveSteps empty. Current issues #7–#9 + accessibility pass (High, alpine, autopilot, cockpit, crowds/flags/skyline active, window foreground, 6.5 s, 390 frames): 59.95 fps avg, p95 16.9 ms, 2005×1130 internal, renderScale 1.0, adaptiveSteps empty. Adapter `nvidia/ampere`, `software:false`.
- **First-person views:** the cabin pass re-exported all three GLBs from Blender with the hull opened over the cabin, interior-material inner walls, headliner and A/C-pillar trims; the runtime `cockpitIndices` cut was removed. Verified in real Chrome for all three cars in cockpit view on alpine day plus Nord on snow night, and bonnet view for all three: dashboard, seats, cage, headliner and inner pillar edges are visible; no glass tint, blocking deck strips or painted ribbons across the cabin. First-person views use the stabilised heading + road-plane mount (no steering look-pan or roll sway); holding hard right/left at ~70 km/h gave lateral camera aim 0.001–0.003 against the car heading with shake off. Steering wheel rotation, `C` cycle restoration and Photo Mode from a cockpit session rendering the full exterior car remain intact. Dynamic shake scales with driving load and is exactly off at setting 0.
- **Issues #1–#4 pass:** (1) snow/dust world anchoring fixed in `weather.wgsl` — at 28 m/s along the drift axis relative flake velocity went from +29.35 m/s (old `+cam` bug, flakes flying forward with the car) to −26.65 m/s (backwards); (2) `Esc` navigation verified in real Chrome (race Esc pauses, paused Esc returns to title, paused P resumes, garage/results Esc → title, Settings/Photo Esc back one level) with pause key hint; (3) live interior rear-view mirror verified in cockpit view on all three cars and at 4:3 (flipped rear view, dark bezel + stem, hidden in Photo Mode/chase/bonnet; `camera.test.ts` asserts mirror anchors and `buildMirrorCamera`); (4) HUD stage minimap verified (route outline, start ring, finish diamond, moving car arrow, remaining km, FR/EN label + ARIA, hidden with HUD in Photo Mode). No console/WebGPU errors beyond the known `powerPreference` warning.
- **Issues #7–#9 + accessibility pass (current build):** (7) Photo Mode pointer/wheel fix — removed the blanket `#app > * { pointer-events: auto }` override, verified canvas hit-testing (`elementFromPoint` → `CANVAS#gpu`), pointer drag yaw/pitch change, wheel FOV change and clickable action buttons; (8) roadside crowds — 900 spectators/stage across three poses, waving flags, 287/271/261 flash points on alpine/forest/snow, additive flash billboards, procedural crowd ambience/cheer swells, verified visually on all stages; (9) mountains — domain-warped dual-ridge heightfields, layered distant skyline silhouettes with snow caps, warped/rotated terrain crops, vertical cliff projection, reworked rock tile; accessibility — focus placement/preservation, modal `inert`, dialog/label/ARIA updates, localized canvas label, `role="status"` toast, reduced-motion shake scaling and contrast rules verified in real Chrome with no Chrome accessibility issue warnings. Live site serves the new build after push `18dc789`.
- **Known caveats:** fullscreen entry is blocked under CDP/bridge automation and only the graceful-rejection path is verified there (including `F` during active driving since it now works on every screen); physical gamepad hardware, touch controls, remappable keys, recorded replays, Photo Mode exposure/time-of-day controls, manual transmission nuance and true Chrome iGPU performance were not exercised; `dist/`, `node_modules/` and non-curated `shots/` files are git-ignored (curated `shots/final/*.png` and `shots/models/*.png` are tracked); dev-only npm audit advisories remain in Vitest 3.x. 3D gameplay itself is not fully playable with a screen reader.
- **Good next prompts:** “Add a recorded TV-style replay system for finished stages and export a shareable clip”; “Add real-time gamepad QA with a standard gamepad and tune force feedback”; “Add photo-mode exposure and time-of-day controls”; “Tune snow handling and Vif launch pace with playtest feedback while keeping physics tests green”; “Run a manual fullscreen pass in a regular Chrome window and update the caveat.”

---

### Optional follow-up prompts (for iterating on this repo)

- **Polish without regressions:** “Read `PROMPT.md`, `AGENTS.md` and `README.md`. Profile the snow stage on Ultra, then improve its visual clarity and handling feel without breaking the 60 fps target, sign conventions, or test suite; update docs and screenshots.”
- **More content:** “Add a fourth stage (night tarmac city-to-hill climb) using the existing Track/World/Renderer systems, with benchmarks, French/English copy, weather/lights and full verification.”
- **New feature:** “Implement a Stage Replay system: record 20 Hz transforms + inputs, deterministic re-simulation or sampled playback, TV cameras, timeline UI and export; keep Time Attack ghost intact.”
- **QA pass:** “Run the full real-browser verification workflow from AGENTS.md, fix any console errors, layout overflow in French, fullscreen behavior and performance regressions, and refresh `shots/final/` and measured tables.”
