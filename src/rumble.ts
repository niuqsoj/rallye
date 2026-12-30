// Pure gamepad rumble mapping: telemetry + impact events -> dual-rumble motor
// targets (strong = low-frequency, weak = high-frequency). Kept free of DOM /
// WebGPU imports so it can be tested headlessly.
//
// Behaviour (issue #13): no constant vibration while driving on the road.
// The motors only spin when the car is outside the road, plus one short pulse
// per impact when it collides with a barrier or tree. `updateRumble` latches a
// collision contact so holding against a wall does not retrigger the pulse.

import type { SurfaceKind } from './types';

export interface RumbleInput {
  /** Signed vehicle speed in m/s (absolute value is used). */
  speed: number;
  throttle: number;
  brake: number;
  handbrake: number;
  slipFront: number;
  slipRear: number;
  surface: SurfaceKind;
  onRoad: boolean;
  airborne: boolean;
  /** Collision impulse accumulated this frame (light taps are ignored below the threshold). */
  collision: number;
  /** Strongest landing impact in m/s for this frame (0 when none; landings do not rumble). */
  landing: number;
}

export interface RumbleTargets {
  strong: number;
  weak: number;
}

/** Minimum collision impulse that counts as hitting a barrier/tree. */
export const RUMBLE_COLLISION_THRESHOLD = 250;
/** Duration of the single collision pulse in seconds. */
export const RUMBLE_PULSE_DURATION = 0.34;
/** Time without collision contact before a new hit can trigger another pulse. */
export const RUMBLE_CONTACT_RELEASE = 0.14;

export interface RumbleMemory {
  /** Remaining time of the active collision pulse (s). */
  pulseT: number;
  /** Duration the active pulse started with (s). */
  pulseDur: number;
  pulseStrong: number;
  pulseWeak: number;
  /** True while the car is still in contact with the obstacle/barrier. */
  contact: boolean;
  /** Time since the last collision signal (s). */
  quietT: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

export function createRumbleMemory(): RumbleMemory {
  return { pulseT: 0, pulseDur: RUMBLE_PULSE_DURATION, pulseStrong: 0, pulseWeak: 0, contact: false, quietT: 0 };
}

function offRoadTargets(s: RumbleInput): RumbleTargets {
  // Outside the road: rumble with speed and slightly more on rough stages.
  // Airborne over the verge is silent until the wheels are back on the ground.
  if (s.onRoad || s.airborne) return { strong: 0, weak: 0 };
  const speed = Math.abs(Number.isFinite(s.speed) ? s.speed : 0);
  const moving = clamp01(speed / 2.2);
  const speedN = clamp01(speed / 28);
  const roughness = s.surface === 'snow' ? 0.88 : s.surface === 'gravel' ? 0.94 : 1.0;
  const amount = clamp01((0.3 + 0.7 * speedN) * moving) * roughness;
  return { strong: clamp01(amount * 0.62), weak: clamp01(amount * 0.9) };
}

function collisionTargets(collision: number): RumbleTargets {
  if (!(Number.isFinite(collision) && collision > RUMBLE_COLLISION_THRESHOLD)) return { strong: 0, weak: 0 };
  const c = clamp01(collision / 4200);
  return { strong: clamp01(0.62 + c * 0.35), weak: clamp01(0.42 + c * 0.4) };
}

/**
 * Stateless instantaneous mapping. On-road driving returns zero; off-road driving
 * returns speed-scaled roughness rumble; a collision above the threshold returns a
 * burst. Use `updateRumble` for the one-pulse-per-impact latch used by the game.
 */
export function computeRumble(s: RumbleInput): RumbleTargets {
  const off = offRoadTargets(s);
  const hit = collisionTargets(s.collision);
  return { strong: clamp01(Math.max(off.strong, hit.strong)), weak: clamp01(Math.max(off.weak, hit.weak)) };
}

/**
 * Stateful mapping: combines the off-road rumble with a single decaying pulse
 * on the rising edge of a collision. While the collision stays active (e.g.
 * scraping along a barrier) the pulse is not retriggered; it only fires again
 * after contact has been quiet for `RUMBLE_CONTACT_RELEASE` seconds and a new
 * impact occurs.
 */
export function updateRumble(mem: RumbleMemory, s: RumbleInput, dt: number): RumbleTargets {
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const hit = Number.isFinite(s.collision) && s.collision > RUMBLE_COLLISION_THRESHOLD;
  if (hit) {
    mem.quietT = 0;
    if (!mem.contact) {
      mem.contact = true;
      const burst = collisionTargets(s.collision);
      mem.pulseStrong = burst.strong;
      mem.pulseWeak = burst.weak;
      mem.pulseT = RUMBLE_PULSE_DURATION;
      mem.pulseDur = RUMBLE_PULSE_DURATION;
    }
  } else {
    mem.quietT += step;
    if (mem.quietT >= RUMBLE_CONTACT_RELEASE) mem.contact = false;
  }

  let pulseStrong = 0;
  let pulseWeak = 0;
  if (mem.pulseT > 0) {
    const k = mem.pulseDur > 0 ? clamp01(mem.pulseT / mem.pulseDur) : 0;
    const env = k * k;
    pulseStrong = mem.pulseStrong * env;
    pulseWeak = mem.pulseWeak * env;
    mem.pulseT = Math.max(0, mem.pulseT - step);
  }

  const off = offRoadTargets(s);
  return {
    strong: clamp01(Math.max(off.strong, pulseStrong)),
    weak: clamp01(Math.max(off.weak, pulseWeak)),
  };
}
