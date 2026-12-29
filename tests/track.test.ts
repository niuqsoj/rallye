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
      const crowdCount = w.crowd.reduce((a, c) => a + c.count, 0);
      console.log(id, {
        trackMs: (t1 - t0).toFixed(0), worldMs: (t2 - t1).toFixed(0), retries: tr.retries, len: tr.length.toFixed(0),
        terrainVerts: w.terrain.vertices.length / 8, roadVerts: w.road.vertices.length / 8, propVerts: w.props.vertices.length / 14, propTris: w.props.indices.length / 3,
        banners: w.banners.indices.length / 3, instances: w.instances.map(s => `${s.kind}:${s.count}`).join(' '), colliders: tr.obstacles.length, obstacles: tr.obstacles.length,
        crowd: crowdCount, flashes: w.flashes.length / 4, spansX: (tr.originX).toFixed(0), notes: tr.pacenotes.length,
      });
      expect(tr.samples.length).toBeGreaterThan(3000);
      expect(w.terrain.vertices.length).toBeGreaterThan(100000);
      expect(tr.obstacles.length).toBeGreaterThan(5);
      expect(crowdCount).toBeGreaterThan(50);
      expect(w.flashes.length / 4).toBeGreaterThan(10);
    }
  }, 60000);
});
