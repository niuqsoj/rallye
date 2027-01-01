import { describe, it, expect } from 'vitest';
import { STAGES, STAGE_ORDER } from '../src/config';
import { Track } from '../src/track';
import { generateWorld, makeCrowdMesh, CROWD_PHOTOGRAPHER_POSE, NIGHT_CROWD_ZONE, ROAD_COLS, ROAD_SUBDIV } from '../src/world';
import { makeTerrainLayers } from '../src/gpu/textures';

describe('track + world generation', () => {
  it('builds all stages', () => {
    for (const id of STAGE_ORDER) {
      Track.rejectLog.length = 0;
      const t0 = performance.now();
      const tr = new Track(STAGES[id]);
      const t1 = performance.now();
      const w = generateWorld(tr, STAGES[id], { start: 'DÉPART', finish: 'ARRIVÉE', stageName: 'Test', number: '01' });
      const t2 = performance.now();
      const crowdCount = w.crowd.reduce((a, c) => a + c.count, 0);
      const endsCrowd = w.crowd.filter(c => c.ends).reduce((a, c) => a + c.count, 0);
      const routeCrowd = crowdCount - endsCrowd;
      const photographers = w.crowd.reduce((a, c) => a + (c.pose === CROWD_PHOTOGRAPHER_POSE ? c.count : 0), 0);
      const endPhotographers = w.crowd.reduce((a, c) => a + (c.ends && c.pose === CROWD_PHOTOGRAPHER_POSE ? c.count : 0), 0);
      console.log(id, {
        trackMs: (t1 - t0).toFixed(0), worldMs: (t2 - t1).toFixed(0), retries: tr.retries, len: tr.length.toFixed(0),
        terrainVerts: w.terrain.vertices.length / 8, roadVerts: w.road.vertices.length / 8, propVerts: w.props.vertices.length / 14, propTris: w.props.indices.length / 3,
        banners: w.banners.indices.length / 3, instances: w.instances.map(s => `${s.kind}:${s.count}`).join(' '), colliders: tr.obstacles.length, obstacles: tr.obstacles.length,
        crowd: crowdCount, endsCrowd, routeCrowd, photographers, flashes: w.flashes.length / 4, flashesEnds: w.flashesEnds.length / 4,
        spansX: (tr.originX).toFixed(0), notes: tr.pacenotes.length,
      });
      expect(tr.samples.length).toBeGreaterThan(3000);
      expect(w.terrain.vertices.length).toBeGreaterThan(100000);
      // High-resolution cliff heightfield: fine grid, plenty of steep rock cells,
      // and road-centre terrain heights still match the road shelf. Alpine appends
      // the tunnel's rocky overburden mesh to the terrain vertex buffer.
      expect(tr.cols).toBeGreaterThanOrEqual(380);
      expect(w.terrain.vertices.length / 8).toBeGreaterThanOrEqual(tr.cols * tr.rows);
      if (id === 'alpine') {
        expect(tr.tunnel).not.toBeNull();
        expect(w.terrain.vertices.length / 8).toBeGreaterThan(tr.cols * tr.rows);
        const tun = tr.tunnel!;
        expect(tun.endS - tun.startS).toBeGreaterThan(120);
        expect(tun.points.length).toBe(4);
        expect(tun.lamps.length).toBeGreaterThanOrEqual(5);
        expect(tr.barriers.some(b => b.tunnel && b.side === -1 && b.startS <= tun.startS && b.endS >= tun.endS)).toBe(true);
        expect(tr.barriers.some(b => b.tunnel && b.side === 1 && b.startS <= tun.startS && b.endS >= tun.endS)).toBe(true);
      } else {
        expect(tr.tunnel).toBeNull();
        expect(w.terrain.vertices.length / 8).toBe(tr.cols * tr.rows);
      }
      let steepCells = 0, maxRoadErr = 0;
      for (let iz = 1; iz < tr.rows - 1; iz++) {
        for (let ix = 1; ix < tr.cols - 1; ix++) {
          const i = iz * tr.cols + ix;
          const gx = (tr.heights[i + 1] - tr.heights[i - 1]) / (2 * tr.cell);
          const gz = (tr.heights[i + tr.cols] - tr.heights[i - tr.cols]) / (2 * tr.cell);
          if (Math.hypot(gx, gz) > 1.2) steepCells++;
        }
      }
      for (let i = 0; i < tr.samples.length; i += 8) {
        const p = tr.samples[i];
        maxRoadErr = Math.max(maxRoadErr, Math.abs(tr.heightAt(p.x, p.z) - (p.y - 0.2)));
      }
      expect(steepCells).toBeGreaterThan(300);
      expect(maxRoadErr).toBeLessThan(0.15);
      expect(tr.obstacles.length).toBeGreaterThan(5);
      expect(crowdCount).toBeGreaterThan(50);
      expect(w.flashes.length / 4).toBeGreaterThan(10);
      // Every flash belongs to a photographer holding the black camera pose.
      expect(photographers).toBe(w.flashes.length / 4);
      expect(endPhotographers).toBe(w.flashesEnds.length / 4);
      expect(endPhotographers).toBeGreaterThan(0);
      expect(w.flashesEnds.length / 4).toBeLessThan(w.flashes.length / 4);
      // Start/finish public exists and route public is hidden only at night.
      expect(endsCrowd).toBeGreaterThan(40);
      expect(routeCrowd).toBeGreaterThan(100);
      expect(w.crowd.some(c => c.ends && c.pose === CROWD_PHOTOGRAPHER_POSE)).toBe(true);
      expect(w.crowd.some(c => !c.ends && c.count > 0)).toBe(true);
      // End spectators genuinely stand near the start or finish line.
      const loc = { i0: 0, i1: 0, t: 0, s: 0, lateral: 0, halfWidth: 0, bank: 0, roadY: 0, centerX: 0, centerZ: 0, cx: 0, cy: 0, cz: 0, nx: 0, ny: 1, nz: 0, fx: 0, fz: 0 };
      for (const set of w.crowd.filter(c => c.ends)) {
        for (let i = 0; i < set.count; i++) {
          const o = i * 12;
          const r = tr.locate(set.data[o], set.data[o + 2], undefined, loc as any);
          const nearStart = Math.abs(r.s - tr.startS) <= NIGHT_CROWD_ZONE + 18;
          const nearFinish = Math.abs(r.s - tr.finishS) <= NIGHT_CROWD_ZONE + 18;
          expect(nearStart || nearFinish).toBe(true);
        }
      }
      // Road borders: outer shoulder width wanders irregularly on both sides and
      // dips under the terrain to break the mesh frontier, while the road core
      // matches the banked physics plane + deterministic surface bumps at the
      // 0.5 m mesh resolution (deeper rows interpolate the same frame as locate).
      const C = ROAD_COLS.length;
      const rv = w.road.vertices;
      const roadRows = (tr.samples.length - 1) * ROAD_SUBDIV + 1;
      expect(rv.length / 8).toBe(roadRows * C);
      let maxDevLeft = 0, maxDevRight = 0, minEdge = Infinity, maxEdge = -Infinity;
      let belowTerrain = 0, edgeCount = 0, maxBump = 0;
      for (let row = 0; row < roadRows; row++) {
        const fi = row / ROAD_SUBDIV;
        const i0 = Math.min(tr.samples.length - 2, Math.floor(fi));
        const fr = fi - i0;
        const a = tr.samples[i0], b = tr.samples[i0 + 1];
        const s = a.s + (b.s - a.s) * fr;
        const cy = a.y + (b.y - a.y) * fr;
        let rx = a.rx + (b.rx - a.rx) * fr, rz = a.rz + (b.rz - a.rz) * fr;
        const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
        const hw = a.halfWidth + (b.halfWidth - a.halfWidth) * fr;
        const bank = a.bank + (b.bank - a.bank) * fr;
        const rowOff = row * C * 8;
        const xL = rv[rowOff], yL = rv[rowOff + 1], zL = rv[rowOff + 2];
        const oR = rowOff + (C - 1) * 8;
        const xR = rv[oR], yR = rv[oR + 1], zR = rv[oR + 2];
        const cx = a.x + (b.x - a.x) * fr, cz = a.z + (b.z - a.z) * fr;
        const latL = (xL - cx) * rx + (zL - cz) * rz;
        const latR = (xR - cx) * rx + (zR - cz) * rz;
        const nominal = 2.35 * hw;
        maxDevLeft = Math.max(maxDevLeft, Math.abs(Math.abs(latL) - nominal));
        maxDevRight = Math.max(maxDevRight, Math.abs(latR - nominal));
        minEdge = Math.min(minEdge, latL, -latR);
        maxEdge = Math.max(maxEdge, latL, -latR);
        edgeCount += 2;
        if (yL < tr.heightAt(xL, zL) - 0.01) belowTerrain++;
        if (yR < tr.heightAt(xR, zR) - 0.01) belowTerrain++;
        // Core road columns at |cf| = 1 and center match the banked plane + bump field.
        for (const cIdx of [4, 7, 10]) {
          const off = rowOff + cIdx * 8;
          const cf = ROAD_COLS[cIdx];
          const expLat = cf * hw;
          const expX = cx + rx * expLat, expZ = cz + rz * expLat;
          expect(Math.hypot(rv[off] - expX, rv[off + 2] - expZ)).toBeLessThan(1e-3);
          expect(Math.abs(rv[off + 1] - (cy + expLat * Math.tan(bank) + tr.roadBump(s, expLat, hw)))).toBeLessThan(1e-3);
        }
        for (const cf of [0, -0.5, 0.5]) maxBump = Math.max(maxBump, Math.abs(tr.roadBump(s, cf * hw, hw)));
      }
      // Each stage has noticeable deterministic bumps away from the start line.
      expect(maxBump).toBeGreaterThan(0.008);
      expect(tr.roadBump(tr.startS + 100, 0, tr.samples[Math.round(tr.startS + 100)].halfWidth))
        .toBe(tr.roadBump(tr.startS + 100, 0, tr.samples[Math.round(tr.startS + 100)].halfWidth));
      expect(maxDevLeft).toBeGreaterThan(0.3);
      expect(maxDevRight).toBeGreaterThan(0.3);
      expect(maxEdge - minEdge).toBeGreaterThan(0.5);
      expect(belowTerrain / edgeCount).toBeGreaterThan(0.5);
    }
  }, 60000);

  it('provides five terrain layers with distinct rock and cliff-rock textures', () => {
    const layers = makeTerrainLayers();
    expect(layers.length).toBe(5);
    for (const l of layers) expect([l.width, l.height]).toEqual([256, 256]);
    // The cliff-rock layer must look distinctly different from the strata rock layer.
    const a = layers[2].data, b = layers[4].data;
    let diff = 0, n = 0;
    for (let i = 0; i < a.length; i += 4) {
      diff += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      n += 3;
    }
    expect(diff / n).toBeGreaterThan(12);
    // And the textures must tile seamlessly along both edges (edge row/column match).
    for (const l of layers) {
      let seam = 0, seamN = 0;
      for (let i = 0; i < 256; i++) {
        for (let c = 0; c < 3; c++) {
          const top = l.data[(0 * 256 + i) * 4 + c], bottom = l.data[(255 * 256 + i) * 4 + c];
          const left = l.data[(i * 256 + 0) * 4 + c], right = l.data[(i * 256 + 255) * 4 + c];
          seam += Math.abs(top - bottom) + Math.abs(left - right); seamN += 2;
        }
      }
      // Seam differences should be comparable to normal neighbouring-pixel noise, not a visible discontinuity.
      expect(seam / seamN).toBeLessThan(14);
    }
  });

  it('gives photographers a visible black camera mesh', () => {
    const idle = makeCrowdMesh(0);
    const photo = makeCrowdMesh(CROWD_PHOTOGRAPHER_POSE);
    expect(photo.vertices.length).toBeGreaterThan(idle.vertices.length);
    let darkVerts = 0;
    for (let i = 0; i < photo.vertices.length; i += 14) {
      // camera body / lens are near-black and untinted (metal/tint mask = 0)
      if (photo.vertices[i + 6] < 0.035 && photo.vertices[i + 7] < 0.035 && photo.vertices[i + 8] < 0.04 && photo.vertices[i + 11] === 0) darkVerts++;
    }
    expect(darkVerts).toBeGreaterThan(40);
  });
});
