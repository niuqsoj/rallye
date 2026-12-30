import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { CARS, CAR_ORDER } from '../src/config';
import { parseGlb } from '../src/gpu/gltf';
import {
  WINDSHIELD_CHIP_SPACING, WINDSHIELD_COOLDOWN, WINDSHIELD_HIT_MIN, WINDSHIELD_MAX_IMPACTS,
  addWindshieldImpact, createWindshieldState, resetWindshield, tickWindshield,
} from '../src/windshield';

function loadCar(id: (typeof CAR_ORDER)[number]) {
  const buf = fs.readFileSync(`public/models/${CARS[id].model}`);
  return parseGlb(id, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

describe('cockpit windscreen damage state', () => {
  it('ignores soft contacts, scales hard hits and enforces the contact cooldown', () => {
    const s = createWindshieldState();
    const b = CARS.aigle.windshield;
    expect(addWindshieldImpact(s, WINDSHIELD_HIT_MIN - 1, b)).toBe(false);
    expect(addWindshieldImpact(s, NaN, b)).toBe(false);
    expect(s.impacts).toHaveLength(0);

    expect(addWindshieldImpact(s, 1900, b)).toBe(true);
    expect(s.impacts).toHaveLength(1);
    expect(s.impacts[0].strength).toBeGreaterThanOrEqual(0.58);
    expect(s.impacts[0].strength).toBeLessThan(0.70);

    // Immediate repeat (scrape/jitter) is latched off until the cooldown expires.
    expect(addWindshieldImpact(s, 5000, b)).toBe(false);
    tickWindshield(s, WINDSHIELD_COOLDOWN * 0.5);
    expect(addWindshieldImpact(s, 5000, b)).toBe(false);
    tickWindshield(s, WINDSHIELD_COOLDOWN);
    expect(addWindshieldImpact(s, 5000, b)).toBe(true);
    expect(s.impacts[1].strength).toBeGreaterThan(s.impacts[0].strength);
    expect(s.impacts[1].strength).toBeLessThanOrEqual(1);
  });

  it('caps at three chips, keeps them out of the sightline and never overlaps them', () => {
    for (const id of CAR_ORDER) {
      const b = CARS[id].windshield;
      for (let trial = 0; trial < 40; trial++) {
        const s = createWindshieldState();
        s.counter = trial * 7;
        for (let i = 0; i < 6; i++) {
          tickWindshield(s, WINDSHIELD_COOLDOWN);
          addWindshieldImpact(s, 3200 + i * 500, b);
        }
        expect(s.impacts).toHaveLength(WINDSHIELD_MAX_IMPACTS);
        for (let i = 0; i < s.impacts.length; i++) {
          const p = s.impacts[i];
          expect(p.x).toBeGreaterThanOrEqual(b.xMin + 0.034);
          expect(p.x).toBeLessThanOrEqual(b.xMax - 0.034);
          expect(p.y).toBeGreaterThanOrEqual(b.yMin + 0.034);
          expect(p.y).toBeLessThanOrEqual(b.yMax - 0.034);
          expect(Math.hypot(p.x - b.sightX, p.y - b.sightY)).toBeGreaterThanOrEqual(b.sightR - 1e-9);
          expect(p.seed).toBeGreaterThanOrEqual(0);
          expect(p.seed).toBeLessThan(1);
          for (let j = 0; j < i; j++) {
            expect(Math.hypot(p.x - s.impacts[j].x, p.y - s.impacts[j].y)).toBeGreaterThanOrEqual(WINDSHIELD_CHIP_SPACING - 1e-9);
          }
        }
      }
    }
  });

  it('is deterministic and clears on reset', () => {
    const b = CARS.vif.windshield;
    const a = createWindshieldState();
    const c = createWindshieldState();
    addWindshieldImpact(a, 2600, b);
    addWindshieldImpact(c, 2600, b);
    expect(a.impacts).toEqual(c.impacts);
    tickWindshield(a, WINDSHIELD_COOLDOWN);
    addWindshieldImpact(a, 4000, b);
    resetWindshield(a);
    expect(a).toEqual({ impacts: [], cooldown: 0, counter: 0 });
    expect(addWindshieldImpact(a, 2600, b)).toBe(true);
    expect(a.impacts).toEqual(c.impacts);
  });
});

describe('windscreen definitions match the cockpit meshes', () => {
  it('every car defines a forward windscreen area ahead of the eye and outside the road-side glass', () => {
    for (const id of CAR_ORDER) {
      const car = CARS[id];
      const w = car.windshield;
      const m = loadCar(id);
      expect(w.clipZ).toBeGreaterThan(car.views.eye[2] + 0.2);
      expect(w.clipY).toBeGreaterThanOrEqual(0.88);
      expect(w.yMin).toBeGreaterThan(w.clipY);
      // Placement is the visible lower/mid band (kept below the mirror and header), not the whole glass.
      expect(w.yMax).toBeGreaterThan(w.yMin + 0.12);
      expect(w.xMin).toBeLessThan(-0.38);
      expect(w.xMax).toBeGreaterThan(0.38);
      expect(w.xMax - w.xMin).toBeGreaterThan(0.75);
      expect(w.sightX).toBeGreaterThan(0);
      expect(w.sightX).toBeLessThan(w.xMax);
      expect(w.sightY).toBeGreaterThan(w.yMin);
      expect(w.sightY).toBeLessThan(w.yMax);

      // Count canopy-glass vertices that fsWindshield keeps (same predicate as car.wgsl:
      // local z >= clipZ, local y >= clipY, local normal z >= 0.16 and y >= 0.02).
      let kept = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity;
      const glass = m.parts.filter(p => p.material.kind === 'glass' && !p.cabin);
      expect(glass.length).toBeGreaterThan(0);
      for (const p of glass) {
        const v = p.vertices;
        for (let i = 0; i + 5 < v.length; i += 6) {
          const [x, y, z, nx, ny, nz] = [v[i], v[i + 1], v[i + 2], v[i + 3], v[i + 4], v[i + 5]];
          if (z < w.clipZ || y < w.clipY || nz < 0.16 || ny < 0.02) continue;
          kept++;
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          minZ = Math.min(minZ, z);
        }
      }
      expect(kept).toBeGreaterThan(20);
      expect(minX).toBeLessThan(-0.45);
      expect(maxX).toBeGreaterThan(0.45);
      expect(minY).toBeLessThan(w.sightY);
      expect(maxY).toBeGreaterThan(w.sightY);
      expect(minZ).toBeGreaterThanOrEqual(w.clipZ);
      // The placement rectangle lies inside the selected glass band.
      expect(w.yMin).toBeGreaterThanOrEqual(minY);
      expect(w.yMax).toBeLessThanOrEqual(maxY);
      expect(w.xMin).toBeGreaterThanOrEqual(minX);
      expect(w.xMax).toBeLessThanOrEqual(maxX);

      // Side-window vertices are rejected by the normal filter (they face ±X).
      let sideKept = 0;
      for (const p of glass) {
        const v = p.vertices;
        for (let i = 0; i + 5 < v.length; i += 6) {
          const nz = v[i + 5], ny = v[i + 4];
          if (Math.abs(v[i + 3]) > 0.9 && v[i + 2] < w.clipZ + 0.05 && v[i + 1] > w.clipY && nz >= 0.16 && ny >= 0.02) sideKept++;
        }
      }
      expect(sideKept).toBe(0);
    }
  });
});
