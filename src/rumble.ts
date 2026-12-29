// Pure gamepad rumble mapping: telemetry + impact events -> dual-rumble motor
// targets (strong = low-frequency, weak = high-frequency). Kept free of DOM /
// WebGPU imports so it can be tested headlessly.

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
  /** Accumulated frame collision impulse (only hard hits > 250 are passed). */
  collision: number;
  /** Strongest landing impact in m/s for this frame (0 when none). */
  landing: number;
}

export interface RumbleTargets {
  strong: number;
  weak: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

/** Map driving state to gamepad dual-rumble motor magnitudes in 0..1. */
export function computeRumble(s: RumbleInput): RumbleTargets {
  const speedN = clamp01(Math.abs(s.speed) / 40);
  const grounded = s.airborne ? 0 : 1;
  const surface = !s.onRoad ? 0.17 : s.surface === 'gravel' ? 0.12 : s.surface === 'snow' ? 0.09 : 0.035;
  const rough = surface * speedN * grounded;

  // Low-frequency motor: engine throb + coarse surface texture + heavy hits.
  let strong = 0.035 + speedN * 0.07 + rough * 0.55;
  // High-frequency motor: tyre/surface texture, throttle buzz, wheel slip, handbrake.
  let weak = 0.02 + rough * 0.95 + clamp01(s.throttle) * 0.05 * (0.4 + 0.6 * speedN);

  const slip = clamp01((Math.abs(s.slipFront) + Math.abs(s.slipRear)) * 0.45) * grounded;
  const slide = slip * (0.35 + 0.45 * clamp01(s.throttle));
  weak += slide * 0.5;
  strong += slide * 0.22;

  if (s.handbrake > 0.1 && speedN > 0.05) weak += speedN * 0.22;
  if (s.brake > 0.1 && speedN > 0.05) weak += 0.05 * speedN * grounded;

  if (s.landing > 0.5) {
    const l = clamp01(s.landing / 7);
    strong += l * 0.5;
    weak += l * 0.35;
  }
  if (s.collision > 250) {
    const c = clamp01(s.collision / 4200);
    strong = Math.max(strong, c * 0.9);
    weak = Math.max(weak, c * 0.55);
  }
  return { strong: clamp01(strong), weak: clamp01(weak) };
}
