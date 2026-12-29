import { v3cross, v3norm, v3sub, v3add, v3mul, type V3 } from './math';

/** Builder for standard vertex format: position(3) normal(3) uv(2). */
export class MeshBuilder {
  verts: number[] = [];
  indices: number[] = [];

  vertex(p: V3, n: V3, u: number, v: number): number {
    const i = this.verts.length / 8;
    this.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], u, v);
    return i;
  }

  quad(p0: V3, p1: V3, p2: V3, p3: V3, uv0: [number, number] = [0, 0], uv1: [number, number] = [1, 0], uv2: [number, number] = [1, 1], uv3: [number, number] = [0, 1], normal?: V3) {
    const n = normal ?? v3norm(v3cross(v3sub(p1, p0), v3sub(p3, p0)));
    const a = this.vertex(p0, n, uv0[0], uv0[1]);
    const b = this.vertex(p1, n, uv1[0], uv1[1]);
    const c = this.vertex(p2, n, uv2[0], uv2[1]);
    const d = this.vertex(p3, n, uv3[0], uv3[1]);
    this.indices.push(a, b, c, a, c, d);
  }

  build(): { vertices: Float32Array; indices: Uint32Array } {
    return { vertices: new Float32Array(this.verts), indices: new Uint32Array(this.indices) };
  }
}

/**
 * Builder for lit, vertex-coloured world props.
 * Vertex format (14 floats): pos3, normal3, color4(rgb, sway), extra4(roughness, metallic, snowResponse, emissive).
 */
export class PropBuilder {
  verts: number[] = [];
  indices: number[] = [];

  vertex(p: V3, n: V3, color: [number, number, number], sway: number, rough: number, metal: number, snow: number, emissive = 0): number {
    const i = this.verts.length / 14;
    this.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], color[0], color[1], color[2], sway, rough, metal, snow, emissive);
    return i;
  }

  tri(a: V3, b: V3, c: V3, color: [number, number, number], rough: number, metal: number, snow: number, sway: [number, number, number] = [0, 0, 0], emissive = 0) {
    let n = v3norm(v3cross(v3sub(b, a), v3sub(c, a)));
    if (!isFinite(n[0])) n = [0, 1, 0];
    const ia = this.vertex(a, n, color, sway[0], rough, metal, snow, emissive);
    const ib = this.vertex(b, n, color, sway[1], rough, metal, snow, emissive);
    const ic = this.vertex(c, n, color, sway[2], rough, metal, snow, emissive);
    this.indices.push(ia, ib, ic);
  }

  quad(p0: V3, p1: V3, p2: V3, p3: V3, color: [number, number, number], rough = 0.85, metal = 0, snow = 1, sway = 0, emissive = 0, normal?: V3) {
    const n = normal ?? v3norm(v3cross(v3sub(p1, p0), v3sub(p3, p0)));
    const a = this.vertex(p0, n, color, sway, rough, metal, snow, emissive);
    const b = this.vertex(p1, n, color, sway, rough, metal, snow, emissive);
    const c = this.vertex(p2, n, color, sway, rough, metal, snow, emissive);
    const d = this.vertex(p3, n, color, sway, rough, metal, snow, emissive);
    this.indices.push(a, b, c, a, c, d);
  }

  /** Axis-aligned box rotated by yaw around its centre. */
  box(center: V3, w: number, h: number, d: number, color: [number, number, number], opts: { yaw?: number; rough?: number; metal?: number; snow?: number; emissive?: number; topColor?: [number, number, number]; pitch?: number; sway?: number } = {}) {
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const yaw = opts.yaw ?? 0;
    const pitch = opts.pitch ?? 0;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    // local -> world (pitch around X, then yaw around Y)
    const tf = (x: number, y: number, z: number): V3 => {
      const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
      return [center[0] + x * cy + z1 * sy, center[1] + y1, center[2] - x * sy + z1 * cy];
    };
    const P = [
      tf(-hw, -hh, -hd), tf(hw, -hh, -hd), tf(hw, hh, -hd), tf(-hw, hh, -hd),
      tf(-hw, -hh, hd), tf(hw, -hh, hd), tf(hw, hh, hd), tf(-hw, hh, hd),
    ];
    void cp; void sp;
    const rough = opts.rough ?? 0.85, metal = opts.metal ?? 0, snow = opts.snow ?? 1, em = opts.emissive ?? 0;
    const sway = opts.sway ?? 0;
    const top = opts.topColor ?? color;
    // outward-facing quads
    this.quad(P[4], P[5], P[6], P[7], color, rough, metal, snow, sway, em); // +Z
    this.quad(P[1], P[0], P[3], P[2], color, rough, metal, snow, sway, em); // -Z
    this.quad(P[5], P[1], P[2], P[6], color, rough, metal, snow, sway, em); // +X
    this.quad(P[0], P[4], P[7], P[3], color, rough, metal, snow, sway, em); // -X
    this.quad(P[7], P[6], P[2], P[3], top, rough, metal, snow, sway, em); // top
    this.quad(P[0], P[1], P[5], P[4], color, rough, metal, snow, sway, em); // bottom
  }

  /** Tapered cylinder from a to b. */
  cylinder(a: V3, b: V3, ra: number, rb: number, segs: number, color: [number, number, number], opts: { rough?: number; metal?: number; snow?: number; swayA?: number; swayB?: number; cap?: boolean } = {}) {
    const axis = v3norm(v3sub(b, a));
    const ref: V3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = v3norm(v3cross(ref, axis));
    const v = v3norm(v3cross(axis, u));
    const rough = opts.rough ?? 0.85, metal = opts.metal ?? 0, snow = opts.snow ?? 1;
    const ringA: V3[] = [], ringB: V3[] = [];
    const nA: V3[] = [], nB: V3[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      const dir = v3add(v3mul(u, Math.cos(t)), v3mul(v, Math.sin(t)));
      ringA.push(v3add(a, v3mul(dir, ra)));
      ringB.push(v3add(b, v3mul(dir, rb)));
      nA.push(dir); nB.push(dir);
    }
    const sa = opts.swayA ?? 0, sb = opts.swayB ?? 0;
    for (let i = 0; i < segs; i++) {
      const p0 = ringA[i], p1 = ringA[i + 1], p2 = ringB[i + 1], p3 = ringB[i];
      const ia = this.vertex(p0, nA[i], color, sa, rough, metal, snow);
      const ib = this.vertex(p1, nA[i + 1], color, sa, rough, metal, snow);
      const ic = this.vertex(p2, nB[i + 1], color, sb, rough, metal, snow);
      const id = this.vertex(p3, nB[i], color, sb, rough, metal, snow);
      this.indices.push(ia, ib, ic, ia, ic, id);
    }
    if (opts.cap !== false) {
      for (const [ring, n, sway, pt] of [[ringA, v3mul(axis, -1), sa, a], [ringB, axis, sb, b]] as const) {
        const c = this.vertex(pt, n, color, sway, rough, metal, snow);
        for (let i = 0; i < segs; i++) {
          const i0 = this.vertex(ring[i], n, color, sway, rough, metal, snow);
          const i1 = this.vertex(ring[i + 1], n, color, sway, rough, metal, snow);
          this.indices.push(c, i0, i1);
        }
      }
    }
  }

  build(): { vertices: Float32Array; indices: Uint32Array } {
    return { vertices: new Float32Array(this.verts), indices: new Uint32Array(this.indices) };
  }
}

export function transformPropMesh(mesh: { vertices: Float32Array; indices: Uint32Array }, pos: V3, yaw: number, scale: number, tint?: [number, number, number]) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const v = mesh.vertices;
  for (let i = 0; i < v.length; i += 14) {
    const x = v[i] * scale, y = v[i + 1] * scale, z = v[i + 2] * scale;
    v[i] = pos[0] + x * c + z * s;
    v[i + 1] = pos[1] + y;
    v[i + 2] = pos[2] - x * s + z * c;
    const nx = v[i + 3], nz = v[i + 5];
    v[i + 3] = nx * c + nz * s;
    v[i + 5] = -nx * s + nz * c;
    if (tint) { v[i + 6] *= tint[0]; v[i + 7] *= tint[1]; v[i + 8] *= tint[2]; }
  }
  return mesh;
}

export function mergePropMeshes(meshes: { vertices: Float32Array; indices: Uint32Array }[]): { vertices: Float32Array; indices: Uint32Array } {
  let vc = 0, ic = 0;
  for (const m of meshes) { vc += m.vertices.length; ic += m.indices.length; }
  const vertices = new Float32Array(vc), indices = new Uint32Array(ic);
  let vo = 0, io = 0, base = 0;
  for (const m of meshes) {
    vertices.set(m.vertices, vo);
    for (let i = 0; i < m.indices.length; i++) indices[io + i] = m.indices[i] + base;
    base += m.vertices.length / 14;
    vo += m.vertices.length; io += m.indices.length;
  }
  return { vertices, indices };
}
