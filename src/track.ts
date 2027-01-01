import { clamp, lerp, smoothstep, TAU } from './math';
import { fbm2, mulberry32, ridged2, valueNoise2, valueNoise2Deriv, type Rng } from './noise';
import type { Pacenote } from './types';
import type { StageDef, StageId } from './config';

export const TRACK_STEP = 1.0;
export const START_S = 18;
export const FINISH_MARGIN = 48;

export interface TrackSample {
  s: number;
  x: number; y: number; z: number;
  // forward (3D, normalized)
  fx: number; fy: number; fz: number;
  // horizontal right vector
  rx: number; rz: number;
  // up vector (banked surface normal)
  nx: number; ny: number; nz: number;
  // unbanked up
  ux: number; uy: number; uz: number;
  k: number;
  grade: number;
  halfWidth: number;
  bank: number;
  barrierL: boolean;
  barrierR: boolean;
  crest: boolean;
  ice: number;
}

export interface BarrierSpan {
  side: -1 | 1;
  startS: number;
  endS: number;
  kind: 'rail' | 'wall' | 'fence';
  /** True for the Alpine tunnel walls (rendered by the tunnel mesh, not the barrier builder). */
  tunnel?: boolean;
}

export interface TunnelLamp {
  x: number; y: number; z: number; s: number;
}

/** Alpine tunnel cross-section and path metadata shared by world, shaders and lights. */
export interface TunnelSpan {
  /** Visible tunnel interior (including the portal canopy extensions). */
  startS: number;
  endS: number;
  /** Range where the terrain heightfield is raised over the tunnel. */
  coreStartS: number;
  coreEndS: number;
  wallOffset: number;
  springHeight: number;
  archRise: number;
  wallThickness: number;
  /** Four centreline points used by the shaders to mask the tunnel interior. */
  points: [number, number, number][];
  lamps: TunnelLamp[];
}

export interface LocateResult {
  i0: number; i1: number; t: number;
  s: number; lateral: number; halfWidth: number; bank: number;
  roadY: number; centerX: number; centerZ: number;
  cx: number; cy: number; cz: number; // interpolated right vector (horizontal)
  nx: number; ny: number; nz: number; // surface normal
  fx: number; fz: number; // horizontal forward
}

export interface SurfaceResult {
  h: number; nx: number; ny: number; nz: number;
  zone: 0 | 1 | 2; // road, shoulder, offroad
  gripMul: number;
  ice: number;
  sampleIndex: number;
  lateral: number;
  s: number;
}

export interface Obstacle {
  x: number; z: number; y: number; radius: number; height: number; kind: 'tree' | 'rock' | 'post';
}

interface Bucket { x: number; z: number; samples: number[]; }

const DS = TRACK_STEP;

// ---------------------------------------------------------------------------
// Centerline profile generation
// ---------------------------------------------------------------------------

function gradeTarget(def: StageDef, s: number): number {
  const sd = def.seed % 1000;
  switch (def.id) {
    case 'alpine':
      return clamp(0.06 + 0.032 * Math.sin(s / 230 + 0.5) + 0.012 * Math.sin(s / 63 + sd), -0.025, 0.1);
    case 'forest':
      return 0.036 * Math.sin(s / 155 + 0.3) + 0.022 * Math.cos(s / 67 + 1.2) + 0.01 * Math.sin(s / 37 + sd);
    case 'snow':
      return 0.04 * Math.sin(s / 185 + 0.9) + 0.022 * Math.sin(s / 71 + 0.2) - 0.008;
  }
}

export function buildProfile(def: StageDef, seedOffset: number): { k: number[]; g: number[] } {
  const rng = mulberry32(def.seed + seedOffset * 7919);
  const k: number[] = [];
  const g: number[] = [];
  const targetLen = def.lengthTarget;
  let dist = 0;
  let curGrade = gradeTarget(def, 0);
  let hEst = 0, xEst = 0, zEst = 0;
  const jumpS: number[] = [];
  if (def.id === 'forest') jumpS.push(620, 1480, 2360, 3050);
  if (def.id === 'alpine') jumpS.push(1760, 2680);

  const pushMeter = (kv: number, gv: number, h: number) => {
    k.push(kv); g.push(gv);
    const midH = h + kv * 0.5;
    xEst += Math.sin(midH) * DS;
    zEst += Math.cos(midH) * DS;
    dist += DS;
  };

  const addStraight = (len: number, opts: { grade?: number; crest?: boolean } = {}) => {
    const target = opts.grade ?? gradeTarget(def, dist + len * 0.5);
    if (opts.crest) {
      // A short sharp rise then drop: gives the car a real jump at speed.
      const shape = [0.075, 0.092, 0.1, 0.094, 0.075, 0.05, 0.018, -0.02, -0.058, -0.09, -0.105, -0.105, -0.1, -0.085, -0.06, -0.03, -0.01];
      for (let j = 0; j < len; j++) {
        const f = clamp(j / 11, 0, shape.length - 1.001);
        const a = Math.floor(f), b = Math.min(shape.length - 1, a + 1), tt = f - a;
        pushMeter(0, lerp(shape[a], shape[b], tt), hEst);
      }
      curGrade = -0.03;
      return;
    }
    const ramp = Math.min(16, len * 0.5);
    for (let j = 0; j < len; j++) {
      const t = ramp > 0 ? smoothstep(0, 1, j / ramp) : 1;
      const gv = lerp(curGrade, target, t);
      pushMeter(0, gv, hEst);
    }
    curGrade = target;
  };

  const addTurn = (angleDeg: number, radius: number, dir: 1 | -1, entry = 7, exit = 7, gradeOpt?: number) => {
    const angle = (angleDeg * Math.PI) / 180;
    // Smooth curvature ramps contribute half of their length as extra arc.
    const effective = Math.max(angle * radius + (entry + exit) * 0.5, entry + exit + 2);
    const total = Math.max(6, Math.round(angle * radius + (entry + exit) * 0.5));
    const target = gradeOpt ?? gradeTarget(def, dist + total * 0.5);
    const effActual = total - (entry + exit) * 0.5;
    const strength = dir * (angle / Math.max(1, effActual));
    for (let j = 0; j < total; j++) {
      const p = j + 0.5;
      let f = 1;
      if (p < entry) f = smoothstep(0, 1, p / entry);
      else if (p > total - exit) f = smoothstep(0, 1, (total - p) / exit);
      const kv = strength * f;
      const tt = smoothstep(0, 1, j / Math.min(14, total * 0.5));
      pushMeter(kv, lerp(curGrade, target, tt), hEst);
      hEst += kv * DS;
    }
    curGrade = target;
    return hEst;
  };

  // --- mountain switchback layout: each "leg" snakes along a base heading,
  // separated from the previous leg by a tight hairpin switchback. -------------
  addStraight(42, { grade: def.id === 'alpine' ? 0.012 : 0 });

  let leg = 0;
  let legLen = 0;
  let legTarget = def.id === 'forest' ? 420 : 360;
  let nextJump = 0;
  let safety = 0;
  let slalomDir: 1 | -1 = 1;

  const centerBias = (legIndex: number) => (legIndex % 2 === 1 ? Math.PI : 0);

  const injectCrestIfDue = () => {
    if (nextJump < jumpS.length && dist >= jumpS[nextJump] - 30 && nextJump < jumpS.length) {
      addStraight(28);
      addStraight(34, { crest: true });
      addStraight(22);
      nextJump++;
      legLen = 0; // count the crest straight as resetting this leg's curve budget
      return true;
    }
    return false;
  };

  while (dist < targetLen - 170 && safety++ < 90) {
    // Build one leg: slalom corners whose angles are chosen from the current
    // heading error, keeping every traverse parallel to its base direction.
    legLen = 0;
    while (legLen < legTarget && dist < targetLen - 165) {
      if (injectCrestIfDue()) continue;
      const base = centerBias(leg);
      const err = hEst - base; // + means turned too far right of base
      const startLen = dist;
      const roll = rng();

      if (roll < 0.22) {
        // Breather straight
        addStraight(lerp(28, def.id === 'forest' ? 82 : 64, rng()));
      } else {
        // Pick the turn direction that pushes heading back toward the base.
        if (err > 0.045) slalomDir = -1;
        else if (err < -0.045) slalomDir = 1;
        else slalomDir = rng() < 0.5 ? 1 : -1;
        const errDeg = Math.abs((err * 180) / Math.PI);
        // Overshoot the error slightly so the car weaves around the base heading.
        const overshoot = lerp(8, 24, rng());
        const angleDeg = clamp(errDeg * 1.45 + overshoot, 15, 56);
        const radius = def.id === 'alpine' ? lerp(20, 64, rng()) : def.id === 'forest' ? lerp(24, 80, rng()) : lerp(21, 60, rng());
        const entry = clamp(radius * 0.25, 5, 12);
        addStraight(lerp(8, 20, rng()));
        hEst = addTurn(angleDeg, radius, slalomDir, entry, entry);
        // Short chaser straight; turns alternate so the line flows.
        slalomDir = (-slalomDir) as 1 | -1;
        addStraight(lerp(14, 34, rng()));
      }
      legLen += dist - startLen;
    }

    if (dist >= targetLen - 165) break;

    // Square-ish switchback to the next leg: a tight corner, a short shelf
    // straight, and a second corner that finishes the 180-degree turn.
    // This shifts the next traverse ~60 m to the side, like a mountain road.
    const dir = leg % 2 === 1 ? -1 : 1;
    const jr = def.id === 'alpine' ? lerp(10.4, 12.2, rng()) : def.id === 'forest' ? lerp(11.5, 13.8, rng()) : lerp(10.6, 12.8, rng());
    const shelf = lerp(36, 48, rng());
    addStraight(lerp(10, 18, rng()));
    hEst = addTurn(lerp(102, 116, rng()), jr, dir as 1 | -1, 5.5, 6);
    addStraight(shelf);
    hEst = addTurn(lerp(64, 78, rng()), jr * lerp(0.95, 1.08, rng()), dir as 1 | -1, 6, 6.5);
    addStraight(lerp(12, 22, rng()));
    leg++;
    legTarget = def.id === 'forest' ? lerp(340, 480, rng()) : lerp(300, 410, rng());
  }

  // Final run to the flying finish + run-off.
  const remaining = Math.max(80, Math.min(170, targetLen - dist + 10));
  addStraight(Math.round(remaining), { grade: def.id === 'alpine' ? 0.012 : gradeTarget(def, dist + remaining * 0.5) });
  addStraight(22, { grade: -0.01 });
  return { k, g };
}

// ---------------------------------------------------------------------------
// Track builder
// ---------------------------------------------------------------------------

export class Track {
  static rejectLog: { attempt: number; span: number; collisions: number }[] = [];
  def: StageDef;
  samples: TrackSample[] = [];
  length = 0;
  startS = START_S;
  finishS = 0;
  pacenotes: Pacenote[] = [];
  barriers: BarrierSpan[] = [];
  obstacles: Obstacle[] = [];
  tunnel: TunnelSpan | null = null;

  // heightfield
  cols = 0; rows = 0; cell = 1;
  originX = 0; originZ = 0;
  heights = new Float32Array(0);
  bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, minY: 0, maxY: 0 };
  planeA = 0; planeB = 0; planeC = 0;

  // buckets for nearest-sample lookup
  private bucketSize = 40;
  private buckets = new Map<number, Bucket>();
  retries = 0;

  constructor(def: StageDef) {
    this.def = def;
    this.build();
  }

  private buildBuckets(step = 1) {
    this.buckets.clear();
    const bs = this.bucketSize;
    for (let i = 0; i < this.samples.length; i += step) {
      const s = this.samples[i];
      const key = this.bucketKey(Math.floor(s.x / bs), Math.floor(s.z / bs));
      let b = this.buckets.get(key);
      if (!b) { b = { x: Math.floor(s.x / bs), z: Math.floor(s.z / bs), samples: [] }; this.buckets.set(key, b); }
      b.samples.push(i);
    }
  }

  private bucketKey(bx: number, bz: number) { return (bx + 4096) * 8192 + (bz + 4096); }

  private build() {
    const def = this.def;
    for (let attempt = 0; attempt < 80; attempt++) {
      const prof = buildProfile(def, attempt);
      const built = this.integrate(prof.k, prof.g, attempt);
      if (built) {
        this.retries = attempt;
        break;
      }
    }
    if (!this.samples.length) {
      // Fallback: should never happen, but keep the game usable.
      const prof = buildProfile(def, 99);
      this.integrate(prof.k, prof.g, 99, true);
      this.retries = 99;
    }
    this.postProcess();
    this.buildHeightfield();
  }

  private integrate(k: number[], g: number[], attempt: number, force = false): boolean {
    const n = k.length;
    const samples: TrackSample[] = [];
    let x = 0, z = 0, y = 0, theta = 0;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9, minY = 1e9, maxY = -1e9;

    for (let i = 0; i < n; i++) {
      const kv = k[i];
      const gv = g[i];
      samples.push({
        s: i * DS, x, y, z,
        fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, nx: 0, ny: 1, nz: 0, ux: 0, uy: 1, uz: 0,
        k: kv, grade: gv, halfWidth: 3.5, bank: 0, barrierL: false, barrierR: false, crest: false, ice: 0,
      });
      // midpoint integration
      const midTheta = theta + kv * DS * 0.5;
      x += Math.sin(midTheta) * DS;
      z += Math.cos(midTheta) * DS;
      y += gv * DS;
      theta += kv * DS;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }

    // Self-clearance & extent validation.
    if (!force) {
      const span = Math.max(maxX - minX, maxZ - minZ);
      if (span > 1250) { Track.rejectLog.push({ attempt, span: Math.round(span), collisions: -1 }); return false; }
      const cell = 30;
      const map = new Map<number, number[]>();
      const key = (bx: number, bz: number) => (bx + 1024) * 2048 + (bz + 1024);
      let collisions = 0;
      for (let i = 0; i < n; i++) {
        const p = samples[i];
        const bx = Math.floor(p.x / cell), bz = Math.floor(p.z / cell);
        for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
          const arr = map.get(key(bx + ox, bz + oz));
          if (!arr) continue;
          for (const j of arr) {
            if (i - j < 78) continue;
            const q = samples[j];
            const dx = p.x - q.x, dz = p.z - q.z;
            if (dx * dx + dz * dz < 23 * 23) collisions++;
          }
        }
        const kk = key(bx, bz);
        let arr = map.get(kk);
        if (!arr) { arr = []; map.set(kk, arr); }
        arr.push(i);
      }
      Track.rejectLog.push({ attempt, span: Math.round(span), collisions });
      if (collisions > 0) return false;
    }

    this.samples = samples;
    this.length = (n - 1) * DS;
    this.bounds = { minX, maxX, minZ, maxZ, minY, maxY };
    return true;
  }

  private postProcess() {
    const def = this.def;
    const ss = this.samples;
    const N = ss.length;
    const baseHW = def.roadHalfWidth;

    // Smooth curvature a little for width and banking.
    const kSmooth = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let sum = 0, c = 0;
      for (let j = -4; j <= 4; j++) {
        const q = ss[clamp(i + j, 0, N - 1)];
        sum += q.k; c++;
      }
      kSmooth[i] = sum / c;
    }

    for (let i = 0; i < N; i++) {
      const s = ss[i];
      const prev = ss[Math.max(0, i - 1)], next = ss[Math.min(N - 1, i + 1)];
      const hs = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
      const hx = (next.x - prev.x) / hs, hz = (next.z - prev.z) / hs;
      const gy = s.grade;
      const fl = Math.hypot(hx, gy, hz) || 1;
      s.fx = hx / fl; s.fy = gy / fl; s.fz = hz / fl;
      s.rx = hz; s.rz = -hx; // right of horizontal forward (hx, hz)
      // up = cross(forward, right)
      const upx = s.fy * s.rz;
      const upy = s.fz * s.rx - s.fx * s.rz;
      const upz = -s.fy * s.rx;
      const ul = Math.hypot(upx, upy, upz) || 1;
      s.ux = upx / ul; s.uy = upy / ul; s.uz = upz / ul;
      // banking: outside edge slightly higher
      const bankRaw = clamp(-kSmooth[i] * 1.9, -0.055, 0.055);
      s.bank = bankRaw;
      const tb = Math.tan(s.bank);
      // normal = normalize(up - right * tan(bank))
      const nx = s.ux - s.rx * tb, ny = s.uy, nz = s.uz - s.rz * tb;
      const nl = Math.hypot(nx, ny, nz) || 1;
      s.nx = nx / nl; s.ny = ny / nl; s.nz = nz / nl;
      s.halfWidth = baseHW + clamp(Math.abs(kSmooth[i]) * 2.4, 0, 0.45);
    }

    // Crest markers.
    for (let i = 12; i < N - 12; i++) {
      const gBefore = ss[i - 9].grade, gAfter = ss[i + 9].grade;
      if (gBefore - gAfter > 0.085 && ss[i].grade < 0.02) ss[i].crest = true;
    }

    this.finishS = Math.max(this.startS + 200, this.length - FINISH_MARGIN);
    this.buildTunnel();
    this.buildBarriers();
    this.buildPacenotes();
  }

  /**
   * Alpine has one stone tunnel through a raised mountain shoulder on the long
   * gentle S-bend around s 1108..1258 (portal canopies extend 4 m beyond it).
   * The visible wall spans and terrain overburden both derive from this span.
   */
  private buildTunnel() {
    if (this.def.id !== 'alpine') { this.tunnel = null; return; }
    const coreStartS = 1108, coreEndS = 1258, canopy = 4;
    if (coreEndS + canopy + 40 >= this.finishS || coreStartS - canopy < this.startS + 20) { this.tunnel = null; return; }
    const ss = this.samples;
    const startS = coreStartS - canopy, endS = coreEndS + canopy;
    // Four centreline points (start, 1/3, 2/3, end) for the shader's interior mask.
    const points: [number, number, number][] = [];
    for (let k = 0; k < 4; k++) {
      const s = startS + ((endS - startS) * k) / 3;
      const p = ss[clamp(Math.round(s), 0, ss.length - 1)];
      points.push([p.x, p.y, p.z]);
    }
    const lamps: TunnelLamp[] = [];
    for (let s = coreStartS + 9; s <= coreEndS - 9; s += 18) {
      const p = ss[clamp(Math.round(s), 0, ss.length - 1)];
      lamps.push({ x: p.x, y: p.y + 3.25 + 2.1 - 0.55, z: p.z, s });
    }
    this.tunnel = {
      startS, endS, coreStartS, coreEndS,
      wallOffset: 0.62, springHeight: 3.25, archRise: 2.1, wallThickness: 0.75,
      points, lamps,
    };
  }

  private buildBarriers() {
    const def = this.def;
    const ss = this.samples;
    const N = ss.length;
    const spans: BarrierSpan[] = [];
    const corners: { start: number; end: number; maxK: number; maxIdx: number }[] = [];
    let cur: { start: number; end: number; maxK: number; maxIdx: number } | null = null;
    const thresh = 1 / 110;
    for (let i = 0; i < N; i++) {
      const ak = Math.abs(ss[i].k);
      if (ak > thresh) {
        if (!cur) cur = { start: i, end: i, maxK: ak, maxIdx: i };
        else {
          cur.end = i;
          if (ak > cur.maxK) { cur.maxK = ak; cur.maxIdx = i; }
        }
      } else if (cur) {
        if (i - cur.end > 10) { corners.push(cur); cur = null; }
      }
    }
    if (cur) corners.push(cur);

    const rng = mulberry32(def.seed ^ 0x9e3779b9);
    for (const c of corners) {
      const arcLen = (c.end - c.start) * DS;
      const peakR = 1 / c.maxK;
      const k = ss[c.maxIdx].k;
      const side: -1 | 1 = k > 0 ? -1 : 1; // outside of the corner (k>0 curves toward +X)
      const minR = def.id === 'alpine' ? 64 : def.id === 'forest' ? 56 : 80;
      if (peakR > minR && arcLen < 36) continue;
      if (arcLen < 14) continue;
      let kind: 'rail' | 'wall' | 'fence';
      if (def.id === 'alpine') kind = peakR < 17 ? 'wall' : 'rail';
      else if (def.id === 'forest') kind = peakR < 15 && rng() < 0.5 ? 'wall' : 'rail';
      else kind = rng() < 0.45 ? 'fence' : 'rail';
      const startS = Math.max(8, c.start * DS - (kind === 'wall' ? 6 : 10));
      const endS = Math.min(this.length - 4, c.end * DS + (kind === 'wall' ? 6 : 12));
      spans.push({ side, startS, endS, kind });
      // Snow stage: sometimes also fence the opposite side on long corners.
      if (def.id === 'snow' && arcLen > 42 && rng() < 0.65) {
        spans.push({ side: (-side) as -1 | 1, startS: c.start * DS + 4, endS: c.end * DS - 4, kind: 'fence' });
      }
    }
    // Trim normal corner barriers out of the tunnel interior and add the tunnel's
    // own full-length walls on both sides (physics uses the same barrier flags).
    if (this.tunnel) {
      const ts = this.tunnel.startS, te = this.tunnel.endS;
      const clipped: BarrierSpan[] = [];
      for (const sp of spans) {
        if (sp.endS <= ts || sp.startS >= te) { clipped.push(sp); continue; }
        if (sp.startS < ts - 0.5) clipped.push({ ...sp, endS: ts });
        if (sp.endS > te + 0.5) clipped.push({ ...sp, startS: te });
      }
      clipped.push({ side: -1, startS: ts, endS: te, kind: 'wall', tunnel: true });
      clipped.push({ side: 1, startS: ts, endS: te, kind: 'wall', tunnel: true });
      spans.length = 0;
      spans.push(...clipped);
    }
    // Sort and truncate any overlaps on the same side (keep union).
    spans.sort((a, b) => a.startS - b.startS);
    this.barriers = spans;
    for (const sp of spans) {
      const i0 = clamp(Math.floor(sp.startS / DS), 0, N - 1);
      const i1 = clamp(Math.ceil(sp.endS / DS), 0, N - 1);
      for (let i = i0; i <= i1; i++) {
        if (sp.side < 0) ss[i].barrierL = true; else ss[i].barrierR = true;
      }
    }
  }

  private buildPacenotes() {
    const ss = this.samples;
    const N = ss.length;
    const notes: Pacenote[] = [];
    // Smooth k for detection.
    const ks = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let sum = 0, c = 0;
      for (let j = -3; j <= 3; j++) { sum += ss[clamp(i + j, 0, N - 1)].k; c++; }
      ks[i] = sum / c;
    }
    const thresh = 1 / 115;
    let i = 14;
    while (i < N - 10) {
      if (Math.abs(ks[i]) > thresh) {
        // Group the corner by physical curvature sign; k>0 bends toward +X,
        // which is a LEFT turn on screen (and under the steering input).
        const kSign = ks[i] > 0 ? 1 : -1;
        const dir: -1 | 1 = kSign > 0 ? -1 : 1;
        let j = i;
        while (j < N - 8 && Math.abs(ks[j]) > thresh * 0.72 && Math.sign(ks[j]) === kSign) j++;
        const len = (j - i) * DS;
        if (len >= 12) {
          let peak = 0;
          for (let q = i; q <= j; q++) if (Math.abs(ks[q]) > peak) peak = Math.abs(ks[q]);
          const R = 1 / peak;
          let num = 6;
          if (R < 9.6) num = 1; else if (R < 13.5) num = 2; else if (R < 20) num = 3;
          else if (R < 31) num = 4; else if (R < 50) num = 5;
          const third = Math.max(1, Math.floor((j - i) / 3));
          const kIn = Math.abs(ks[Math.min(j, i + third)]);
          const kOut = Math.abs(ks[Math.max(i, j - third)]);
          const tightens = kOut > kIn * 1.24 && kOut > 1 / 45;
          const opens = kOut < kIn * 0.76;
          notes.push({
            s: i * DS, num, dir, tightens, opens, long: len > 58, crest: false,
            callAt: Math.max(0, i * DS - (num <= 2 ? 75 : num <= 4 ? 55 : 38)),
          });
        }
        i = Math.max(j + 6, i + 8);
      } else i++;
    }
    // Crest notes: group samples marked as crest.
    let lastCrest = -1000;
    for (let q = 14; q < N - 14; q++) {
      if (ss[q].crest && q - lastCrest > 80) {
        const s = q * DS;
        if (s - lastCrest > 140) notes.push({ s, num: 0, dir: 1, tightens: false, opens: false, long: false, crest: true, callAt: Math.max(0, s - 55) });
        lastCrest = q;
      }
    }
    notes.sort((a, b) => a.s - b.s);
    this.pacenotes = notes;
  }

  // -------------------------------------------------------------------------
  // Heightfield
  // -------------------------------------------------------------------------

  /** Least-squares plane through the centreline: gives the terrain a natural base elevation trend. */
  private fitPlane() {
    const ss = this.samples;
    const n = ss.length;
    let mx = 0, mz = 0, my = 0;
    for (const s of ss) { mx += s.x; mz += s.z; my += s.y; }
    mx /= n; mz /= n; my /= n;
    let sxx = 0, szz = 0, sxz = 0, sxy = 0, szy = 0;
    for (const s of ss) {
      const dx = s.x - mx, dz = s.z - mz, dy = s.y - my;
      sxx += dx * dx; szz += dz * dz; sxz += dx * dz; sxy += dx * dy; szy += dz * dy;
    }
    const det = sxx * szz - sxz * sxz;
    if (Math.abs(det) > 1e-3) {
      this.planeA = (sxy * szz - szy * sxz) / det;
      this.planeB = (szy * sxx - sxy * sxz) / det;
    } else { this.planeA = 0; this.planeB = 0; }
    this.planeC = my - this.planeA * mx - this.planeB * mz;
  }

  naturalHeight(x: number, z: number, distRoad = 999): number {
    const t = this.def.terrain;
    const sd = this.def.seed & 0xffff;
    const f = t.hillFreq;
    // Follow the long elevation trend of the stage, then add hills that grow
    // with distance from the road corridor (no artificial walls beside the road).
    let h = this.planeA * x + this.planeB * z + this.planeC - 3;
    const near = smoothstep(12, 110, distRoad);
    const outF = smoothstep(45, 300, distRoad);

    // Domain warp bends the mountain ridges away from the value-noise grid so
    // the skyline stops stamping out the same tooth-like peaks.
    const wf = f * 0.42;
    const wx = x + (fbm2(x * wf + 3.1, z * wf + 8.7, 4, sd + 201) - 0.5) * 470;
    const wz = z + (fbm2(x * wf - 11.4, z * wf + 2.6, 4, sd + 307) - 0.5) * 470;

    h += (fbm2(wx * f, wz * f, 5, sd) - 0.5) * 2 * t.macroAmp * (0.28 + 0.72 * near);
    h += (fbm2(wx * f * 2.9 + 40, wz * f * 2.9 - 20, 3, sd + 77) - 0.5) * 2 * t.rough * (0.46 + 0.54 * near);

    // Two ridge families: the primary massif and a cross-range rotated ~47°,
    // blended by a low-frequency mask with its own height variation.
    const massif = fbm2(x * f * 0.33 + 21.7, z * f * 0.33 - 14.2, 3, sd + 401);
    const r1 = ridged2(wx * f * 0.58 + 7.3, wz * f * 0.58 - 3.1, 5, sd + 13);
    const ca = 0.681998, sa = 0.731354;
    const rx = x * ca - z * sa, rz = x * sa + z * ca;
    const r2 = ridged2(rx * f * 1.04 + 2.4, rz * f * 1.04 + 9.8, 4, sd + 53);
    const blend = smoothstep(0.34, 0.68, massif);
    const rdg = lerp(r1, r2, 0.18 + 0.52 * blend);
    const heightVar = 0.8 + 0.4 * fbm2(x * f * 0.8 + 51.3, z * f * 0.8 - 27.9, 2, sd + 601);
    h += (rdg - 0.46) * t.ridgeAmp * (0.32 + 0.68 * outF) * heightVar;
    h += smoothstep(65, 430, distRoad) * t.outlandRise * (0.48 + 0.52 * rdg) * (0.72 + 0.56 * blend);

    if (this.def.id === 'alpine') {
      h += (ridged2(rx * f * 1.45 + 1.7, rz * f * 1.45 + 9.2, 4, sd + 31) - 0.42) * t.ridgeAmp * 0.38 *
        smoothstep(40, 230, distRoad) * (0.62 + 0.38 * massif);
    } else if (this.def.id === 'forest') {
      h += (fbm2(wx * f * 2.4 - 11, wz * f * 2.4 + 5, 3, sd + 9) - 0.5) * t.macroAmp * 0.35 * near;
    } else {
      h += (ridged2(rx * f * 0.82 + 17.3, rz * f * 0.82 - 5.2, 4, sd + 67) - 0.45) * t.ridgeAmp * 0.32 * smoothstep(55, 260, distRoad);
    }
    return h;
  }

  private buildHeightfield() {
    const margin = 430;
    const minX = this.bounds.minX - margin, maxX = this.bounds.maxX + margin;
    const minZ = this.bounds.minZ - margin, maxZ = this.bounds.maxZ + margin;
    const cells = 384;
    const width = maxX - minX, depth = maxZ - minZ;
    const cell = Math.max(width, depth) / cells;
    this.cell = cell;
    this.originX = (minX + maxX) / 2 - (cells * cell) / 2;
    this.originZ = (minZ + maxZ) / 2 - (cells * cell) / 2;
    const cols = cells + 1, rows = cells + 1;
    this.cols = cols; this.rows = rows;
    const heights = new Float32Array(cols * rows);

    // Build buckets for fast nearest-road lookup.
    this.buildBuckets(1);
    this.fitPlane();
    const flattenOut = this.def.id === 'alpine' ? 115 : this.def.id === 'forest' ? 78 : 95;

    // Splat every road sample onto nearby grid nodes to find each node's
    // nearest stretch of road (much faster than searching buckets per node).
    const count = cols * rows;
    const bestD2 = new Float32Array(count).fill(1e12);
    const bestIdx = new Int32Array(count).fill(-1);
    const reach = flattenOut + 7;
    for (let si = 0; si < this.samples.length; si++) {
      const p = this.samples[si];
      const ix0 = Math.max(0, Math.floor((p.x - reach - this.originX) / cell));
      const ix1 = Math.min(cols - 1, Math.ceil((p.x + reach - this.originX) / cell));
      const iz0 = Math.max(0, Math.floor((p.z - reach - this.originZ) / cell));
      const iz1 = Math.min(rows - 1, Math.ceil((p.z + reach - this.originZ) / cell));
      for (let iz = iz0; iz <= iz1; iz++) {
        const z = this.originZ + iz * cell;
        const dz = z - p.z;
        const row = iz * cols;
        for (let ix = ix0; ix <= ix1; ix++) {
          const dx = this.originX + ix * cell - p.x;
          const d2 = dx * dx + dz * dz;
          const idx = row + ix;
          if (d2 < bestD2[idx]) { bestD2[idx] = d2; bestIdx[idx] = si; }
        }
      }
    }
    // Second-nearest road section (>55 m away along the route) so overlapping
    // flattening shelves of stacked switchback legs cross-fade instead of
    // tearing into a vertical wall at the nearest-sample Voronoi seam.
    const altD2 = new Float32Array(count).fill(1e12);
    const altIdx = new Int32Array(count).fill(-1);
    for (let si = 0; si < this.samples.length; si++) {
      const p = this.samples[si];
      const ix0 = Math.max(0, Math.floor((p.x - reach - this.originX) / cell));
      const ix1 = Math.min(cols - 1, Math.ceil((p.x + reach - this.originX) / cell));
      const iz0 = Math.max(0, Math.floor((p.z - reach - this.originZ) / cell));
      const iz1 = Math.min(rows - 1, Math.ceil((p.z + reach - this.originZ) / cell));
      for (let iz = iz0; iz <= iz1; iz++) {
        const z = this.originZ + iz * cell;
        const dz = z - p.z;
        const row = iz * cols;
        for (let ix = ix0; ix <= ix1; ix++) {
          const idx = row + ix;
          const bi = bestIdx[idx];
          if (bi >= 0 && Math.abs(si - bi) <= 55) continue;
          const dx = this.originX + ix * cell - p.x;
          const d2 = dx * dx + dz * dz;
          if (d2 < altD2[idx]) { altD2[idx] = d2; altIdx[idx] = si; }
        }
      }
    }

    const absLatAt = new Float32Array(count).fill(9999);
    const halfWidthAt = new Float32Array(count).fill(this.def.roadHalfWidth);
    for (let iz = 0; iz < rows; iz++) {
      const z = this.originZ + iz * cell;
      for (let ix = 0; ix < cols; ix++) {
        const x = this.originX + ix * cell;
        const idx = iz * cols + ix;
        const bi = bestIdx[idx];
        const dist = bi >= 0 ? Math.sqrt(bestD2[idx]) : 9999;
        let nat = this.naturalHeight(x, z, dist);
        if (bi >= 0) {
          const p = this.samples[bi];
          const lat = (x - p.x) * p.rx + (z - p.z) * p.rz;
          const absLat = Math.abs(lat);
          absLatAt[idx] = absLat;
          halfWidthAt[idx] = p.halfWidth;
          const shelfEdge0 = p.halfWidth + 3.0;
          const shelfEdge1 = p.halfWidth + flattenOut;
          const w = 1 - smoothstep(shelfEdge0, shelfEdge1, absLat);
          const roadShelf = p.y + lat * Math.tan(p.bank) * 0.4 - 0.2;
          let h = lerp(nat, roadShelf, w);
          const ai = altIdx[idx];
          if (ai >= 0) {
            const q = this.samples[ai];
            const lat2 = (x - q.x) * q.rx + (z - q.z) * q.rz;
            const w2 = 1 - smoothstep(q.halfWidth + 3.0, q.halfWidth + flattenOut, Math.abs(lat2));
            const roadShelf2 = q.y + lat2 * Math.tan(q.bank) * 0.4 - 0.2;
            const h2 = lerp(nat, roadShelf2, w2);
            // 0.5 at the bisector, fully nearest-leg beyond ±16 m; road centres
            // stay exact because self-clearance keeps legs >23 m apart.
            const alpha = smoothstep(-16, 16, Math.sqrt(altD2[idx]) - dist);
            h = lerp(h2, h, alpha);
          }
          nat = h;
        }
        heights[idx] = nat;
      }
    }

    // Cliff relief pass: carve stratified ledges, buttresses/flutes
    // and fractured faces into steep mountain walls. Driven by the local slope
    // of the base field and masked away from the road corridor so the road,
    // shoulders, barriers, crowds, props and physics near the route keep the
    // same shelf profile.
    const base = new Float32Array(heights);
    const sd = this.def.seed & 0xffff;
    for (let iz = 1; iz < rows - 1; iz++) {
      for (let ix = 1; ix < cols - 1; ix++) {
        const idx = iz * cols + ix;
        const hw = halfWidthAt[idx];
        const roadGuard = smoothstep(hw + 9, hw + 24, absLatAt[idx]);
        if (roadGuard <= 0) continue;
        const gx = (base[idx + 1] - base[idx - 1]) / (2 * cell);
        const gz = (base[idx + cols] - base[idx - cols]) / (2 * cell);
        const slopeMag = Math.hypot(gx, gz);
        const cliff = smoothstep(0.55, 1.08, slopeMag);
        if (cliff <= 0) continue;
        const x = this.originX + ix * cell;
        const z = this.originZ + iz * cell;
        const y = base[idx];

        // Warped horizontal strata: stepped bands shift the cliff contour and
        // produce alternating ledges and vertical faces of varying thickness.
        const warpY = (fbm2(x * 0.011 + 3.7, z * 0.011 - 5.1, 3, sd + 901) - 0.5) * 22 +
          (fbm2(x * 0.034 - 8.2, z * 0.034 + 4.3, 2, sd + 907) - 0.5) * 6;
        const spacing = 11 + 9 * fbm2(x * 0.006 + 1.9, z * 0.006 - 3.4, 2, sd + 911);
        const band = (y + warpY) / spacing;
        const frac = band - Math.floor(band);
        const terrace = (Math.floor(band) + smoothstep(0.18, 0.82, frac)) - band;
        let dh = terrace * spacing * 1.12;

        // Broad style switch: some walls stay stratified, others become
        // blocky buttresses and fractured faces.
        const style = smoothstep(0.36, 0.64, fbm2(x * 0.0038 + 11.2, z * 0.0038 - 4.5, 2, sd + 931));
        const invSlope = 1 / Math.max(slopeMag, 0.001);
        const tx = -gz * invSlope, tz = gx * invSlope;
        const contour = x * tx + z * tz;
        const buttress = (fbm2(contour * 0.032 + 17.1, y * 0.012, 3, sd + 941) - 0.5) * 2;
        const flutes = ridged2(contour * 0.092 + 4.7, y * 0.014 + 1.3, 3, sd + 953);
        const gully = 1 - smoothstep(0.3, 0.78, flutes);
        const fracture = (fbm2(x * 0.058 + 2.1, z * 0.058 - 7.6, 3, sd + 967) - 0.5) * 2;
        const wallNoise = (fbm2(y * 0.115 + 5.3, contour * 0.045 - 2.8, 3, sd + 971) - 0.5) * 2;
        dh *= 0.72 + 0.28 * style;
        dh += style * (buttress * 4.3 - gully * 2.9) + (1 - style) * (buttress * 2.5 + fracture * 2.1) + wallNoise * 1.25;

        heights[idx] = y + dh * cliff * roadGuard;
      }
    }
    this.heights = heights;
  }

  heightAt(x: number, z: number): number {
    const fx = (x - this.originX) / this.cell;
    const fz = (z - this.originZ) / this.cell;
    const ix = clamp(Math.floor(fx), 0, this.cols - 2);
    const iz = clamp(Math.floor(fz), 0, this.rows - 2);
    const tx = clamp(fx - ix, 0, 1), tz = clamp(fz - iz, 0, 1);
    const c = this.cols, h = this.heights;
    const h00 = h[iz * c + ix], h10 = h[iz * c + ix + 1];
    const h01 = h[(iz + 1) * c + ix], h11 = h[(iz + 1) * c + ix + 1];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }

  terrainNormal(x: number, z: number, out: [number, number, number]) {
    const e = Math.max(1.0, this.cell * 0.5);
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    const nx = hl - hr, ny = 2 * e, nz = hd - hu;
    const l = Math.hypot(nx, ny, nz) || 1;
    out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
  }

  // -------------------------------------------------------------------------
  // Locating points relative to the road
  // -------------------------------------------------------------------------

  private findNearestGlobal(x: number, z: number): number {
    const bs = this.bucketSize;
    const bx = Math.floor(x / bs), bz = Math.floor(z / bs);
    let best = Infinity, bi = 0;
    for (let ring = 1; ring <= 8; ring++) {
      for (let ox = -ring; ox <= ring; ox++) for (let oz = -ring; oz <= ring; oz++) {
        if (ring > 1 && Math.max(Math.abs(ox), Math.abs(oz)) < ring) continue;
        const b = this.buckets.get(this.bucketKey(bx + ox, bz + oz));
        if (!b) continue;
        for (const si of b.samples) {
          const p = this.samples[si];
          const dx = x - p.x, dz = z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < best) { best = d2; bi = si; }
        }
      }
      if (best < Infinity && (ring >= 2 || best < (bs * 0.85) * (bs * 0.85))) break;
    }
    if (best === Infinity) {
      for (let i = 0; i < this.samples.length; i++) {
        const p = this.samples[i]; const dx = x - p.x, dz = z - p.z, d2 = dx * dx + dz * dz;
        if (d2 < best) { best = d2; bi = i; }
      }
    }
    return bi;
  }

  locate(x: number, z: number, hint: number | undefined, out: LocateResult): LocateResult {
    const ss = this.samples;
    const N = ss.length;
    let bi = 0, best = Infinity;
    if (hint !== undefined && hint >= 0) {
      const a = Math.max(0, hint - 42), b = Math.min(N - 1, hint + 42);
      for (let i = a; i <= b; i++) {
        const p = ss[i]; const dx = x - p.x, dz = z - p.z; const d2 = dx * dx + dz * dz;
        if (d2 < best) { best = d2; bi = i; }
      }
    } else {
      bi = this.findNearestGlobal(x, z);
    }
    const p = ss[bi];
    const along = (x - p.x) * p.fx + (z - p.z) * p.fz; // fx,fz horizontal-ish not normalized; normalize
    const fl = Math.hypot(p.fx, p.fz) || 1;
    const a = along / fl;
    let i0 = bi, i1 = bi, t = 0;
    if (a > 0 && bi < N - 1) { i0 = bi; i1 = bi + 1; t = clamp(a / DS, 0, 1); }
    else if (a < 0 && bi > 0) { i0 = bi - 1; i1 = bi; t = clamp(1 + a / DS, 0, 1); }
    const p0 = ss[i0], p1 = ss[i1];
    const cx = lerp(p0.x, p1.x, t), cy = lerp(p0.y, p1.y, t), cz = lerp(p0.z, p1.z, t);
    const rx = lerp(p0.rx, p1.rx, t), rz = lerp(p0.rz, p1.rz, t);
    const rl = Math.hypot(rx, rz) || 1;
    const cxn = rx / rl, czn = rz / rl;
    let fx = lerp(p0.fx, p1.fx, t), fz = lerp(p0.fz, p1.fz, t);
    const fhl = Math.hypot(fx, fz) || 1; fx /= fhl; fz /= fhl;

    let nx = lerp(p0.nx, p1.nx, t), ny = lerp(p0.ny, p1.ny, t), nz = lerp(p0.nz, p1.nz, t);
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const bank = lerp(p0.bank, p1.bank, t);
    const lateral = (x - cx) * cxn + (z - cz) * czn;
    const roadY = cy + lateral * Math.tan(bank);
    out.i0 = i0; out.i1 = i1; out.t = t;
    out.s = lerp(p0.s, p1.s, t);
    out.lateral = lateral;
    out.halfWidth = lerp(p0.halfWidth, p1.halfWidth, t);
    out.bank = bank;
    out.roadY = roadY;
    out.centerX = cx; out.centerZ = cz;
    out.cx = cxn; out.cz = czn; out.cy = cy;
    out.nx = nx; out.ny = ny; out.nz = nz;
    out.fx = fx; out.fz = fz;
    return out;
  }

  readonly scratchLoc: LocateResult = {
    i0: 0, i1: 0, t: 0, s: 0, lateral: 0, halfWidth: 3.5, bank: 0, roadY: 0,
    centerX: 0, centerZ: 0, cx: 1, cy: 0, cz: 0, nx: 0, ny: 1, nz: 0, fx: 0, fz: 1,
  };

  private _tLoc = this.scratchLoc;
  private _tmpN: [number, number, number] = [0, 1, 0];
  private _tmpBumpGrad: [number, number] = [0, 0];
  private _bumpTmp: [number, number, number, number] = [0, 0, 0, 0];
  private _bumpOut: [number, number, number] = [0, 0, 0];
  private _bumpN1: [number, number, number] = [0, 0, 0];
  private _bumpN2: [number, number, number] = [0, 0, 0];

  /**
   * Deterministic road-surface roughness (metres) + derivatives, shared by physics
   * raycasts and the road mesh. out = [height, dh/ds, dh/d(lateral)].
   * Stage-specific: tarmac joints/patches, gravel washboard and lumps, snow crust
   * ridges. Tapers to zero at the road edge and just after the start.
   */
  roadBumpEx(s: number, lateral: number, halfWidth: number, out: [number, number, number]) {
    const hw = Math.max(1, halfWidth);
    const latF = clamp(lateral / hw, -1.25, 1.25);
    const absLatF = Math.abs(latF);
    const tEdge = (absLatF - 0.72) / 0.28; // smoothstep(0.72, 1.0, |latF|)
    const tc = clamp(tEdge, 0, 1);
    const edge = 1 - tc * tc * (3 - 2 * tc);
    if (edge <= 0) { out[0] = 0; out[1] = 0; out[2] = 0; return; }
    const tFade = clamp((s - 2) / 18, 0, 1);
    const fade = tFade * tFade * (3 - 2 * tFade);
    if (fade <= 0) { out[0] = 0; out[1] = 0; out[2] = 0; return; }
    // Derivatives of the edge/fade envelopes (chain-rule applied below).
    const dEdgeDlatF = (tEdge > 0 && tEdge < 1) ? -(6 * tEdge * (1 - tEdge) / 0.28) * (latF < 0 ? -1 : 1) : 0;
    const dEdgeDl = dEdgeDlatF / hw;
    const dFadeDs = (s > 2 && s < 20) ? 6 * tFade * (1 - tFade) / 18 : 0;
    const def = this.def;
    const seed = def.seed & 0xffff;
    const n1 = this._bumpN1, n2 = this._bumpN2;
    let h = 0, hs = 0, hl = 0;
    const addNoise = (x: number, y: number, sd: number, amp: number, cs: number, cl: number, centered = true) => {
      valueNoise2Deriv(x, y, sd, n1);
      h += ((centered ? n1[0] - 0.5 : n1[0])) * amp;
      hs += n1[1] * cs * amp;
      hl += n1[2] * cl * amp;
    };
    if (def.id === 'alpine') {
      // Expansion joints every 11.5 m, tarmac patch settling and gentle swells.
      const ang = ((s + 4.2) / 11.5) * TAU;
      const jb = 0.5 + 0.5 * Math.cos(ang);
      const joint = Math.pow(jb, 16);
      h += joint * 0.03;
      hs += 16 * Math.pow(jb, 15) * 0.5 * -Math.sin(ang) * (TAU / 11.5) * 0.03;
      addNoise(s * 0.21 + 3.7, lateral * 0.16 + 1.9, seed, 0.032, 0.21, 0.16);
      addNoise(s * 0.5 + 11.3, lateral * 0.34 + 5.2, seed + 19, 0.017, 0.5, 0.34);
      const sn = Math.sin(s * 2.1 + latF * 1.3), csn = Math.cos(s * 2.1 + latF * 1.3);
      h += sn * 0.006; hs += csn * 2.1 * 0.006; hl += csn * (1.3 / hw) * 0.006;
      const sn2 = Math.sin(s * 0.92 + seed * 0.01);
      h += sn2 * 0.008; hs += Math.cos(s * 0.92 + seed * 0.01) * 0.92 * 0.008;
      addNoise(s * 0.085 + 7.1, 0.5, seed + 31, 0.02, 0.085, 0);
    } else if (def.id === 'forest') {
      // Gravel washboard, loose lumps and worn wheel ruts.
      valueNoise2Deriv(s * 0.035, 2.0, seed + 5, n1);
      valueNoise2Deriv(s * 0.06, 7.2, seed + 9, n2);
      const phase = s * (TAU / 2.6) + (n1[0] - 0.5) * 4;
      const dphase = TAU / 2.6 + n1[1] * 0.035 * 4;
      const ampMod = 0.5 + n2[0];
      const sp = Math.sin(phase), cp = Math.cos(phase);
      h += sp * 0.011 * ampMod;
      hs += (cp * dphase * 0.011 * ampMod + sp * 0.011 * n2[1] * 0.06);
      addNoise(s * 0.18 + 2.3, lateral * 0.17 + 4.4, seed, 0.05, 0.18, 0.17);
      addNoise(s * 0.42 + 9.8, lateral * 0.35 + 1.2, seed + 17, 0.024, 0.42, 0.35);
      const sn = Math.sin(s * 1.55 + 0.7);
      h += sn * 0.008; hs += Math.cos(s * 1.55 + 0.7) * 1.55 * 0.008;
      const r = (Math.abs(latF) - 0.42) / 0.18;
      const er = Math.exp(-r * r);
      h -= 0.014 * er;
      hl += 0.014 * er * 2 * r / 0.18 * (latF < 0 ? -1 : 1) / hw;
      addNoise(s * 0.07 + 4.1, 3.3, seed + 41, 0.028, 0.07, 0);
    } else {
      // Lumpy packed snow, ice ridges and compressed wheel tracks.
      addNoise(s * 0.16 + 6.4, lateral * 0.15 + 2.8, seed, 0.044, 0.16, 0.15);
      addNoise(s * 0.37 + 1.7, lateral * 0.3 + 6.1, seed + 23, 0.022, 0.37, 0.3);
      const sn = Math.sin(s * 1.25 + latF * 0.9 + 1.1), csn = Math.cos(s * 1.25 + latF * 0.9 + 1.1);
      h += sn * 0.008; hs += csn * 1.25 * 0.008; hl += csn * (0.9 / hw) * 0.008;
      const r = (Math.abs(latF) - 0.42) / 0.2;
      const er = Math.exp(-r * r);
      h -= 0.012 * er;
      hl += 0.012 * er * 2 * r / 0.2 * (latF < 0 ? -1 : 1) / hw;
      addNoise(s * 0.06 + 8.3, 1.7, seed + 37, 0.032, 0.06, 0);
    }
    out[0] = h * edge * fade;
    out[1] = hs * edge * fade + h * edge * dFadeDs;
    out[2] = (hl * edge + h * dEdgeDl) * fade;
  }

  roadBump(s: number, lateral: number, halfWidth: number): number {
    this.roadBumpEx(s, lateral, halfWidth, this._bumpOut);
    return this._bumpOut[0];
  }

  /** Bump gradient in (s, lateral) metres: out = [db/ds, db/dl]. */
  roadBumpGradient(s: number, lateral: number, halfWidth: number, out: [number, number]) {
    this.roadBumpEx(s, lateral, halfWidth, this._bumpOut);
    out[0] = this._bumpOut[1]; out[1] = this._bumpOut[2];
  }

  bumpNormal(
    fx: number, fz: number, rx: number, rz: number,
    nx: number, ny: number, nz: number, bs: number, bl: number,
    out: [number, number, number],
  ) {
    const invNy = 1 / Math.max(0.2, ny);
    const gx = -nx * invNy + bs * fx + bl * rx;
    const gz = -nz * invNy + bs * fz + bl * rz;
    const nl = Math.hypot(gx, 1, gz) || 1;
    out[0] = -gx / nl; out[1] = 1 / nl; out[2] = -gz / nl;
  }

  /**
   * Banked road normal perturbed by the bump gradient. Inputs are the smooth
   * centreline frame (horizontal forward/right + banked normal) at (s, lateral).
   */
  roadNormalWithBump(
    s: number, lateral: number, halfWidth: number,
    fx: number, fz: number, rx: number, rz: number,
    nx: number, ny: number, nz: number,
    out: [number, number, number],
  ) {
    this.roadBumpEx(s, lateral, halfWidth, this._bumpOut);
    this.bumpNormal(fx, fz, rx, rz, nx, ny, nz, this._bumpOut[1], this._bumpOut[2], out);
  }

  surfaceAt(x: number, z: number, hint: number | undefined, out: SurfaceResult): SurfaceResult {
    const loc = this.locate(x, z, hint, this._tLoc);
    const hw = loc.halfWidth;
    const al = Math.abs(loc.lateral);
    const shoulderW = 2.35;
    out.sampleIndex = loc.i0;
    out.s = loc.s;
    out.lateral = loc.lateral;
    if (al <= hw + 0.05) {
      // Road surface: smooth banked plane + deterministic stage bumps.
      this.roadBumpEx(loc.s, loc.lateral, hw, this._bumpOut);
      out.h = loc.roadY + this._bumpOut[0];
      this.bumpNormal(loc.fx, loc.fz, loc.cx, loc.cz, loc.nx, loc.ny, loc.nz, this._bumpOut[1], this._bumpOut[2], this._tmpN);
      out.nx = this._tmpN[0]; out.ny = this._tmpN[1]; out.nz = this._tmpN[2];
      out.zone = 0;
      let ice = 0;
      if (this.def.icePatches > 0) {
        const n = valueNoise2(loc.s * 0.032, loc.lateral * 0.21 + 9.1, this.def.seed & 0xff);
        const n2 = valueNoise2(loc.s * 0.071 + 3.3, loc.lateral * 0.45, (this.def.seed >> 3) & 0xff);
        ice = smoothstep(0.58, 0.8, n * 0.7 + n2 * 0.3) * this.def.icePatches;
        if (loc.s < this.startS + 6 || loc.s > this.finishS + 12) ice = 0;
      }
      out.ice = ice;
      out.gripMul = 1 - 0.5 * ice;
      return out;
    }
    const th = this.heightAt(x, z);
    if (al <= hw + shoulderW) {
      // Verge / shoulder
      const t = clamp((al - hw) / shoulderW, 0, 1);
      const s = smoothstep(0, 1, t);
      out.h = lerp(loc.roadY, th, s);
      this.terrainNormal(x, z, this._tmpN);
      out.nx = lerp(loc.nx, this._tmpN[0], s);
      out.ny = lerp(loc.ny, this._tmpN[1], s);
      out.nz = lerp(loc.nz, this._tmpN[2], s);
      const nl = Math.hypot(out.nx, out.ny, out.nz) || 1;
      out.nx /= nl; out.ny /= nl; out.nz /= nl;
      out.zone = 1;
      out.ice = 0;
      out.gripMul = this.def.id === 'forest' ? 0.82 : this.def.id === 'snow' ? 0.72 : 0.72;
      return out;
    }
    // Off-road
    out.h = th;
    this.terrainNormal(x, z, this._tmpN);
    out.nx = this._tmpN[0]; out.ny = this._tmpN[1]; out.nz = this._tmpN[2];
    out.zone = 2;
    out.ice = 0;
    out.gripMul = this.def.id === 'snow' ? 0.52 : this.def.id === 'forest' ? 0.62 : 0.56;
    return out;
  }

  // Pacenote that should be highlighted for a given s (next upcoming / current).
  upcomingNotes(s: number, count = 3): { note: Pacenote; dist: number }[] {
    const notes = this.pacenotes;
    // Notes are sorted by s: binary-search the first note still on screen
    // (kept until shortly after its corner begins) instead of scanning from the start.
    const threshold = s - 16;
    let lo = 0, hi = notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (notes[mid].s < threshold) lo = mid + 1; else hi = mid;
    }
    const out: { note: Pacenote; dist: number }[] = [];
    for (let i = lo; i < notes.length && out.length < count; i++) {
      const n = notes[i];
      out.push({ note: n, dist: Math.max(0, n.s - s) });
    }
    return out;
  }

  // Interpolated centerline position at s.
  centerAt(s: number, out: { x: number; y: number; z: number; fx: number; fy: number; fz: number; rx: number; rz: number; nx: number; ny: number; nz: number; halfWidth: number; k: number }) {
    const f = clamp(s / DS, 0, this.samples.length - 1.0001);
    const i = Math.floor(f), t = f - i;
    const a = this.samples[i], b = this.samples[Math.min(this.samples.length - 1, i + 1)];
    out.x = lerp(a.x, b.x, t); out.y = lerp(a.y, b.y, t); out.z = lerp(a.z, b.z, t);
    out.fx = lerp(a.fx, b.fx, t); out.fy = lerp(a.fy, b.fy, t); out.fz = lerp(a.fz, b.fz, t);
    out.rx = lerp(a.rx, b.rx, t); out.rz = lerp(a.rz, b.rz, t);
    out.nx = lerp(a.nx, b.nx, t); out.ny = lerp(a.ny, b.ny, t); out.nz = lerp(a.nz, b.nz, t);
    out.halfWidth = lerp(a.halfWidth, b.halfWidth, t);
    out.k = lerp(a.k, b.k, t);
  }
}

export function makeLocateResult(): LocateResult {
  return {
    i0: 0, i1: 0, t: 0, s: 0, lateral: 0, halfWidth: 3.5, bank: 0, roadY: 0,
    centerX: 0, centerZ: 0, cx: 1, cy: 0, cz: 0, nx: 0, ny: 1, nz: 0, fx: 0, fz: 1,
  };
}

export function makeSurfaceResult(): SurfaceResult {
  return { h: 0, nx: 0, ny: 1, nz: 0, zone: 0, gripMul: 1, ice: 0, sampleIndex: 0, lateral: 0, s: 0 };
}
