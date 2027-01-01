import type { VehicleInput } from './physics';

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyC', 'KeyP', 'KeyM', 'KeyF', 'KeyH', 'KeyL',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'Escape', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
  'BracketLeft', 'BracketRight',
]);

export class InputManager {
  private down = new Set<string>();
  private edges = new Set<string>();
  private wheel = 0;
  mouseDX = 0; mouseDY = 0;
  private capturing = false;
  gamepadConnected = false;
  gamepadHaptics = false;
  padName = '';
  private prevPadButtons: boolean[] = [];
  private padEdges = new Set<number>();
  private padDown: boolean[] = [];
  private padPause = false;
  private testPad: Gamepad | null = null;
  private rumbleTimer = 0;
  private rumbleStrong = 0;
  private rumbleWeak = 0;
  private rumbleOn = false;

  constructor(private target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (isFormTarget(e.target)) return;
      if (this.capturing && GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.edges.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    window.addEventListener('blur', () => { this.down.clear(); this.wheel = 0; this.stopRumble(); });
    target.addEventListener('wheel', (e) => { if (this.capturing) { e.preventDefault(); this.wheel += Math.sign(e.deltaY); } }, { passive: false });
    for (const name of ['gamepadconnected', 'gamepaddisconnected']) {
      window.addEventListener(name, () => this.scanGamepads());
    }
    this.scanGamepads();
  }

  setCapturing(v: boolean) {
    this.capturing = v;
    if (!v) { this.wheel = 0; this.mouseDX = 0; this.mouseDY = 0; }
  }

  scanGamepads() {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) {
      if (p && p.connected) {
        this.gamepadConnected = true; this.padName = p.id;
        this.gamepadHaptics = this.hasActuator(p);
        return;
      }
    }
    this.gamepadConnected = false;
    this.gamepadHaptics = false;
  }

  /** Test-only injection point for controller automation; pass null to return to real pads. */
  setTestPad(pad: Gamepad | null) { this.testPad = pad; this.prevPadButtons = []; this.padEdges.clear(); this.padDown = []; }

  private getPad(): Gamepad | null {
    if (this.testPad) return this.testPad;
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  private getActuator(pad: Gamepad | null): any {
    const a = (pad as any)?.vibrationActuator;
    if (!a) return null;
    return typeof a.playEffect === 'function' || typeof a.rumble === 'function' ? a : null;
  }

  private hasActuator(pad: Gamepad | null): boolean {
    return !!this.getActuator(pad);
  }

  private playEffect(actuator: any, strong: number, weak: number, durationMs: number) {
    try {
      let p: any;
      if (typeof actuator.playEffect === 'function') {
        p = actuator.playEffect('dual-rumble', { startDelay: 0, duration: durationMs, strongMagnitude: strong, weakMagnitude: weak });
      } else if (typeof actuator.rumble === 'function') {
        p = actuator.rumble(strong, weak, durationMs);
      }
      if (p && typeof p.catch === 'function') p.catch(() => { /* unsupported / interrupted */ });
    } catch { /* ignore gamepad implementations that throw */ }
  }

  /**
   * Drive the connected gamepad's dual-rumble actuator. Throttled (~11 Hz) so the
   * effect stays alive without spamming the browser, but reacts immediately when the
   * target changes noticeably (collisions, landings). Disabled or unsupported pads
   * are a no-op; `stopRumble()` cancels an active effect.
   */
  applyRumble(strong: number, weak: number, dt: number, enabled = true) {
    if (!enabled) { this.stopRumble(); return; }
    const pad = this.getPad();
    const actuator = this.getActuator(pad);
    this.gamepadHaptics = !!actuator;
    if (!actuator) {
      this.rumbleTimer = 0; this.rumbleStrong = 0; this.rumbleWeak = 0; this.rumbleOn = false;
      return;
    }
    const s = Math.max(0, Math.min(1, Number.isFinite(strong) ? strong : 0));
    const w = Math.max(0, Math.min(1, Number.isFinite(weak) ? weak : 0));
    this.rumbleTimer -= dt;
    const changed = Math.abs(s - this.rumbleStrong) > 0.06 || Math.abs(w - this.rumbleWeak) > 0.06;
    if (this.rumbleTimer > 0 && !changed) return;
    const active = s >= 0.02 || w >= 0.02;
    if (!this.rumbleOn && !active) return;
    this.rumbleStrong = s; this.rumbleWeak = w; this.rumbleOn = active;
    this.rumbleTimer = active ? 0.09 : 0;
    this.playEffect(actuator, s, w, active ? 120 : 1);
  }

  stopRumble() {
    if (!this.rumbleOn && this.rumbleStrong === 0 && this.rumbleWeak === 0) return;
    const actuator = this.getActuator(this.getPad());
    if (actuator) {
      try {
        if (typeof actuator.reset === 'function') {
          const p = actuator.reset();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } else this.playEffect(actuator, 0, 0, 1);
      } catch { /* ignore */ }
    }
    this.rumbleTimer = 0; this.rumbleStrong = 0; this.rumbleWeak = 0; this.rumbleOn = false;
  }

  update() {
    const pad = this.getPad();
    if (!pad) {
      this.gamepadConnected = false; this.gamepadHaptics = false;
      this.rumbleTimer = 0; this.rumbleStrong = 0; this.rumbleWeak = 0; this.rumbleOn = false;
      this.padEdges.clear(); this.padDown = [];
      return;
    }
    this.gamepadConnected = true; this.padName = pad.id;
    this.gamepadHaptics = this.hasActuator(pad);
    const btn = (i: number) => !!pad.buttons[i]?.pressed;
    const prev = this.prevPadButtons;
    const pressed = (i: number) => btn(i) && !prev[i];
    if (pressed(9)) { this.edges.add('GamepadPause'); }
    if (pressed(3)) { this.edges.add('GamepadCamera'); }
    if (pressed(8)) { this.edges.add('GamepadReset'); }
    if (pressed(0)) { this.edges.add('GamepadHandbrakeDown'); }
    this.padEdges.clear();
    const n = Math.max(pad.buttons.length, prev.length);
    for (let i = 0; i < n; i++) if (btn(i) && !prev[i]) this.padEdges.add(i);
    this.padDown = Array.from({ length: n }, (_, i) => btn(i));
    this.prevPadButtons = this.padDown.slice();
    // Menu shortcut: start resumes/pauses via edge even when not capturing.
  }

  /** Consume a controller button edge (standard mapping indices). */
  consumePadButton(index: number): boolean {
    if (!this.padEdges.has(index)) return false;
    this.padEdges.delete(index);
    return true;
  }

  /** True while a controller button is held (standard mapping indices). */
  padButtonDown(index: number): boolean {
    return !!this.padDown[index];
  }

  /** Left stick vector for menu navigation (deadzone applied by the caller). */
  padLeftStick(): { x: number; y: number } {
    const pad = this.getPad();
    return { x: pad?.axes[0] ?? 0, y: pad?.axes[1] ?? 0 };
  }

  /** Right stick vector for controller look in Photo Mode. */
  padRightStick(): { x: number; y: number } {
    const pad = this.getPad();
    return { x: pad?.axes[2] ?? 0, y: pad?.axes[3] ?? 0 };
  }

  isDown(code: string) { return this.down.has(code); }
  pressed(code: string) { return this.down.has(code) || this.edges.has(code); }
  consume(code: string): boolean {
    if (this.edges.has(code)) { this.edges.delete(code); return true; }
    return false;
  }
  consumeWheel(): number { const w = this.wheel; this.wheel = 0; return w; }
  endFrame() { this.edges.clear(); this.mouseDX = 0; this.mouseDY = 0; }
  clearMouse() { this.mouseDX = 0; this.mouseDY = 0; }

  // Raw movement for photo mode
  photoAxes(): { fwd: number; strafe: number; up: number; fast: boolean } {
    let fwd = 0, strafe = 0, up = 0;
    if (this.down.has('KeyW') || this.down.has('ArrowUp')) fwd += 1;
    if (this.down.has('KeyS') || this.down.has('ArrowDown')) fwd -= 1;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) strafe += 1;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) strafe -= 1;
    if (this.down.has('KeyE') || this.down.has('Space')) up += 1;
    if (this.down.has('KeyQ') || this.down.has('ControlLeft')) up -= 1;
    const pad = this.getPad();
    if (pad) {
      const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
      if (Math.abs(ax) > 0.15) strafe += ax;
      if (Math.abs(ay) > 0.15) fwd -= ay;
      up += (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
    }
    return { fwd: Math.max(-1, Math.min(1, fwd)), strafe: Math.max(-1, Math.min(1, strafe)), up: Math.max(-1, Math.min(1, up)), fast: this.down.has('ShiftLeft') || this.down.has('ShiftRight') };
  }

  /** Combined keyboard + gamepad driving input for one simulation tick. */
  drivingInput(manualGearbox: boolean): VehicleInput {
    let throttle = (this.down.has('KeyW') || this.down.has('ArrowUp')) ? 1 : 0;
    let brake = (this.down.has('KeyS') || this.down.has('ArrowDown')) ? 1 : 0;
    let steer = 0;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) steer -= 1;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) steer += 1;
    let handbrake = this.down.has('Space') ? 1 : 0;

    // Digital steering ramp: a short smoothing so taps and holds feel natural.
    const pad = this.getPad();
    if (pad) {
      const ax = pad.axes[0] ?? 0;
      const dead = 0.12;
      if (Math.abs(ax) > dead) {
        const a = (Math.abs(ax) - dead) / (1 - dead);
        steer += Math.sign(ax) * Math.pow(a, 1.35) * 1.15;
      }
      const rt = pad.buttons[7]?.value ?? 0, lt = pad.buttons[6]?.value ?? 0;
      throttle = Math.max(throttle, rt);
      brake = Math.max(brake, lt);
      if (pad.buttons[0]?.pressed) handbrake = 1;
      if (pad.buttons[14]?.pressed) steer -= 1;
      if (pad.buttons[15]?.pressed) steer += 1;
    }
    steer = Math.max(-1, Math.min(1, steer));
    return { throttle, brake, steer, handbrake };
  }

  // Edge tracking for pad shoulder buttons, consumed once per frame.
  private shiftPadPrev = [false, false];
  /** Edge flags for gamepad shift buttons, consume once per rendered frame. */
  padShiftEdges(): { up: boolean; down: boolean } {
    const pad = this.getPad();
    if (!pad) return { up: false, down: false };
    const upNow = !!pad.buttons[5]?.pressed && !this.shiftPadPrev[0];
    const downNow = !!pad.buttons[4]?.pressed && !this.shiftPadPrev[1];
    this.shiftPadPrev = [!!pad.buttons[5]?.pressed, !!pad.buttons[4]?.pressed];
    return { up: upNow, down: downNow };
  }
}

function isFormTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || t.isContentEditable;
}
