import { PropBuilder, MeshBuilder, mergePropMeshes } from './geometry';
import { clamp, lerp, smoothstep, type V3 } from './math';
import { fbm2, mulberry32, valueNoise2, type Rng } from './noise';
import { makeLocateResult, Track } from './track';
import type { StageDef } from './config';

export interface StaticMeshData { vertices: Float32Array; indices: Uint32Array }
export interface PropMeshData { vertices: Float32Array; indices: Uint32Array }
export interface InstanceSet {
  kind: 'pine' | 'birch' | 'rock' | 'grass';
  data: Float32Array; // 8 floats/instance: x,y,z,scale, yaw, tint, phase, swayMul
  count: number;
  castShadow: boolean;
}
export interface BannerSpec {
  startLabel: string;
  finishLabel: string;
  stageName: string;
  sponsors: [string, string, string];
  numbers: string;
}
/** Spectator poses: 0 idle, 1 one arm raised, 2 both arms raised, 3 photographer holding a black camera. */
export const CROWD_PHOTOGRAPHER_POSE = 3;
export const CROWD_POSES = 4;
/** Distance from the start/finish lines that keeps roadside spectators at night. */
export const NIGHT_CROWD_ZONE = 75;

export interface CrowdSet {
  pose: number;
  /** True for spectators at the start/finish ends: the only public drawn at night. */
  ends: boolean;
  /** 12 floats per spectator: x,y,z,scale, yaw,tintR,tintG,tintB, phase,cheer,seed,swayMul */
  data: Float32Array;
  count: number;
}
export interface WorldData {
  terrain: StaticMeshData;
  road: StaticMeshData;
  banners: StaticMeshData;
  props: PropMeshData;
  instances: InstanceSet[];
  crowd: CrowdSet[];
  /** Camera flashes near spectators: 4 floats each (x,y,z,phase). */
  flashes: Float32Array;
  /** Subset of flashes near the start/finish ends; drawn at night instead of `flashes`. */
  flashesEnds: Float32Array;
  bannerSpec: BannerSpec;
  colliderCount: number;
}

// ---------------------------------------------------------------------------
// Procedural nature meshes (vertex-coloured prop format)
// ---------------------------------------------------------------------------

const ROCK_COL: [number, number, number] = [0.27, 0.26, 0.24];

function addTier(b: PropBuilder, segs: number, yBase: number, height: number, radius: number, rng: Rng, hue: number, swayBase: number) {
  const rings: { pts: V3[]; cols: [number, number, number][]; sway: number }[] = [];
  const fractions = [0, 0.38, 0.72];
  const radii = [1, 0.58, 0.3];
  for (let r = 0; r < 3; r++) {
    const pts: V3[] = [];
    const cols: [number, number, number][] = [];
    const n = segs;
    const rr = radius * radii[r];
    const yy = yBase + height * fractions[r];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r * 0.25;
      const jag = 1 + (i % 2 === 0 ? 0.13 : -0.1) * (1 - r * 0.25) + (rng() - 0.5) * 0.1;
      const droop = r === 0 ? (i % 2 === 0 ? 0.06 : -0.22) * (rng() * 0.6 + 0.6) : (rng() - 0.5) * 0.06;
      pts.push([Math.cos(a) * rr * jag, yy + droop - (r === 0 ? 0 : 0), Math.sin(a) * rr * jag]);
      const shade = 0.72 + r * 0.22 + (rng() - 0.5) * 0.12;
      cols.push([0.045 * shade * hue, 0.105 * shade * (0.9 + hue * 0.15), 0.055 * shade, ]);
    }
    rings.push({ pts, cols, sway: swayBase + r * 0.22 });
  }
  for (let r = 0; r < 2; r++) {
    const A = rings[r], B = rings[r + 1];
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      // Use vertex normals computed radially outward/up: build via direct vertex() calls for smoother rings.
      const n0: V3 = [A.pts[i][0], radius * 0.55, A.pts[i][2]];
      const n1: V3 = [A.pts[j][0], radius * 0.55, A.pts[j][2]];
      const n2: V3 = [B.pts[j][0], radius * 0.55, B.pts[j][2]];
      const n3: V3 = [B.pts[i][0], radius * 0.55, B.pts[i][2]];
      const norm = (n: V3): V3 => { const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
      const ia = b.vertex(A.pts[i], norm(n0), A.cols[i], A.sway, 0.9, 0, 1);
      const ib = b.vertex(A.pts[j], norm(n1), A.cols[j], A.sway, 0.9, 0, 1);
      const ic = b.vertex(B.pts[j], norm(n2), B.cols[j], B.sway, 0.9, 0, 1);
      const id = b.vertex(B.pts[i], norm(n3), B.cols[i], B.sway, 0.9, 0, 1);
      b.indices.push(ia, ic, ib, ia, id, ic, ia, ib, ic, ia, ic, id); // double-sided
    }
  }
  // apex
  const top: V3 = [0, yBase + height, 0];
  const C = rings[2];
  const apexSway = swayBase + 0.75;
  const apexCol: [number, number, number] = [0.06 * hue, 0.14 * (0.9 + hue * 0.15), 0.07];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    b.tri(C.pts[i], C.pts[j], top, apexCol, 0.9, 0, 1, [C.sway, C.sway, apexSway]);
  }
}

export function makePineMesh(): PropMeshData {
  const b = new PropBuilder();
  const rng = mulberry32(1234);
  // trunk
  b.cylinder([0, 0, 0], [0, 4.0, 0], 0.24, 0.1, 6, [0.19, 0.115, 0.065], { rough: 0.95, snow: 0.2, swayA: 0, swayB: 0.12, cap: false });
  const tiers: [number, number, number][] = [
    [1.25, 2.25, 2.15], [2.35, 2.2, 1.85], [3.35, 2.05, 1.5], [4.3, 1.85, 1.12], [5.2, 1.9, 0.72],
  ];
  for (let i = 0; i < tiers.length; i++) {
    addTier(b, 9, tiers[i][0], tiers[i][1], tiers[i][2], rng, 1.0, 0.1 + i * 0.1);
  }
  return b.build();
}

function addBlob(b: PropBuilder, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, col: [number, number, number], rng: Rng, sway: number, rough = 0.9, snow = 1) {
  // distorted octahedron (8 triangles, double-sided)
  const dirs: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const pts: V3[] = dirs.map((d, i) => {
    const k = i < 2 ? 1 : 0.82;
    const j1 = 0.9 + rng() * 0.22, j2 = 0.9 + rng() * 0.22;
    return [cx + d[0] * rx * j1, cy + d[1] * ry * (i < 2 ? 0.72 : k * j2), cz + d[2] * rz * j2];
  });
  const faces = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [0, 4, 3], [4, 1, 3], [1, 5, 3], [5, 0, 3]];
  for (const f of faces) {
    const A = pts[f[0]], B = pts[f[1]], C = pts[f[2]];
    // outward-ish normal from blob centre
    const nx = (A[0] + B[0] + C[0]) / 3 - cx, ny = (A[1] + B[1] + C[1]) / 3 - cy, nz = (A[2] + B[2] + C[2]) / 3 - cz;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const n: V3 = [nx / nl, ny / nl, nz / nl];
    const shade = 0.82 + rng() * 0.3;
    const c: [number, number, number] = [col[0] * shade, col[1] * shade, col[2] * shade];
    const ia = b.vertex(A, n, c, sway, rough, 0, snow);
    const ib = b.vertex(B, n, c, sway, rough, 0, snow);
    const ic = b.vertex(C, n, c, sway, rough, 0, snow);
    b.indices.push(ia, ib, ic, ia, ic, ib);
  }
}

export function makeBirchMesh(): PropMeshData {
  const b = new PropBuilder();
  const rng = mulberry32(777);
  b.cylinder([0, 0, 0], [0, 2.8, 0], 0.13, 0.09, 6, [0.62, 0.6, 0.55], { rough: 0.8, snow: 0.25, swayA: 0, swayB: 0.2, cap: false });
  b.cylinder([0, 2.8, 0], [0.25, 5.6, 0.1], 0.09, 0.035, 5, [0.7, 0.68, 0.62], { rough: 0.8, snow: 0.25, swayA: 0.2, swayB: 0.6, cap: false });
  // dark bark marks
  for (let i = 0; i < 4; i++) {
    const y = 0.7 + i * 0.7;
    b.box([0.04, y, 0.09], 0.16, 0.07, 0.03, [0.08, 0.08, 0.07], { rough: 0.95, snow: 0 });
  }
  const leafA: [number, number, number] = [0.34, 0.34, 0.075];
  const leafB: [number, number, number] = [0.43, 0.36, 0.06];
  const clusters: [number, number, number, number][] = [
    [0.15, 5.6, 0.1, 1.15], [-0.75, 4.9, 0.25, 0.95], [0.95, 4.75, -0.2, 1.0], [0.3, 4.6, 0.9, 0.92],
    [-0.2, 4.4, -0.85, 0.95], [0.6, 5.2, -0.65, 0.8], [-0.5, 5.3, -0.4, 0.82],
  ];
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    addBlob(b, c[0], c[1], c[2], c[3] * 1.15, c[3] * 0.85, c[3] * 1.05, i % 2 ? leafA : leafB, rng, 0.55 + i * 0.05, 0.9, 0.55);
  }
  return b.build();
}

export function makeRockMesh(): PropMeshData {
  const b = new PropBuilder();
  const rng = mulberry32(4242);
  const rings = [
    { y: -0.25, r: 0.95, n: 7 },
    { y: 0.35, r: 1.0, n: 7 },
    { y: 0.82, r: 0.62, n: 6 },
  ];
  const ringPts: { pts: V3[]; shades: number[] }[] = [];
  for (let ri = 0; ri < rings.length; ri++) {
    const R = rings[ri];
    const pts: V3[] = [], shades: number[] = [];
    const off = ri * 0.7;
    for (let i = 0; i < 7; i++) {
      const a = off + (i / 7) * Math.PI * 2;
      const rr = R.r * lerp(R.r < 0.7 ? 0.45 : 0.72, 1.12, rng());
      const yy = R.y + (rng() - 0.5) * 0.28 * (ri === 2 ? 0.6 : 1);
      pts.push([Math.cos(a) * rr, yy, Math.sin(a) * rr]);
      shades.push(0.8 + rng() * 0.35);
    }
    // make polygon with 7 points per ring regardless
    ringPts.push({ pts, shades });
  }
  const col = (k: number): [number, number, number] => [ROCK_COL[0] * k, ROCK_COL[1] * k, ROCK_COL[2] * k * 0.94];
  const addQuadDouble = (p0: V3, p1: V3, p2: V3, p3: V3, k: number, k2: number) => {
    let n = [0, 1, 0] as V3;
    const e1: V3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2: V3 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
    n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
    const verts = [p0, p1, p2, p3];
    const ks = [k, k, k2, k2];
    const idx: number[] = [];
    for (let i = 0; i < 4; i++) idx.push(b.vertex(verts[i], n, col(ks[i]), 0, 0.92, 0, 1));
    b.indices.push(idx[0], idx[1], idx[2], idx[0], idx[2], idx[3]);
    // duplicate reversed for double-sided rendering
    const idxR: number[] = [];
    for (let i = 0; i < 4; i++) idxR.push(b.vertex(verts[i], [-n[0], -n[1], -n[2]], col(ks[i]), 0, 0.92, 0, 1));
    b.indices.push(idxR[0], idxR[2], idxR[1], idxR[0], idxR[3], idxR[2]);
  };
  for (let ri = 0; ri < 2; ri++) {
    const A = ringPts[ri], C = ringPts[ri + 1];
    for (let i = 0; i < 7; i++) {
      const j = (i + 1) % 7;
      addQuadDouble(A.pts[i], A.pts[j], C.pts[j], C.pts[i], A.shades[i], C.shades[i]);
    }
  }
  // caps
  for (let i = 1; i < 6; i++) {
    const C = ringPts[2];
    b.tri([0, 1.08, 0], C.pts[i], C.pts[i + 1], col(1.1), 0.92, 0, 1);
    b.tri([0, 1.08, 0], C.pts[i + 1], C.pts[i], col(0.72), 0.92, 0, 1);
    const A = ringPts[0];
    b.tri([0, -0.36, 0], A.pts[i], A.pts[i + 1], col(0.5), 0.92, 0, 0.2);
  }
  return b.build();
}

export function makeGrassMesh(): PropMeshData {
  const b = new PropBuilder();
  const rng = mulberry32(987);
  const blades = 7;
  for (let i = 0; i < blades; i++) {
    const ang = (i / blades) * Math.PI * 2 + rng() * 0.6;
    const lean = 0.25 + rng() * 0.4;
    const h = 0.42 + rng() * 0.28;
    const w = 0.035 + rng() * 0.02;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const px = -dz, pz = dx;
    const base: V3 = [dx * 0.04, 0, dz * 0.04];
    const mid: V3 = [dx * (0.04 + lean * 0.35), h * 0.55, dz * (0.04 + lean * 0.35)];
    const tip: V3 = [dx * (0.04 + lean * 0.9), h, dz * (0.04 + lean * 0.9)];
    const colBase: [number, number, number] = [0.075, 0.125, 0.04];
    const colMid: [number, number, number] = [0.15, 0.21, 0.065];
    const colTip: [number, number, number] = [0.3, 0.32, 0.11];
    const n: V3 = [dx * 0.25, 0.9, dz * 0.25];
    const nl = Math.hypot(n[0], n[1], n[2]);
    n[0] /= nl; n[1] /= nl; n[2] /= nl;
    const v = (p: V3, off: number, c: [number, number, number], sway: number) => b.vertex([p[0] + px * off, p[1], p[2] + pz * off], n, c, sway, 0.92, 0, 0.25);
    const a0 = v(base, -w, colBase, 0), a1 = v(base, w, colBase, 0);
    const m0 = v(mid, -w * 0.7, colMid, 0.5), m1 = v(mid, w * 0.7, colMid, 0.5);
    const t0 = v(tip, 0, colTip, 1);
    b.indices.push(a0, a1, m1, a0, m1, m0, m0, m1, t0, m0, t0, m1);
  }
  return b.build();
}

/** Low-poly spectator unit mesh (posed as idle / one arm raised / both arms raised /
 *  photographer holding a black camera up to their face).
 *  Vertex colours: clothing is white and tinted per instance; skin/pants stay fixed.
 *  The old metal slot is repurposed as a tint mask by the crowd shader, and sway
 *  weights drive the arm/hand motion. */
export function makeCrowdMesh(pose: number): PropMeshData {
  const b = new PropBuilder();
  const pants: [number, number, number] = [0.075, 0.085, 0.105];
  const skin: [number, number, number] = [0.66, 0.48, 0.36];
  const cloth: [number, number, number] = [0.88, 0.88, 0.88];
  const dark: [number, number, number] = [0.07, 0.06, 0.055];
  for (const sx of [-1, 1]) {
    b.box([sx * 0.105, 0.42, 0], 0.155, 0.82, 0.18, pants, { rough: 0.9, metal: 0, snow: 0 });
    b.box([sx * 0.105, 0.06, 0.035], 0.17, 0.12, 0.28, dark, { rough: 0.82, metal: 0, snow: 0 });
  }
  b.box([0, 0.87, 0], 0.36, 0.13, 0.23, pants, { rough: 0.9, metal: 0, snow: 0 });
  b.box([0, 1.16, 0], 0.4, 0.56, 0.25, cloth, { rough: 0.86, metal: 1, snow: 0, sway: 0.08 });
  b.box([0, 1.46, 0], 0.42, 0.07, 0.23, cloth, { rough: 0.86, metal: 1, snow: 0, sway: 0.08 });
  b.cylinder([0, 1.44, 0], [0, 1.54, 0], 0.065, 0.06, 6, skin, { rough: 0.8, metal: 0, snow: 0, cap: false });
  b.box([0, 1.66, 0], 0.2, 0.23, 0.21, skin, { rough: 0.8, metal: 0, snow: 0, sway: 0.05 });
  b.box([0, 1.785, -0.01], 0.215, 0.075, 0.225, dark, { rough: 0.94, metal: 0, snow: 0, sway: 0.05 });
  const addArm = (sx: number, hand: V3, swayA: number, swayB: number) => {
    const sh: V3 = [sx * 0.225, 1.35, 0];
    b.cylinder(sh, hand, 0.062, 0.05, 6, cloth, { rough: 0.86, metal: 1, snow: 0, swayA, swayB, cap: false });
    b.box([hand[0], hand[1] + 0.035, hand[2]], 0.095, 0.12, 0.095, skin, { rough: 0.8, metal: 0, snow: 0, sway: swayB });
  };
  if (pose === CROWD_PHOTOGRAPHER_POSE) {
    // Both arms bent up in front of the face, holding a black camera pointed at the road.
    addArm(-1, [-0.13, 1.56, 0.17], 0.25, 0.4);
    addArm(1, [0.13, 1.56, 0.17], 0.25, 0.4);
    const cameraBlack: [number, number, number] = [0.018, 0.019, 0.022];
    const lensBlack: [number, number, number] = [0.01, 0.01, 0.012];
    // Camera body + raised viewfinder hump + black lens barrel pointing toward the road (+Z).
    b.box([0, 1.635, 0.2], 0.2, 0.12, 0.075, cameraBlack, { rough: 0.42, metal: 0, snow: 0, sway: 0.4 });
    b.box([0, 1.71, 0.195], 0.075, 0.035, 0.05, cameraBlack, { rough: 0.45, metal: 0, snow: 0, sway: 0.4 });
    b.cylinder([0, 1.635, 0.235], [0, 1.635, 0.3], 0.05, 0.045, 8, lensBlack, { rough: 0.22, metal: 0, snow: 0, swayA: 0.4, swayB: 0.4 });
    b.cylinder([0, 1.635, 0.298], [0, 1.635, 0.306], 0.038, 0.034, 8, [0.025, 0.03, 0.04], { rough: 0.12, metal: 0, snow: 0, swayA: 0.4, swayB: 0.4 });
  } else if (pose === 2) {
    addArm(-1, [-0.36, 2.0, 0.04], 0.35, 1.0);
    addArm(1, [0.36, 2.0, 0.04], 0.35, 1.0);
  } else if (pose === 1) {
    addArm(-1, [-0.27, 0.82, 0.03], 0.0, 0.12);
    addArm(1, [0.38, 1.93, 0.06], 0.35, 1.0);
  } else {
    addArm(-1, [-0.27, 0.82, 0.03], 0.0, 0.1);
    addArm(1, [0.27, 0.82, 0.03], 0.0, 0.1);
  }
  return b.build();
}

// ---------------------------------------------------------------------------
// Terrain + road meshes
// ---------------------------------------------------------------------------

function buildTerrainMesh(track: Track): StaticMeshData {
  const { cols, rows, cell, originX, originZ, heights } = track;
  const verts = new Float32Array(cols * rows * 8);
  const idx = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let p = 0;
  for (let iz = 0; iz < rows; iz++) {
    for (let ix = 0; ix < cols; ix++) {
      const x = originX + ix * cell, z = originZ + iz * cell;
      const h = heights[iz * cols + ix];
      const hl = heights[iz * cols + Math.max(0, ix - 1)], hr = heights[iz * cols + Math.min(cols - 1, ix + 1)];
      const hd = heights[Math.max(0, iz - 1) * cols + ix], hu = heights[Math.min(rows - 1, iz + 1) * cols + ix];
      const nx = hl - hr, nz = hd - hu, ny = 2 * cell;
      const nl = Math.hypot(nx, ny, nz) || 1;
      verts[p++] = x; verts[p++] = h; verts[p++] = z;
      verts[p++] = nx / nl; verts[p++] = ny / nl; verts[p++] = nz / nl;
      verts[p++] = x; verts[p++] = z;
    }
  }
  let q = 0;
  for (let iz = 0; iz < rows - 1; iz++) {
    for (let ix = 0; ix < cols - 1; ix++) {
      const a = iz * cols + ix, b = a + 1, c = a + cols, d = c + 1;
      idx[q++] = a; idx[q++] = c; idx[q++] = b;
      idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
  }
  return { vertices: verts, indices: idx };
}

/** Lateral columns in multiples of halfWidth: ragged outer shoulders + road core. */
export const ROAD_COLS = [-2.35, -1.85, -1.48, -1.18, -1.0, -0.67, -0.33, 0, 0.33, 0.67, 1.0, 1.18, 1.48, 1.85, 2.35] as const;

/** Longitudinal rows per 1 m track sample (0.5 m road mesh resolution for bumps). */
export const ROAD_SUBDIV = 2;

function buildRoadMesh(track: Track): StaticMeshData {
  const ss = track.samples;
  const N = ss.length;
  const colsF = ROAD_COLS;
  const C = colsF.length;
  const rows = (N - 1) * ROAD_SUBDIV + 1;
  const outerMax = 2.35;
  const outerNormal: [number, number, number] = [0, 1, 0];
  const bumpN: [number, number, number] = [0, 1, 0];
  const edgeSeed = track.def.seed & 0xffff;
  const verts = new Float32Array(rows * C * 8);
  const idx = new Uint32Array((rows - 1) * (C - 1) * 6);
  let p = 0;
  for (let row = 0; row < rows; row++) {
    const fi = row / ROAD_SUBDIV;
    const i0 = Math.min(N - 2, Math.floor(fi));
    const fr = fi - i0;
    const a = ss[i0], b = ss[i0 + 1];
    const s = lerp(a.s, b.s, fr);
    const cx = lerp(a.x, b.x, fr), cy = lerp(a.y, b.y, fr), cz = lerp(a.z, b.z, fr);
    let rx = lerp(a.rx, b.rx, fr), rz = lerp(a.rz, b.rz, fr);
    const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    let hfx = lerp(a.fx, b.fx, fr), hfz = lerp(a.fz, b.fz, fr);
    const hfl = Math.hypot(hfx, hfz) || 1; hfx /= hfl; hfz /= hfl;
    const hw = lerp(a.halfWidth, b.halfWidth, fr);
    const bank = lerp(a.bank, b.bank, fr);
    const tb = Math.tan(bank);
    let nx0 = lerp(a.nx, b.nx, fr), ny0 = lerp(a.ny, b.ny, fr), nz0 = lerp(a.nz, b.nz, fr);
    const nl0 = Math.hypot(nx0, ny0, nz0) || 1; nx0 /= nl0; ny0 /= nl0; nz0 /= nl0;
    for (let c = 0; c < C; c++) {
      const cf = colsF[c];
      const au = Math.abs(cf);
      let x: number, z: number, y: number, nx: number, ny: number, nz: number;
      if (au <= 1.0001) {
        // Road core: banked plane + deterministic bump field shared with physics.
        const lat = cf * hw;
        x = cx + rx * lat;
        z = cz + rz * lat;
        y = cy + lat * tb + track.roadBump(s, lat, hw);
        track.roadNormalWithBump(s, lat, hw, hfx, hfz, rx, rz, nx0, ny0, nz0, bumpN);
        nx = bumpN[0]; ny = bumpN[1]; nz = bumpN[2];
      } else {
        const side = cf < 0 ? -1 : 1;
        const t = clamp((au - 1) / (outerMax - 1), 0, 1);
        // Low-frequency bulge + mid/fine erosion makes the shoulder width wander
        // irregularly along both sides of the road instead of forming a straight edge.
        const n1 = valueNoise2(s * 0.052, side * 3.7 + 1.3, edgeSeed) - 0.5;
        const n2 = valueNoise2(s * 0.155, side * 8.1 + 4.9, edgeSeed + 17) - 0.5;
        const n3 = valueNoise2(s * 0.43, side * 14.3 + 9.1, edgeSeed + 41) - 0.5;
        const jag = (n1 * 0.9 + n2 * 0.45 + n3 * 0.2) * t * hw * 0.62;
        const lat = cf * hw + side * jag;
        x = cx + rx * lat;
        z = cz + rz * lat;
        const th = track.heightAt(x, z);
        track.terrainNormal(x, z, outerNormal);
        const roadY = cy + lat * tb;
        // Blend down from road crown toward the terrain, then dip the outer skirt
        // below the heightfield so terrain pokes through irregularly and hides the mesh edge.
        const blend = smoothstep(0, 1, clamp(t / 0.74, 0, 1));
        let yy = lerp(roadY, th + 0.015, blend);
        const lip = smoothstep(0.38, 1, t);
        const dipNoise = valueNoise2(s * 0.33, side * 5.2 + 3.4, edgeSeed + 73);
        yy -= lip * (0.055 + 0.18 * dipNoise);
        yy += (valueNoise2(s * 0.62, au * 3.1 + side * 6.4, edgeSeed + 11) - 0.5) * 0.085 * t * (1 - lip * 0.55);
        y = yy;
        const nb = smoothstep(0, 0.8, t);
        nx = lerp(nx0, outerNormal[0], nb);
        ny = lerp(ny0, outerNormal[1], nb);
        nz = lerp(nz0, outerNormal[2], nb);
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
      }
      verts[p++] = x; verts[p++] = y; verts[p++] = z;
      verts[p++] = nx; verts[p++] = ny; verts[p++] = nz;
      verts[p++] = cf; verts[p++] = s;
    }
  }
  let q = 0;
  for (let i = 0; i < rows - 1; i++) {
    for (let c = 0; c < C - 1; c++) {
      const a = i * C + c, b = a + 1, d = a + C, e = d + 1;
      // winding: need upward-facing (CCW when seen from above); columns go left->right, rows forward
      idx[q++] = a; idx[q++] = b; idx[q++] = d;
      idx[q++] = b; idx[q++] = e; idx[q++] = d;
    }
  }
  return { vertices: verts, indices: idx };
}

function mergeStatic(a: StaticMeshData, b: StaticMeshData): StaticMeshData {
  const vertices = new Float32Array(a.vertices.length + b.vertices.length);
  vertices.set(a.vertices); vertices.set(b.vertices, a.vertices.length);
  const baseVerts = a.vertices.length / 8;
  const indices = new Uint32Array(a.indices.length + b.indices.length);
  indices.set(a.indices);
  for (let i = 0; i < b.indices.length; i++) indices[a.indices.length + i] = b.indices[i] + baseVerts;
  return { vertices, indices };
}

/**
 * Rocky hill over the Alpine tunnel, emitted as extra terrain-shader geometry
 * (same vertex layout) so it gets the terrain textures, cliff shading and shadows
 * without touching the heightfield around the driving surface.
 */
function buildTunnelMound(track: Track): StaticMeshData {
  const tun = track.tunnel!;
  const ss = track.samples;
  const seed = (track.def.seed ^ 0x51f0) & 0xffff;
  const stations: number[] = [];
  for (let s = tun.startS + 0.3; s < tun.endS - 0.3; s += 3) stations.push(s);
  stations.push(tun.endS - 0.3);
  const rows = stations.length, cols = 23;
  const pos = new Float32Array(rows * cols * 3);
  const sampleFrame = (s: number) => {
    const f = clamp(s, 0, ss.length - 1.0001);
    const i0 = Math.floor(f), t = f - i0;
    const a = ss[i0], b = ss[Math.min(ss.length - 1, i0 + 1)];
    const cx = lerp(a.x, b.x, t), cy = lerp(a.y, b.y, t), cz = lerp(a.z, b.z, t);
    let rx = lerp(a.rx, b.rx, t), rz = lerp(a.rz, b.rz, t);
    const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    return { x: cx, y: cy, z: cz, rx, rz, hw: lerp(a.halfWidth, b.halfWidth, t) };
  };
  for (let i = 0; i < rows; i++) {
    const s = stations[i];
    const f = sampleFrame(s);
    const d = Math.min(s - tun.startS, tun.endS - s);
    const grow = smoothstep(0, 22, d);
    const Wout = f.hw + tun.wallOffset + tun.wallThickness;
    const Wportal = Wout + 1.0;
    const Wfull = f.hw + 27;
    const und = (valueNoise2(s * 0.055, 11.3, seed) - 0.5) * 2.2 * grow + (valueNoise2(s * 0.16, 4.7, seed + 7) - 0.5) * 0.8;
    const Wloc = lerp(Wportal, Wfull, grow) + (valueNoise2(s * 0.07, 2.9, seed + 3) - 0.5) * 3.2 * grow;
    const baseY = f.y - 0.6;
    const H = lerp(7.5, 12.0, grow) + und;
    const outerRy = tun.archRise + tun.wallThickness;
    for (let j = 0; j < cols; j++) {
      const u = -1 + (2 * j) / (cols - 1);
      const au = Math.abs(u);
      const lat = u * Wloc;
      const x = f.x + f.rx * lat, z = f.z + f.rz * lat;
      const alLat = Math.abs(lat);
      let yy = baseY + H * Math.pow(Math.max(0, 1 - Math.pow(au, 2.4)), 0.62);
      if (alLat <= Wout + 0.25) {
        const t = Math.min(1, alLat / Wout);
        const outerArch = f.y + tun.springHeight + outerRy * Math.sqrt(Math.max(0, 1 - t * t));
        yy = Math.max(yy, outerArch + 0.75);
      }
      // Crags on the exposed hillside, kept clear of the tunnel shell corridor.
      const crag = (fbm2(s * 0.11 + u * 2.3, u * 3.1 + 4.2, 2, seed + 13) - 0.5) * (0.35 + 1.5 * grow) * (1 - smoothstep(0.78, 1.0, au));
      yy += crag * (alLat > Wout + 0.6 ? 1 : 0.25);
      if (alLat <= Wout + 0.25) {
        const t = Math.min(1, alLat / Wout);
        yy = Math.max(yy, f.y + tun.springHeight + outerRy * Math.sqrt(Math.max(0, 1 - t * t)) + 0.75);
      }
      // Skirt into the real terrain at the outer edge.
      const th = track.heightAt(x, z);
      yy = lerp(yy, th - 0.35, smoothstep(0.84, 1.0, au));
      const o = (i * cols + j) * 3;
      pos[o] = x; pos[o + 1] = yy; pos[o + 2] = z;
    }
  }
  const verts = new Float32Array(rows * cols * 8);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(rows - 1, i + 1);
      const j0 = Math.max(0, j - 1), j1 = Math.min(cols - 1, j + 1);
      const a = (i1 * cols + j) * 3, b = (i0 * cols + j) * 3;
      const c = (i * cols + j1) * 3, d = (i * cols + j0) * 3;
      const ax = pos[a] - pos[b], ay = pos[a + 1] - pos[b + 1], az = pos[a + 2] - pos[b + 2];
      const bx = pos[c] - pos[d], by = pos[c + 1] - pos[d + 1], bz = pos[c + 2] - pos[d + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const p = (i * cols + j) * 3;
      const o = (i * cols + j) * 8;
      verts[o] = pos[p]; verts[o + 1] = pos[p + 1]; verts[o + 2] = pos[p + 2];
      verts[o + 3] = nx; verts[o + 4] = ny; verts[o + 5] = nz;
      verts[o + 6] = pos[p]; verts[o + 7] = pos[p + 2];
    }
  }
  const indices = new Uint32Array((rows - 1) * (cols - 1) * 6);
  let q = 0;
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
      indices[q++] = a; indices[q++] = c; indices[q++] = b;
      indices[q++] = b; indices[q++] = c; indices[q++] = d;
    }
  }
  return { vertices: verts, indices };
}

const SPONSORS: [string, string, string][] = [
  ['RALLYE', 'AIGLE PNEUS', 'NORD FUEL'],
  ['RALLYE', 'VIF LUBRIFIANTS', 'COL GARAGE'],
  ['RALLYE', 'GIVRE ÉNERGIE', 'NORD FUEL'],
];

export type WorldLabels = BannerSpec | { start: string; finish: string; stageName: string; number: string };

export function generateWorld(track: Track, def: StageDef, labels: WorldLabels): WorldData {
  const rng = mulberry32(def.seed ^ 0x5bd1e995);
  const world = new PropBuilder();
  const banners = new MeshBuilder();
  const instances: InstanceSet[] = [];

  const terrainBase = buildTerrainMesh(track);
  const terrain = track.tunnel ? mergeStatic(terrainBase, buildTunnelMound(track)) : terrainBase;
  const road = buildRoadMesh(track);
  const hwMinX = track.originX + 20, hwMaxX = track.originX + (track.cols - 1) * track.cell - 20;
  const hwMinZ = track.originZ + 20, hwMaxZ = track.originZ + (track.rows - 1) * track.cell - 20;

  // ---------------- Instanced trees / rocks / grass ----------------
  const pineData: number[] = [], birchData: number[] = [], rockData: number[] = [], grassData: number[] = [];
  const occupied = new Map<string, { x: number; z: number; r: number }[]>();
  const cellKey = (x: number, z: number) => `${Math.floor(x / 5)},${Math.floor(z / 5)}`;
  const tooClose = (x: number, z: number, r: number) => {
    const bx = Math.floor(x / 5), bz = Math.floor(z / 5);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const arr = occupied.get(`${bx + ox},${bz + oz}`);
      if (!arr) continue;
      for (const o of arr) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2) return true;
    }
    return false;
  };
  const occupy = (x: number, z: number, r: number) => {
    const k = cellKey(x, z);
    let arr = occupied.get(k);
    if (!arr) { arr = []; occupied.set(k, arr); }
    arr.push({ x, z, r });
  };
  const loc = makeLocateResult();

  interface CandOpts {
    count: number; minLat: number; maxLat: number; cluster: number; clusterThreshold: number;
    scaleMin: number; scaleMax: number; kind: 'tree' | 'rock'; radius: number; obstacleRadius: number; height: number;
  }

  const placeScatter = (opts: CandOpts, data: number[]) => {
    let placed = 0, attempts = 0;
    const maxAttempts = opts.count * 25;
    while (placed < opts.count && attempts < maxAttempts) {
      attempts++;
      const s = rng() * track.length;
      const side = rng() < 0.5 ? -1 : 1;
      const latMag = opts.minLat + (opts.maxLat - opts.minLat) * Math.pow(rng(), 1.65);
      const c = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
      track.centerAt(s, c);
      const along = (rng() - 0.5) * 3.0;
      const lat = side * latMag;
      const x = c.x + c.rx * lat + c.fx * along;
      const z = c.z + c.rz * lat + c.fz * along;
      if (x < hwMinX || x > hwMaxX || z < hwMinZ || z > hwMaxZ) continue;
      track.locate(x, z, undefined, loc);
      const absLat = Math.abs(loc.lateral);
      if (absLat < loc.halfWidth + 4.6 || absLat > opts.maxLat + 7) continue;
      if (track.tunnel && loc.s > track.tunnel.startS - 4 && loc.s < track.tunnel.endS + 4 && absLat < 34) continue;
      const y = track.heightAt(x, z);
      // slope check
      const e = 2.0;
      const slope = Math.abs(track.heightAt(x + e, z) - track.heightAt(x - e, z)) + Math.abs(track.heightAt(x, z + e) - track.heightAt(x, z - e));
      if (slope > e * 1.25) continue;
      if (opts.cluster > 0) {
        const n = fbm2(x * 0.0085 + 11.3, z * 0.0085 - 7.7, 3, def.seed & 0xffff);
        if (n < opts.clusterThreshold) continue;
      }
      const scale = lerp(opts.scaleMin, opts.scaleMax, rng());
      if (tooClose(x, z, 1.4 * scale)) continue;
      occupy(x, z, 1.3 * scale);
      const yaw = rng() * Math.PI * 2;
      const tint = 0.82 + rng() * 0.32;
      const phase = rng() * Math.PI * 2;
      data.push(x, y - 0.12, z, scale, yaw, tint, phase, 1.0);
      placed++;
      if (opts.kind === 'tree' && absLat < 12.5) {
        track.obstacles.push({ x, z, y, radius: opts.obstacleRadius * scale, height: 5.5, kind: 'tree' });
      } else if (opts.kind === 'rock' && absLat < 12.5) {
        track.obstacles.push({ x, z, y, radius: opts.obstacleRadius * scale, height: opts.height * scale, kind: 'rock' });
      }
    }
  };

  const dense = def.trees.dense;
  // Pines
  placeScatter({
    count: def.trees.pines, minLat: 6.2, maxLat: dense ? 44 : 38, cluster: 1,
    clusterThreshold: dense ? 0.3 : 0.4, scaleMin: dense ? 0.76 : 0.72, scaleMax: dense ? 1.42 : 1.3,
    kind: 'tree', radius: 1.4, obstacleRadius: 0.5, height: 6,
  }, pineData);
  // Birches
  if (def.trees.birches > 0) {
    placeScatter({
      count: def.trees.birches, minLat: 6.0, maxLat: 30, cluster: 1, clusterThreshold: dense ? 0.28 : 0.38,
      scaleMin: 0.8, scaleMax: 1.25, kind: 'tree', radius: 1.0, obstacleRadius: 0.36, height: 5,
    }, birchData);
  }
  // Rocks
  placeScatter({
    count: def.trees.rocks, minLat: 5.4, maxLat: 36, cluster: 1, clusterThreshold: 0.3,
    scaleMin: 0.45, scaleMax: 1.45, kind: 'rock', radius: 1.2, obstacleRadius: 0.62, height: 1.2,
  }, rockData);

  // Grass clumps (no colliders, denser near the verge)
  {
    let placed = 0, attempts = 0;
    const target = def.trees.grass;
    while (placed < target && attempts < target * 6) {
      attempts++;
      const s = rng() * track.length;
      const side = rng() < 0.5 ? -1 : 1;
      const latMag = 2.85 + Math.pow(rng(), 1.7) * 13.5;
      const c = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
      track.centerAt(s, c);
      const x = c.x + c.rx * side * latMag, z = c.z + c.rz * side * latMag;
      if (x < hwMinX || x > hwMaxX || z < hwMinZ || z > hwMaxZ) continue;
      track.locate(x, z, undefined, loc);
      const absLat = Math.abs(loc.lateral);
      if (absLat < loc.halfWidth + 2.7 || absLat > 20) continue;
      if (track.tunnel && loc.s > track.tunnel.startS - 3 && loc.s < track.tunnel.endS + 3 && absLat < 33) continue;
      const e = 1.5;
      const slope = Math.abs(track.heightAt(x + e, z) - track.heightAt(x - e, z)) + Math.abs(track.heightAt(x, z + e) - track.heightAt(x, z - e));
      if (slope > e * 1.15) continue;
      const n = fbm2(x * 0.03 + 5, z * 0.03 - 2, 2, (def.seed >> 2) & 0xffff);
      if (n < 0.34) continue;
      const y = track.heightAt(x, z) - 0.02;
      const scale = 0.65 + rng() * 0.95;
      grassData.push(x, y, z, scale, rng() * 6.28, 0.8 + rng() * 0.4, rng() * 6.28, 1.0);
      placed++;
    }
  }

  const makeSet = (kind: InstanceSet['kind'], data: number[], castShadow: boolean): InstanceSet => ({
    kind, data: new Float32Array(data), count: data.length / 8, castShadow,
  });
  if (pineData.length) instances.push(makeSet('pine', pineData, true));
  if (birchData.length) instances.push(makeSet('birch', birchData, true));
  if (rockData.length) instances.push(makeSet('rock', rockData, true));
  if (grassData.length) instances.push(makeSet('grass', grassData, false));

  // ---------------- Guardrails, walls, fences ----------------
  const cA = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
  const sampleAt = (s: number) => {
    const i = clamp(Math.floor(s), 0, track.samples.length - 2);
    const f = clamp(s - i, 0, 1);
    const a = track.samples[i], b = track.samples[i + 1];
    return {
      x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f),
      rx: lerp(a.rx, b.rx, f), rz: lerp(a.rz, b.rz, f), fx: lerp(a.fx, b.fx, f), fz: lerp(a.fz, b.fz, f),
      hw: lerp(a.halfWidth, b.halfWidth, f), bank: lerp(a.bank, b.bank, f),
    };
  };
  const barrierPoint = (s: number, side: -1 | 1, extra: number, lift: number): V3 => {
    const p = sampleAt(s);
    const lat = side * (p.hw + extra);
    return [p.x + p.rx * lat, p.y + lat * Math.tan(p.bank) + lift, p.z + p.rz * lat];
  };

  // ---------------- Alpine tunnel: lining, portals, lamps and reflectors ----------------
  const T = track.tunnel;
  if (T && def.id === 'alpine') {
    const seedT = (def.seed ^ 0x7a1e1) & 0xffff;
    const frameAt = (s: number) => {
      const q = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
      track.centerAt(clamp(s, 0, track.length), q);
      const fl = Math.hypot(q.fx, q.fz) || 1;
      const rl = Math.hypot(q.rx, q.rz) || 1;
      return { x: q.x, y: q.y, z: q.z, fx: q.fx / fl, fz: q.fz / fl, rx: q.rx / rl, rz: q.rz / rl, hw: q.halfWidth };
    };
    type Frm = ReturnType<typeof frameAt>;
    const tp = (f: Frm, lat: number, yRel: number): V3 => [f.x + f.rx * lat, f.y + yRel, f.z + f.rz * lat];
    const ARC = 10;
    const prof = (f: Frm, W: number, spring: number, rise: number, base: number) => {
      const pts: { lat: number; y: number }[] = [{ lat: -W, y: base }];
      for (let j = 0; j <= ARC; j++) {
        const a = Math.PI - (Math.PI * j) / ARC;
        pts.push({ lat: Math.cos(a) * W, y: spring + Math.sin(a) * rise });
      }
      pts.push({ lat: W, y: base });
      return pts;
    };
    const stationS: number[] = [];
    for (let s = T.startS; s < T.endS - 0.01; s += 2.5) stationS.push(s);
    stationS.push(T.endS);
    const W_in = (f: Frm) => f.hw + T.wallOffset;
    const lining = stationS.map(s => {
      const f = frameAt(s);
      return { f, pts: prof(f, W_in(f), T.springHeight, T.archRise, -0.8) };
    });
    for (let i = 0; i < lining.length - 1; i++) {
      const A = lining[i], B = lining[i + 1];
      for (let k = 0; k < A.pts.length - 1; k++) {
        const p0 = tp(A.f, A.pts[k].lat, A.pts[k].y);
        const p1 = tp(A.f, A.pts[k + 1].lat, A.pts[k + 1].y);
        const p2 = tp(B.f, B.pts[k + 1].lat, B.pts[k + 1].y);
        const p3 = tp(B.f, B.pts[k].lat, B.pts[k].y);
        const isWall = k === 0 || k === A.pts.length - 2;
        const rib = Math.floor(i / 7) % 2 === 0 ? 1.0 : 0.93;
        const shade = (isWall ? 0.8 : 0.92) * rib * (0.93 + 0.1 * valueNoise2(i * 0.25, k * 0.5, seedT));
        const baseC: [number, number, number] = isWall ? [0.24, 0.23, 0.21] : [0.31, 0.3, 0.28];
        const col: [number, number, number] = [baseC[0] * shade, baseC[1] * shade, baseC[2] * shade];
        world.quad(p0, p1, p2, p3, col, 0.9, 0, 0);
      }
      for (const side of [-1, 1] as const) {
        const wA = W_in(A.f), wB = W_in(B.f);
        const inA = side * (wA - 0.36), inB = side * (wB - 0.36), outA = side * wA, outB = side * wB;
        const topY = 0.24, botY = -0.05;
        const colK: [number, number, number] = [0.36, 0.34, 0.31];
        world.quad(tp(A.f, inA, topY), tp(A.f, outA, topY), tp(B.f, outB, topY), tp(B.f, inB, topY), colK, 0.86, 0, 0);
        world.quad(tp(A.f, inA, topY), tp(B.f, inB, topY), tp(B.f, inB, botY), tp(A.f, inA, botY), [colK[0] * 0.8, colK[1] * 0.8, colK[2] * 0.8], 0.88, 0, 0);
      }
    }
    // Portal canopies + facade rings (both ends)
    const outerProf = (f: Frm, base: number) => prof(f, f.hw + T.wallOffset + T.wallThickness, T.springHeight + 0.15, T.archRise + T.wallThickness, base);
    for (const atStart of [true, false]) {
      const portalS = atStart ? T.startS : T.endS;
      const innerEndS = atStart ? T.coreStartS + 3.5 : T.coreEndS - 3.5;
      const s0 = atStart ? portalS : innerEndS;
      const s1 = atStart ? innerEndS : portalS;
      const steps = Math.max(2, Math.ceil((s1 - s0) / 2));
      const ring: { f: Frm; pts: { lat: number; y: number }[] }[] = [];
      for (let q = 0; q <= steps; q++) {
        const s = s0 + ((s1 - s0) * q) / steps;
        const f = frameAt(s);
        ring.push({ f, pts: outerProf(f, -0.8) });
      }
      for (let q = 0; q < ring.length - 1; q++) {
        const A = ring[q], B = ring[q + 1];
        for (let k = 0; k < A.pts.length - 1; k++) {
          const shade = 0.9 + 0.12 * valueNoise2(q * 0.35, k * 0.6, seedT + 3);
          const col: [number, number, number] = [0.38 * shade, 0.36 * shade, 0.33 * shade];
          world.quad(tp(A.f, A.pts[k].lat, A.pts[k].y), tp(A.f, A.pts[k + 1].lat, A.pts[k + 1].y), tp(B.f, B.pts[k + 1].lat, B.pts[k + 1].y), tp(B.f, B.pts[k].lat, B.pts[k].y), col, 0.88, 0, 0.35);
        }
      }
      const pf = frameAt(portalS);
      const pin = prof(pf, W_in(pf), T.springHeight, T.archRise, -0.8);
      const pout = outerProf(pf, -0.8);
      for (let k = 0; k < pin.length - 1; k++) {
        const block = (k + (atStart ? 0 : 1)) % 2 === 0 ? 1.0 : 0.84;
        const shade = block * (0.92 + 0.12 * valueNoise2(k * 0.9, atStart ? 2.1 : 9.4, seedT + 9));
        const col: [number, number, number] = [0.38 * shade, 0.36 * shade, 0.33 * shade];
        const a0 = tp(pf, pin[k].lat, pin[k].y), a1 = tp(pf, pin[k + 1].lat, pin[k + 1].y);
        const b0 = tp(pf, pout[k].lat, pout[k].y), b1 = tp(pf, pout[k + 1].lat, pout[k + 1].y);
        world.quad(a0, a1, b1, b0, col, 0.92, 0, 0.4);
      }
      const yaw = Math.atan2(pf.fx, pf.fz);
      const outDir = atStart ? -1 : 1;
      for (const side of [-1, 1] as const) {
        const wOut = pf.hw + T.wallOffset + T.wallThickness;
        const lat = side * (wOut + 2.9);
        const cx = pf.x + pf.rx * lat + pf.fx * outDir * 0.35;
        const cz = pf.z + pf.rz * lat + pf.fz * outDir * 0.35;
        world.box([cx, pf.y + 0.62, cz], 5.8, 2.25, 0.95, [0.29, 0.28, 0.26], { yaw, rough: 0.93, snow: 0.55, topColor: [0.34, 0.33, 0.3] });
      }
    }
    // Ceiling lamp fixtures
    for (const lamp of T.lamps) {
      const f = frameAt(lamp.s);
      const apex = T.springHeight + T.archRise;
      const yaw = Math.atan2(f.fx, f.fz);
      world.box([f.x, f.y + apex - 0.28, f.z], 0.95, 0.2, 0.46, [0.08, 0.075, 0.06], { yaw, rough: 0.6, metal: 0.35, snow: 0 });
      world.box([f.x, f.y + apex - 0.4, f.z], 0.68, 0.07, 0.3, [1.0, 0.83, 0.56], { yaw, rough: 0.3, snow: 0, emissive: 2.0 });
    }
    // Amber reflector plates along both walls
    for (let s = T.coreStartS + 3; s <= T.coreEndS - 3; s += 12) {
      const f = frameAt(s);
      const yaw = Math.atan2(f.fx, f.fz);
      const W = W_in(f);
      for (const side of [-1, 1] as const) {
        const lat = side * (W - 0.04);
        world.box([f.x + f.rx * lat, f.y + 1.42, f.z + f.rz * lat], 0.06, 0.24, 0.38, [1.0, 0.6, 0.14], { yaw, rough: 0.45, snow: 0, emissive: 0.65 });
      }
    }
  }

  for (const span of track.barriers) {
    if (span.tunnel) continue;
    const side = span.side;
    if (span.kind === 'rail') {
      const col: [number, number, number] = [0.5, 0.53, 0.57];
      const step = 2.0;
      for (let s = span.startS; s < span.endS; s += step) {
        const s2 = Math.min(span.endS, s + step);
        const segs = Math.max(1, Math.round((s2 - s) / 1.0));
        for (let k = 0; k < segs; k++) {
          const sa = s + ((s2 - s) * k) / segs, sb = s + ((s2 - s) * (k + 1)) / segs;
          const p0 = barrierPoint(sa, side, 0.62, 0.42), p1 = barrierPoint(sb, side, 0.62, 0.42);
          const p2 = barrierPoint(sa, side, 0.62, 0.76), p3 = barrierPoint(sb, side, 0.62, 0.76);
          // lateral thickness (toward road / away)
          const latIn = -side * 0.04;
          const q0 = sampleAt(sa), q1 = sampleAt(sb);
          const in0: V3 = [q0.rx * latIn, 0, q0.rz * latIn], in1: V3 = [q1.rx * latIn, 0, q1.rz * latIn];
          // inward face
          world.quad([p0[0] + in0[0], p0[1], p0[2] + in0[2]], [p1[0] + in1[0], p1[1], p1[2] + in1[2]], [p3[0] + in1[0], p3[1], p3[2] + in1[2]], [p2[0] + in0[0], p2[1], p2[2] + in0[2]], col, 0.36, 0.82, 0.8);
          // outward face
          world.quad([p0[0] - in0[0], p0[1], p0[2] - in0[2]], [p2[0] - in0[0], p2[1], p2[2] - in0[2]], [p3[0] - in1[0], p3[1], p3[2] - in1[2]], [p1[0] - in1[0], p1[1], p1[2] - in1[2]], [col[0] * 0.85, col[1] * 0.85, col[2] * 0.85], 0.42, 0.8, 0.8);
          // top lip
          world.quad([p2[0] + in0[0], p2[1], p2[2] + in0[2]], [p3[0] + in1[0], p3[1], p3[2] + in1[2]], [p3[0] - in1[0], p3[1], p3[2] - in1[2]], [p2[0] - in0[0], p2[1], p2[2] - in0[2]], [col[0] * 0.9, col[1] * 0.9, col[2] * 0.9], 0.4, 0.8, 1.0);
          // dark ridge stripe
          const p0m = barrierPoint(sa, side, 0.62, 0.56), p1m = barrierPoint(sb, side, 0.62, 0.56);
          world.quad([p0m[0] + in0[0] * 1.2, p0m[1], p0m[2] + in0[2] * 1.2], [p1m[0] + in1[0] * 1.2, p1m[1], p1m[2] + in1[2] * 1.2], [p1m[0] + in1[0] * 1.2, p1m[1] + 0.08, p1m[2] + in1[2] * 1.2], [p0m[0] + in0[0] * 1.2, p0m[1] + 0.08, p0m[2] + in0[2] * 1.2], [0.26, 0.28, 0.3], 0.4, 0.8, 0.8);
        }
        // post
        const p = barrierPoint(s, side, 0.72, 0);
        world.box([p[0], p[1] + 0.36, p[2]], 0.1, 0.84, 0.1, [0.34, 0.36, 0.38], { rough: 0.5, metal: 0.7, snow: 0.7 });
      }
    } else if (span.kind === 'fence') {
      const wood: [number, number, number] = [0.25, 0.155, 0.085];
      const step = 2.4;
      let prev: { p: V3; inw: V3 } | null = null;
      for (let s = span.startS; s <= span.endS + 0.01; s += step) {
        const p = barrierPoint(Math.min(s, span.endS), side, 0.62, 0);
        const q = sampleAt(s);
        const postTop = p[1] + 0.95;
        world.box([p[0], p[1] + 0.475, p[2]], 0.1, 0.98, 0.1, wood, { rough: 0.9, snow: 1 });
        if (prev) {
          for (const hgt of [0.45, 0.8]) {
            const a: V3 = [prev.p[0], prev.p[1] + hgt, prev.p[2]];
            const b: V3 = [p[0], p[1] + hgt, p[2]];
            const thick = 0.025;
            const dx = b[0] - a[0], dz = b[2] - a[2];
            const l = Math.hypot(dx, dz) || 1;
            const ox = (-dz / l) * thick, oz = (dx / l) * thick, oy = 0.05;
            world.quad([a[0] - ox, a[1] - oy, a[2] - oz], [a[0] + ox, a[1] - oy, a[2] + oz], [b[0] + ox, b[1] - oy, b[2] + oz], [b[0] - ox, b[1] - oy, b[2] - oz], wood, 0.9, 0, 1);
            world.quad([a[0] + ox, a[1] + oy, a[2] + oz], [a[0] - ox, a[1] + oy, a[2] - oz], [b[0] - ox, b[1] + oy, b[2] - oz], [b[0] + ox, b[1] + oy, b[2] + oz], [wood[0] * 1.15, wood[1] * 1.15, wood[2] * 1.15], 0.9, 0, 1);
          }
        }
        prev = { p, inw: [q.rx * -side, 0, q.rz * -side] };
        void q;
      }
    } else {
      // low stone wall
      const step = 2.0;
      for (let s = span.startS; s < span.endS; s += step) {
        const s2 = Math.min(span.endS, s + step);
        const a = barrierPoint(s, side, 0.7, 0), b = barrierPoint(s2, side, 0.7, 0);
        const q0 = sampleAt(s), q1 = sampleAt(s2);
        const shade = 0.82 + rng() * 0.3;
        const col: [number, number, number] = [0.3 * shade, 0.29 * shade, 0.27 * shade];
        const thick = 0.23;
        const o0: V3 = [q0.rx * thick, 0, q0.rz * thick], o1: V3 = [q1.rx * thick, 0, q1.rz * thick];
        const h = 0.62 + rng() * 0.1;
        const a0: V3 = [a[0] - o0[0], a[1], a[2] - o0[2]], a1: V3 = [a[0] + o0[0], a[1], a[2] + o0[2]];
        const b0: V3 = [b[0] - o1[0], b[1], b[2] - o1[2]], b1: V3 = [b[0] + o1[0], b[1], b[2] + o1[2]];
        // four faces around a wall segment
        world.quad([a0[0], a0[1] + h, a0[2]], [a1[0], a1[1] + h, a1[2]], [a1[0], a1[1], a1[2]], [a0[0], a0[1], a0[2]], col, 0.92, 0, 1);
        world.quad([b0[0], b0[1] + h, b0[2]], [a0[0], a0[1] + h, a0[2]], [a0[0], a0[1], a0[2]], [b0[0], b0[1], b0[2]], [col[0] * 0.9, col[1] * 0.9, col[2] * 0.9], 0.92, 0, 1);
        world.quad([a1[0], a1[1] + h, a1[2]], [b1[0], b1[1] + h, b1[2]], [b1[0], b1[1], b1[2]], [a1[0], a1[1], a1[2]], [col[0] * 0.85, col[1] * 0.85, col[2] * 0.85], 0.92, 0, 1);
        world.quad([a0[0], a0[1] + h, a0[2]], [b0[0], b0[1] + h, b0[2]], [b1[0], b1[1] + h, b1[2]], [a1[0], a1[1] + h, a1[2]], [col[0] * 1.12, col[1] * 1.12, col[2] * 1.12], 0.92, 0, 1);
      }
    }
  }

  // ---------------- Roadside crowd, flags and camera flashes ----------------
  const crowdPalettes: Record<string, [number, number, number][]> = {
    alpine: [[0.92, 0.3, 0.06], [0.68, 0.09, 0.06], [0.08, 0.18, 0.46], [0.86, 0.79, 0.64], [0.88, 0.66, 0.1], [0.06, 0.38, 0.4], [0.5, 0.1, 0.32], [0.32, 0.46, 0.74]],
    forest: [[0.1, 0.36, 0.16], [0.66, 0.1, 0.07], [0.78, 0.56, 0.12], [0.12, 0.22, 0.42], [0.84, 0.74, 0.55], [0.85, 0.32, 0.08], [0.36, 0.4, 0.42], [0.56, 0.2, 0.34]],
    snow: [[0.86, 0.08, 0.06], [0.08, 0.24, 0.62], [0.95, 0.74, 0.08], [0.86, 0.87, 0.9], [0.06, 0.46, 0.48], [0.7, 0.14, 0.5], [0.94, 0.44, 0.08], [0.28, 0.4, 0.72]],
  };
  const crowdColors = crowdPalettes[def.id];
  const flagPairs: { a: [number, number, number]; b: [number, number, number] }[] = [
    { a: [0.94, 0.32, 0.05], b: [0.92, 0.89, 0.8] },
    { a: [0.76, 0.08, 0.05], b: [0.94, 0.9, 0.82] },
    { a: [0.08, 0.22, 0.56], b: [0.94, 0.76, 0.12] },
    { a: [0.06, 0.42, 0.36], b: [0.92, 0.9, 0.82] },
    { a: [0.92, 0.68, 0.08], b: [0.12, 0.13, 0.15] },
    { a: [0.58, 0.12, 0.42], b: [0.92, 0.89, 0.8] },
  ];
  const addFanFlag = (s: number, side: -1 | 1, pair: { a: [number, number, number]; b: [number, number, number] }) => {
    const p = barrierPoint(s, side, 1.04, 0);
    if (p[0] < hwMinX || p[0] > hwMaxX || p[2] < hwMinZ || p[2] > hwMaxZ) return;
    const gy = track.heightAt(p[0], p[2]);
    if (Math.abs(gy - p[1]) > 1.5) return;
    const q = sampleAt(s);
    const poleTop = gy + 2.76;
    world.box([p[0], gy + 1.4, p[2]], 0.055, 2.8, 0.055, [0.74, 0.72, 0.66], { rough: 0.5, metal: 0.4, snow: 0.25 });
    world.box([p[0], poleTop + 0.02, p[2]], 0.085, 0.085, 0.085, [0.92, 0.36, 0.06], { rough: 0.55, metal: 0.1, snow: 0.1 });
    const outX = q.rx * side, outZ = q.rz * side;
    const w = 0.88 + rng() * 0.26, h = 0.48 + rng() * 0.13;
    const top = poleTop - 0.09;
    const cols = 4, rows = 2;
    const n: V3 = [q.fx, 0, q.fz];
    const vert = (t: number, v: number, col: [number, number, number]) => {
      // free edge (t -> 1) waves strongest; lower hem a little extra flutter
      const sway = Math.pow(t, 1.45) * 6.0 + v * 0.65;
      return world.vertex([p[0] + outX * w * t, top - h * v, p[2] + outZ * w * t], n, col, sway, 0.84, 0, 0.15);
    };
    for (let cx = 0; cx < cols; cx++) {
      for (let cy = 0; cy < rows; cy++) {
        const t0 = cx / cols, t1 = (cx + 1) / cols, v0 = cy / rows, v1 = (cy + 1) / rows;
        const col = cy === 0 ? pair.a : pair.b;
        const a = vert(t0, v0, col), b = vert(t1, v0, col), c = vert(t1, v1, col), d = vert(t0, v1, col);
        world.indices.push(a, b, c, a, c, d);
      }
    }
  };

  // Group 0 = start/finish ends (drawn day and night), group 1 = along the route (day only).
  const crowdData: number[][][] = [
    Array.from({ length: CROWD_POSES }, () => [] as number[]),
    Array.from({ length: CROWD_POSES }, () => [] as number[]),
  ];
  const flashData: number[] = [];
  const flashEndsData: number[] = [];
  const crowdCap = 900;
  let crowdCount = 0;
  const inNightEnds = (s: number) => s <= track.startS + NIGHT_CROWD_ZONE || s >= track.finishS - NIGHT_CROWD_ZONE;

  const placeSpectator = (s2: number, side: -1 | 1, extra: number, isEnds: boolean): boolean => {
    if (crowdCount >= crowdCap) return false;
    const p = barrierPoint(s2, side, extra, 0);
    if (p[0] < hwMinX || p[0] > hwMaxX || p[2] < hwMinZ || p[2] > hwMaxZ) return false;
    if (tooClose(p[0], p[2], 0.45)) return false;
    const gy = track.heightAt(p[0], p[2]);
    if (Math.abs(gy - p[1]) > 1.6) return false;
    const q = sampleAt(s2);
    const scale = 0.88 + rng() * 0.2;
    const yaw = Math.atan2(-side * q.rx, -side * q.rz) + (rng() - 0.5) * 0.7;
    // Spectators who fire camera flashes hold a black camera (photographer pose).
    const takesPhoto = flashData.length < 4 * 480 && rng() < 0.3;
    const poseRoll = rng();
    const pose = takesPhoto ? CROWD_PHOTOGRAPHER_POSE : poseRoll < 0.3 ? 2 : poseRoll < 0.68 ? 1 : 0;
    const pal = crowdColors[Math.floor(rng() * crowdColors.length)];
    const bright = 0.8 + rng() * 0.25;
    const phase = rng() * Math.PI * 2;
    const nearFinish = track.finishS - s2 < 85 ? 0.22 : 0;
    const cheer = clamp(0.32 + rng() * 0.56 + nearFinish, 0, 1);
    crowdData[isEnds ? 0 : 1][pose].push(
      p[0], gy, p[2], scale,
      yaw, pal[0] * bright, pal[1] * bright, pal[2] * bright,
      phase, cheer, rng(), 1,
    );
    occupy(p[0], p[2], 0.28);
    crowdCount++;
    if (takesPhoto) {
      // Camera lens sits in front of the face (local +Z faces the road) and scales with the fan.
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const lensZ = 0.31 * scale;
      const fx = p[0] + lensZ * sy;
      const fz = p[2] + lensZ * cy;
      const fy = gy + 1.635 * scale;
      const flash = [fx, fy, fz, rng()];
      flashData.push(...flash);
      if (isEnds) flashEndsData.push(...flash);
    }
    return true;
  };

  // Dedicated start/finish spectators so both ends of the circuit have public,
  // including at night when the roadside route crowds are hidden.
  const addEndCrowd = (sFrom: number, sTo: number) => {
    const from = Math.max(3, sFrom), to = Math.min(track.length - 3, sTo);
    for (const side of [-1, 1] as const) {
      for (let s = from; s < to; s += 1.45) {
        if (rng() > 0.74) continue;
        const s2 = s + (rng() - 0.5) * 0.9;
        const rows = rng() < 0.38 ? 2 : 1;
        for (let row = 0; row < rows && crowdCount < crowdCap; row++) {
          const extra = 2.45 + row * 0.8 + rng() * 0.35;
          placeSpectator(s2 + row * (rng() - 0.5) * 0.5, side, extra, true);
        }
      }
    }
  };
  addEndCrowd(track.startS - 10, track.startS + 46);
  addEndCrowd(track.finishS - 54, track.finishS + 14);

  for (const span of track.barriers) {
    if (span.tunnel) continue;
    const len = span.endS - span.startS;
    if (len < 6) continue;
    const seed = (def.seed & 0xffff) ^ 0x3311;
    for (let s = span.startS + 2.2; s < span.endS - 2.0; s += 1.25) {
      const cluster = fbm2(s * 0.028 + (span.side > 0 ? 37.1 : 11.7), span.side * 9.3 + 2.4, 2, seed);
      const density = 0.2 + 0.55 * smoothstep(0.3, 0.7, cluster);
      if (rng() > density) continue;
      const rows = rng() < (cluster > 0.55 ? 0.62 : 0.24) ? 2 : 1;
      for (let row = 0; row < rows && crowdCount < crowdCap; row++) {
        const s2 = s + (rng() - 0.5) * 0.8;
        const extra = 1.48 + row * 0.78 + rng() * 0.32;
        placeSpectator(s2, span.side, extra, inNightEnds(s2));
      }
    }
    // Roadside flags behind the barrier, spaced along each spectator section.
    if (len >= 10) {
      for (let s = span.startS + 6; s <= span.endS - 4; s += 11 + rng() * 7) {
        if (rng() < 0.16) continue;
        addFanFlag(s, span.side, flagPairs[Math.floor(rng() * flagPairs.length)]);
      }
    }
  }
  const crowd: CrowdSet[] = [];
  for (let group = 0; group < 2; group++) {
    for (let pose = 0; pose < CROWD_POSES; pose++) {
      const d = crowdData[group][pose];
      crowd.push({ pose, ends: group === 0, data: new Float32Array(d), count: d.length / 12 });
    }
  }

  // ---------------- Snow poles ----------------
  if (def.id === 'snow') {
    for (let s = 8; s < track.length - 6; s += 15) {
      for (const side of [-1, 1] as const) {
        const p = barrierPoint(s + (side > 0 ? 5 : 0), side, 1.15, 0);
        const orange: [number, number, number] = [0.95, 0.3, 0.04];
        world.box([p[0], p[1] + 0.68, p[2]], 0.055, 1.36, 0.055, orange, { rough: 0.6, snow: 0.4 });
        world.box([p[0], p[1] + 1.22, p[2]], 0.065, 0.2, 0.065, [0.95, 0.92, 0.82], { rough: 0.5, snow: 0.2, emissive: 0.25 });
      }
    }
  }

  // ---------------- Chalets ----------------
  const addChalet = (pos: V3, yaw: number, w: number, d: number, wallH: number, style: 'alpine' | 'forest' | 'refuge') => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const tf = (lx: number, ly: number, lz: number): V3 => [pos[0] + lx * cy + lz * sy, pos[1] + ly, pos[2] - lx * sy + lz * cy];
    const stone: [number, number, number] = style === 'refuge' ? [0.34, 0.34, 0.36] : [0.42, 0.4, 0.37];
    const wood: [number, number, number] = style === 'refuge' ? [0.18, 0.12, 0.08] : [0.3, 0.18, 0.09];
    const roofC: [number, number, number] = style === 'alpine' ? [0.2, 0.11, 0.08] : [0.16, 0.16, 0.13];
    const base = wallH * 0.35;
    world.box(tf(0, base / 2 - 0.4, 0), w, base + 0.8, d, stone, { yaw, rough: 0.95, snow: 0.6 });
    world.box(tf(0, base + wallH / 2, 0), w * 0.98, wallH, d * 0.98, wood, { yaw, rough: 0.88, snow: 0.4 });
    // gable roof: ridge along local Z
    const eaveY = base + wallH, ridgeY = eaveY + d * 0.34 + 0.5;
    const oh = 0.65;
    const xl = -w / 2 - oh, xr = w / 2 + oh, zl = -d / 2 - oh, zr = d / 2 + oh;
    const ridgeL = tf(0, ridgeY, zl), ridgeR = tf(0, ridgeY, zr);
    const eaveL0 = tf(xl, eaveY - 0.1, zl), eaveR0 = tf(xr, eaveY - 0.1, zl);
    const eaveL1 = tf(xl, eaveY - 0.1, zr), eaveR1 = tf(xr, eaveY - 0.1, zr);
    // Two roof slopes (ridge runs along local Z) + gable triangles.
    world.quad(eaveL0, eaveL1, ridgeR, ridgeL, roofC, 0.86, 0, 1);
    world.quad(ridgeL, ridgeR, eaveR1, eaveR0, roofC, 0.86, 0, 1);
    world.quad(eaveL0, eaveL1, ridgeR, ridgeL, [roofC[0] * 0.7, roofC[1] * 0.7, roofC[2] * 0.7], 0.86, 0, 0);
    world.quad(ridgeL, ridgeR, eaveR1, eaveR0, [roofC[0] * 0.7, roofC[1] * 0.7, roofC[2] * 0.7], 0.86, 0, 0);
    // gable triangles
    const g0 = tf(0, eaveY, d / 2), g1 = tf(-w / 2, eaveY, d / 2), g2 = tf(w / 2, eaveY, d / 2), g3 = tf(0, ridgeY, d / 2);
    world.tri(g1, g2, g3, wood, 0.88, 0, 0.3); world.tri(g1, g3, g2, wood, 0.88, 0, 0.3);
    const h0 = tf(-w / 2, eaveY, -d / 2), h1 = tf(w / 2, eaveY, -d / 2), h2 = tf(0, ridgeY, -d / 2);
    world.tri(h0, h1, h2, wood, 0.88, 0, 0.3); world.tri(h0, h2, h1, wood, 0.88, 0, 0.3);
    // windows on the two long sides + gable front, glowing warm
    const winC: [number, number, number] = [2.4, 1.45, 0.55];
    const nwin = Math.max(2, Math.floor(d / 2.4));
    for (let i = 0; i < nwin; i++) {
      const lz = -d / 2 + (i + 0.5) * (d / nwin);
      const wy = base + wallH * 0.58;
      for (const sx of [-1, 1]) {
        const a = tf(sx * (w / 2 + 0.02), wy + 0.38, lz - 0.3), b = tf(sx * (w / 2 + 0.02), wy + 0.38, lz + 0.3);
        const c = tf(sx * (w / 2 + 0.02), wy - 0.38, lz + 0.3), d2 = tf(sx * (w / 2 + 0.02), wy - 0.38, lz - 0.3);
        world.quad(a, b, c, d2, winC, 0.3, 0, 0, 0, 1.0);
        world.quad(b, a, d2, c, winC, 0.3, 0, 0, 0, 1.0);
      }
    }
    // door + attic window on the gable end (+Z local)
    const dz = d / 2 + 0.025;
    world.quad(tf(-0.5, eaveY, dz), tf(0.5, eaveY, dz), tf(0.5, base, dz), tf(-0.5, base, dz), [0.1, 0.06, 0.035], 0.8, 0, 0);
    world.quad(tf(-0.32, ridgeY - 0.6, dz), tf(0.32, ridgeY - 0.6, dz), tf(0.32, ridgeY - 1.25, dz), tf(-0.32, ridgeY - 1.25, dz), winC, 0.3, 0, 0, 0, 1.0);
    void g0; void h0;
    // chimney
    const ch = tf(w * 0.25, ridgeY + 0.25, -d * 0.2);
    world.box(ch, 0.42, 1.4, 0.42, stone, { yaw, rough: 0.95, snow: 1 });
  };

  const tryChalet = (sTarget: number, side: -1 | 1, style: 'alpine' | 'forest' | 'refuge', w = 6.4, d = 7.2, wallH = 3.4) => {
    track.centerAt(clamp(sTarget, 10, track.length - 12), cA);
    for (const latOff of [16, 21, 27, 12]) {
      const x = cA.x + cA.rx * side * (cA.halfWidth + latOff), z = cA.z + cA.rz * side * (cA.halfWidth + latOff);
      if (x < hwMinX || x > hwMaxX || z < hwMinZ || z > hwMaxZ) continue;
      track.locate(x, z, undefined, loc);
      if (Math.abs(loc.lateral) < loc.halfWidth + 10) continue;
      const y = track.heightAt(x, z);
      // flatten pad visually by sinking base; slope check
      const e = 3;
      const slope = Math.abs(track.heightAt(x + e, z) - track.heightAt(x - e, z)) + Math.abs(track.heightAt(x, z + e) - track.heightAt(x, z - e));
      if (slope > 2.6) continue;
      const yaw = Math.atan2(cA.fx, cA.fz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2) + Math.PI / 2;
      addChalet([x, y + 0.1, z], yaw, w, d, wallH, style);
      occupy(x, z, 6);
      return true;
    }
    return false;
  };
  if (def.id === 'alpine') {
    tryChalet(track.startS + 62, -1, 'alpine');
    tryChalet(track.finishS - 34, 1, 'alpine', 7.2, 8.4, 3.8);
    tryChalet(track.finishS - 72, -1, 'alpine', 5.2, 6.2, 3.0);
  } else if (def.id === 'forest') {
    tryChalet(track.startS + 55, 1, 'forest', 5.6, 6.6, 3.0);
    tryChalet(track.finishS - 24, -1, 'forest', 6.0, 7.0, 3.2);
  } else {
    tryChalet(track.finishS - 26, 1, 'refuge', 7.4, 8.8, 3.8);
    tryChalet(track.startS + 66, -1, 'refuge', 5.0, 5.8, 3.0);
  }

  // ---------------- Gantries + banners ----------------
  const metal: [number, number, number] = [0.055, 0.06, 0.068];
  const white: [number, number, number] = [0.82, 0.8, 0.74];
  const addGantry = (s: number, atlasCell: [number, number, number, number], isFinish: boolean) => {
    const p = sampleAt(s);
    const latP = p.hw + 1.15;
    const xL = p.x - p.rx * latP, zL = p.z - p.rz * latP;
    const xR = p.x + p.rx * latP, zR = p.z + p.rz * latP;
    const yG = p.y + latP * 0.0;
    const baseY = Math.min(track.heightAt(xL, zL), track.heightAt(xR, zR), yG) - 0.25;
    const top = yG + 6.35;
    for (const [px, pz] of [[xL, zL], [xR, zR]] as const) {
      world.box([px, (baseY + top) / 2, pz], 0.32, top - baseY, 0.32, metal, { yaw: 0, rough: 0.45, metal: 0.65, snow: 0.5 });
      world.box([px, baseY + 0.22, pz], 0.8, 0.44, 0.8, [0.32, 0.33, 0.35], { rough: 0.8, snow: 0.5 });
    }
    // truss beams across
    for (const hy of [top, top - 1.5]) {
      const c: [number, number, number] = [(xL + xR) / 2, hy, (zL + zR) / 2];
      const len = Math.hypot(xR - xL, zR - zL);
      const yaw = Math.atan2(xR - xL, zR - zL) + Math.PI / 2;
      world.box(c, len + 0.5, 0.2, 0.24, metal, { yaw, rough: 0.45, metal: 0.65, snow: 0.6 });
    }
    // truss X braces
    const steps = Math.floor((latP * 2) / 1.3);
    for (let i = 0; i < steps; i++) {
      const t0 = -1 + (i / steps) * 2, t1 = -1 + ((i + 1) / steps) * 2;
      for (const flip of [0, 1]) {
        const ta = flip ? t1 : t0, tb = flip ? t0 : t1;
        const a: V3 = [p.x + p.rx * (latP * ta), top - 1.5, p.z + p.rz * (latP * ta)];
        const b: V3 = [p.x + p.rx * (latP * tb), top - 0.22, p.z + p.rz * (latP * tb)];
        // thin slanted strut
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, mz = (a[2] + b[2]) / 2;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        // approximate with quads along the beam normal
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        const w = 0.035;
        const ox = (p.rz) * w, oz = (-p.rx) * w;
        const nx = dy * oz * 0, ny = 0, nz = 0;
        void nx; void ny; void nz;
        world.quad([a[0] - ox, a[1] - w * 0.4, a[2] - oz], [a[0] + ox, a[1] + w * 0.4, a[2] + oz], [b[0] + ox, b[1] + w * 0.4, b[2] + oz], [b[0] - ox, b[1] - w * 0.4, b[2] - oz], metal, 0.5, 0.5, 0.3);
        void mx; void my; void mz; void len; void dx; void dz;
      }
    }
    // Banner panel: textured quad, both directions.
    const [u0, v0, u1, v1] = atlasCell;
    const W = p.hw + 0.15;
    const sOff = 0.16;
    const yB = top - 1.42, yT = top - 0.12;
    const fx = p.fx, fz = p.fz;
    const cx = p.x, cz = p.z;
    const A: V3 = [cx - p.rx * W - fx * sOff, yB, cz - p.rz * W - fz * sOff];
    const B: V3 = [cx + p.rx * W - fx * sOff, yB, cz + p.rz * W - fz * sOff];
    const C: V3 = [cx + p.rx * W - fx * sOff, yT, cz + p.rz * W - fz * sOff];
    const D: V3 = [cx - p.rx * W - fx * sOff, yT, cz - p.rz * W - fz * sOff];
    // facing approach (-forward): screen-left is +right (B), so u0 maps to B
    const nApproach: V3 = [-fx, 0, -fz];
    banners.quad(A, B, C, D, [u1, v1], [u0, v1], [u0, v0], [u1, v0], nApproach);
    const A2: V3 = [cx - p.rx * W + fx * sOff, yB, cz - p.rz * W + fz * sOff];
    const B2: V3 = [cx + p.rx * W + fx * sOff, yB, cz + p.rz * W + fz * sOff];
    const C2: V3 = [cx + p.rx * W + fx * sOff, yT, cz + p.rz * W + fz * sOff];
    const D2: V3 = [cx - p.rx * W + fx * sOff, yT, cz - p.rz * W + fz * sOff];
    // facing back (+forward): screen-left is -right (A2), so u0 maps to A2
    banners.quad(B2, A2, D2, C2, [u1, v1], [u0, v1], [u0, v0], [u1, v0], [fx, 0, fz]);
    // starting light pods under the beam on finish/start
    for (let i = -2; i <= 2; i++) {
      if (!isFinish && i % 2 !== 0) continue;
      const lx = cx + p.rx * (i * 0.45), lz = cz + p.rz * (i * 0.45);
      world.box([lx, top - 1.56, lz], 0.22, 0.11, 0.22, [0.05, 0.05, 0.055], { rough: 0.4, snow: 0 });
    }
    // side flags on posts
    const sponsorOffset = p.hw + 1.9;
    for (const side of [-1, 1] as const) {
      for (const ds of [-9, -5.2, 5.2, 9]) {
        const sx = cx + p.rx * side * sponsorOffset + fx * ds, sz = cz + p.rz * side * sponsorOffset + fz * ds;
        const sy = track.heightAt(sx, sz);
        world.box([sx, sy + 1.35, sz], 0.07, 2.7, 0.07, white, { rough: 0.6, snow: 0.3 });
        // flag facing the road
        const fw = 0.62, yb = sy + 1.0, yt = sy + 2.6;
        const fA: V3 = [sx, yb, sz], fB: V3 = [sx + p.rx * fw, yb, sz + p.rz * fw];
        const fC: V3 = [sx + p.rx * fw, yt, sz + p.rz * fw], fD: V3 = [sx, yt, sz];
        const cell: [number, number, number, number] = ds < 0 ? [0.5, 0.52, 1.0, 1.0] : [0.0, 0.52, 0.5, 1.0];
        // Approach side: screen-left is +right (fB). Far side: screen-left is -right (fA).
        banners.quad(fA, fB, fC, fD, [cell[2], cell[3]], [cell[0], cell[3]], [cell[0], cell[1]], [cell[2], cell[1]]);
        banners.quad(fB, fA, fD, fC, [cell[2], cell[3]], [cell[0], cell[3]], [cell[0], cell[1]], [cell[2], cell[1]]);
      }
    }
  };

  addGantry(track.startS, [0, 0, 0.5, 0.5], false);
  addGantry(track.finishS, [0.5, 0, 1.0, 0.5], true);

  // Finish-line checkered arch marker + some hay bales around tight switchbacks.
  // (Road shader paints the start/finish stripes.)

  const bannerSpec: BannerSpec = 'startLabel' in labels
    ? { ...labels, sponsors: labels.sponsors ?? SPONSORS[(def.number - 1) % SPONSORS.length] }
    : { startLabel: labels.start, finishLabel: labels.finish, stageName: labels.stageName, sponsors: SPONSORS[(def.number - 1) % SPONSORS.length], numbers: labels.number };

  const props = world.build();
  const bannerMesh = banners.build();
  return {
    terrain, road, props, banners: bannerMesh, instances, crowd,
    flashes: new Float32Array(flashData), flashesEnds: new Float32Array(flashEndsData), bannerSpec,
    colliderCount: track.obstacles.length,
  };
}

export { mergePropMeshes };
