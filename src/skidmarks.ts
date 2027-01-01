// Tyre-mark ribbon buffer: pure CPU state updated from vehicle telemetry.
// Vertices are laid out as 4 per quad segment (8 floats: pos3, rgba4, edge).

import { makeSurfaceResult, type Track } from './track';
import type { CarTelemetry } from './types';
import type { SurfaceKind } from './types';

export const SKID_MAX_SEGMENTS = 4000;
export const SKID_FLOATS_PER_VERTEX = 8;

export interface SkidTrailState {
  /** Ring-buffer of segment quads: SKID_MAX_SEGMENTS * 4 vertices * 8 floats. */
  data: Float32Array;
  /** Number of live segments (slots 0..count-1 are valid; count caps at the ring size). */
  count: number;
  cursor: number;
  /** True while the active vertices changed since the last render upload. */
  dirty: boolean;
  wheels: {
    valid: boolean;
    x: number; y: number; z: number;
    nx: number; ny: number; nz: number;
  }[];
  lastEmitT: number;
}

export function createSkidState(): SkidTrailState {
  return {
    data: new Float32Array(SKID_MAX_SEGMENTS * 4 * SKID_FLOATS_PER_VERTEX),
    count: 0, cursor: 0, dirty: false,
    wheels: Array.from({ length: 4 }, () => ({ valid: false, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 })),
    lastEmitT: -1,
  };
}

export function clearSkidState(state: SkidTrailState) {
  state.count = 0; state.cursor = 0; state.dirty = true;
  for (const w of state.wheels) w.valid = false;
}

/** Break the current ribbons (teleport/reset) without erasing existing marks. */
export function resetSkidTrail(state: SkidTrailState) {
  for (const w of state.wheels) w.valid = false;
}

export interface SkidSurfaceStyle {
  width: number;
  r: number; g: number; b: number;
  alpha: number;
  threshold: number;
}

const STYLES: Record<SurfaceKind, SkidSurfaceStyle> = {
  tarmac: { width: 0.21, r: 0.022, g: 0.022, b: 0.024, alpha: 0.62, threshold: 0.52 },
  gravel: { width: 0.25, r: 0.04, g: 0.033, b: 0.027, alpha: 0.64, threshold: 0.44 },
  snow: { width: 0.26, r: 0.115, g: 0.155, b: 0.245, alpha: 0.64, threshold: 0.44 },
};

const _s0 = makeSurfaceResult();

function writeQuad(state: SkidTrailState,
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  sideX: number, sideZ: number, halfW: number,
  r: number, g: number, b: number, a: number,
) {
  const slot = state.cursor;
  const o = slot * 4 * SKID_FLOATS_PER_VERTEX;
  const d = state.data;
  // 0 = prevLeft, 1 = prevRight, 2 = curRight, 3 = curLeft
  const write = (vi: number, x: number, y: number, z: number, edge: number) => {
    const p = o + vi * SKID_FLOATS_PER_VERTEX;
    d[p] = x; d[p + 1] = y; d[p + 2] = z;
    d[p + 3] = r; d[p + 4] = g; d[p + 5] = b; d[p + 6] = a; d[p + 7] = edge;
  };
  write(0, ax - sideX * halfW, ay, az - sideZ * halfW, 0);
  write(1, ax + sideX * halfW, ay, az + sideZ * halfW, 1);
  write(2, bx + sideX * halfW, by, bz + sideZ * halfW, 1);
  write(3, bx - sideX * halfW, by, bz - sideZ * halfW, 0);
  state.cursor = (slot + 1) % SKID_MAX_SEGMENTS;
  if (state.count < SKID_MAX_SEGMENTS) state.count++;
  state.dirty = true;
}

/**
 * Advance tyre marks from the vehicle's per-wheel slip/contact telemetry.
 * Call once per simulated frame while racing (not paused / photo / menus).
 */
export function updateSkidMarks(state: SkidTrailState, track: Track, tel: CarTelemetry, wheelRadius: number) {
  const style = STYLES[track.def.surface] ?? STYLES.tarmac;
  // Only emit while gross vehicle speed is non-trivial.
  const speedFactor = Math.min(1, Math.max(0, (tel.speedAbs - 0.8) / 6));
  const airborne = tel.airborne;
  for (let i = 0; i < 4; i++) {
    const w = state.wheels[i];
    const slip = tel.wheelSlip[i] ?? 0;
    const compressed = tel.wheelCompression[i] ?? 0;
    const wx = tel.wheelX[i], wz = tel.wheelZ[i];
    const surf = track.surfaceAt(wx, wz, tel.sampleIndex, _s0);
    const contactY = surf.h;
    const grounded = !airborne && compressed > 0.02 && surf.zone <= 1 && (tel.wheelY[i] - contactY) < wheelRadius + 0.35;
    const active = grounded && speedFactor > 0 && slip > style.threshold;
    if (!active) { w.valid = false; continue; }
    const lift = 0.028;
    const cx = wx + surf.nx * lift, cy = contactY + surf.ny * lift, cz = wz + surf.nz * lift;
    if (!w.valid) {
      w.valid = true; w.x = cx; w.y = cy; w.z = cz; w.nx = surf.nx; w.ny = surf.ny; w.nz = surf.nz;
      continue;
    }
    const dx = cx - w.x, dy = cy - w.y, dz = cz - w.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 2.6) {
      // Teleport / vehicle reset: restart the ribbon without connecting far away.
      w.x = cx; w.y = cy; w.z = cz; w.nx = surf.nx; w.ny = surf.ny; w.nz = surf.nz;
      continue;
    }
    if (dist < 0.045) continue;
    // Ribbon width direction: perpendicular to travel on the contact plane.
    let sx = surf.ny * dz - surf.nz * dy;
    let sy = surf.nz * dx - surf.nx * dz;
    let sz = surf.nx * dy - surf.ny * dx;
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx /= sl; sy /= sl; sz /= sl;
    // Project onto the tangent plane so the edges hug the surface.
    const intensity = Math.min(1, Math.max(0.15, (slip - style.threshold + 0.14) / 1.15)) * Math.min(1, 0.35 + speedFactor * 0.65);
    writeQuad(state, w.x, w.y, w.z, cx, cy, cz, sx, sz, style.width * 0.5, style.r, style.g, style.b, style.alpha * intensity);
    w.x = cx; w.y = cy; w.z = cz; w.nx = surf.nx; w.ny = surf.ny; w.nz = surf.nz;
  }
}
