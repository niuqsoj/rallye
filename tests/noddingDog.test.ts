import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { CARS, CAR_ORDER } from '../src/config';
import { parseGlb } from '../src/gpu/gltf';
import {
  createNoddingDogState, resetNoddingDog, updateNoddingDog, NODDING_DOG_LIMIT,
  type NoddingDogInput,
} from '../src/noddingDog';

function loadCar(id: (typeof CAR_ORDER)[number]) {
  const buf = fs.readFileSync(`public/models/${CARS[id].model}`);
  return parseGlb(id, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

const rest = [0.3, 0.3, 0.3, 0.3];
function baseInput(patch: Partial<NoddingDogInput> = {}): NoddingDogInput {
  return { gLong: 0, gLat: 0, wheelCompression: rest, landing: 0, collision: 0, ...patch };
}

function settle(input: NoddingDogInput, seconds: number, dt = 1 / 120) {
  const s = createNoddingDogState();
  updateNoddingDog(s, dt, input); // prime compression without bump excitation
  for (let t = 0; t < seconds; t += dt) updateNoddingDog(s, dt, input);
  return s;
}

describe('nodding dog spring dynamics', () => {
  it('rests upright when the car is still', () => {
    const s = settle(baseInput(), 1.0);
    expect(s.nod).toBeCloseTo(0, 5);
    expect(s.tilt).toBeCloseTo(0, 5);
    expect(s.primed).toBe(true);
  });

  it('nods forward under braking, back under acceleration and tilts out of corners', () => {
    const braking = settle(baseInput({ gLong: -1 }), 2.0);
    expect(braking.nod).toBeGreaterThan(0.08);
    expect(braking.nod).toBeLessThanOrEqual(NODDING_DOG_LIMIT);
    expect(Math.abs(braking.tilt)).toBeLessThan(1e-3);

    const accelerating = settle(baseInput({ gLong: 1 }), 2.0);
    expect(accelerating.nod).toBeLessThan(-0.08);
    expect(accelerating.nod).toBeGreaterThanOrEqual(-NODDING_DOG_LIMIT);

    // gLat > 0: centripetal acceleration to the car's left -> head lags to the right (+tilt).
    const leftTurn = settle(baseInput({ gLat: 1 }), 2.0);
    expect(leftTurn.tilt).toBeGreaterThan(0.07);
    expect(leftTurn.tilt).toBeLessThanOrEqual(NODDING_DOG_LIMIT);
    const rightTurn = settle(baseInput({ gLat: -1 }), 2.0);
    expect(rightTurn.tilt).toBeLessThan(-0.07);
    expect(Math.abs(leftTurn.nod)).toBeLessThan(1e-3);
  });

  it('moves visibly: strong static lean and lively step-response overshoot', () => {
    // Settled deflection at 1 g braking (~17 deg) and 1 g lateral (~15 deg).
    const settledBrake = settle(baseInput({ gLong: -1 }), 4.0);
    expect(settledBrake.nod).toBeGreaterThan(0.25);
    const settledTurn = settle(baseInput({ gLat: 1 }), 4.0);
    expect(settledTurn.tilt).toBeGreaterThan(0.2);

    // A sudden stop input overshoots well past the settled angle before damping out.
    const s = createNoddingDogState();
    updateNoddingDog(s, 1 / 120, baseInput());
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      updateNoddingDog(s, 1 / 120, baseInput({ gLong: -1 }));
      peak = Math.max(peak, s.nod);
    }
    expect(peak).toBeGreaterThan(settledBrake.nod * 1.25);
    expect(peak).toBeLessThanOrEqual(NODDING_DOG_LIMIT);
    expect(NODDING_DOG_LIMIT).toBeGreaterThanOrEqual(0.5);
  });

  it('rings and settles back upright when the acceleration ends', () => {
    const s = createNoddingDogState();
    updateNoddingDog(s, 1 / 120, baseInput({ gLong: -1 }));
    for (let t = 0; t < 0.6; t += 1 / 120) updateNoddingDog(s, 1 / 120, baseInput({ gLong: -1 }));
    const peak = s.nod;
    expect(peak).toBeGreaterThan(0.1);
    // Release the brakes: oscillates past zero then damps out toward rest.
    let minAfter = peak;
    for (let t = 0; t < 0.5; t += 1 / 120) { updateNoddingDog(s, 1 / 120, baseInput()); minAfter = Math.min(minAfter, s.nod); }
    expect(minAfter).toBeLessThan(0.02);
    for (let t = 0; t < 2.0; t += 1 / 120) updateNoddingDog(s, 1 / 120, baseInput());
    expect(Math.abs(s.nod)).toBeLessThan(0.01);
    expect(Math.abs(s.tilt)).toBeLessThan(0.01);
  });

  it('kicks forward on landings and hard collisions, and stays bounded', () => {
    const landing = createNoddingDogState();
    updateNoddingDog(landing, 1 / 120, baseInput());
    updateNoddingDog(landing, 1 / 120, baseInput({ landing: 6 }));
    expect(landing.nod).toBeGreaterThan(0);
    expect(landing.nodVel).toBeGreaterThan(0);

    const hit = createNoddingDogState();
    updateNoddingDog(hit, 1 / 120, baseInput());
    updateNoddingDog(hit, 1 / 120, baseInput({ collision: 4200 }));
    expect(hit.nod).toBeGreaterThan(0);

    // Repeated extreme impulses never exceed the clamp.
    const wild = createNoddingDogState();
    for (let i = 0; i < 240; i++) {
      updateNoddingDog(wild, 1 / 120, baseInput({
        gLong: (i % 2 ? 1 : -1) * 3, gLat: (i % 3 ? 1 : -1) * 3, landing: 12, collision: 9000,
        wheelCompression: [i % 2 ? 1 : 0, i % 3 ? 1 : 0, 0.5, i % 4 ? 0.8 : 0],
      }));
      expect(Math.abs(wild.nod)).toBeLessThanOrEqual(NODDING_DOG_LIMIT + 1e-9);
      expect(Math.abs(wild.tilt)).toBeLessThanOrEqual(NODDING_DOG_LIMIT + 1e-9);
      expect(Number.isFinite(wild.nod)).toBe(true);
      expect(Number.isFinite(wild.tilt)).toBe(true);
    }
  });

  it('is frame-rate independent and deterministic across substeps', () => {
    const input = baseInput({ gLong: -0.9, gLat: 0.6 });
    const run = (dt: number, seconds: number) => {
      const s = createNoddingDogState();
      const n = Math.round(seconds / dt);
      for (let i = 0; i < n; i++) updateNoddingDog(s, dt, input);
      return s;
    };
    const at120 = run(1 / 120, 1.5);
    const at60 = run(1 / 60, 1.5);
    const at20 = run(1 / 20, 1.5);
    expect(at60.nod).toBeCloseTo(at120.nod, 4);
    expect(at60.tilt).toBeCloseTo(at120.tilt, 4);
    expect(at20.nod).toBeCloseTo(at120.nod, 4);
    expect(at20.tilt).toBeCloseTo(at120.tilt, 4);
    // Deterministic repeat.
    const again = run(1 / 120, 1.5);
    expect(again.nod).toBe(at120.nod);
    expect(again.tilt).toBe(at120.tilt);
  });

  it('reacts to road-bump wheel-compression changes but skips the initial launch value', () => {
    // First call only primes the resting compression, even if it differs from zero.
    const primed = createNoddingDogState();
    updateNoddingDog(primed, 1 / 120, baseInput({ wheelCompression: [0.8, 0.1, 0.5, 0.2] }));
    expect(primed.nodVel).toBe(0);
    expect(primed.tiltVel).toBe(0);

    // A sudden compression change excites both springs.
    const bump = createNoddingDogState();
    updateNoddingDog(bump, 1 / 120, baseInput());
    updateNoddingDog(bump, 1 / 120, baseInput({ wheelCompression: [0.5, 0.5, 0.5, 0.5] }));
    expect(Math.abs(bump.nodVel)).toBeGreaterThan(0.01);
    updateNoddingDog(bump, 1 / 120, baseInput({ wheelCompression: [0.3, 0.55, 0.3, 0.55] }));
    expect(Math.abs(bump.tiltVel)).toBeGreaterThan(0.01);
    // Settles back to upright once the road is smooth again.
    for (let i = 0; i < 360; i++) updateNoddingDog(bump, 1 / 120, baseInput({ wheelCompression: [0.3, 0.55, 0.3, 0.55] }));
    expect(Math.abs(bump.nod)).toBeLessThan(0.02);
    expect(Math.abs(bump.tilt)).toBeLessThan(0.02);
  });

  it('sanitises bad inputs and resets cleanly', () => {
    const s = createNoddingDogState();
    updateNoddingDog(s, 1 / 120, baseInput());
    updateNoddingDog(s, 1 / 120, baseInput({ gLong: NaN, gLat: Infinity, landing: -5, collision: NaN }));
    expect(Number.isFinite(s.nod)).toBe(true);
    expect(Number.isFinite(s.tilt)).toBe(true);
    s.nod = 0.3; s.tilt = -0.2; s.nodVel = 1; s.tiltVel = -1;
    resetNoddingDog(s);
    expect(s.nod).toBe(0); expect(s.tilt).toBe(0); expect(s.nodVel).toBe(0); expect(s.tiltVel).toBe(0);
    expect(s.primed).toBe(false);
  });
});

describe('nodding dog dashboard geometry in the exported cars', () => {
  it('ships pivot-local base and head nodes on the passenger-side dashboard of every car', () => {
    const doc = JSON.parse(fs.readFileSync('public/models/cars.json', 'utf8'));
    for (const id of CAR_ORDER) {
      const car = CARS[id];
      const m = loadCar(id);
      const base = m.parts.filter(p => p.role === 'dogBase');
      const head = m.parts.filter(p => p.role === 'dogHead');
      expect(base.length).toBeGreaterThan(0);
      expect(head.length).toBeGreaterThan(0);
      for (const p of [...base, ...head]) {
        expect(p.cabin).toBe(true);
        expect(p.material.kind === 'plush' || p.material.kind === 'chrome' || p.material.kind === 'trim').toBe(true);
        // Pivot-local mesh: all vertices stay within the small dog footprint around its node origin.
        let maxAbs = 0;
        for (let i = 0; i < p.vertices.length; i += 6) maxAbs = Math.max(maxAbs, Math.abs(p.vertices[i]), Math.abs(p.vertices[i + 1]), Math.abs(p.vertices[i + 2]));
        expect(maxAbs).toBeLessThan(0.25);
      }
      // Fur/cream/collar/dark plush materials exist and are matte.
      const kinds = new Map<string, string>();
      for (const p of [...base, ...head]) kinds.set(p.material.name, p.material.kind);
      expect(kinds.get('dog_fur')).toBe('plush');
      expect(kinds.get('dog_cream')).toBe('plush');
      expect(kinds.get('dog_dark')).toBe('plush');
      expect(kinds.get('dog_collar')).toBe('plush');
      for (const p of [...base, ...head]) {
        if (p.material.kind === 'plush') {
          expect(p.material.metallic).toBeLessThan(0.05);
          expect(p.material.roughness).toBeGreaterThan(0.55);
        }
      }

      const bp = base[0].pivot, hp = head[0].pivot;
      // Passenger side of the dashboard (driver is at +X), on the dash top.
      expect(bp[0]).toBeLessThan(-0.15);
      expect(bp[0]).toBeGreaterThan(-0.55);
      expect(bp[1]).toBeGreaterThan(0.85);
      expect(bp[1]).toBeLessThan(0.99);
      expect(bp[2]).toBeGreaterThan(0.15);
      expect(bp[2]).toBeLessThan(0.75);
      // Head pivot on the neck above the base pivot.
      expect(hp[1] - bp[1]).toBeGreaterThan(0.07);
      expect(hp[1] - bp[1]).toBeLessThan(0.14);
      expect(Math.abs(hp[0] - bp[0])).toBeLessThan(0.02);
      expect(Math.abs(hp[2] - bp[2])).toBeLessThan(0.02);

      // Combined world bounds: sits on (not below) the mount, below eye level, inside the cabin width.
      let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
      for (const [parts, pivot] of [[base, bp], [head, hp]] as const) {
        for (const p of parts) {
          for (let i = 0; i < p.vertices.length; i += 6) {
            minY = Math.min(minY, p.vertices[i + 1] + pivot[1]);
            maxY = Math.max(maxY, p.vertices[i + 1] + pivot[1]);
            minX = Math.min(minX, p.vertices[i] + pivot[0]);
            maxX = Math.max(maxX, p.vertices[i] + pivot[0]);
          }
        }
      }
      expect(minY).toBeGreaterThanOrEqual(bp[1] - 0.011);
      expect(maxY).toBeLessThan(car.views.eye[1] - 0.04);
      expect(maxY).toBeLessThan(1.16);
      expect(minX).toBeGreaterThan(-0.62);
      expect(maxX).toBeLessThan(-0.12);
      expect(minX).toBeGreaterThan(-0.75);
      expect(maxX).toBeLessThan(-0.10);
      // Head can nod/tilt without dropping below the dashboard mount.
      expect(hp[1] - bp[1]).toBeGreaterThan(0.09);

      // cars.json mirrors the measured pivots for tooling/tests.
      const meta = doc.cars[id === 'aigle' ? 'aigle_r4' : id === 'nord' ? 'nord_73' : 'vif_s2'].noddingDog;
      expect(meta.basePivot[1]).toBeCloseTo(bp[1], 2);
      expect(meta.headPivot[1]).toBeCloseTo(hp[1], 2);
    }
  });
});
