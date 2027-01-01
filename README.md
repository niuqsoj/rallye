<div align="center">

# 🏁 RALLYE — Tarmac & Dirt

**A complete 3D point-to-point rally game built directly on WebGPU** — raw WebGPU + WGSL + TypeScript, no 3D engine.

[![CI](https://github.com/niuqsoj/rallye/actions/workflows/ci.yml/badge.svg)](https://github.com/niuqsoj/rallye/actions/workflows/ci.yml)
[![Play online](https://img.shields.io/badge/play%20online-niuqsoj.github.io%2Frallye-ff5a1f?style=flat-square)](https://niuqsoj.github.io/rallye/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![WebGPU](https://img.shields.io/badge/renderer-raw%20WebGPU%20%2B%20WGSL-ff5a1f?style=flat-square)](#graphics)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9%20strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](#project-layout)
[![Vite](https://img.shields.io/badge/Vite-7-646cff?style=flat-square&logo=vite&logoColor=white)](#play)
[![Verified](https://img.shields.io/badge/verified-Chrome%20159%20%C2%B7%20RTX%20305%20Ti-2ea44f?style=flat-square)](#verification)

[Play](#play) · [Controls](#controls) · [Stages](#stages) · [Cars](#cars) · [Graphics](#graphics) · [Physics](#physics) · [Verification](#verification) · [Gallery](#screenshot-gallery)

<a href="shots/final/title-fr.png"><img src="shots/final/title-fr.png" alt="RALLYE title screen (French)" width="880" /></a>

</div>

A complete 3D point-to-point rally game built **directly on WebGPU** (raw WebGPU + WGSL + TypeScript, no 3D engine). Three original stages — each playable by **day or night** — three original cars, a weighty simcade driving model with optional off-road/impact gamepad vibration, a full bilingual (English / Français) interface, time attack with local rival ghosts (best, previous bests and imported ghosts via shareable text codes), an automatic TV-style stage recap after each run, a three-round championship, and a spring-mounted plush nodding dog on the dashboard in cockpit view.

### ▶ [Play online now — niuqsoj.github.io/rallye](https://niuqsoj.github.io/rallye/)

Free in the browser. Requires a desktop browser with **WebGPU** (recent Chrome or Edge) and hardware acceleration; no install or account.

> [!NOTE]
> **Status:** complete single-player release, verified December 2026 in real Windows Chrome on an NVIDIA RTX 3050 Ti via WebGPU. See [Verification](#verification) for measurements and the one fullscreen-automation caveat.

| | | |
| :--- | :--- | :--- |
| 🏔️ **3 stages × day/night**<br/>Alpine tarmac · Nordic gravel · snow; pick day or night per circuit | 🚗 **3 cars**<br/>AWD · RWD · FWD, three liveries each | 📷 **3 cameras**<br/>Chase · bonnet · cockpit with a real cabin |
| 🏆 **Championship**<br/>Three rounds, cumulative time, Club / National / Elite | ⏱️ **Time Attack**<br/>Medals, sector splits, records, rival ghosts | 📸 **Photo Mode**<br/>Free camera, exposure, time of day, depth of field, shutter panning, film looks, hide car, local gallery |
| 🌍 **English / Français**<br/>Follows the browser, switchable and persisted | 🖥️ **Raw WebGPU + WGSL**<br/>No 3D engine, no WebGL fallback, no runtime network requests | ⛶ **Fullscreen**<br/>Title-bar toggle, `F` shortcut anywhere and Settings row |
| 🎉 **Roadside atmosphere**<br/>Cheering crowds, photographers, flags, 50 m flashes, procedural birds / crickets / wind / crowd yells; night keeps only the start/finish public | 🏔️ **Layered mountains**<br/>Domain-warped ridges, distant skyline and warped terrain textures | ♿ **Accessible UI & rumble**<br/>Keyboard focus, screen-reader labels, reduced-motion, off-road/impact gamepad vibration |
| 🪟 **Cockpit & nodding dog**<br/>Windscreen dust/spray/cracks, sweeping wipers, forest light rain and a spring-mounted plush nodding dog nodding with braking, corners, bumps and landings (two Settings toggles) | 🧭 **Road-ahead minimap**<br/>Heading-up local zoom that eases to the next corner and highlights it with a direction chevron | 🔇 **Stage ambience**<br/>Daytime bird calls, night crickets, gusting alpine/snow wind and nearby spectators yelling |
| 🎬 **Stage recap**<br/>Automatic 15–20 s TV-style montage for every finish: launch, best action, finish line, skip or rewatch | 👥 **Rival ghosts**<br/>Pick My best, a previous best or an imported rival in the garage; imported ghosts can drive any car | 🔗 **Shareable ghost codes**<br/>Compact `RLYG1.` text codes carry stage, car, livery, time, splits and trace — no backend |
| 🛞 **Tyre marks & road feel**<br/>Slip-driven rubber on tarmac, scuffed grooves on gravel and compressed tracks on snow; deterministic road bumps feed suspension, camera and mesh | 🧱 **Alpine tunnel**<br/>A 150 m stone-lined tunnel through a rocky hill on Col de l'Aigle, with portal facades, ceiling lamps, wall reflectors and dark-interior shading | ⏱️ **Checkpoint delta**<br/>Persistent lead/lag vs your saved best at 25 / 50 / 75% and the finish, green when faster and red when slower |

**Repository:** [github.com/niuqsoj/rallye](https://github.com/niuqsoj/rallye) · **License:** [MIT](LICENSE) · **Project docs:** [AGENTS.md](AGENTS.md) is the repository guide for coding agents (architecture, invariants, verification workflow). [PROMPT.md](PROMPT.md) is the complete product and engineering brief used to build and evolve the game.

---

<a id="play" name="play"></a>

## 🎮 Play

> [!IMPORTANT]
> Requires a desktop browser with **WebGPU** (recent Chrome or Edge) and hardware acceleration enabled. There is no WebGL fallback.

### Play online

**→ [niuqsoj.github.io/rallye](https://niuqsoj.github.io/rallye/)** — the production build is deployed to GitHub Pages on pushes to `main` by [`.github/workflows/ci.yml`](.github/workflows/ci.yml): one test/build job uploads the Pages artifact and a small deploy job publishes it, with no second install/test/build.

### Run locally

```bash
npm ci                 # reproducible install from package-lock.json (Node 22+)
npm run dev            # Vite dev server → http://localhost:5173/
npm test               # 15 Vitest files, 102 tests
# or build and serve the static site:
npm run build          # tsc --noEmit && vite build → dist/
npm run serve          # http://localhost:4173/
npm run serve -- 8092  # explicit port
npm run serve:auto     # starts at 8092 and takes the next free port if busy
```

On first launch the UI follows the browser language (French browsers get French, everyone else English). The language can be changed from the title bar (`FR`/`EN` chip) or Settings; the choice is persisted.

<a id="controls" name="controls"></a>

### 🎮 Controls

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
| Enter / exit fullscreen (any screen, including while driving) | `F` | Fullscreen button in menus/Settings* |
| Photo mode | Pause → Photo mode | D-pad move · A select · B back |
| Navigate menus / adjust controls | Tab / arrows + Enter | Left stick or D-pad move · A select · B back · Left/Right adjust sliders and selects |
| Photo camera / panel (gamepad) | — | Left stick fly · Right stick look · LT/RT down/up · D-pad focus and adjust · LB/RB switch tabs · X save · Y hide UI |
| Gallery (gamepad) | — | A open/select · B back · X download (lightbox) |
| Skip the stage recap | `Space` / `Enter` / `Esc` | Start, A or B on Skip |

\* Browser fullscreen and clipboard permissions still require a trusted user gesture; a controller-only request uses the existing graceful error path and may be refused.

**Xbox controller menus:** every menu screen and overlay — Title, Garage (cars, liveries, stages, day/night, difficulty, ghost controls, start), Pause, Settings, Results, Recap, ghost-code dialogs, Photo Mode and the gallery/lightbox/confirm dialogs — is reachable with a standard-mapping controller. D-pad/left stick moves focus spatially (rows/columns are preferred over diagonals), A activates or cycles, B closes the top layer/restores focus, Left/Right steps sliders and selects directly, and a context-sensitive prompt bar appears after the first controller input. In Pause, B resumes driving (quitting remains an explicit button). Photo Mode reserves the left/right sticks for flying and looking, using the D-pad for panel focus/adjustment; X saves and Y hides/shows the interface. Ghost-code import is the one free-text field: the dialog is navigable, but typing or pasting the long code still needs a keyboard. A Windows Chrome session with a physical Xbox pad should confirm real hardware; automated checks use the same input path via `__rallye.setTestPad`.

Keyboard bindings use physical key positions (`event.code`), so WASD layouts work as ZQSD on AZERTY keyboards. In automatic mode, holding the brake at a standstill selects reverse within about 0.2 s, then the brake pedal accelerates in reverse; pressing forward brakes back to near standstill and selects first. In manual mode, shift down from first at a standstill to select reverse, then use throttle.

On a supported gamepad, **vibration** (dual-rumble) is silent while driving on the road: it only rumbles when the car is **off the road**, plus a **single pulse** when hitting a tree or barrier. It can be switched on or off in **Settings → Driving → Gamepad vibration**. Rumble is active only while driving and stops when paused, in menus, Photo Mode, results or when switched off.

Outside active driving, `Esc` steps back: it closes Settings or a ghost-code dialog, leaves Photo mode back to the pause menu, and returns from the pause menu, garage or results screen to the main menu. In the pause menu, `P` (or gamepad Start) resumes driving and `Esc` quits to the main menu. After a finish, the automatic **stage recap** can be skipped with `Space`, `Enter`, `Esc` or gamepad Start; `F` still toggles fullscreen. Once the recap ends (or is skipped) the Results card takes focus, with **Watch recap** and **Share ghost code** buttons where applicable.

The race HUD includes a compact **road-ahead minimap** below the stage-progress bar, occupying half the width of the right-hand HUD column (right-aligned). It shows a heading-up, heading-local view of the road around the car and eases its look-ahead to frame the next real corner (entry through exit) with an orange ribbon and a left/right chevron; closer bends zoom in, distant bends fall back to a local straight window, and the finish diamond appears when it enters view. The car arrow sits near the bottom centre with its lane offset, and the remaining distance stays in kilometres.

**Checkpoint delta:** the timer shows your lead or lag against the saved best splits for the current stage and car at the 25 / 50 / 75% sector checkpoints and at the finish line. The delta stays visible next to the timer until the next checkpoint, turns green when you are faster than your best and red when you are slower; a first run with no saved best shows the neutral split time.

**Road bumps, tyre marks & Alpine tunnel:** all three stages have deterministic road-surface bumps shared by the physics raycasts, suspension, camera and 0.5 m road mesh — tarmac expansion joints and patches on Alpine, gravel washboard and ruts in the forest, lumpy crust and ice ridges on snow. Slipping wheels (wheelspin, lock-up, handbrake slides) leave capped ribbon tyre marks on all three surfaces: dark rubber on tarmac, dark scuffed grooves on gravel and blue-grey compressed tracks on snow; marks clear on stage start/retry and stay in place for Photo Mode. On **Col de l'Aigle** the road passes through a 150 m Alpine tunnel (s ~1104–1262) with stone portal facades, a curved concrete-lined vault, kerbs, ceiling lamps that cast warm pools of light, amber wall reflectors and a grass-topped rocky hill mesh; the walls are solid barriers, the interior is dark with direct sun and sky ambient suppressed inside, and tunnel lamps stay lit day and night. The tunnel is visual/scenery geometry added around the existing road — no centreline or benchmark changes.

**Wipers & light weather:** the three cars carry two pivoted wiper nodes (`wiper_0` driver side, `wiper_1` passenger side) split out of the trim mesh. Wipers park on the lower glass when dry (Alpine) and run automatically in rain/snow: the Nordic forest has steady **light rain / mist** (slanted rain streaks, windscreen beading, wet road sheen, extra tyre roost and a rain hiss) and the snow stage sweeps its wipers slowly to clear slush. Each out-and-back sweep clears the dust/spray and rain beads inside the swept arcs in the cockpit windscreen shader; wiped beads slowly return while parked, and a quiet motor/swish plays once per completed sweep. The stage header shows `Pluie légère` / `Light rain` on the forest. Wipers are frozen in Photo Mode and parked in menus; alpine stays dry with parked wipers.

**Cockpit windscreen:** in cockpit view the front canopy glass is drawn as a real depth-tested layer. A faint sky reflection and light road film keep the glass readable; stage dirt adds dust, lower-edge grime, spray specks and (on snow) slush. Hard barrier/tree impacts add up to three kinked crack chips outside the driver's central sightline, with a dark refraction halo and bright hairline; soft contacts, scrapes and landings do nothing, stage start/retry clears them, and leaving the cockpit/Photo Mode shows the normal exterior glass. **Settings → Driving → Windscreen dirt & cracks** turns the dirt/cracks off while keeping the clean film.

**Nodding dog:** every car has a classic tan plush dog on the passenger side of the dashboard, modelled in Blender as two pivoted GLB nodes (`nodding_dog_base` on the dash mount, `nodding_dog_head` with its pivot at the neck). It is rendered only from inside the player's cockpit (never in chase, bonnet, Photo Mode, recap, menus or ghosts): a soft plush body with cream muzzle/belly, dark floppy ears/nose/eyes, red collar and tongue, a chrome spring and magnet base, lit with the cabin fill. The head is driven by two damped springs — it nods forward under braking, leans back under acceleration, tilts out of corners, jolts on landings and hard impacts, and jitters subtly over road bumps from wheel-compression changes — and settles upright when stopped. Cosmetic only: no effect on physics, records or ghosts. **Settings → Driving → Nodding dog** (default on) hides it and is persisted.

<a id="accessibility" name="accessibility"></a>

### ♿ Accessibility

- **Language:** full English / Français UI with browser-language detection, persisted explicit choice, localized document title, meta description, canvas description, ARIA labels, banners and HUD labels. `<html lang>` updates on every switch.
- **Keyboard & focus:** every action is reachable from the keyboard with a visible orange focus ring, and from a standard gamepad through the menu-navigation layer. Focus moves into the pause card, Settings dialog, Photo Mode region, gallery dialog and results screen when they open, returns when they close, and is preserved across in-place re-renders (for example while adjusting a Settings slider). Background content is marked `inert` while Settings, the gallery or a ghost-code dialog is open; the controller also supports range sliders, selects, switches and confirmation dialogs.
- **Screen readers:** dialogs use `role="dialog"`, `aria-modal` and labelled headings; switches and segmented buttons expose `aria-checked` / `aria-pressed`; the toast uses `aria-live="polite"`; the 3D canvas has a localized description; errors use `role="alert"`.
- **Reduced motion:** `prefers-reduced-motion: reduce` removes UI transitions/animations and scales in-game camera shake to 15% of the selected setting.
- **Contrast:** `prefers-contrast: more` strengthens muted text and divider contrast.
- **Not yet covered:** touch-driving controls, remappable keys and full screen-reader play of the 3D driving loop.

<a id="photo-mode" name="photo-mode"></a>

### 📸 Photo mode

In **Photo mode**: `WASD` fly, `Q`/`E` down/up, `Shift` boost, drag the mouse to look, mouse wheel zoom/FOV, `H` hide the interface, `Enter` save a PNG, `Esc` return to pause. The gamepad flies with the left stick, looks with the right stick and moves up/down with the triggers while the D-pad operates the photo panel.

The **Light** tab has exposure compensation (−3…+3 EV in quarter stops), a photo-only time-of-day clock (00:00–23:45 with sunrise/sunset transitions blended from each circuit's existing day/night rigs) and six procedural film looks (Neutral, Warm film, Cool slate, Vivid, Matte, Mono). The **Lens** tab has focal length, depth of field (toggle, focus distance, blur strength, **Focus on car**), and shutter-speed panning (off, 1/1000…1/15 s): a depth-aware post effect that keeps the car sharp and streaks the background along the car's travel direction using the speed captured when Photo Mode opened. The **Scene** tab hides the car (including its shadow, car lights and spray/dust particles), hides the interface and resets the photo settings. Photo settings never change race physics, records, ghosts or the garage's saved day/night choice, and everything is restored on exit.

Photo-mode PNGs are rendered through a dedicated resolve pass (depth of field, synthetic panning, exposure, filter, then the existing bloom/grade) and read back from the actual LDR buffer (not a DOM screenshot). The image never contains the interface. **Save PNG** downloads the file and adds it to a local **gallery** (last 12 shots / 48 MB, IndexedDB database `rallye-gallery`): thumbnails, lightbox, PNG download, delete with confirmation, clear all with confirmation, and a shot count on the Title screen. The gallery is local to the browser; no network requests. Each entry records stage, car, resolution, exposure, clock, filter and shutter.

---

<a id="what-is-in-the-game" name="what-is-in-the-game"></a>

## 🗺️ What is in the game

<a id="stages" name="stages"></a>

### 🏔️ Stages

| # | Stage | Surface / mood | Length | Notes |
| --- | --- | --- | --- | --- |
| 01 | **Col de l'Aigle** | Alpine tarmac, golden hour | ~3.5 km | Switchbacks, damp patches and reflective puddles, stone walls and guardrails |
| 02 | **Forêt des Brumes** / Mistwood Forest | Nordic gravel, misty morning | ~3.8 km | Dense pines and birches, crests and jumps, dust and gravel roost |
| 03 | **Nuit de Givre** / Frostfall Pass | Blue-hour snow and ice | ~3.3 km | Packed snow, ice patches, wooden fences, snow poles, headlights, snowfall, frozen spray |

| <img src="shots/final/race-alpine-ultra.png" alt="Col de l'Aigle on alpine tarmac at golden hour" width="270" /> | <img src="shots/final/race-forest-fr.png" alt="Forêt des Brumes on Nordic gravel in mist" width="270" /> | <img src="shots/final/race-snow-fr.png" alt="Nuit de Givre on snow at blue hour" width="270" /> |
| :---: | :---: | :---: |
| **01 · Col de l'Aigle** — alpine tarmac, golden hour | **02 · Forêt des Brumes** — Nordic gravel, misty morning | **03 · Nuit de Givre** — blue-hour snow and ice |

Every stage is generated deterministically from a curvature/elevation recipe into a continuous centreline with terrain cut/fill, barriers, chalets, gantries, sponsor flags, trees, rocks, grass, snow poles, physics colliders, a heightfield and automatic pacenotes. Crowds line the start and finish gantries (both sides, with photographers holding black cameras) and barrier sections along the corners, together with waving flags, camera flashes and crowd ambience/cheer audio. A flash always belongs to a photographer holding a visible black camera pointed at the road. Worlds are cached in memory after their first load.

**Day / night per circuit:** in the garage (Time Attack and Championship) every circuit has a **Day / Night** pill next to its stage card. The choice applies to the selected circuit, persists in `settings` (`rallye.settings.v1`), and immediately updates the live garage/title backdrop as well as that circuit's race. Night variants swap the sun for cool moonlight (soft directional shadows), drop to a deep starry sky with a visible moon disc, dim clouds and skyline snow caps, turn on car headlights (with a wider, softer-falloff beam for the night), brighten the HUD **Lights** cue, and extend to the cabin fill lighting so the cockpit stays readable without looking daylight-bright. **At night there is no public along the road:** roadside route crowds, their flashes and crowd ambience are hidden, and only the spectators at the start and finish ends of the circuit remain (with matching crowd audio around those two zones). The snow stage's default "day" is its original blue-hour look; its Night mode is a deeper winter night. Day/night is visual only: surface grip, benchmarks, records and ghosts are identical.

<a id="cars" name="cars"></a>

### 🚗 Cars

All three cars are original fictional designs, modelled procedurally in Blender and exported as GLB (separate body, glass, interior, lamps, steering wheel, two pivoted windscreen wipers `wiper_0`/`wiper_1`, two pivoted dashboard nodding-dog nodes `nodding_dog_base`/`nodding_dog_head` and four independently rotating/steering wheels):

| Car | Layout | Power | Weight | Character |
| --- | --- | --- | --- | --- |
| **Aigle R4** | AWD turbo, 6-speed | 310 hp | 1230 kg | Wide-body all-rounder, planted and forgiving |
| **Nord 73** | RWD classic, 5-speed | 225 hp | 1080 kg | Loose-tail seventies coupé |
| **Vif S2** | FWD hot hatch, 6-speed | 265 hp | 1050 kg | Light, eager, handbrake-friendly |

| <img src="shots/models/aigle_r4_front.png" alt="Aigle R4 — Blender preview render" width="260" /> | <img src="shots/models/nord_73_front.png" alt="Nord 73 — Blender preview render" width="260" /> | <img src="shots/models/vif_s2_front.png" alt="Vif S2 — Blender preview render" width="260" /> |
| :---: | :---: | :---: |
| **Aigle R4** | **Nord 73** | **Vif S2** |

*Blender preview renders — front views above; rear views in [`shots/models/`](shots/models/) (`aigle_r4_rear.png`, `nord_73_rear.png`, `vif_s2_rear.png`).*

Each car has three period-inspired liveries; dirt or snow builds up on the bodywork while driving.

**Model frame & grounding**

- The physics chassis origin (`Vehicle.p`) sits at the suspension hardpoints, ~0.52–0.55 m above the road at rest, while the GLBs use a ground-origin model frame.
- `Vehicle.visualPose()` converts physics poses into that model frame and adds per-wheel visual suspension travel (`rawComp − nominal static compression`), so the body follows heave/pitch/roll and each tyre stays on its contact patch — on the road, in the title/garage (which sits in the road plane) and in ghost playback.
- The camera and headlights consume the same model-frame pose.

**First-person views**

- Each car carries first-person anchors (`CarDef.views`: driver eye in the cabin, bonnet point ahead of the windscreen base).
- **Cockpit view** renders the real cabin: the hulls are opened over the cabin in Blender with interior-material inner walls, a real headliner and A/C-pillar trims (no runtime mesh cut); own glass is skipped so the dashboard, gauges, seats and floor are visible, cabin materials get a softened-sun + bounced-light fill, and the steering wheel turns about its tilted column axis (angle derived from the steering-wheel mesh).
- **Bonnet view** sits just above the hood looking ahead.
- **Interior rear-view mirror** — `views.mirror` anchors the glass centre at the centreline under the windscreen header on each car. While driving in cockpit view the renderer draws a rounded dark bezel, stem and mirror glass; a dedicated rear-facing camera at the mirror (26° vertical FOV, 650 m far) renders the scene behind into a fixed 512×144 HDR target (own car hidden, ghost and weather visible, shadows off) and the glass samples it horizontally flipped like a real mirror. Chase, bonnet and Photo mode never show the mirror, and the exterior door mirrors remain static.
- **Nodding dog** — a classic tan plush dog sits on the passenger side of each dashboard (`nodding_dog_base` mesh local to its dash pivot, `nodding_dog_head` local to the neck pivot). It is drawn only for the player's car in cockpit view with the cabin material lift/fill (matte `plush` kind for fur/cream/dark/collar, chrome spring/magnet), is excluded from ghosts/shadows/the mirror pass, and the head rotates about its neck from the pure spring-damper state in `src/noddingDog.ts` (`RenderCar.noddingDog = { nod, tilt }`). **Settings → Driving → Nodding dog** hides it (default on, persisted).
- Both first-person views and the mirror use a stabilised mount: the view turns with the car but never pans with steering input or sways with suspension roll/pitch, and a small driving-load camera shake (scaled by the existing Camera shake setting; zero disables it) adds lateral-g, acceleration and slide feedback.

<a id="modes-and-progression" name="modes-and-progression"></a>

### 🏆 Modes and progression

- **Championship** — all three stages back-to-back, cumulative time, three rival benchmarks (Club / National / Elite), saved progress between rounds and a **Resume championship** card on the title screen. Final medals are gold / silver / bronze against the cumulative benchmark totals: **Club 12:44, National 11:15, Elite 9:57** (exact seconds in `src/config.ts`).
- **Time Attack** — any stage and car, medals against stage benchmarks, three sector splits with deltas against your best run, local records, and a **rival ghost** system: the locally saved best run for each stage + car pair is the default, every replaced personal best is archived (up to 8 per stage + car) for later selection, and imported ghosts can be raced on their stage with any player car. Ghosts live in IndexedDB.
- **Stage recap** — the finished run is recorded in memory at 30 Hz (grounded pose, suspension travel, steering, per-wheel spin, throttle/brake/steer/handbrake/gear and collision/landing/reset markers). A deterministic highlight planner picks 15–20 s of launch, strongest action and finish-line clips (resets are never included); a dedicated replay camera cuts between trackside telephoto, low pass, elevated orbit, chase and finish-gantry shots with letterboxed RALLYE TV graphics, live weather, lights and replay-driven engine/crowd audio. It auto-plays after the coast-down on Results unless **Settings → Driving → Auto stage recap** is off; **Watch recap** on Results replays it, and **Skip recap** / `Space` / `Enter` / `Esc` ends it. Reduced-motion mode uses one continuous camera per clip. The recap is presentation only; it does not alter physics, records or ghosts.
- **Photo Mode** — pause during a race, fly a free camera, drag with the mouse (or right stick) to aim, zoom FOV, adjust exposure, a photo-only time-of-day clock, depth of field, shutter-speed panning, film looks and a hide-car toggle, then save a PNG of the resolved frame into a small persistent local gallery.

Stage benchmarks (gold / silver / bronze):

| Stage | Gold | Silver | Bronze |
| --- | --- | --- | --- |
| Col de l'Aigle | 02:56.00 | 03:18.00 | 03:44.00 |
| Forêt des Brumes | 03:16.00 | 03:42.00 | 04:10.00 |
| Nuit de Givre | 03:45.00 | 04:15.00 | 04:50.00 |

**Settings:** language, fullscreen, graphics quality (Low / Balanced / High / Ultra), dynamic resolution, FOV, camera shake, gearbox (automatic / manual sequential), default camera, windscreen dirt & cracks on/off, nodding dog on/off, ghost toggle, automatic stage recap on/off, gamepad vibration on/off and three audio volumes; each circuit's day/night choice is made in the garage and kept with the settings. The garage ghost panel adds a rival picker (My best, previous bests for this car, imported ghosts for this stage) plus **Export code**, **Import code** and **Delete** for archived/imported entries. **Share ghost code** on Results exports the newly saved best through the same dialog. Settings, records and championship progress persist in `localStorage`; best ghosts live in the `ghosts` store and archived/imported rivals in the `runs` store of the `rallye-ghosts` IndexedDB database (v2); saved photo shots and thumbnails live in the separate `rallye-gallery` IndexedDB database (capped at 12 shots / 48 MB, oldest evicted first). Photo effects are session-only and never written to settings.

**Shareable ghost codes:** `Export code` turns a saved ghost into a versioned `RLYG1.` text string (base64url binary with quantised samples, CRC32, raw DEFLATE when `CompressionStream` is available and an uncompressed fallback). A typical alpine best run is about 56 KB of text. Pasting the code into **Import code** validates format, checksum, stage/car/livery, time, splits and sample count, stores it as an imported rival and preselects it for that stage with the current car. Imports never write records, medals, championship progress or best slots; re-importing the same trace is idempotent. Codes are not signed — they are a convenient share format, not a competitive anti-cheat format. Car and livery are part of the ghost, so the code doubles as the setup.

---

<a id="graphics" name="graphics"></a>

## ✨ Graphics (raw WebGPU / WGSL)

- **HDR pipeline:** `rgba16float` colour + normal/roughness buffer + `depth32float`, forward PBR shading (metallic/roughness, clearcoat car paint), procedural atmosphere and analytic sky environment lighting.
- **Three-cascade cascaded shadow maps:** 2048² per cascade on High, 3072² on Ultra, light-space fitted and texel-snapped, 3×3 PCF comparison sampling with cascade blending; terrain, road, props, trees, rocks and cars cast shadows.
- **Screen-space reflections** (High / Ultra): ray marching against the depth buffer, weighted by the roughness buffer — puddles, wet tarmac, icy ruts and car paint reflect the scene.
- **Procedural sky & night lighting:** zenith/horizon/ground gradient, sun/moon disc and multi-lobe glow, animated fbm cloud deck, atmospheric horizon haze, stars, a violet dusk for the snow stage, and layered distant mountain silhouettes with sun-side shading and ragged snow caps. Per-circuit night environments use cool dim moonlight, deep navy skies with stars, dimmed clouds/snow caps and exposure tuned for a genuinely dark scene; headlights use a focused spot cone with soft distance falloff, and gamepad/tail lamps, chalet windows and gantry lamps glow against the dark.
- **Procedural terrain & cliffs:** least-squares elevation trend fitted to the stage centreline, domain-warped multi-octave relief with two blended ridged mountain families on a **384-cell heightfield** (148k vertices), cut/fill blended to the heightfield, overlapping switchback shelves cross-faded at the nearest-sample boundary so stacked road legs form a sloped rocky embankment instead of a vertical seam, and a cliff-relief pass that carves warped strata ledges, buttresses, erosion flutes, fractured faces and small undulation into steep walls outside the road corridor. Terrain textures use a **five-layer** array (grass, earth, stratified rock, snow, fractured cliff rock) with warped/rotated dual-scale crops, triplanar-style cliff projection weighted by face normal (no diagonal stretching or vertical streaks on X/Z walls), two rock families blended by region, world-space strata bands, fissure/crevice darkening, sparse mineral streaks, lichen patches, cleaner steep-slope rock masking, ragged snow line, regional tints and cliff-aware two-scale normal perturbation with strata-ledged tilt.
- **Roads:** spline ribbon with banked cross-section and textured shoulders:
  - **tarmac** — aggregate, cracks, wet sheen, ruts and smooth reflective puddles;
  - **gravel** — pebbles, compacted wheel tracks and dusty edges;
  - **snow** — packed snow, darker compacted wheel tracks, glossy blue ice and bright banks;
  - **irregular road borders (#16)** — 15 lateral columns extend the shoulders to 2.35× half-width with noise-driven lateral erosion that varies independently on each side; the outer skirt dips below the heightfield so terrain pokes through irregularly, while the road core columns match the banked physics plane plus the deterministic bump field. The road shader warps and feathers the edge with multi-scale noise and blends the shoulder into stage-coloured ground-cover patches, breaking the straight frontier between road and landscape;
  - **bumpy surface & Alpine tunnel** — the road mesh is subdivided to 0.5 m rows so the stage bump field is visible and matches `Track.surfaceAt`; the Alpine tunnel adds a procedural stone portal/canopy, curved lining, kerbs, amber reflectors, ceiling lamp fixtures, and a terrain-shader rocky mound over the tunnel that keeps the heightfield untouched;
  - painted checkered start/finish bands.
- **Tyre marks:** a dedicated premultiplied ribbon pipeline (`src/skidmarks.ts`, `skid.wgsl`, 4000-segment ring buffer) draws soft-edged slip marks emitted per grounded wheel from the existing slip/contact telemetry, with surface-specific width, colour and opacity; drawn in both main and mirror scene passes after the road.
- **Vegetation and props:** instanced snow-dusted pines, autumn birches, boulders and wind-animated grass; guardrails, stone walls, wooden fences, snow poles, chalets with emissive windows, lit start/finish gantries and sponsor flags using a runtime-drawn, localised banner atlas.
- **Crowds, photographers & atmosphere:** instanced low-poly spectators in four poses with per-instance outfits, bobbing and arm-wave animation — idle, one arm raised, both arms raised, and photographers holding a **black camera** up to their face; dedicated start/finish spectators stand on both sides of the circuit ends in addition to barrier crowds along the route. Waving two-tone fan flags; strong additive camera-flash billboards with bloom that fire only when the player's car is within 50 m (fading out between 40 m and 50 m) and are dimmed at distance, emitted from the photographers' cameras. Night renders only the start/finish spectators and their flashes (`crowd` sets tagged `ends`; `flashesEnds`), hiding the along-road public and gating the ambience bed to the start/finish zones; cheer swells still fire on launch, crowd passes and stage finish. Textures, models and audio are all generated locally.
- **Particles and weather:** soft billboard pools for gravel roost, dust plumes, snow spray, tyre smoke, wet-road mist, landing bursts and chips; world-anchored snowfall, sunlit dust motes and **light-rain streaks** wrapped around the camera, so particles stream past opposite to the car's motion (relative velocity = wind drift − camera velocity) and fly faster the quicker the car drives. The forest rain also adds pale tyre rooster-tail mist, raises road wetness sheen and thickens mist; dry alpine keeps snow/dust/rain counts at zero, and snow keeps its flakes.
- **Post-processing:** soft-threshold bloom (four-level downsample/upsample chain), SSR composite, ACES tonemap, gamma, saturation/contrast/warmth grading, cool shadow tint, vignette, speed-based radial blur, film grain and a final FXAA pass.
- **Adaptive quality:** four presets plus dynamic internal resolution. A slow window shrinks the scale after two consecutive readings below ~52 fps; three consecutive readings above ~58 fps raise it by 0.05 (within preset bounds). The render targets clamp at ~5.2M internal pixels.
- **UI:** HTML/CSS overlay (crisp at any DPR) with self-hosted Barlow Condensed / Barlow / IBM Plex Mono fonts, live 3D stage backdrops behind title/garage/results cards, and a full HUD (timer, progress, sector label, heading-up road-ahead minimap that zooms to the next corner with an accent ribbon, direction badge, live car/lane marker and remaining kilometres, co-driver pacenotes, speed/gear/RPM, countdown, finish banner).

---

<a id="physics" name="physics"></a>

## 🏎️ Physics

The vehicle simulation is pure TypeScript (`src/physics.ts`), deterministic at a fixed **120 Hz** tick with two **240 Hz** substeps, independent of rendering, and exercised headlessly by Vitest.

- Rigid chassis with quaternion orientation, diagonal inertia tensor and world-space impulse collisions.
- Four-wheel ray-cast suspension against the exact road/heightfield surface used by rendering (including the stage's deterministic bumps and normal perturbation): springs, dampers, bump stops, anti-roll bars and static weight distribution (FWD nose-heavy, RWD rear-biased).
- Combined-slip, normalised Pacejka-style tyres with slip ratio, slip angle, load sensitivity and friction ellipse; per-surface peak slip and friction (tarmac > wet tarmac > gravel > snow/ice > shoulder > off-road).
- AWD / RWD / FWD drivetrains: torque curves, turbo spool, clutch slip, automatic or sequential manual gearbox, quick automatic reverse (the brake pedal revs and drives in R; the gearbox revs from the active reverse throttle), engine braking, viscous limited-slip differentials, ABS-style brake modulation, per-wheel traction control capped by wheel load, and a locked-rear handbrake.
- Lively rally balance: faster steering lock/countersteer, a more eager mid-speed rack, lower yaw inertia, per-car rear lateral grip (`rearGrip`) and drive-torque headroom (`tractionCap`) so Aigle and Vif rotate under power or lift-off while Nord stays the loosest; snow only applies part of those biases so it stays recoverable. Stronger slip cuts for tyre smoke, gravel roost, snow spray and surface audio make slides easier to read.
- Aerodynamic drag and downforce, low-speed lateral damping and a raised lateral force application point (roll-centre approximation) for expressive but stable body roll.
- Collisions with guardrails / walls / fences, spatial-hashed tree and rock colliders, chassis underside contacts for jumps and rollovers, automatic off-road and rollover recovery, and manual reset.
- Surface-aware particles and audio driven from the same wheel telemetry.

Automated scenarios in `tests/physics.test.ts` cover acceleration and shifting for all three cars, 100–0 km/h braking distance, eager turn-in with rear slip under mid-corner throttle, constant-steering stability, handbrake rotation, surface grip ordering (≈1.10 g tarmac, ≈0.92 g gravel, ≈0.54 g snow), prompt automatic/manual reverse and forward transition, settling on a real generated stage, and model-frame grounding (model root on the road at rest, every rendered tyre bottom within 8 mm of the flat road while braking and cornering, with per-wheel suspension travel spread; ghost `modelPose` conversion). `tests/autopilot.test.ts` drives all nine stage/car combinations with a pure-pursuit + curvature-braking autopilot (`src/autopilot.ts`, with yaw countersteer, hysteresis slip-throttle control and unstick recovery) and asserts every run: all nine finish (about 198–211 s alpine, 221–233 s forest, 325–345 s snow — snow is deliberately conservative) with no off-road time and one initial reset event.

---

<a id="audio" name="audio"></a>

## 🔊 Audio

Fully procedural Web Audio (`src/audio.ts`): layered saw/square engine harmonics + sub oscillator, rpm/load-dependent low-pass, intake/exhaust pulse noise, turbo whistle, tyre/surface noise that changes between tarmac, gravel and snow and rises with slip, wind, gear-shift and blow-off bursts, collision/landing thumps, countdown beeps, finish chime, a quiet generative pad, plus a two-layer roadside crowd ambience bed (swells near barriers, start and finish) and filtered-noise `crowdCheer` swells on GO, crowd passes and stage finish. **Stage ambience** layers on top from `ambientProfile(stage, night)`: a slow gusting environmental wind bed (strongest on snow, moderate on alpine, gentle in forest), scheduled synthesized bird phrases by day on alpine/forest (rare on snow, none at night), sparse soft cricket trills on alpine/forest nights, and formant-filtered spectator yells near crowds scaled by `crowdLevel`; see `Game.audio.ambienceDebug()` for live state/counters. A `weatherProfile(stage, night)` light-rain layer adds a soft band-passed rain hiss on the forest (silent on dry/snow stages), and each completed wiper sweep triggers a quiet motor hum/blade swish. Audio starts after the first user gesture (browser autoplay policy); master, SFX and music volumes are persisted. Engine and effects are silenced in menus, paused to 18% under the pause overlay, and music ducks during a race.

---

<a id="project-layout" name="project-layout"></a>

## 🗂️ Project layout

```
index.html                 app shell + initial boot screen
src/main.ts                boot sequence, car/asset loading, fatal-error UI
src/game.ts                game state machine, race/replay recording, recap + rival ghosts/records, photo mode, test API
src/replay.ts              pure 30 Hz replay recorder, sampling/interpolation, recap highlight planner and playback clock
src/ghostCode.ts           pure shareable ghost code codec (quantisation, base64url, CRC32, deflate/fallback)
src/results.ts             pure championship/results helpers (medals, targets, snapshots, totals, builders)
src/skidmarks.ts           pure ring-buffer tyre-mark ribbons from per-wheel slip/contact telemetry (tarmac, gravel, snow)
src/photo.ts               pure photo look/settings model, clamps, 24 h photo-only environment blend and gallery helpers
src/gamepadNav.ts          pure controller focus navigation geometry, hold-repeat timing, slider/select stepping
src/ui.ts / src/style.css  DOM UI, HUD, compact road-ahead minimap, checkpoint delta, menus, settings, photo panel, local gallery, ghost picker/code dialog, TV recap overlay, results, localisation, focus/gamepad navigation, ARIA, reduced-motion/high-contrast rules
src/i18n.ts                complete English / French dictionary
src/storage.ts             settings, records, championship, IndexedDB ghosts (best slots + archived/imported rival runs v2) and local photo gallery (separate DB, 12-shot / 48 MB cap, oldest-first eviction)
src/input.ts               keyboard + gamepad mapping, photo controls, rumble actuator plumbing
src/rumble.ts              pure off-road/impact → dual-rumble mapping with one-pulse collision latch
src/windshield.ts          pure cockpit windscreen damage state: hard-hit threshold, cooldown latch, sightline-safe chip placement, 3-chip cap
src/wipers.ts              pure light-weather profiles + automatic wiper controller (sweep/park cycles, signed angles, cleared arcs, wipe age)
src/noddingDog.ts          pure spring-damper cockpit nodding-dog model (nod/tilt, acceleration response, bump/landing/collision impulses, clamped angles, fixed substeps)
src/audio.ts               WebAudio synthesis engine + stage ambience profiles (wind, birds, crickets, crowd yells) + rain hiss/wiper swish
src/config.ts              car/stage/quality/environment definitions, night environments, per-car windscreen bounds and benchmarks
src/track.ts               deterministic stage generation, heightfield, surface queries, barriers, pacenotes
src/world.ts / src/geometry.ts  terrain/road meshes (384-cell cliff-sculpted terrain, ragged 15-column road border with under-terrain shoulder skirt), procedural trees/rocks/grass, crowd poses incl. black-camera photographers, start/finish and barrier crowds, night end-only sets, flashes, flags, guardrails, chalets, gantries, banner atlas meshes
src/physics.ts             vehicle dynamics
src/autopilot.ts           verification/demo driver with unstick recovery
src/render/renderer.ts     WebGPU device, layouts, pipelines (crowd, flashes, cockpit windscreen, photo resolve), passes, frame-uniform tail for windscreen impacts, cockpit-only nodding-dog draw/head transform, readback, adaptive-resolution target manager
src/render/camera.ts       chase / bonnet / cockpit rig, stabilised first-person mount, dynamic shake, rear-view mirror camera
src/render/replayCamera.ts cinematic recap cameras: trackside telephoto, low pass, elevated orbit, chase and finish pan
src/render/particles.ts    particle pool
src/render/shaders/*.wgsl  WGSL modules (21 files: common, sky, terrain, road, prop, crowd, flash, car, mirror, particles, weather, shadow, SSR, bloom, composite, photo resolve, FXAA)
src/gpu/textures.ts        procedural texture layers, mip generation, banner atlas drawing
src/gpu/gltf.ts            minimal GLB parser/loader + procedural fallback car; pivoted wheel/wiper/steering/nodding-dog roles and matte plush material kind
public/models/*.glb        original Blender-authored cars (+ cars.json contract metadata)
assets_src/blender/        generator scripts, .blend sources and GLB inspector for the cars
tests/                     Vitest suites (102 tests in 15 files: physics, track/world incl. crowds/photographers/flashes/night ends, cliff relief/road alignment, road bumps + Alpine tunnel metadata + terrain mound, tileable rock layers, autopilot, glTF, camera/cabin, day/night + off-road/collision rumble + ambience profiles, cockpit windscreen damage/config/mesh fit, light-weather/wiper controller + pivoted wiper GLB geometry, nodding-dog spring dynamics + dashboard GLB geometry, tyre-mark ribbon state, replay recorder/highlight planner/recap camera, ghost-code round-trip/validation/picker rules, photo settings/environment/gallery eviction, gamepad focus navigation/repeat/stepping, results/championship + translations) + helpers
.github/workflows/ci.yml     unified CI + Pages: one Node 22 job runs npm ci → npm test → npm run build and uploads dist/ on main; a small deploy job publishes it to niuqsoj.github.io/rallye/ (docs-only pushes ignored, superseded runs cancelled)
tools/serve.mjs            production static server (dist/, optional port, --auto)
shots/final/               curated verification screenshots (see gallery below)
shots/models/              Blender preview renders of the three cars
AGENTS.md                  repository guide for coding agents
PROMPT.md                  full product + engineering build brief
LICENSE                    MIT license
```

Total car geometry is ~166k triangles across the three GLBs (53–57k each, wheels ~5k each; the Blender cabin pass added the inner hull walls, headliner and pillar trims, and the nodding-dog pass adds ~4.6k triangles per car for the plush body and spring-mounted head). `dist/` and `node_modules/` are git-ignored; run a build before serving. The curated PNGs under `shots/final/` and `shots/models/` are tracked so the README gallery renders on GitHub, while other files under `shots/` are ignored. The single workflow `.github/workflows/ci.yml` runs `npm ci`, `npm test` and `npm run build` once on Node 22 for pushes to `main` and pull requests. On `main` that same build job uploads the Pages artifact and a separate lightweight deploy job publishes it to [niuqsoj.github.io/rallye](https://niuqsoj.github.io/rallye/) — there is no second install/test/build. Documentation/gallery-only changes (`**.md`, `shots/**`, `LICENSE`, `.gitignore`, `.gitattributes`) are skipped by the path filters; superseded runs on the same ref are cancelled; jobs have 15/10-minute timeouts and the Pages artifact is kept for one day. Manual `workflow_dispatch` bypasses the filters for a redeploy. The Vite build uses `base: './'` and loads models from `./models/`, so it works unchanged under the `/rallye/` subpath.

---

<a id="verification" name="verification"></a>

## ✅ Verification

<a id="automated-tests-and-build" name="automated-tests-and-build"></a>

### 🧪 Automated tests and build

- `npm ci` — clean install from the synchronized `package-lock.json` passes; runtime dependencies are only the self-hosted Fontsource packages, with zero production audit findings.
- `npm test` — **15 files, 102 tests, all passing** (Vitest): `noddingDog.test.ts` (9 tests: upright rest, braking/acceleration/cornering signs and bounded angles, strong static lean plus lively step-response overshoot, spring ring-down back to rest, landing/collision kicks under extreme repeated impulses, frame-rate independence/determinism, bump excitation from wheel-compression changes with initial priming, bad-input sanitising/reset, and per-car GLB checks for the pivoted `nodding_dog_base`/`nodding_dog_head` nodes, plush materials, dashboard pivots and bounds), `photo.test.ts` (8 tests: photo-setting clamps/defaults/shutter snapping, daylight curve, day/night rig endpoints for every stage, warm twilight blend, finite environment, gallery count/byte eviction policy), `gamepadNav.test.ts` (9 tests: spatial up/down/left/right selection, row/column preference over diagonals, repeat delay/cadence, slider stepping/clamping, select cycling, stick deadzone/direction), `physics.test.ts` (10 tests, including eager turn-in/rear slip, prompt automatic/manual reverse and model-frame grounding), `track.test.ts` (3 tests: builds all three worlds and asserts start/finish + route crowds, black-camera photographers matching flash points, night end-only crowd/flash subsets, the photographer mesh, irregular wandering road-border shoulders with an under-terrain outer skirt and 0.5 m road rows whose core columns match the banked plane + bump field/normals, per-stage bump presence and determinism, the Alpine tunnel metadata/wall spans/terrain mound merge; a 384-cell heightfield with steep cliff cells and road-centre height accuracy; and five tileable terrain texture layers with distinct strata/cliff rock), `skidmarks.test.ts` (3 tests: slip/grounded gating, airborne/off-road trail breaks, surface-specific colours, 4000-segment ring wrap, clear/reset/teleport), `autopilot.test.ts` (all nine stage/car combinations, asserting finish, zero off-road and one initial reset), `gltf.test.ts` (GLB integrity), `camera.test.ts` (5 tests: per-car eye/bonnet/mirror anchors, steering-column axis, open hull with real headliner and no runtime cut buffer, stabilised fixed straight-ahead mount, bounded dynamic shake disabled at 0, rear-view mirror camera), `features.test.ts` (7 tests: dark readable night environments for all three circuits; rumble silent on-road, off-road speed/roughness scaling, collision threshold/burst, one pulse per contact latch and 0..1 clamping; stage ambience profiles for day/night birds, crickets, wind and voices), `windshield.test.ts` (4 tests: hard-hit threshold/strength scaling/cooldown latch, three-chip cap + sightline/spacing constraints across all cars and deterministic reset, plus config bounds matching the parsed GLB windscreen band and rejecting side glass), `wipers.test.ts` (6 tests: forest rain / snow auto / alpine dry weather profiles; wiper controller sweep/park timing, signed limits, full cleared arcs and timestep independence; one completion per sweep; per-car GLB checks for `wiper_0`/`wiper_1` role, pivot, outward plane-normal axis, rest direction and sweep signs) and `results.test.ts` (10 tests: stage/final medal boundaries, tie-tolerant new-best, championship targets/totals, immutable progress/snapshot cloning, results builders, EN/FR non-empty copy + matching placeholders and literal `t('key')` coverage), `replay.test.ts` (14 tests: monotonic recorder + finish event, sample interpolation/clamping, 15–20 s ordered start/action×2/finish montage, short-run full replay, fastest/slippiest window selection, reset exclusion, 20 s cap, reduced-motion single-shot clips, playback clock clip/shot transitions, camera validity/ground clearance/car clearance/looks-at-car for all five shot kinds, static vs moving cameras and deterministic plans) and `ghostCode.test.ts` (12 tests: base64url/CRC helpers, compressed + uncompressed round-trip with position/steer/speed/quaternion error bounds, whitespace tolerance, compact 4-minute code size, unsupported decompressor, checksum/format/version/field-range rejections, malformed-record refusal, EN/FR dynamic copy, and rival picker matching/fallback rules). Runs in ~50 s locally; the autopilot suite (~48 s) is the slowest.
- `npm run build` — `tsc --noEmit` + Vite production build, passing; output in `dist/` (~5.6 MB including the three car GLBs and local fonts; ~403.2 KB JS / 130.6 KB gzip, ~63.0 KB CSS / 11.3 KB gzip).
- **GitHub Actions CI + Pages** (`.github/workflows/ci.yml`, unified) runs one `test-and-build` job on Node 22 for pushes to `main` and pull requests, with docs/gallery path filters, superseded-run cancellation and timeouts. On pushes to `main` (or manual dispatch on `main`) it uploads `dist/` as the Pages artifact and a small `deploy` job publishes it; PRs never upload or deploy. The initial separate CI push passed in 43 s (run `52586118987`) and the first Pages deploy was run `52605432159`. The live site [niuqsoj.github.io/rallye](https://niuqsoj.github.io/rallye/) was checked in real Windows Chrome 159 (NVIDIA Ampere, `software: false`): the title screen went live (`window.__rallye.ready`), all requests returned 200 from the `/rallye/` subpath (JS/CSS, fonts, the three `models/*.glb`), and the only console message was the known `powerPreference` warning.
- The production build was served with `node tools/serve.mjs` on free local ports (`8092` and `8103` in the earlier full pass, `8117` for the cabin/handling and issues #7–#9 + accessibility passes when the first two were occupied by other projects).

<a id="real-browser-verification" name="real-browser-verification"></a>

### 🌐 Real-browser verification

Verified in Windows **Chrome 159** through the global `chrome-devtools` MCP server / `wsl-chrome-bridge` with a real **NVIDIA Ampere** adapter (`vendor: nvidia`, `architecture: ampere`, `software: false`), following the `chrome-webgpu-verify` workflow. No page exceptions and no WebGPU validation errors; the only console message is Chrome's known `powerPreference` warning on Windows.

**Latest pass — nodding dog (branch `nodding_dog`, served at `http://localhost:8160/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`, 1368×770 viewport at 1.25 DPR):**

- **Asset & runtime:** `rlib.py` gained `add_ellipsoid`, `make_dog_materials` and `build_nodding_dog` (classic tan fur, cream muzzle/belly, dark floppy ears/nose/eyes, red collar/tongue, chrome spring + magnet base); all three cars were rebuilt with `RENDER=0` and export top-level pivot-local `nodding_dog_base` (dashboard mount) and `nodding_dog_head` (neck pivot) nodes plus `dog_fur`/`dog_cream`/`dog_dark`/`dog_collar` materials. `inspect_glb.py` validates both nodes and records `noddingDog` metadata (pivots + bbox) in `cars.json`; `gltf.ts` recognises the roles and matte `plush` material kind; `renderer.ts` draws the dog only for the player's car in cockpit view with cabin lift/fill, rotating the head about its pivot from `RenderCar.noddingDog`. Verified in cockpit screenshots on Aigle, Nord and Vif day, Aigle at night (EN), and at a 4:3 viewport (1026×770): the dog sits on the passenger side of the dash, fully in frame, clear of the road sightline, mirror, wipers and pillars; absent in chase, Photo Mode, menus and when the setting is off (ghosts skip dog parts by code path).
- **Motion:** `src/noddingDog.ts` drives damped nod/tilt springs from `telemetry.gLong`/`gLat`, wheel-compression bump changes, `ev.landed` and `ev.collisionHard`, integrated in fixed 240 Hz substeps per 120 Hz physics step and reset on stage start/retry. Tuning is deliberately lively (stiffness 190/170, damping 5.6/5.0, gains 58/46, clamp ±0.55 rad ≈ 32°, underdamped ζ≈0.2): Chrome measurements — accelerating from standstill to ~84 km/h swung `nod` to `-0.387`; hard braking peaked at `nod +0.547` then damped; steering right at speed swung `tilt` to `-0.402`; a 10 s autopilot stretch averaged `|nod| 0.149` rad (max `0.410`), `|tilt| 0.031` (max `0.11`) with no clamp hits; pose returns upright when stopped. `state().noddingDogPose` reports the live pose (`nod`, `tilt`).
- **Settings:** `#set-noddingDog` in Settings → Driving verified in EN (`Nodding dog`) and FR (`Chien qui hoche la tête`) with localized notes, `role="switch"`/`aria-checked`, focus retained across the re-render, background `inert`, `changeSetting('noddingDog', …)`/`setSetting` support and `localStorage` persistence across reloads (off → hidden, on → visible).
- **Performance & console:** High, alpine day, Aigle cockpit, autopilot with the lively dog active, window foreground, 7.5 s / 450 frames: **59.95 fps avg / 16.8 ms p95 / max 17.0 ms**, 1710×963 internal, renderScale 1.0 (one 0.95→1.00 up-step at 3.3 s). Console clean apart from the known `powerPreference` warning.

**Cockpit windscreen, road-ahead minimap (#17), stage ambience (#18) (served at `http://localhost:8093/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`):**

- **Cockpit windscreen:** the canopy glass is drawn only in cockpit view through `pCarWindshield` (`fsWindshield` in `car.wgsl`), clipped to the front screen by per-car `clipZ/clipY` + a forward/up local-normal test, and composited last (after particles/weather/flashes) so pillars, header, dash, mirror and wipers depth-occlude it naturally. Clean film + dust/spray/snow slush build from shared `race.dirt`; hard barrier/tree hits (`collisionHard`) add up to three kinked hairline chips outside the driver sightline (0.4 s cooldown latch, strength from impulse), cleared on stage retry; toggle in Settings → Driving. Verified in real Chrome on Aigle (alpine day clean/dirty/night and real barrier hit: one impact at (−0.355, 1.251), strength 1; chase view shows normal glass; retry clears), Nord (forest day) and Vif (snow day, dark refraction halo keeps cracks legible against white snow), with no artifacts at the A-pillars or on the mirror/dash/wipers. Settings toggle verified in EN/FR (`#set-windshieldFx`, `aria-checked`, focus retained, background `inert`, persisted to `localStorage`, setting off hides dirt/cracks while clean film stays). 59.95 fps avg / 16.8 ms p95 / max 17 ms at High, alpine day, cockpit, autopilot with dirt 0.8 + three impacts, window foreground, 2013×1263 internal, renderScale 1.0 with one 0.95→1.00 up-step; console clean apart from `powerPreference`.
- **Road-ahead minimap (#17):** the full-circuit outline is replaced by a heading-up local canvas: look-ahead eases (frame-rate independent) to include the next real corner's exit +26 m, zooms out laterally for hairpins, highlights the corner entry→exit in orange, places a direction chevron at the apex, draws the road as a dark-cased ribbon, shows start/finish when in range and keeps the live car arrow with lane offset near the bottom. Verified in Chrome at Alpine (approaching a left 4: orange corner ribbon, left chevron, car arrow, 3.3 km remaining), at night and in French (`ROUTE À VENIR`, localized canvas ARIA, non-empty canvas, updates with the car); canvas grew to `clamp(112px, 15vh, 164px)`.
- **Stage ambience (#18):** `ambientProfile(stage, night)` drives an extra slow gusting wind bed (snow strongest, alpine mid, forest gentle), synthesized day birds on alpine/forest (rare on snow, none at night), sparse night crickets on alpine/forest (none on snow), and formant-filtered spectator yells near crowds on top of the existing crowd bed. Real Chrome `AudioContext` reached `running`: alpine day scheduled birds and yells at the start-line crowd, alpine night added crickets and no birds, snow day only occasional birds with strongest wind; console clean. Counts/profiles are inspectable via `__game.audio.ambienceDebug()`; audio output itself was verified through graph scheduling/counters, not by listening.

**Latest pass — Xbox controller menus + Photo Mode upgrade (served at `http://localhost:8191/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`, 1368×770 and 1602×1006 viewports):**

- **Controller menus:** drove the real `Gamepad API`-shaped input path through `__rallye.setTestPad` (standard mapping: A/B/X/Y, LB/RB, D-pad, sticks, Start). Verified controller-only navigation and activation on Title (menu cards + empty gallery), Gallery grid → lightbox → delete/clear confirmation → cancel/confirm, Garage (car, stage, livery, mode), Pause (Start toggles, B resumes without quitting), Photo Mode (D-pad tab → exposure slider → Right adjusts to +0.25 EV and persists focus; hour slider; filter chips; Lens tab FOV adjustment; DOF and hide-car switches; LB/RB tabs; Y hides/shows UI; X saves and increments the gallery; B returns to Pause), Settings (Down selects language/fullscreen/dynamic-res rows, slider stepping, cycling the language select with focus retained, switch toggle with focus retained, B closes), Ghost Import dialog (textarea focus, A shows the keyboard hint toast, B closes), Results and Recap (B skips the 17.96 s recap and moves focus to the Results action). Physical Xbox hardware was not attached, so real-pad ergonomics and vibration remain a manual check.
- **Photo Mode effects:** real-Chrome screenshots confirmed the Light/Lens/Scene panel (EN + FR, 1368×770 and larger), photo-only clock switching the alpine scene from day to a starry night with headlights and back to warm dusk, exposure compensation (+0.75 EV / −1 EV), Warm film / Cool slate / Vivid / Matte / Mono looks, depth-of-field keeping the car sharp while softening the background (manual focus and Focus on car), synthetic shutter panning at 1/30 s (car sharp, background streaked), and Hide car removing the car, its shadow and car lights (plus spray particles). Photo Mode exits without changing race time-of-day, saved settings or physics. Normal race rendering is untouched when Photo Mode is inactive.
- **Gallery persistence and capture:** Save PNG and controller X produced real 1710×963 / 1905×1195 PNGs (2.97–3.97 MB) containing all photo effects and no DOM interface. The gallery survived a page reload (`galleryCount` 2), loaded thumbnails, opened a fitted lightbox with stage/car/exposure/clock/filter/shutter/resolution metadata, and deleted/cleared shots with confirmation. Thumbnail/object URLs are revoked on close; storage is capped at 12 shots / 48 MB with oldest-first eviction. At 1368×770 the gallery modal, lightbox actions, photo panel and bottom actions all fitted without overlap; the controller prompt bar relocates for Photo Mode and Gallery.
- **Tests/build:** `npm test` **14 files / 93 tests** pass (~40 s); `npm run build` passes (`index-COz-0_P9.js` 466.5 KB / 149.5 KB gzip, CSS 71.2 KB / 12.7 KB gzip). Console clean apart from the known `powerPreference` warning.
- **Performance:** High, alpine day, chase, autopilot, window foreground, 1368×770 viewport, 1710×963 internal, renderScale 1.0, one 0.95→1.00 adaptive up-step at 3.3 s: **59.95 fps avg / 16.90 ms p95 / max 17.0 ms** (390 samples). The photo-only resolve pipeline is dormant during racing.

**Earlier pass — road bumps, tyre marks, Alpine tunnel, compact minimap, checkpoint delta (served at `http://localhost:8150/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`):**

- **Checkpoint delta:** seeded a saved `alpine|aigle` best with splits `[100, 200, 300]` and crossed the 25% checkpoint: `#hud-delta` showed the green `−1:39.7` and the value persisted after 4.2 s (`timer-delta show good`), then crossing a slower 50% split against a seeded `0.2` best produced red `+0.45` (`timer-delta show bad`); crossings also update `state().splitDelta` and clear via the neutral split time on a run with no best.
- **Compact minimap:** measured `.hud-map` at 185 CSS px against the 370 px progress card (exactly 50% width, right-aligned), height 185 px and canvas 204×189 backing pixels at 1.25 DPR; French label `ROUTE À VENIR`, remaining km and localized canvas ARIA all remained on one header line and the road ribbon/corner chevron/car arrow stayed legible.
- **Alpine tunnel:** real-Chrome screenshots confirmed the rocky hill overburden with grass top and cliff faces, alternating stone portal ring, dark arch opening, concrete lining, kerbs, amber wall reflectors and ceiling lamps. Interior chase and Photo Mode screenshots (lamps now anchored to the view) show the lit lamp pools and readable road/car; an autopilot run from s≈1044 to 1178 passed through the tunnel cleanly (`skidSegments` 140), and all nine autopilot tests still finish with zero off-road time and one initial reset.
- **Tyre marks & bumps:** tarmac skid marks are clearly visible around the portal approach after launch/slides; controlled handbrake slides emitted ribbon segments on gravel (184 segments, forest) and snow (207 segments, snow) with surface-specific colours (`skidSegments` exposed in `state()`), and the snow test kept 590 segments live under autopilot. `tests/track.test.ts` asserts stage bump presence, 0.5 m road-mesh rows matching `surfaceAt` height/orientation and per-stage tunnel metadata; `tests/skidmarks.test.ts` covers slip gating, grounded/airborne/off-road breaks, surface colours, ring-buffer wrap and reset/teleport breaks.
- **Tests/build:** `npm test` **12 files / 76 tests** pass (~50 s; autopilot suite ~48 s); `npm run build` passes (`index-OP6J15B8.js`, 420.1 KB / 136.6 KB gzip; CSS 63.1 KB / 11.3 KB gzip). Console clean apart from the known `powerPreference` warning.
- **Performance:** High, Aigle, autopilot, chase, window foreground, 2005×1258 internal, renderScale 1.0, no adaptive steps: forest day **59.95 fps avg / 16.68 ms / p95 16.9 ms** (no tunnel); Alpine crossing the tunnel from s≈1044→1178 **59.95 fps avg / 16.68 ms / p95 16.9 ms** (max 18.1 ms, 420 frames, 140 skid segments); snow day **59.95 fps avg / 16.68 ms / p95 16.9 ms** (max 17.1 ms, 390 frames, 590 skid segments).

**Latest pass — stage recap, rival ghost library and shareable ghost codes (served at `http://localhost:8140/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`):**

- **TV-style stage recap:** 30 Hz replay recording is wired into the fixed race step; full autopilot runs on alpine day (198.3 s), forest night (228.7 s) and snow day (345.1 s) each auto-started after the finish coast with a 17.96–18.2 s, 4-clip montage (launch, two action windows, finish), and the Results screen appeared automatically when the recap ended. Captured and reviewed screenshots of launch (alpine low trackside pass with crowd flashes), action (forest night orbit with rain, headlights and wet road; snow day trackside pass with grounded car), finish (alpine chase into the line with brake lights) and the French results card with **Revoir le résumé** / **Partager le code**. The recap overlay, letterbox, stage clock, clip label and progress update in real time; cars stay grounded, night/rain weather continues, HUD stays hidden, and the screen cuts between the planned trackside/low/orbit/chase/finish cameras. Verified **Settings → Auto stage recap** off: finish goes straight to Results, **Watch recap** restarts the montage, focus moves to Skip and returns to the primary Results action after `Esc`/button skip; a Settings toggle check confirmed persisted `stageRecap` plus EN/FR labels and notes. French and English screenshots/labels were checked for the garage, overlay, skip button, results actions and Settings note. Fullscreen rejection under automation still reports the graceful toast and stays `fullscreen: false`; console only shows the known `powerPreference` warning.
- **Performance:** High, alpine day, Aigle, window foreground: live race with the imported ghost loaded measured **59.95 fps avg / 16.8 ms p95 / max 17 ms** (2015×1268 internal, renderScale 1.0, one adaptive step); the recap playback measured **59.95 fps avg / 16.8 ms p95 / max 17 ms** over 6.5 s (2015×1268, renderScale 1.0, no adaptive steps), so the 30 Hz recorder adds no live-race regression and the recap renders at the same cadence.
- **Rival ghosts + archive:** in Chrome the 198.3 s alpine best exported as a 56,408-character `RLYG1.` code. Import stored a 3,965-sample rival, preselected it for `alpine|aigle`, and a duplicate paste deduplicated to the same run id; a corrupted code returned `ghost.err.corrupt`; records/best time stayed unchanged. Racing with the picker set to the imported Aigle ghost loaded it (`ghostLoaded: true`, 3,965 samples), and the same imported ghost was raced against a **Nord** player car on alpine while the Aigle-only archive was not offered for Nord. Seeding an older 208.3 s best and then finishing a 198.3 s run archived the previous best as `Ancien record · 03:28.27 · 31 déc.` in the French garage picker; selecting and deleting the archive fell back to **Mon record**, persisted the pick in `settings.ghostSelection`, and refreshed the picker. The garage panel laid out cleanly in French with the new picker/Export/Import/Delete controls.
- **Ghost code dialog:** Results → **Partager le code** opened the export dialog focused on its read-only textarea with the rest of the app `inert`; **Copier le code** completed within the protected clipboard path and showed `Code copié — prêt à partager.` (a timeout + textarea fallback protects against blocked clipboard permissions). Import dialog opened focused on its textarea; invalid text showed the localized format error, kept the typed text and focus, and a valid paste closed the dialog with the French success toast. EN and FR strings fit in the dialogs.
- **Tests/build:** `npm test` 11 files / 73 tests pass; `npm run build` passes; console clean apart from `powerPreference`.

**Wipers & light-weather pass — `wipernweather` branch (served at `http://localhost:8094/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`):**

- **Pivoted wipers:** Blender builders now emit `wiper_0` (driver +X) and `wiper_1` (passenger −X) as separate pivot-local nodes (pivot at the outer/lower end of the parked blade, removed from `trim`); `inspect_glb.py` validates them and `cars.json` updated. `gltf.ts` recognises role `wiper`, computes each blade's outward windscreen normal via smallest-variance axis, rest direction and radius; `Renderer.buildCarDraws` rotates the mesh about that axis/pivot from `RenderCar.wipers` (parked in menus, ghost excluded). Verified in real Chrome on Aigle, Nord and Vif in cockpit at mid-sweep (both blades sweep upward in a V, no clipping through roof/pillars; parked Alpine/Snow geometry sits at the original rest pose; front Photo Mode shows both blades parked on the glass); HUD meta shows `PLUIE LÉGÈRE` in French / `LIGHT RAIN` in English.
- **Wiper clearing + rain beads:** `fsWindshield` computes two swept sectors from frame `wiperGeom0/1` + `wiperSweep0/1` (pivot, rest dir, length, blade width, signed max arc), removes dirt/film inside them and fades procedural rain beads/runnels there; beads return with `wipeAge` while parked. Rain beads show on forest day/night without touching pillars, mirror, dash or wiper blades (opaque depth still occludes).
- **Light weather:** forest gets `weatherProfile` light rain/mist (`rain 0.62/0.56`, `mist 0.36/0.48`) drawn by the third `weather.wgsl` mode (world-anchored slanted rain-streak quads), raised wetness sheen/fog, pale tyre rooster-tail mist in `emitParticles`, and rain hiss in audio; snow keeps snowfall with slow auto wipers (`sweep 1.26 s`, `interval 3.6 s`) clearing slush; alpine stays dry with parked wipers and no rain/beads. Forest night/Vif cockpit screenshot confirms rain streaks under headlights; chase screenshot confirms rain, mist and rooster tails. AudioContext stayed `running`, rain gain active on forest and sweep hook called without console/WebGPU errors (only `powerPreference`).
- **Performance:** High, forest day, Aigle cockpit, autopilot, wipers+rain+beading active, window foreground, 7.5 s/449 frames: **59.95 fps avg / 16.8 ms p95 / max 16.9 ms**, 2015×1265 internal, renderScale 1.0 (one 0.95→1.00 up-step at 3.3 s); console clean apart from the known `powerPreference` warning.
- **Tests/build:** `npm test` 9 files / 47 tests pass; `npm run build` passes.

**Fixes branch — upload/renderer/HUD refactor pass (served at `http://localhost:8117/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`):**

- **World/banner cleanup:** stage loading now goes through `Game.ensureWorld()`, `Renderer.setWorld()` returns early for the already-active world, replaced world GPU buffers are destroyed, and banner atlases are deduplicated by spec (no more double banner build on boot/stage start or full world re-upload when re-entering a cached stage). Verified in Chrome: FR → EN language switch, title → garage → forest → alpine cached-stage round-trip, no console/WebGPU errors.
- **HUD/localisation/DOM:** HUD updates cache DOM nodes and compare values before writing text/classes/styles/notes markup; the minimap outline survives re-renders; HUD and photo UI skip work when hidden. Hardcoded co-driver and gamepad hint strings now come from `src/i18n.ts` (`hud.coDriver`, `hud.gamepadHint`); verified in Chrome for both languages (FR `CO-PILOTE` / `Y · caméra · Start · pause`, EN `CO-DRIVER` / `Y · camera · Start · pause`).
- **Renderer/i18n/results tests:** the main and cockpit-mirror scene passes share `recordScene()`, frame/mirror/shadow uniform arrays are preallocated, frame samples use a ring buffer, and championship/result scoring moved to pure `src/results.ts` with 10 new tests. Verified in Chrome: cockpit mirror renders terrain/road/props/crowd/banners/ghosts correctly, Photo Mode capture returns a 1608×1008 PNG, and a full autopilot alpine time attack finishes with the medal/splits/actions rendered; only the known `powerPreference` warning in the console.
- **Cliff terrain shader optimisation (fixes the `a8e0863` High-quality FPS drop):** the cliff pass had doubled terrain texture taps (8→16) and noise (~30→~68 `vnoise`/pixel) for every terrain pixel. `terrain.wgsl` now keeps the pre-cliff-cost flat path (8 implicit taps: grass/dirt/snow + flat strata; ~24 vnoise) and runs the cliff path only on `steep > 0.01`: 4 single-crop explicit-gradient `textureSampleGrad` taps for triplanar strata/block (12 near-steep taps total vs 16), near-only micro detail (`cliffFade`, with color projection kept at all distances so far cliffs never revert to stretched flat UVs) using reused macro fields + 2-octave/single `vnoise` (~33 vnoise near-steep), one blended wall-bump sample (4 vs 8) and bump noise skipped when its strength is ~0; `Game.renderNow` passes `snowLineY = 9999` to drop the unused alpine snowline `fbm4`. Controlled 5.2M-px High stress runs (Chrome 159, RTX 3050 Ti Ampere, alpine day autopilot chase, dynamicRes off, internal 2877×1807): alpine **59.95 fps / 16.68 ms / p95 16.9 / max 17.0** (pre-cliff 59.95; unoptimised cliff 44.80 / 22.32 ms / p95 33.5); forest **57.45 fps / p95 16.9** (pre-cliff 57.95; unoptimised 43.47); snow **54.0–55.4 fps** (pre-cliff 55.38; unoptimised 41.97) — all stages back to their pre-cliff cost. Native 2010×1263 High with dynamicRes on now measures **59.95 fps avg / 16.8 ms p95 / max 17 ms** on alpine, forest and snow (228 frames each, renderScale 0.95→1.00 up-step, no down-steps). Verified in Chrome: alpine cliff close-up, forest and snow chase screenshots unchanged in character; console clean apart from the known `powerPreference` warning.
- **Performance & console:** High quality, alpine day, autopilot, chase, window foreground, 6.5 s (390 frames), 1608×1008 viewport at 1.25 DPR: **59.95 fps avg / 16.9 ms p95**, 1709×1071 internal, renderScale 0.85 via one 0.8→0.85 up-step at 3.3 s; adapter `nvidia` / `ampere`, `software: false`.

**Current build — cliff relief & rock-material pass (served at `http://localhost:8123/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`):**

- **Cliff relief & textures:** the heightfield grid was raised from 300 to **384 cells** (148,225 terrain vertices, ~3.8–4.5 m cells depending on stage; shader noise was trimmed after profiling for 60 fps headroom) and now cross-fades the flattening shelves of stacked switchback legs (second-nearest road section >55 m away blended over ±16 m around the bisector) so overlapping road shelves no longer tear into a sheer vertical wall at the nearest-sample seam (the green vertical wedge/slit also disappeared). A deterministic cliff-relief pass outside `halfWidth + 9..24 m` uses base slope to add warped strata ledges (11–20 m spacing, stepped bands shifted in height), buttresses/pillars and erosion flutes along the contour, fractured faces, and wall undulation; road-centre height stays within 0.1 m of the old shelf. Rock material was rebuilt with a fifth terrain texture layer for fractured cliff rock (periodic Worley blocks with tileable cracks/bevels/veins; the strata rock layer was rebuilt with tileable strata, ledges and cracks and mismatched tile periods that caused seams were fixed in terrain and road snow layers). `terrain.wgsl` blends X- and Z-facing cliff projections by face normal with a 3D cliff-space warp (no diagonal streaks), mixes strata/block rock families by region, layers world-space strata bands, fissures, crevices, mineral streaks, lichen patches and cleaner steep-face rock masks, and adds cliff-aware two-scale normal detail plus strata normal tilt. Verified in real Chrome: alpine start/cliff Photo-Mode close-up, mid-stage chase and finish, forest mid-stage cliffs, snow mid-stage cliffs and alpine night start — no green wedge/vertical sliver, no stretched streaks, varied fractured/stratified faces and terrain-blended borders; console clean apart from the known `powerPreference` warning.
- **Performance & console:** High quality, alpine day, autopilot, chase, window foreground, 8 s (480 frames), 1606×1006 viewport at 1.25 DPR: **59.95 fps avg / 16.9 ms p95**, 2008×1258 internal, renderScale climbed 0.95 → 1.0 (`adaptiveSteps`: one up-step at 3.3 s), fpsMin 56.2, maxMs 17.8; adapter `nvidia` / `ampere`, `software: false`. Console messages: only the known `powerPreference` warning.

**Previous build — issue #16 road-border pass:**

- **Road border (#16):** the road mesh now has 15 lateral columns (core at |cf| ≤ 1 unchanged, shoulders out to 2.35× half-width). Shoulder vertices are pushed laterally by deterministic multi-frequency noise seeded per stage, varied independently per side, with small height undulations and an outer skirt dipping 5–23 cm below the terrain so the heightfield shows through irregularly instead of ending on a mesh line. `road.wgsl` warps the road/edge boundary with slow + mid + fine noise (±0.16 in normalised lateral units), feathers the transition width, adds broken dirt/gravel/slush patches at the edge and blends the outer shoulder into stage-tinted ground-cover patches (grass/moss tones on tarmac/gravel, snow/slush banks on snow). Core road vertices remain exact so physics/grip are untouched (`surfaceAt` unchanged); `track.test.ts` now asserts both sides wander by >0.3 m, the outer edge spans >0.5 m, >50% of outer skirt vertices sit below `heightAt`, and core columns match the banked road plane within 1 mm. Verified in real Chrome screenshots — alpine start/finish/autopilot chase, a hide-UI Photo Mode edge close-up, forest start/mid-stage and snow start: the frontier is ragged and mottled on all three stages with terrain poking through, no gaps/holes, and console clean apart from the known `powerPreference` warning.
- **Performance & console:** High quality, alpine day, autopilot, chase, window foreground, 7 s (420 frames): **59.95 fps avg / 16.9 ms p95**, 2005×1258 internal (1602×1004 viewport at 1.25 DPR), renderScale 1.0, `adaptiveSteps: []`; adapter `nvidia` / `ampere`, `software: false`. Console messages: only the known `powerPreference` warning.

**Previous build — issues #13–#15 pass (served at `http://localhost:8123/`, real Windows Chrome 159, NVIDIA Ampere, `software: false`):**

- **Rumble only off-road + one collision pulse (#13):** `src/rumble.ts` now stays at `{strong: 0, weak: 0}` for every on-road state (any surface, speed, throttle, brake, handbrake, slide or landing). Off-road driving produces speed- and roughness-scaled rumble; hitting a tree/barrier produces one decaying pulse (`updateRumble` latches contact so scraping along a wall does not retrigger it, and releases after 0.14 s of no contact). In Chrome, autopilot on alpine/forest/snow stayed at `rumble: {strong: 0, weak: 0}`; a 45 km/h off-road teleport reported `{strong: 0.383, weak: 0.556}`; a barrier impact peaked at `{strong: 0.97, weak: 0.82}`. Settings note updated in EN/FR. No physical gamepad attached, so actuator hardware remains unexercised.
- **Black camera on photographers (#14):** every spectator who fires a flash uses the fourth crowd pose: both arms raised holding a black camera body, viewfinder hump and lens pointed at the road. Flashes are spawned at the camera lens (current count `287 / 266 / 258` photographers and flashes on alpine / forest / snow). Verified in real Chrome close-up Photo Mode and start/finish chase screenshots: the black camera is clearly visible on both sides of the start and finish gantries.
- **Night public only at the beginning and end (#15):** spectators are generated in dedicated start/finish clusters as well as along barriers; sets are tagged `ends`, with matching `flashesEnds`. At night the renderer draws only `ends` crowd sets (main + mirror passes) and `flashesEnds`, while `crowdLevelAt` restricts ambience/cheers to the start/finish zones. Current per stage: `191 / 147 / 152` end spectators and `58 / 46 / 44` end photographers remain at night, with `709 / 753 / 748` along-route spectators hidden (`900` total day crowd). Verified in Chrome with a matched mid-stage barrier view: public present by day, completely absent at night behind the same wall/flag; the night start screenshot shows the end public lit by headlights under a starry sky. Console clean (only the known `powerPreference` warning).
- **Performance & console:** High quality, alpine night, autopilot, chase, window foreground, 7 s (420 frames): **59.95 fps avg / 16.8 ms p95**, 2005×1255 internal (1602×1002 viewport at 1.25 DPR), renderScale 1.0, `adaptiveSteps: []`; adapter `nvidia` / `ampere`, `software: false`. Console messages: only the known `powerPreference` warning.

**Previous build — issues #10–#12 pass:**

- **Day/night per circuit (#12):** every circuit has a Day/Night pill in the garage (Time Attack and Championship), switchable independently per circuit in both languages; the selection persists in `rallye.settings.v1`, keeps keyboard focus on the toggled control (`#tod-<stage>`), exposes `role="switch"`/`aria-checked`, and updates the live garage/title backdrop and race immediately. Fresh default state is all circuits Day. Verified visually in real Chrome: night garage/title backdrop (moonlit trees, lit chalet windows, dark sky), night chase and cockpit on alpine (dark starry sky, moonlit clouds, headlight beam, red tail lamps, dim cabin), night chase on forest (misty moonlit pines, lit windows, gravel road beam) and night chase on snow (dark starry sky, blue moonlit snow, snow poles, snowfall, headlights), plus snow Day regression check. HUD stage meta shows `Jour`/`Nuit` (`Day`/`Night`) and the **Phares** / **Lights** chip appears when headlights are on.
- **Camera flashes (#11):** flash billboards now compute distance to the player's car (`frame.carPosDirt.xyz`), fade out between 40 m and 50 m and are culled beyond 50 m; their size and HDR intensity were increased (~2.4× brighter, wider halo/spikes) for clearly visible pops. Verified in live alpine night frames stopped beside a barrier crowd (bright crowd flashes near the car, no distant flash clutter in the skyline) with console clean.
- **Gamepad vibration (#10):** pure mapping in `src/rumble.ts` drives dual-rumble (`GamepadHapticActuator.playEffect('dual-rumble')` with legacy `rumble()` fallback), throttled to ~11 Hz, and stops on pause, menus, loading, Photo Mode, results, settings-off and focus loss. Settings → Driving has an on/off **Gamepad vibration** / **Vibrations de la manette** switch (localized label + explanatory note, `aria-checked`, `role="switch"`), persisted across reload and focus-preserved (`#set-gamepadRumble`) with the background `inert`. Bridge Chrome has no physical gamepad attached, so real actuator vibration was not hardware-exercised.
- **Performance & console:** High quality, alpine night, autopilot, chase, window foreground, 7 s (900 frames): **59.95 fps avg / 16.9 ms p95**, 1710×963 internal (1366×768 viewport at 1.25 DPR), renderScale 1.0, `adaptiveSteps: []`; adapter `nvidia` / `ampere`, `software: false`. Console messages: only the known `powerPreference` warning.

**Previous build — issues #7–#9 + accessibility pass (served at `http://localhost:8117/`):**

- **Photo Mode input (#7):** removed the blanket `#app > * { pointer-events: auto }` override that outranked `.photo-ui` and blocked the canvas; only active blocks re-enable pointer events and the Photo Mode action buttons keep theirs. Verified in real Chrome: `document.elementFromPoint(innerWidth/2, innerHeight/2)` returns `CANVAS#gpu`, a pointer drag changed yaw from 0.0013 to −0.131 and pitch from 0.028 to −0.038, a wheel event changed FOV from 62° to 59.8°, the `save-photo` button still hit-tests to itself, and exiting returns focus to the pause menu.
- **Roadside crowds (#8):** deterministic spectator clusters (900 per stage; three poses at the time, 287 / 271 / 261 camera flashes on alpine / forest / snow) with per-instance jacket colours, bobbing/waving motion, waving two-tone flags, additive flash billboards with bloom and procedural crowd ambience/cheer audio. Screenshots checked on alpine (cockpit + Photo Mode), forest (chase) and snow (chase): spectators sit behind guardrails/fences, flags are visible along the barriers, flashes appear in the crowd and the AudioContext runs with no errors. (Superseded by issues #13–#15 above: fourth photographer pose with black camera, flashes tied to photographers, start/finish clusters and end-only night public; flash strength/50 m gating came from #10–#12.)
- **Mountains & terrain (#9):** domain-warped heightfield ridges, layered distant skyline silhouettes with snow caps, warped/rotated dual-scale terrain crops, vertical cliff projection and a reworked rock tile. Checked on alpine cliffs, forest mist ridges and snow mountains; no repeated dark blobs/stretched cliff tiling in the reviewed frames.
- **Accessibility:** title focus lands on the first menu card; opening Settings focuses the close control, marks the title screen `inert`, and closing restores focus to the `open-garage` card; pause focuses Resume; Photo Mode focuses the labelled region; language switching updates `<html lang>`, title, and the localized canvas `aria-label` in English and French; toast is `role="status"`; the Chrome form-label issue is resolved (settings rows use spans/`role="group"` instead of orphan `<label>`s).
- **Performance & console:** High quality, alpine autopilot, cockpit, window foreground, 6.5 s: **59.95 fps avg / 16.9 ms p95**, 2005×1130 internal, renderScale 1.0, `adaptiveSteps: []`; adapter `nvidia` / `ampere`, `software: false`. Console messages: only the known `powerPreference` warning.

**Issues #1–#4 pass (previous build, served at `http://localhost:8123/`):**

- **Snow direction (#1):** `weather.wgsl` wraps flakes and dust motes around the camera with the camera position subtracted, so relative motion equals wind drift minus camera velocity. At 28 m/s along the drift axis the old `+cam` form gave +29.35 m/s forward relative motion; the fixed form gives −26.65 m/s (flakes stream backwards past the car, faster the quicker it drives). Snow-stage cockpit/chase screenshots show the corrected snowfall with no shader or validation errors.
- **Esc back navigation (#2):** verified in real Chrome with keyboard events: `Esc` in a race pauses, a second `Esc` returns to the title (`screen: 'title'`, `paused: false`), `P` resumes from pause; `Esc` exits the garage and results screens to the title; Settings closes on `Esc`, Photo Mode returns to pause on `Esc`. The pause card shows the new `P · resume — Esc · main menu` / `P · reprendre — Échap · menu principal` hint.
- **Interior rear-view mirror (#3):** verified in cockpit view on all three cars (Aigle on alpine, Nord on snow at 16:10 and 4:3, Vif on forest at 4:3): rounded dark bezel, stem and live flipped rear view with no clipping or occlusion. Photo Mode entered from a cockpit session renders the exterior car with no mirror overlay, and chase/bonnet views never draw it. `camera.test.ts` now also asserts the `views.mirror` anchors and `buildMirrorCamera` (rear-facing, slightly downward).
- **Stage minimap (#4; superseded by road-ahead minimap #17 above):** the original HUD map panel rendered the cached full-route outline with start ring, finish diamond and live car arrow; the canvas changed as the car advanced (`simulate(6)`), the remaining-km text decreased, and the header/ARIA label switched between `CARTE` / `STAGE MAP` and their French/English descriptions. It hid with the HUD in Photo Mode. The canvas hide/rebuild behaviour is retained by the new local map.
- **Performance with the mirror pass:** cockpit, alpine, autopilot, High, window foreground, 8 s (480 frames): **59.95 fps avg / 16.9 ms p95**, 2003×1128 internal (`1602×902` viewport at 1.25 DPR), renderScale 1.0, `adaptiveSteps: []`; adapter `nvidia` / `ampere`, `software: false`. Console messages: only the known `powerPreference` warning.

**Cabin / handling pass (previous build, served at `http://localhost:8117/`):**

- all three cabins re-exported from Blender and checked in cockpit view on alpine tarmac (Aigle, Nord, Vif) plus Nord on snow at night, and bonnet view for all three. The cabin shows the open hull, dashboard, seats, roll cage, dark headliner, inner A-pillar edges and striped hood, with no glass tint, blocking deck strips or painted ribbons across the cabin;
- exterior Photo Mode captures taken from a cockpit session for all three cars render the complete car (glass, roof, body, visible interior through the windows), and Aigle's chase view stays intact;
- fixed first-person aim: with camera shake at 0, holding hard right/left at ~70 km/h kept the cockpit camera's lateral aim at 0.001–0.003 against the car heading; dynamic shake reacts to driving load and is exactly disabled at setting 0 (also asserted in `camera.test.ts`);
- live reverse: holding brake selected R and reached 23.8 km/h in reverse after 1.2 s; forward input then selected 1 and reached 29.4 km/h;
- Nord power-on gravel slide produced a visible dust roost, and console output stayed clean apart from the known `powerPreference` warning;
- cockpit FPS at High: **59.95 fps avg / 16.9 ms p95**, 2005×1255 internal, renderScale 1.0, 480 frames over 8 s with the window foreground.

**Earlier full pass (pre-cabin/handling build; still the source for flows and captures not re-run since):**

- title, garage, race and results screens; all three stages in play (alpine, forest, snow); stage and final championship standings;
- ghost save, reload and successful playback (3,955 samples for the 197.8 s alpine run); stage records and championship bests persisted across reloads;
- championship flow from the garage through all three rounds to the final standings, results → next stage, and Time Attack retry reloading the saved ghost;
- pause/resume, Settings open/close, settings changes (quality, FOV, gearbox, camera, dynamic resolution, ghost, gamepad vibration, language), language switching with persistence and `<html lang>`/title/meta updates;
- keyboard driving (acceleration, steering direction, handbrake), camera cycling (`C`), pause (`P`), steering wheel turning clockwise about its tilted column, and Photo Mode capture/readback (3.1–3.6 MB PNGs);
- model-frame grounding for all three cars in title/garage/chase/Photo Mode, on a banked corner, after reset and for ghost playback; High/Ultra quality with adaptive resolution (59.95 fps avg / 16.9 ms p95 at High and Ultra);
- fourteen curated `shots/final/` screenshots: ten from a fresh profile before the cabin/handling pass (title FR/EN, garage FR, alpine Ultra, forest FR, snow FR, two snow Photo Mode shots, pause EN, results FR), plus four from the issues #13–#15 build (day start/finish crowds with photographers and black cameras, a photographer close-up, and the night start with start/finish public).

> [!WARNING]
> **Fullscreen caveat:** the fullscreen button (title bar, pause menu and Settings row), the `F` shortcut — now active on every screen, including while driving — and state sync are implemented with the standard Fullscreen API, requested only from a user gesture and with rejection/unsupported handling. In the automated bridge Chrome session, `requestFullscreen()` was rejected for lack of a trusted user gesture, so pressing `F` during a race verified the request path, localized toast and Settings error (`fullscreen` stays false) rather than a real mode change. `document.fullscreenEnabled` is true; entering/exiting from a direct user click or key press in a regular Chrome window still needs a manual confirmation pass.

<a id="measured-performance" name="measured-performance"></a>

### 📊 Measured performance

Real Windows Chrome 159, RTX 3050 Ti Laptop via WebGPU, 60 Hz display (vsync), game window foreground, `window.__rallye.perf()` after `resetPerf()`. The title, chase and Ultra rows are from the original full pass; the 2005×1255 cockpit row is from the cabin/handling pass; the 2005×1130 row is from the issues #7–#9 build with crowds, flags and the skyline active; the 2005×1255 night row is the issues #13–#15 build with black-camera photographers and night end-only public; the 2005×1258 row is the issue #16 build with the 15-column ragged road border (1602×1004 viewport at 1.25 DPR); the 2008×1258 row is the cliff-relief/rock-material build (1606×1006 viewport at 1.25 DPR; one 0.95→1.00 adaptive up-step at 3.3 s); the 2010×1263 row is the `fixes` branch with the optimised cliff terrain shader (all three stages verified at 59.95 fps, 16.8 ms p95, max 17 ms, one 0.95→1.00 adaptive up-step); the 2015×1268 rows are the recap/rival-ghost build (live race with imported ghost and recap playback).

| Scene | Quality | Adaptive scale / internal size | Average FPS | p95 frame time |
| --- | --- | --- | --- | --- |
| Title backdrop | High | 0.95 → 1712×1071 | 59.95 | 16.8 ms |
| Col de l'Aigle (autopilot, chase) | High | 0.95 → step up to 1.00 (1803×1128) after 3.3 s | 59.95 | 16.9 ms |
| Col de l'Aigle (autopilot, cockpit, cabin/handling build) | High | 1.00 → 2005×1255 | 59.95 | 16.9 ms |
| Col de l'Aigle (autopilot, cockpit, crowds/flags/skyline, issues #7–#9 build) | High | 1.00 → 2005×1130 | 59.95 | 16.9 ms |
| Col de l'Aigle at night (autopilot, chase, issues #13–#15 build) | High | 1.00 → 2005×1255 | 59.95 | 16.8 ms |
| Col de l'Aigle (autopilot, chase, ragged road border, issue #16 build) | High | 1.00 → 2005×1258 | 59.95 | 16.9 ms |
| Col de l'Aigle (autopilot, chase, cliff relief + rock material, cliff pass build) | High | 0.95 → 1.00 → 2008×1258 (up-step at 3.3 s) | 59.95 | 16.9 ms |
| Col de l'Aigle / Mistwood / Nuit de Givre (autopilot, chase, optimised cliff shader, `fixes`) | High | 0.95 → 1.00 → 2010×1263 (up-step at 3.3 s, no down-steps) | 59.95 | 16.8 ms |
| Col de l'Aigle (autopilot, cockpit, nodding dog active, `nodding_dog`) | High | 0.95 → 1.00 → 1710×963 (up-step at 3.3 s, 1368×770 viewport) | 59.95 | 16.8 ms |
| Col de l'Aigle (autopilot, cockpit, dirt 0.8 + 3 windscreen impacts, #17/#18 pass) | High | 0.95 → 1.00 → 2013×1263 (up-step at 3.3 s) | 59.95 | 16.8 ms |
| Forêt des Brumes (autopilot, cockpit, rain + wipers + windscreen beads, `wipernweather`) | High | 0.95 → 1.00 → 2015×1265 (up-step at 3.3 s) | 59.95 | 16.8 ms |
| Col de l'Aigle (autopilot, live race with imported Aigle ghost, recap build) | High | 1.00 → 2015×1268 (one adaptive up-step) | 59.95 | 16.8 ms |
| Col de l'Aigle (TV stage recap playback, window foreground) | High | 1.00 → 2015×1268 (no adaptive steps during 6.5 s) | 59.95 | 16.8 ms |
| Col de l'Aigle (autopilot) | Ultra | 1.00 → steps up to 1.05, 1.10 (1983×1240) | 59.95 | 16.9 ms |

HUD is DOM, so it does not add to GPU frame cost. On first visit, non-discrete/software adapters default to the Balanced preset; dynamic resolution can drop the internal scale to 0.65 (High), 0.6 (Balanced) or 0.5 (Low) while the HUD stays sharp. Because `powerPreference` is ignored on Windows, Chrome must be set to High performance in Windows Graphics settings for the dGPU to be used on hybrid laptops.

<a id="known-limitations-and-notes" name="known-limitations-and-notes"></a>

### ⚠️ Known limitations and notes

- WebGPU-only and desktop-first: no WebGL fallback, no touch driving UI, no remappable keys, no online multiplayer or leaderboards.
- **Stage recaps are automatic in-memory montages, not a replay editor or video export:** the last finished run is kept only until another stage/replay session starts (no persistent replay file, manual clip trimming, slow-motion or multi-camera switching); the full-run highlight editor is intentionally out of scope. Replays record the grounded pose, suspension travel, steering, per-wheel spin and applied inputs chosen by the highlight planner, and use exterior-only TV cameras (no cockpit/mirror/windscreen-effects replay). Weather and crowd ambience follow the current stage/time-of-day, while engine audio is driven from recorded telemetry rather than resynthesising every gear shift. Ghosts remain Time Attack-only; championship runs still save per-stage best ghosts but do not race against them.
- **Ghost codes share the ghost, not a tuning sheet or identity:** there is no car tuning system in the game, so car and livery embedded in the ghost are the whole "setup". Codes are checksummed and strictly validated but not signed; imported ghosts are rivals only and cannot change records, medals or championship progress. Local archives keep up to 8 previous bests per stage/car and imported ghosts are capped at 30, so very old history is pruned.
- Gamepad vibration uses the standard Gamepad Haptic Actuator (`dual-rumble` via `playEffect`, with a `rumble()` fallback). Since issues #13–#15 it is silent on the road, rumbles off-road and emits one decaying pulse per barrier/tree impact (the contact latch lives in `src/rumble.ts`). The mapping and Settings toggle are tested and the computed motor targets were verified in Chrome, but the automation machine had no physical gamepad attached, so real actuator vibration was not hardware-exercised.
- Day/night is a visual variant per circuit (lighting, sky, headlights, particles/cabin grading); physics, grip, benchmarks, records and ghosts are shared between day and night.
- The GLB car hulls are opened over the cabin in Blender (`cabin_cutter`), with interior-material inner walls, headliner and pillar trims; there is no runtime cockpit cut. Exterior meshes, shadows and Photo Mode always use the full exported hull; in cockpit view only the player's own glass is skipped (and cabin fill/lighting still applies) — the hull mesh is never swapped.
- Cockpit and bonnet views are verified from the driver seat on all three cars; the interior rear-view mirror is live in cockpit view but fixed (it cannot be adjusted), the exterior door mirrors are static geometry, and a head-look camera is not implemented.
- Cars, liveries, sponsors, stages and sound are original and fictional; no real manufacturers or brands are represented.
- The test API `start({ ghost })` mutates the in-memory `settings.ghost` value for that session; the Settings UI persists it to `localStorage`.
- **Windscreen dirt and cracks are cockpit-only** (by design): chase, bonnet and Photo Mode show the unchanged exterior glass, and impacts reset with the stage rather than persisting. Off disables dirt/cracks but keeps the faint clean-glass film. Cracks are seeded procedural hairlines, not a physics simulation, and stay outside the driver's sightline.
- **Wipers & light weather are automatic and visual-first:** forest light rain (and slow snow-stage wiper clearing) needs no toggle; alpine stays dry. Wipers park during countdown/menus and freeze in Photo Mode. Rain adds visual wetness, mist, spray and audio but does not change grip, lap times, records or ghosts, and there is no manual wiper-speed control or heavy-weather/standing-water simulation.
- **The nodding dog is a cosmetic cockpit-only accessory:** classic tan plush with a spring-mounted head (body and magnet base fixed), no audio and no physics/records/ghost effect. It is hidden outside the cockpit view and in Photo Mode, ghosts, replays and menus; only the Settings → Driving → Nodding dog toggle controls it (default on, persisted), with no livery/colour variants or manual poke interaction.
- **Stage ambience is fully synthesised** (filtered-noise wind, oscillator bird/cricket calls, formant-filtered crowd yells), so it suggests birds, wind and distant voices rather than reproducing recorded wildlife or speech. Crickets/birds depend on stage and time of day as listed above.
- Clear `localStorage` and the `rallye-ghosts` IndexedDB database (or use a fresh origin/profile) for a clean first-run state; the bridge Chrome profile may keep previous test records.
- `npm audit --omit=dev` reports zero production vulnerabilities. `npm audit` still flags dev-only advisories in the Vitest 3.x toolchain (`tinypool`, `@vitest/mocker`); fixing them requires a major Vitest upgrade and is intentionally left out of the release build.

---

<a id="screenshot-gallery" name="screenshot-gallery"></a>

## 🖼️ Screenshot gallery

| | |
| :---: | :---: |
| <a href="shots/final/title-fr.png"><img src="shots/final/title-fr.png" alt="Title screen in French" width="440" /></a><br/><sub><code>title-fr.png</code> — Title, Français</sub> | <a href="shots/final/title-en.png"><img src="shots/final/title-en.png" alt="Title screen in English" width="440" /></a><br/><sub><code>title-en.png</code> — Title, English</sub> |
| <a href="shots/final/garage-fr.png"><img src="shots/final/garage-fr.png" alt="Garage screen in French" width="440" /></a><br/><sub><code>garage-fr.png</code> — Garage, Français</sub> | <a href="shots/final/race-alpine-ultra.png"><img src="shots/final/race-alpine-ultra.png" alt="Col de l'Aigle on alpine tarmac at Ultra quality" width="440" /></a><br/><sub><code>race-alpine-ultra.png</code> — Col de l'Aigle, Ultra</sub> |
| <a href="shots/final/race-forest-fr.png"><img src="shots/final/race-forest-fr.png" alt="Forêt des Brumes on Nordic gravel" width="440" /></a><br/><sub><code>race-forest-fr.png</code> — Forêt des Brumes, Français</sub> | <a href="shots/final/race-snow-fr.png"><img src="shots/final/race-snow-fr.png" alt="Nuit de Givre on snow" width="440" /></a><br/><sub><code>race-snow-fr.png</code> — Nuit de Givre, Français</sub> |
| <a href="shots/final/photo-mode-en.png"><img src="shots/final/photo-mode-en.png" alt="Photo Mode on the snow stage" width="440" /></a><br/><sub><code>photo-mode-en.png</code> — Photo Mode, snow</sub> | <a href="shots/final/photo-snow-fr.png"><img src="shots/final/photo-snow-fr.png" alt="Photo Mode on the snow stage, French interface" width="440" /></a><br/><sub><code>photo-snow-fr.png</code> — Photo Mode, snow, Français</sub> |
| <a href="shots/final/pause-en.png"><img src="shots/final/pause-en.png" alt="Pause menu in English" width="440" /></a><br/><sub><code>pause-en.png</code> — Pause, English</sub> | <a href="shots/final/results-alpine-fr.png"><img src="shots/final/results-alpine-fr.png" alt="Results screen for Col de l'Aigle in French" width="440" /></a><br/><sub><code>results-alpine-fr.png</code> — Results, Col de l'Aigle, Français</sub> |
| <a href="shots/final/crowd-start-fr.png"><img src="shots/final/crowd-start-fr.png" alt="Start-line public, including photographers holding black cameras, at Col de l'Aigle" width="440" /></a><br/><sub><code>crowd-start-fr.png</code> — Start public with black-camera photographers, day</sub> | <a href="shots/final/crowd-finish-fr.png"><img src="shots/final/crowd-finish-fr.png" alt="Finish-line public at Col de l'Aigle" width="440" /></a><br/><sub><code>crowd-finish-fr.png</code> — Finish public, day</sub> |
| <a href="shots/final/crowd-camera-fr.png"><img src="shots/final/crowd-camera-fr.png" alt="Close-up of a spectator holding a black camera" width="440" /></a><br/><sub><code>crowd-camera-fr.png</code> — Photographer holding a black camera (Photo Mode close-up)</sub> | <a href="shots/final/night-start-fr.png"><img src="shots/final/night-start-fr.png" alt="Night start line with public kept only at the circuit ends under headlights and a starry sky" width="440" /></a><br/><sub><code>night-start-fr.png</code> — Night start with end-only public, stars and headlights</sub> |

The first ten were captured from the production build on the real-GPU Chrome session with a fresh profile (`localStorage` + IndexedDB cleared) before the cabin/handling pass: cars sit on the road with tyres in contact in the title, garage, chase and Photo Mode views, and Photo Mode renders the complete exterior car with glass. Exterior appearance after the pass was re-checked in Photo Mode on all three cars and in chase on Aigle (see [Real-browser verification](#real-browser-verification)). The four new images were captured from the issues #13–#15 build in real Windows Chrome at 1602×1002 (1.25 DPR), before the issue #16 road-border and cliff-relief/rock-material passes: `crowd-start-fr.png` and `crowd-finish-fr.png` show spectators on both sides of the gantries with black-camera photographers, `crowd-camera-fr.png` is a hide-UI Photo Mode close-up of a photographer, and `night-start-fr.png` shows the night start with only the start/finish public remaining. Car authoring previews remain in `shots/models/`.

---

<a id="test-api" name="test-api"></a>

## 🧪 Test API

`window.__rallye` is exposed for automated verification (and `window.__game` for debugging):

```js
__rallye.ready                 // true once the title scene is live
__rallye.info()                // adapter fields, format, canvas/internal size, settings, language, screen, gamepad
__rallye.state()               // screen, race phase, telemetry summary, checkpoint delta, skid segment count, Alpine tunnel span, timeOfDay, gamepadRumble/haptics/rumble, windshieldFx + windshield, noddingDog + noddingDogPose {nod, tilt}, weather/wipers, ghost info, ghostPick/ghostRuns/ghostDialog, stageRecap + recapActive/recapAvailable/recap {stage, car, clipKind, clipIndex, clipCount, shotKind, shotIndex, replayTime, elapsed, duration, progress}, results, championship, photoLook, subjectDist, motionSpeed, galleryOpen/galleryCount/galleryView/galleryConfirm
__rallye.perf()                // samples, fpsAvg/fpsMin, frameMsAvg/P95, renderScale, adaptiveSteps, adapter
__rallye.resetPerf()
__rallye.start({ mode, stage, car, livery, difficulty, ghost, autopilot, skipCountdown, testInput, timeOfDay })
__rallye.control({ throttle, brake, steer, handbrake, shiftUp, shiftDown })  // virtual pedal input
__rallye.autopilot(true|false)
__rallye.skipCountdown()
__rallye.simulate(seconds)     // fast-forward the live race synchronously (autopilot / testInput)
__rallye.teleport(s, speedKmh, lateral)
__rallye.reset() / __rallye.setPaused(bool) / __rallye.setCamera('chase'|'hood'|'cockpit')
__rallye.openPhoto({ pos, yaw, pitch, fov, hideUI, exposureEv, hour, filter, dof, dofFocus, dofStrength, shutter, hideCar }) / __rallye.closePhoto() / __rallye.capture()
__rallye.photo() / __rallye.setPhoto({ exposureEv, hour, filter, dof, dofFocus, dofStrength, shutter, hideCar, fov }) / __rallye.resetPhoto() / __rallye.focusPhoto() / __rallye.savePhoto()
__rallye.openGallery() / __rallye.closeGallery() / __rallye.galleryMetas() / __rallye.openGalleryShot(id) / __rallye.closeGalleryShot()
__rallye.downloadGalleryShot(id?) / __rallye.deleteGalleryShot(id) / __rallye.clearGalleryAll() / __rallye.refreshGallery()
__rallye.setTestPad({ buttons: [...booleans], axes: [lx, ly, rx, ry] } | null)   // standard-mapping controller test hook; null returns to real pads
__rallye.setLanguage('auto'|'en'|'fr') / __rallye.setQuality('low'|'balanced'|'high'|'ultra')
__rallye.setSetting(key, value) / __rallye.setTimeOfDay(stage, 'day'|'night') / __rallye.ui() / __rallye.goTitle()
__rallye.skipRecap() / __rallye.watchRecap() / __rallye.recap() / __rallye.seekRecap(seconds)
__rallye.exportGhostCode({ stage, car, target: 'selected'|'best' })   // resolves to the text code or null
__rallye.openGhostExport(target) / __rallye.openGhostImport()
__rallye.importGhostCode(text) / __rallye.selectGhost(id|'best') / __rallye.deleteGhost(id) / __rallye.refreshGhosts()
```

`state()` is the quickest way to inspect a run: `screen`, `phase`, `elapsed`, `finishTime`, `s`, `speedKmh`, `gear`, `rpm`, `lateral`, `onRoad`, `airborne`, `ghostLoaded`, `ghostSamples`, `results` and `championship` are all included, along with `splitIndex`, `splitDelta: { text, cls } | null` (the checkpoint delta currently shown next to the timer), `skidSegments` (live tyre-mark ribbon count), `tunnel: { startS, endS } | null`, `noddingDog` (Settings switch value) and `noddingDogPose: { nod, tilt }` (rounded radians, live cockpit spring pose); `recap: null` outside a recap, and `recapActive`/`recapAvailable` distinguish an active montage from a retained last-run replay. `ui()` also reports `ghostDialog` (`'export' | 'import' | null`). `capture()` returns `{ dataUrl, size, width, height }` from the rendered LDR texture; `savePhoto()` also downloads the PNG and adds it to the gallery. `setTestPad()` feeds the same InputManager/navigation code as a standard-mapping Xbox pad for automation.

---

<a id="credits-notes" name="credits-notes"></a>

## 🙏 Credits & notes

- Design, code, procedural stages, UI, sound and shaders are original to this project.
- Cars were authored and rendered in Blender (Cycles/CUDA previews under `shots/models/`) with generator scripts kept in `assets_src/blender/`; `inspect_glb.py` validates the GLB contract and regenerates `public/models/cars.json`.
- Fonts are open-source packages (`@fontsource/barlow`, `@fontsource/barlow-condensed`, `@fontsource/ibm-plex-mono`).
- No external network requests are required at runtime; everything is served from the built site.
- Runtime dependencies are fonts only. Dev dependencies: Vite, TypeScript, Vitest, `@webgpu/types`, `@types/node` and `playwright-core`.
- Source, issues, CI and live site: [github.com/niuqsoj/rallye](https://github.com/niuqsoj/rallye) (public, `main` branch, GitHub Actions CI on Node 22) · **Play online:** [niuqsoj.github.io/rallye](https://niuqsoj.github.io/rallye/).
- **Controller caveats:** the menu-navigation layer targets standard-mapping pads (Xbox layout). Typing/pasting a long ghost import code still requires a keyboard; browser-gated fullscreen, audio unlock and clipboard actions may be refused when triggered only from controller polling. Automated verification used `setTestPad`; real Xbox hardware was not attached.
- **Photo caveats:** effects are photo-only and session-only (reset on each Photo Mode entry); the time-of-day slider changes lighting/sky from the stage's existing day/night rigs without changing weather, physics, records or the saved garage day/night setting. Shutter panning is a synthetic depth-aware post blur based on the speed when Photo Mode opened (not temporal accumulation), and it has no effect when opened from a standstill. The gallery stores up to 12 shots / 48 MB locally in the browser and is not shared across devices or browsers.

<a id="license" name="license"></a>

## 📄 License

MIT — see [`LICENSE`](LICENSE).
