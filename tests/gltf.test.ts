import { it } from 'vitest';
import fs from 'node:fs';
import { parseGlb } from '../src/gpu/gltf';

it('inspect car glb', () => {
  for (const f of ['aigle_r4.glb']) {
    const buf = fs.readFileSync(`public/models/${f}`);
    const m = parseGlb(f, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    let nan = 0, oob = 0, total = 0, tris = 0, maxIdx = 0, verts = 0;
    for (const p of m.parts) {
      total += p.indices.length;
      for (let i = 0; i < p.vertices.length; i++) if (!Number.isFinite(p.vertices[i])) nan++;
      for (const idx of p.indices) { if (idx >= p.vertices.length / 6) oob++; if (idx > maxIdx) maxIdx = idx; }
      tris += p.indices.length / 3; verts += p.vertices.length / 6;
      console.log(p.name, p.material.kind, 'v', p.vertices.length / 6, 'tris', p.indices.length / 3, 'first v', Array.from(p.vertices.slice(0, 6)).map(v => +v.toFixed(2)).join(','));
    }
    console.log('summary', { parts: m.parts.length, nan, oob, tris, verts, maxIdx });
  }
});
