/**
 * Pure focus-navigation helpers for controller-driven menus. No DOM access so
 * the geometry, repeat timing and value stepping can be unit tested in Node.
 */

export type NavDir = 'up' | 'down' | 'left' | 'right';

export interface NavRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const NAV_REPEAT_DELAY = 0.38;
export const NAV_REPEAT_RATE = 0.105;

/**
 * Pick the best focus target in a direction using center-to-center distance plus
 * a perpendicular misalignment penalty. Items whose center is not in the requested
 * half-plane (within a small tolerance for sub-pixel overlap) are ignored.
 */
export function pickNavTarget<T extends NavRect>(items: readonly T[], current: T | null, dir: NavDir): T | null {
  if (!items.length) return null;
  if (!current) return items[0] ?? null;
  const cx = current.x + current.w / 2;
  const cy = current.y + current.h / 2;
  let bestOverlap: T | null = null;
  let bestOverlapScore = Infinity;
  let bestAny: T | null = null;
  let bestAnyScore = Infinity;
  for (const it of items) {
    if (it === current) continue;
    const ix = it.x + it.w / 2;
    const iy = it.y + it.h / 2;
    const dx = ix - cx;
    const dy = iy - cy;
    let primary: number, perp: number, overlap: number;
    switch (dir) {
      case 'right':
      case 'left': {
        primary = dir === 'right' ? dx : -dx;
        perp = Math.abs(dy);
        overlap = Math.min(current.y + current.h, it.y + it.h) - Math.max(current.y, it.y);
        break;
      }
      default: {
        primary = dir === 'down' ? dy : -dy;
        perp = Math.abs(dx);
        overlap = Math.min(current.x + current.w, it.x + it.w) - Math.max(current.x, it.x);
        break;
      }
    }
    if (primary <= 4) continue;
    // A control sharing the perpendicular span (same table row / form column)
    // always wins over a diagonal one, even if the diagonal center is closer.
    if (overlap > 0) {
      const os = primary + perp * 0.12;
      if (os < bestOverlapScore - 1e-6) { bestOverlapScore = os; bestOverlap = it; }
    }
    const score = primary + perp * 2.1;
    if (score < bestAnyScore - 1e-6) { bestAnyScore = score; bestAny = it; }
  }
  return bestOverlap ?? bestAny;
}

export interface RepeatState {
  dir: NavDir | null;
  held: number;
  next: number;
}

export function createRepeatState(): RepeatState {
  return { dir: null, held: 0, next: 0 };
}

/**
 * Advance one held direction. Returns the number of navigation steps to perform
 * this frame (0 or 1), updating the state's repeat timer.
 */
export function updateRepeat(state: RepeatState, dir: NavDir | null, dt: number): number {
  if (dir !== state.dir) {
    state.dir = dir;
    state.held = 0;
    state.next = NAV_REPEAT_DELAY;
    return dir ? 1 : 0;
  }
  if (!dir) {
    state.held = 0;
    return 0;
  }
  state.held += Math.max(0, dt);
  if (state.held >= state.next) {
    // Keep the cadence stable without firing a burst after a long frame.
    state.next = state.held + NAV_REPEAT_RATE;
    return 1;
  }
  return 0;
}

/** Step a range value by `dir` units of `step`, snapping to the step grid and clamping. */
export function stepRange(value: number, min: number, max: number, step: number, dir: -1 | 1): number {
  const s = step > 0 ? step : 1;
  const n = Math.round((value - min) / s) + dir;
  return Math.max(min, Math.min(max, Math.round((min + n * s) * 1e6) / 1e6));
}

/** Cycle a select option index; dir -1 / +1. */
export function cycleIndex(current: number, count: number, dir: -1 | 1): number {
  if (count <= 0) return 0;
  return ((current + dir) % count + count) % count;
}

/** Choose a direction from a combined stick + D-pad vector, ignoring small deflections. */
export function dirFromVector(x: number, y: number, threshold = 0.5): NavDir | null {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (Math.max(ax, ay) < threshold) return null;
  if (ax >= ay) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}
