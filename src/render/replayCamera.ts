import { buildCamera, type CameraState } from './camera';
import { clamp, type V3 } from '../math';
import { sampleReplay, type RecapShot, type ReplayShotKind, type StageReplay } from '../replay';
import type { Track } from '../track';

type CenterSample = { x: number; y: number; z: number; fx: number; fy: number; fz: number; rx: number; rz: number; nx: number; ny: number; nz: number; halfWidth: number; k: number };
const cA: CenterSample = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
const cB: CenterSample = { ...cA };

function hnorm(x: number, z: number): [number, number] {
  const l = Math.hypot(x, z);
  return l > 1e-5 ? [x / l, z / l] : [0, 1];
}

/** A point offset laterally from the centreline, kept above terrain and road. */
function roadsidePoint(track: Track, s: number, lateral: number, height: number): V3 {
  track.centerAt(s, cB);
  const x = cB.x + cB.rx * lateral, z = cB.z + cB.rz * lateral;
  const ground = track.heightAt(x, z);
  const y = Math.max(cB.y + height, ground + 0.65);
  return [x, y, z];
}

function add(a: V3, b: V3): V3 { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dist(a: V3, b: V3): number { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }

function safeAbove(track: Track, pos: V3, car: V3, minDist = 1.7): V3 {
  const ground = track.heightAt(pos[0], pos[2]) + 0.7;
  const p: V3 = [pos[0], Math.max(pos[1], ground), pos[2]];
  // Never let a moving camera end up inside the car body.
  if (dist(p, car) < minDist) {
    p[1] += minDist - dist(p, car) + 0.15;
  }
  return p;
}

/**
 * Deterministic TV-style camera for one recap shot. Static trackside/finish
 * cameras sit outside the barrier line and above the terrain; orbit/chase shots
 * follow the replay car smoothly from the interpolated samples.
 */
export function buildReplayCamera(shot: RecapShot, replay: StageReplay, time: number, track: Track, aspect: number): CameraState {
  const cur = sampleReplay(replay, time);
  const midT = (shot.start + shot.end) * 0.5;
  const mid = sampleReplay(replay, midT) ?? cur;
  if (!cur || !mid) {
    return buildCamera([0, 8, -18], [0, 0, 1], [0, 1, 0], 45, aspect, 0.1, 1800);
  }
  const kind: ReplayShotKind = shot.kind;
  const carPos = cur.p;
  const target: V3 = [carPos[0], carPos[1] + 0.55, carPos[2]];
  const seed = shot.seed;
  const side = seed % 2 === 0 ? 1 : -1;

  if (kind === 'trackside' || kind === 'low') {
    track.centerAt(mid.s, cA);
    const low = kind === 'low';
    const ahead = low ? 4.4 + (seed % 3) * 0.7 : 6.5 + (seed % 3) * 1.1;
    const lateral = side * (cA.halfWidth + (low ? 1.9 : 2.3));
    const height = low ? 1.02 + (seed % 2) * 0.16 : 1.35 + ((seed >> 1) % 3) * 0.32;
    const pos = roadsidePoint(track, mid.s + ahead, lateral, height);
    const fov = low ? 40 + (seed % 3) * 2 : 32 + (seed % 3) * 2;
    return buildCamera(pos, sub(low ? [target[0], target[1] - 0.15, target[2]] : target, pos), [0, 1, 0], fov, aspect, 0.18, 1800);
  }

  if (kind === 'finish') {
    track.centerAt(track.finishS, cA);
    const lateral = side * (cA.halfWidth + 2.6);
    const pos = roadsidePoint(track, track.finishS + 9, lateral, 2.25 + (seed % 2) * 0.35);
    return buildCamera(pos, sub(target, pos), [0, 1, 0], 35, aspect, 0.18, 1800);
  }

  if (kind === 'orbit') {
    track.centerAt(cur.s, cA);
    const [fx, fz] = hnorm(cA.fx, cA.fz);
    const [rx, rz] = hnorm(cA.rx, cA.rz);
    const u = clamp((time - shot.start) / Math.max(0.05, shot.end - shot.start), 0, 1);
    const radius = 8.2 + (seed % 3) * 1.3;
    const baseAng = side * (0.95 + ((seed >> 1) % 3) * 0.22);
    const ang = baseAng + (u - 0.5) * 0.55 * side;
    const ax = fx * Math.cos(ang) + rx * Math.sin(ang);
    const az = fz * Math.cos(ang) + rz * Math.sin(ang);
    const height = 3.1 + ((seed >> 2) % 3) * 0.55;
    const rawPos: V3 = [carPos[0] + ax * radius, carPos[1] + height, carPos[2] + az * radius];
    const pos = safeAbove(track, rawPos, carPos, 2.2);
    return buildCamera(pos, sub(add(carPos, [0, 0.6, 0]), pos), [0, 1, 0], 47 + (seed % 3) * 2, aspect, 0.2, 1800);
  }

  // chase
  track.centerAt(cur.s, cA);
  const [fx, fz] = hnorm(cA.fx, cA.fz);
  const [rx, rz] = hnorm(cA.rx, cA.rz);
  const back = 5.8 + (seed % 2) * 0.7;
  const sideOff = side * (0.75 + ((seed >> 1) % 3) * 0.28);
  const height = 1.95 + ((seed >> 2) % 3) * 0.25;
  const rawPos: V3 = [
    carPos[0] - fx * back + rx * sideOff,
    carPos[1] + height,
    carPos[2] - fz * back + rz * sideOff,
  ];
  const pos = safeAbove(track, rawPos, carPos, 2.0);
  const look: V3 = [carPos[0] + fx * 2.6, carPos[1] + 0.68, carPos[2] + fz * 2.6];
  return buildCamera(pos, sub(look, pos), [0, 1, 0], 55 + (seed % 3) * 2, aspect, 0.2, 1800);
}

/** Convenience for tests and tooling: classify a shot without building a matrix. */
export function isStaticReplayShot(kind: ReplayShotKind): boolean {
  return kind === 'trackside' || kind === 'low' || kind === 'finish';
}
