import { describe, it, expect } from 'vitest';
import { STAGES, STAGE_ORDER } from '../src/config';
import { Track } from '../src/track';
import { generateWorld } from '../src/world';

describe('track + world generation', () => {
  it('builds all stages', () => {
    for (const id of STAGE_ORDER) {
      Track.rejectLog.length = 0;
      const t0 = performance.now();
      const tr = new Track(STAGES[id]);
      const t1 = performance.now();
      const w = generateWorld(tr, STAGES[id], { start: 'DÉPART', finish: 'ARRIVÉE', stageName: 'Test', number: '01' });
      const t2 = performance.now();
      console.log(id, {
        trackMs: (t1 - t0).toFixed(0), worldMs: (t2 - t1).toFixed(0), retries: tr.retries, len: tr.length.toFixed(0),
        terrainVerts: w.terrain.vertices.length / 8, roadVerts: w.road.vertices.length / 8, propVerts: w.props.vertices.length / 14, propTris: w.props.indices.length / 3,
        banners: w.banners.indices.length / 3, instances: w.instances.map(s => `${s.kind}:${s.count}`).join(' '), colliders: tr.obstacles.length, obstacles: tr.obstacles.length,
        spansX: (tr.originX).toFixed(0), notes: tr.pacenotes.length,
      });
      expect(tr.samples.length).toBeGreaterThan(3000);
      expect(w.terrain.vertices.length).toBeGreaterThan(100000);
      expect(tr.obstacles.length).toBeGreaterThan(5);
    }
  }, 60000);
});
