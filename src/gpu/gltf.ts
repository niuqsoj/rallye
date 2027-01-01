import { m4identity, m4mul, quatFromMat, quatRotate, type V3 } from '../math';

export type CarMatKind =
  | 'paint' | 'secondary' | 'glass' | 'trim' | 'chrome' | 'rim' | 'rubber'
  | 'lampFront' | 'lampRear' | 'interior' | 'decal' | 'plush' | 'other';

export interface CarMaterial {
  name: string;
  kind: CarMatKind;
  color: [number, number, number]; // linear RGB
  metallic: number;
  roughness: number;
  emissive: [number, number, number];
  alpha: number;
  doubleSided: boolean;
}

export interface CarPart {
  name: string;
  material: CarMaterial;
  vertices: Float32Array; // pos3 normal3 (stride 24)
  indices: Uint32Array;
  role: 'static' | 'wheel' | 'steering' | 'wiper' | 'dogBase' | 'dogHead';
  wheelIndex: number; // 0 FL, 1 FR, 2 RL, 3 RR, -1 otherwise
  wiperIndex: number; // 0 driver (+X) wiper, 1 passenger (-X) wiper, -1 otherwise
  pivot: V3;
  cabin: boolean; // belongs to the interior / steering-wheel / nodding-dog nodes (cabin-space material + cockpit fill)
}

/** Rest geometry for one cockpit windscreen wiper, used for rotation and shader clearing trails. */
export interface WiperGeom {
  pivot: V3; // model-space pivot at the outer/lower end of the parked blade
  axis: V3; // outward windscreen normal at the pivot (unit)
  length: number; // pivot-to-tip radius in the model XY plane (metres)
  restDir: [number, number]; // unit rest direction pivot -> tip in model XY
}

export interface CarModel {
  id: string;
  parts: CarPart[];
  bounds: { min: V3; max: V3 };
  fallback: boolean;
  wheelCenters: V3[];
  /** Steering-column axis in model space (unit, pointing forward +Z-ish), derived from the steering-wheel mesh plane. */
  steerAxis: V3;
  /** Pivoted windscreen wiper geometry (wiper_0 = driver +X side, wiper_1 = passenger -X side); null on fallback cars. */
  wiperGeom: [WiperGeom, WiperGeom] | null;
}

function isCabinNode(nodeName: string): boolean {
  return /(?:^|[_ -])(interior|steering[_ -]?wheel|nodding[_ -]?dog(?:[_ -]?(?:base|head))?)(?:$|[._ -])/.test(nodeName.toLowerCase());
}

/** Plane normal (smallest-variance axis) of the steering-wheel mesh = steering column axis, oriented forward (+Z). */
function computeSteerAxis(parts: CarPart[]): V3 {
  let n = 0, sx = 0, sy = 0, sz = 0;
  const pts: number[] = [];
  for (const p of parts) {
    if (p.role !== 'steering') continue;
    const v = p.vertices;
    for (let i = 0; i < v.length; i += 6) {
      pts.push(v[i], v[i + 1], v[i + 2]);
      sx += v[i]; sy += v[i + 1]; sz += v[i + 2]; n++;
    }
  }
  if (n < 4) return [0, 0, 1];
  sx /= n; sy /= n; sz /= n;
  let cxx = 0, cxy = 0, cxz = 0, cyy = 0, cyz = 0, czz = 0;
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i] - sx, y = pts[i + 1] - sy, z = pts[i + 2] - sz;
    cxx += x * x; cxy += x * y; cxz += x * z; cyy += y * y; cyz += y * z; czz += z * z;
  }
  // B = trace(C)·I − C has the smallest eigenvector of C as its dominant eigenvector.
  const tr = cxx + cyy + czz;
  const b = [tr - cxx, -cxy, -cxz, -cxy, tr - cyy, -cyz, -cxz, -cyz, tr - czz];
  let vx = 0, vy = 0, vz = 1;
  for (let it = 0; it < 96; it++) {
    const nx = b[0] * vx + b[1] * vy + b[2] * vz;
    const ny = b[3] * vx + b[4] * vy + b[5] * vz;
    const nz = b[6] * vx + b[7] * vy + b[8] * vz;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) break;
    vx = nx / l; vy = ny / l; vz = nz / l;
  }
  if (vz < 0) { vx = -vx; vy = -vy; vz = -vz; }
  return [vx, vy, vz];
}

/**
 * Derive each wiper's pivot, outward windscreen normal (average vertex normal)
 * and rest pivot->tip direction/radius in model XY. The Blender builders export
 * wiper_0 / wiper_1 with node origins at the outer, lower end of the parked
 * blade, so rotating around `axis` sweeps the blade over the glass.
 */
function computeWiperGeom(parts: CarPart[]): [WiperGeom, WiperGeom] | null {
  const found = [false, false];
  const pivots: V3[] = [[0, 0, 0], [0, 0, 0]];
  const pts: number[][][] = [[], []];
  const bestR = [0, 0];
  const bestDir: [number, number][] = [[0, -1], [1, 0]];
  for (const p of parts) {
    if (p.role !== 'wiper' || (p.wiperIndex !== 0 && p.wiperIndex !== 1)) continue;
    const i = p.wiperIndex;
    found[i] = true;
    pivots[i] = [p.pivot[0], p.pivot[1], p.pivot[2]];
    const v = p.vertices;
    for (let j = 0; j < v.length; j += 6) {
      const x = v[j], y = v[j + 1], z = v[j + 2];
      pts[i].push([x, y, z]);
      const r = Math.hypot(x, y);
      if (r > bestR[i]) { bestR[i] = r; bestDir[i] = [x / Math.max(r, 1e-6), y / Math.max(r, 1e-6)]; }
    }
  }
  if (!found[0] || !found[1]) return null;
  const make = (i: number): WiperGeom => {
    // Smallest-variance (plane-normal) axis of the ribbon: the outward windscreen normal.
    // Average vertex normals cancel on a closed ribbon and are not reliable here.
    const p = pts[i];
    let sx = 0, sy = 0, sz = 0;
    for (const q of p) { sx += q[0]; sy += q[1]; sz += q[2]; }
    const inv = 1 / Math.max(1, p.length); sx *= inv; sy *= inv; sz *= inv;
    let cxx = 0, cxy = 0, cxz = 0, cyy = 0, cyz = 0, czz = 0;
    for (const q of p) {
      const x = q[0] - sx, y = q[1] - sy, z = q[2] - sz;
      cxx += x * x; cxy += x * y; cxz += x * z; cyy += y * y; cyz += y * z; czz += z * z;
    }
    const tr = cxx + cyy + czz;
    const b = [tr - cxx, -cxy, -cxz, -cxy, tr - cyy, -cyz, -cxz, -cyz, tr - czz];
    let vx = 0.2, vy = 0.5, vz = 0.85;
    for (let it = 0; it < 96; it++) {
      const nx = b[0] * vx + b[1] * vy + b[2] * vz;
      const ny = b[3] * vx + b[4] * vy + b[5] * vz;
      const nz = b[6] * vx + b[7] * vy + b[8] * vz;
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-12) break;
      vx = nx / l; vy = ny / l; vz = nz / l;
    }
    let axis: V3 = [vx, vy, vz];
    // Outward normal points up/forward (+Y/+Z); keep the rotation sign convention stable.
    if (axis[1] + axis[2] < 0) axis = [-axis[0], -axis[1], -axis[2]];
    return { pivot: pivots[i], axis, length: bestR[i], restDir: bestDir[i] };
  };
  return [make(0), make(1)];
}

function classifyMaterial(matName: string, nodeName: string): CarMatKind {
  const s = (matName + ' ' + nodeName).toLowerCase();
  if (/paint[_ -]?primary|bodypaint|paint_main/.test(s)) return 'paint';
  if (/paint[_ -]?secondary|accent/.test(s)) return 'secondary';
  if (/glass|window|windshield/.test(s)) return 'glass';
  if (/lamp[_ -]?front|headlight|headlamp/.test(s)) return 'lampFront';
  if (/lamp[_ -]?rear|taillight|taillamp|tail_light/.test(s)) return 'lampRear';
  if (/rubber|tire|tyre/.test(s)) return 'rubber';
  if (/\brim\b|wheel[_ -]?rim|alloy/.test(s)) return 'rim';
  if (/chrome|mirror_metal/.test(s)) return 'chrome';
  if (/^dog[_ -]|plush/.test(matName.toLowerCase())) return 'plush';
  if (/interior|seat|dashboard|cockpit|roll[_ -]?cage/.test(s)) return 'interior';
  if (/decal|sticker|livery|number|badge/.test(s)) return 'decal';
  if (/trim|plastic|grille|intake|mud|flap|underbody|vent/.test(s)) return 'trim';
  if (/lamp|light/.test(s)) return /rear|tail/.test(s) ? 'lampRear' : 'lampFront';
  const n = nodeName.toLowerCase();
  if (/interior|seat|dash|rollcage|cage/.test(n)) return 'interior';
  if (/glass|window/.test(n)) return 'glass';
  return 'other';
}

const KIND_DEFAULTS: Record<CarMatKind, { metal: number; rough: number }> = {
  paint: { metal: 0.35, rough: 0.26 }, secondary: { metal: 0.3, rough: 0.32 }, glass: { metal: 0.0, rough: 0.06 },
  trim: { metal: 0.0, rough: 0.72 }, chrome: { metal: 0.95, rough: 0.16 }, rim: { metal: 0.65, rough: 0.3 },
  rubber: { metal: 0.0, rough: 0.9 }, lampFront: { metal: 0.0, rough: 0.15 }, lampRear: { metal: 0.0, rough: 0.22 },
  interior: { metal: 0.0, rough: 0.85 }, decal: { metal: 0.0, rough: 0.55 }, plush: { metal: 0.0, rough: 0.92 },
  other: { metal: 0.1, rough: 0.65 },
};

type Mat4 = Float32Array;

function matFromNode(node: any): Mat4 {
  if (node.matrix) return new Float32Array(node.matrix) as Mat4;
  const t: V3 = node.translation ?? [0, 0, 0];
  const r: [number, number, number, number] = node.rotation ?? [0, 0, 0, 1];
  const s: V3 = node.scale ?? [1, 1, 1];
  // build T * R * S column-major
  const [x, y, z, w] = r;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const m = new Float32Array(16);
  m[0] = (1 - (yy + zz)) * s[0]; m[1] = (xy + wz) * s[0]; m[2] = (xz - wy) * s[0]; m[3] = 0;
  m[4] = (xy - wz) * s[1]; m[5] = (1 - (xx + zz)) * s[1]; m[6] = (yz + wx) * s[1]; m[7] = 0;
  m[8] = (xz + wy) * s[2]; m[9] = (yz - wx) * s[2]; m[10] = (1 - (xx + yy)) * s[2]; m[11] = 0;
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1;
  return m;
}

interface GltfCtx {
  json: any;
  bin: Uint8Array;
}

function readAccessor(ctx: GltfCtx, index: number): { data: Float32Array | Uint32Array; components: number; count: number } {
  const acc = ctx.json.accessors[index];
  const bv = ctx.json.bufferViews[acc.bufferView];
  const comps = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : acc.type === 'VEC4' ? 4 : 16;
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride ?? 0;
  const dv = new DataView(ctx.bin.buffer, ctx.bin.byteOffset + base, bv.byteLength - (acc.byteOffset ?? 0));
  const count = acc.count;
  const compType = acc.componentType;
  const bytes = compType === 5126 ? 4 : compType === 5125 ? 4 : compType === 5123 ? 2 : 1;
  const elemSize = bytes * comps;
  const step = stride || elemSize;
  if (compType === 5126) {
    const out = new Float32Array(count * comps);
    for (let i = 0; i < count; i++) for (let c = 0; c < comps; c++) out[i * comps + c] = dv.getFloat32(i * step + c * 4, true);
    return { data: out, components: comps, count };
  }
  // indices
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    if (compType === 5125) out[i] = dv.getUint32(i * step, true);
    else if (compType === 5123) out[i] = dv.getUint16(i * step, true);
    else out[i] = dv.getUint8(i * step);
  }
  void comps;
  return { data: out, components: 1, count };
}

function makeMaterial(json: any, matIndex: number | undefined, matName: string, nodeName: string): CarMaterial {
  const mat = matIndex !== undefined ? json.materials?.[matIndex] : undefined;
  const pbr = mat?.pbrMetallicRoughness ?? {};
  const name = mat?.name ?? matName ?? 'material';
  const kind = classifyMaterial(name, nodeName);
  const bc = pbr.baseColorFactor ?? [1, 1, 1, 1];
  const def = KIND_DEFAULTS[kind];
  let color: [number, number, number] = [bc[0], bc[1], bc[2]];
  let metallic = pbr.metallicFactor ?? def.metal;
  let roughness = pbr.roughnessFactor ?? def.rough;
  if (kind === 'other') {
    // Infer from Blender-style factors: very rough & dark = trim/rubber, shiny = chrome/paint.
    if (roughness > 0.78 && metallic < 0.2) { color = color.map(c => c * 0.7) as [number, number, number]; metallic = 0.0; }
  }
  const alpha = mat?.alphaMode === 'BLEND' ? (bc[3] ?? 0.5) : 1;
  const emissive = mat?.emissiveFactor ?? [0, 0, 0];
  return {
    name, kind, color, metallic: Math.min(1, metallic), roughness: Math.max(0.03, Math.min(1, roughness)),
    emissive: [emissive[0], emissive[1], emissive[2]], alpha, doubleSided: !!mat?.doubleSided,
  };
}

function roleInfo(name: string): { role: CarPart['role']; wheel: number; wiper: number } {
  const n = name.toLowerCase();
  // Wiper indices first: `wiper_0` is the driver (+X) blade, `wiper_1` the passenger (-X) blade.
  const pm = /(?:^|[_ -])wiper[_ -]?([01])(?:$|[._ -])/.exec(n);
  if (pm) return { role: 'wiper', wheel: -1, wiper: pm[1] === '0' ? 0 : 1 };
  // Nodding dog: pivoted base on the dashboard + spring-mounted head (pivot at the neck).
  const dm = /(?:^|[_ -])nodding[_ -]?dog[_ -]?(base|head)(?:$|[._ -])/.exec(n);
  if (dm) return { role: dm[1] === 'base' ? 'dogBase' : 'dogHead', wheel: -1, wiper: -1 };
  if (/steer/.test(n)) return { role: 'steering', wheel: -1, wiper: -1 };
  const wm = /(?:^|[_ -])wheel[_ -]?(fl|fr|rl|rr)(?:$|[._ -])/.exec(n);
  if (wm) {
    const key = wm[1];
    const wheel = key === 'fl' ? 0 : key === 'fr' ? 1 : key === 'rl' ? 2 : 3;
    return { role: 'wheel', wheel, wiper: -1 };
  }
  return { role: 'static', wheel: -1, wiper: -1 };
}

export async function loadCarModel(id: string, url: string): Promise<CarModel> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    return parseGlb(id, buf);
  } catch (e) {
    console.warn(`[rallye] Could not load ${url}, using fallback car mesh.`, e);
    return makeFallbackCar(id);
  }
}

export function parseGlb(id: string, buf: ArrayBuffer): CarModel {
  const dv = new DataView(buf);
  const magic = dv.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error('Not a GLB file');
  let offset = 12;
  let json: any = null;
  let bin = new Uint8Array(0);
  while (offset < buf.byteLength) {
    const len = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const data = new Uint8Array(buf, offset + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data));
    else if (type === 0x004e4942) bin = data;
    offset += 8 + len + ((4 - (len % 4)) % 4 === 0 ? 0 : 0); // chunks are 4-byte aligned by spec
    // align to 4
    if (offset % 4 !== 0) offset += 4 - (offset % 4);
  }
  if (!json) throw new Error('Missing glTF JSON');
  const ctx: GltfCtx = { json, bin };
  const parts: CarPart[] = [];
  const boundsMin: V3 = [1e9, 1e9, 1e9], boundsMax: V3 = [-1e9, -1e9, -1e9];
  const wheelCenters: V3[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];

  // Merge buckets: static parts share buffers by material signature; dynamic parts per node+material.
  const buckets = new Map<string, { meta: CarMaterial; role: CarPart['role']; wheel: number; wiper: number; pivot: V3; name: string; cabin: boolean; pos: number[]; nrm: number[]; idx: number[] }>();

  const scene = json.scenes?.[json.scene ?? 0];
  const roots: number[] = scene?.nodes ?? json.nodes?.map((_: any, i: number) => i) ?? [];

  const visit = (nodeIdx: number, parent: Mat4, inherited: { role: CarPart['role']; wheel: number; wiper: number; cabin: boolean } | null) => {
    const node = json.nodes[nodeIdx];
    const local = matFromNode(node);
    const world = m4mul(parent, local);
    const nodeName: string = node.name ?? '';
    let role = inherited;
    const cabin = (inherited?.cabin ?? false) || isCabinNode(nodeName);
    if (node.mesh !== undefined) {
      const r = roleInfo(nodeName);
      const eff = role ?? { role: 'static' as const, wheel: -1, wiper: -1, cabin: false };
      role = {
        role: r.role !== 'static' ? r.role : eff.role,
        wheel: r.role !== 'static' ? r.wheel : eff.wheel,
        wiper: r.role !== 'static' ? r.wiper : eff.wiper,
        cabin,
      };
    }
    if (node.mesh !== undefined) {
      const mesh = json.meshes[node.mesh];
      const effRole = role ?? { role: 'static' as const, wheel: -1, wiper: -1, cabin };
      // pivot from world translation
      const pivot: V3 = [world[12], world[13], world[14]];
      if (effRole.role === 'wheel' && effRole.wheel >= 0) wheelCenters[effRole.wheel] = pivot;
      for (const prim of mesh.primitives) {
        if (prim.attributes?.POSITION === undefined) continue;
        const posAcc = readAccessor(ctx, prim.attributes.POSITION);
        const nrmAcc = prim.attributes.NORMAL !== undefined ? readAccessor(ctx, prim.attributes.NORMAL) : null;
        const idxAcc = prim.indices !== undefined ? readAccessor(ctx, prim.indices) : null;
        const matIndex = prim.material;
        const matName: string = matIndex !== undefined ? json.materials?.[matIndex]?.name ?? '' : '';
        const material = makeMaterial(json, matIndex, matName, `${nodeName} ${mesh.name ?? ''}`);
        const pos = posAcc.data as Float32Array;
        const nrm = nrmAcc ? (nrmAcc.data as Float32Array) : new Float32Array(pos.length);
        const count = posAcc.count;
        // Cabin parts (interior / steering wheel) keep their own buckets so the cockpit view can shade them separately.
        const signature = `${effRole.role}:${effRole.wheel}:${effRole.wiper}:${effRole.role === 'steering' || effRole.role === 'wiper' || cabin ? nodeName : ''}:${cabin ? 'cabin' : 'body'}:${material.name}:${material.kind}:${material.color.map(c => c.toFixed(2)).join(',')}`;
        let bucket = buckets.get(signature);
        if (!bucket) {
          bucket = { meta: material, role: effRole.role, wheel: effRole.wheel, wiper: effRole.wiper, pivot: effRole.role === 'static' ? [0, 0, 0] : pivot, name: nodeName || material.name, cabin, pos: [], nrm: [], idx: [] };
          buckets.set(signature, bucket);
        } else if (effRole.role !== 'static') {
          bucket.pivot = pivot;
        }
        const baseVertex = bucket.pos.length / 3;
        const sub = effRole.role === 'static' ? [0, 0, 0] as V3 : pivot;
        const rotQ = quatFromMat(world);
        for (let i = 0; i < count; i++) {
          const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
          const wx = world[0] * px + world[4] * py + world[8] * pz + world[12] - sub[0];
          const wy = world[1] * px + world[5] * py + world[9] * pz + world[13] - sub[1];
          const wz = world[2] * px + world[6] * py + world[10] * pz + world[14] - sub[2];
          bucket.pos.push(wx, wy, wz);
          if (nrmAcc) {
            const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
            const rn = quatRotate(rotQ, [nx, ny, nz]);
            bucket.nrm.push(rn[0], rn[1], rn[2]);
          } else bucket.nrm.push(0, 1, 0);
          if (effRole.role === 'static') {
            if (wx < boundsMin[0]) boundsMin[0] = wx; if (wx > boundsMax[0]) boundsMax[0] = wx;
            if (wy < boundsMin[1]) boundsMin[1] = wy; if (wy > boundsMax[1]) boundsMax[1] = wy;
            if (wz < boundsMin[2]) boundsMin[2] = wz; if (wz > boundsMax[2]) boundsMax[2] = wz;
          }
        }
        if (idxAcc) {
          const idx = idxAcc.data as Uint32Array;
          for (let i = 0; i < idx.length; i++) bucket.idx.push(idx[i] + baseVertex);
        } else {
          for (let i = 0; i < count; i++) bucket.idx.push(i + baseVertex);
        }
        void signature;
      }
    }
    for (const child of node.children ?? []) visit(child, world, role);
  };

  const identity = m4identity();
  for (const r of roots) visit(r, identity, null);

  for (const b of buckets.values()) {
    const vertices = new Float32Array(b.pos.length);
    for (let i = 0; i < b.pos.length; i += 3) {
      vertices[i] = b.pos[i]; vertices[i + 1] = b.pos[i + 1]; vertices[i + 2] = b.pos[i + 2];
      // normalise normals
      const nl = Math.hypot(b.nrm[i], b.nrm[i + 1], b.nrm[i + 2]) || 1;
      vertices[i] = b.pos[i]; vertices[i + 1] = b.pos[i + 1]; vertices[i + 2] = b.pos[i + 2];
      void 0;
    }
    // Rebuild with normals properly (separate loop for clarity).
    const vv = new Float32Array((b.pos.length / 3) * 6);
    for (let i = 0, j = 0; i < b.pos.length; i += 3, j += 6) {
      const nl = Math.hypot(b.nrm[i], b.nrm[i + 1], b.nrm[i + 2]) || 1;
      vv[j] = b.pos[i]; vv[j + 1] = b.pos[i + 1]; vv[j + 2] = b.pos[i + 2];
      vv[j + 3] = b.nrm[i] / nl; vv[j + 4] = b.nrm[i + 1] / nl; vv[j + 5] = b.nrm[i + 2] / nl;
    }
    void vertices;
    parts.push({
      name: b.name, material: b.meta, vertices: vv, indices: new Uint32Array(b.idx),
      role: b.role, wheelIndex: b.wheel, wiperIndex: b.wiper, pivot: b.pivot, cabin: b.cabin,
    });
  }
  if (!parts.length) throw new Error('GLB has no geometry');
  return {
    id, parts, bounds: { min: boundsMin, max: boundsMax }, fallback: false, wheelCenters,
    steerAxis: computeSteerAxis(parts), wiperGeom: computeWiperGeom(parts),
  };
}

// ---------------------------------------------------------------------------
// Procedural fallback car (used only if a GLB is missing)
// ---------------------------------------------------------------------------

export function makeFallbackCar(id: string): CarModel {
  const parts: CarPart[] = [];
  const mkMat = (kind: CarMatKind, color: [number, number, number], rough: number, metal: number, name: string = String(kind)): CarMaterial => ({
    name, kind, color, metallic: metal, roughness: rough, emissive: [0, 0, 0], alpha: 1, doubleSided: kind === 'glass',
  });
  const addBox = (center: V3, size: V3, material: CarMaterial, role: CarPart['role'] = 'static', wheelIndex = -1, pivot: V3 = [0, 0, 0], wiperIndex = -1) => {
    const [cx, cy, cz] = center; const [w, h, d] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const faces: [V3, V3, V3, V3, V3][] = [
      [[-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d], [0, 0, 1]],
      [[w, -h, -d], [-w, -h, -d], [-w, h, -d], [w, h, -d], [0, 0, -1]],
      [[w, -h, d], [w, -h, -d], [w, h, -d], [w, h, d], [1, 0, 0]],
      [[-w, -h, -d], [-w, -h, d], [-w, h, d], [-w, h, -d], [-1, 0, 0]],
      [[-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d], [0, 1, 0]],
      [[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d], [0, -1, 0]],
    ];
    const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
    for (const f of faces) {
      const base = pos.length / 3;
      for (let k = 0; k < 4; k++) {
        pos.push(f[k][0] + cx, f[k][1] + cy, f[k][2] + cz);
        nrm.push(f[4][0], f[4][1], f[4][2]);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const vv = new Float32Array((pos.length / 3) * 6);
    for (let i = 0, j = 0; i < pos.length; i += 3, j += 6) { vv[j] = pos[i]; vv[j + 1] = pos[i + 1]; vv[j + 2] = pos[i + 2]; vv[j + 3] = nrm[i]; vv[j + 4] = nrm[i + 1]; vv[j + 5] = nrm[i + 2]; }
    parts.push({ name: material.name, material, vertices: vv, indices: new Uint32Array(idx), role, wheelIndex, wiperIndex, pivot, cabin: role === 'steering' });
  };
  const paint = mkMat('paint', [0.05, 0.17, 0.5], 0.26, 0.35, 'paint_primary');
  const trim = mkMat('trim', [0.04, 0.04, 0.045], 0.7, 0, 'trim');
  const glass = mkMat('glass', [0.08, 0.12, 0.14], 0.06, 0, 'glass');
  const lampF = mkMat('lampFront', [0.9, 0.9, 0.8], 0.15, 0, 'lamp_front');
  const lampR = mkMat('lampRear', [0.7, 0.04, 0.03], 0.2, 0, 'lamp_rear');
  addBox([0, 0.56, 0], [1.72, 0.48, 3.95], paint);
  addBox([0, 0.98, -0.25], [1.45, 0.44, 1.9], glass);
  addBox([0, 0.34, 0], [1.78, 0.16, 4.05], trim);
  addBox([-0.6, 0.66, 1.99], [0.32, 0.15, 0.05], lampF);
  addBox([0.6, 0.66, 1.99], [0.32, 0.15, 0.05], lampF);
  addBox([-0.6, 0.68, -1.99], [0.3, 0.14, 0.05], lampR);
  addBox([0.6, 0.68, -1.99], [0.3, 0.14, 0.05], lampR);
  addBox([0, 1.28, -1.7], [1.5, 0.06, 0.35], trim);
  const wheelCenters: V3[] = [[-0.82, 0.33, 1.25], [0.82, 0.33, 1.25], [-0.82, 0.33, -1.25], [0.82, 0.33, -1.25]];
  const rubber = mkMat('rubber', [0.025, 0.025, 0.027], 0.9, 0, 'rubber');
  const rim = mkMat('rim', [0.85, 0.83, 0.78], 0.3, 0.65, 'rim');
  for (let w = 0; w < 4; w++) {
    const c = wheelCenters[w];
    addBox([0, 0, 0], [0.24, 0.64, 0.64], rubber, 'wheel', w, c);
    addBox([0, 0, 0], [0.26, 0.36, 0.36], rim, 'wheel', w, c);
  }
  const pivot = (i: number) => wheelCenters[i];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.role === 'wheel') { p.pivot = pivot(p.wheelIndex); }
  }
  return { id, parts, bounds: { min: [-0.9, 0, -2.05], max: [0.9, 1.35, 2.05] }, fallback: true, wheelCenters, steerAxis: [0, 0, 1], wiperGeom: null };
}
