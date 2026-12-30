// Cockpit windscreen dirt/damage state. Pure logic (no DOM/WebGPU) so it can be
// exercised headlessly: hard barrier/tree hits add up to three hairline impacts
// outside the driver's central sightline; stage start/retry clears everything.
import { clamp } from './math';

export interface WindshieldBounds {
  xMin: number; xMax: number;
  yMin: number; yMax: number;
  /** Driver sightline centre in car-local metres and the radius kept clear of chips. */
  sightX: number; sightY: number; sightR: number;
}

export interface WindshieldImpact {
  /** Car-local windscreen coordinates in metres (model space X/Y). */
  x: number; y: number;
  /** 0..1 crack reach/opacity; scales with the collision impulse. */
  strength: number;
  /** 0..1 shader seed for arm angles / lengths. */
  seed: number;
}

export interface WindshieldState {
  impacts: WindshieldImpact[];
  /** Seconds until another hit may add a chip (prevents contact jitter stacking all three). */
  cooldown: number;
  /** Deterministic counter used for chip placement and seeds. */
  counter: number;
}

export const WINDSHIELD_MAX_IMPACTS = 3;
/** Collision impulse below which the glass stays intact (physics reports hard hits above 1800). */
export const WINDSHIELD_HIT_MIN = 1800;
/** Impulse mapped to the strongest chip. */
export const WINDSHIELD_HIT_FULL = 4400;
/** Minimum spacing between hits so chips do not stack into an unreadable blob. */
export const WINDSHIELD_COOLDOWN = 0.4;
/** Minimum distance between chip centres. */
export const WINDSHIELD_CHIP_SPACING = 0.13;
/** Chip centres stay this far inside the placement bounds. */
const EDGE_MARGIN = 0.035;

export function createWindshieldState(): WindshieldState {
  return { impacts: [], cooldown: 0, counter: 0 };
}

export function resetWindshield(state: WindshieldState) {
  state.impacts = [];
  state.cooldown = 0;
  state.counter = 0;
}

export function tickWindshield(state: WindshieldState, dt: number) {
  if (state.cooldown > 0) state.cooldown = Math.max(0, state.cooldown - dt);
}

function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Try to add one impact for a hard collision impulse. Returns true when a chip
 * was added. Only impulses at/above the threshold count, chips share a short
 * cooldown, never enter the sight circle, and the stage is capped at three.
 */
export function addWindshieldImpact(state: WindshieldState, impulse: number, b: WindshieldBounds): boolean {
  if (!(Number.isFinite(impulse) && impulse >= WINDSHIELD_HIT_MIN)) return false;
  if (state.cooldown > 0 || state.impacts.length >= WINDSHIELD_MAX_IMPACTS) return false;

  const xLo = Math.min(b.xMin, b.xMax) + EDGE_MARGIN;
  const xHi = Math.max(b.xMin, b.xMax) - EDGE_MARGIN;
  const yLo = Math.min(b.yMin, b.yMax) + EDGE_MARGIN;
  const yHi = Math.max(b.yMin, b.yMax) - EDGE_MARGIN;
  if (xHi <= xLo || yHi <= yLo) return false;

  const s = clamp((impulse - WINDSHIELD_HIT_MIN) / (WINDSHIELD_HIT_FULL - WINDSHIELD_HIT_MIN), 0, 1);
  const base = state.counter;
  let chosen: { x: number; y: number; seed: number } | null = null;
  // Deterministic rejection sampling: up to 24 candidate points across the
  // screen, preferring none inside the driver's forward sight circle or on top
  // of an earlier chip. This keeps every hit usable even after three impacts.
  for (let attempt = 0; attempt < 24 && !chosen; attempt++) {
    const k = base * 37 + attempt * 3 + 1;
    const x = xLo + (xHi - xLo) * hash01(k);
    const y = yLo + (yHi - yLo) * hash01(k + 1);
    if (Math.hypot(x - b.sightX, y - b.sightY) < b.sightR) continue;
    if (state.impacts.some(p => Math.hypot(p.x - x, p.y - y) < WINDSHIELD_CHIP_SPACING)) continue;
    chosen = { x, y, seed: hash01(k + 2) };
  }
  if (!chosen) return false;

  const strength = 0.58 + 0.42 * s;
  state.counter++;
  state.cooldown = WINDSHIELD_COOLDOWN;
  state.impacts.push({ x: chosen.x, y: chosen.y, strength, seed: chosen.seed });
  return true;
}
