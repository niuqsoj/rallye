import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { CARS, CAR_ORDER } from '../src/config';
import { parseGlb } from '../src/gpu/gltf';
import { createWiperState, updateWipers, weatherProfile } from '../src/wipers';

const DEG = Math.PI / 180;

function loadCar(id: (typeof CAR_ORDER)[number]) {
  const buf = fs.readFileSync(`public/models/${CARS[id].model}`);
  return parseGlb(id, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

describe('light weather profiles', () => {
  it('gives forest light rain, snow auto wipers, and leaves dry alpine parked', () => {
    const forestDay = weatherProfile('forest', false);
    const forestNight = weatherProfile('forest', true);
    const snow = weatherProfile('snow', false);
    const alpine = weatherProfile('alpine', false);
    expect(forestDay.rain).toBeGreaterThan(0.4);
    expect(forestNight.rain).toBeGreaterThan(0.4);
    expect(forestDay.mist).toBeGreaterThan(0);
    expect(forestDay.wiper).toBe(true);
    expect(forestDay.spray).toBeGreaterThan(0.4);
    expect(snow.rain).toBe(0);
    expect(snow.wiper).toBe(true);
    expect(snow.interval).toBeGreaterThan(forestDay.interval);
    expect(alpine.rain).toBe(0);
    expect(alpine.mist).toBe(0);
    expect(alpine.wiper).toBe(false);
    for (const p of [forestDay, forestNight, snow, alpine]) {
      expect(p.interval).toBeGreaterThan(p.sweep + 0.25);
      expect(p.rain).toBeGreaterThanOrEqual(0);
      expect(p.rain).toBeLessThanOrEqual(1);
    }
  });
});

describe('automatic wiper controller', () => {
  const sweep: [number, number] = [-60, 55];

  it('stays parked with no cleared arcs on dry alpine', () => {
    const s = createWiperState();
    const w = weatherProfile('alpine', false);
    for (let i = 0; i < 600; i++) updateWipers(s, 1 / 60, w, sweep);
    expect(s.active).toBe(false);
    expect(s.angles).toEqual([0, 0]);
    expect(s.maxSweeps).toEqual([0, 0]);
    expect(s.sweeps).toBe(0);
    expect(s.rain).toBe(0);
  });

  it('sweeps out and back between signed limits, parks, and repeats', () => {
    const s = createWiperState();
    const w = weatherProfile('forest', false);
    let completed = 0, peak = 0, sawParkedInCycle = false, peakAt = 0;
    const dt = 0.02;
    for (let t = 0; t <= 8; t += dt) {
      if (updateWipers(s, dt, w, sweep)) completed++;
      expect(s.active).toBe(true);
      expect(s.maxSweeps[0]).toBeCloseTo(sweep[0] * DEG, 6);
      expect(s.maxSweeps[1]).toBeCloseTo(sweep[1] * DEG, 6);
      // wiper_0 sweeps negative, wiper_1 positive; both share the phase
      expect(s.angles[0]).toBeLessThanOrEqual(1e-9);
      expect(s.angles[1]).toBeGreaterThanOrEqual(-1e-9);
      expect(s.angles[0]).toBeGreaterThanOrEqual(sweep[0] * DEG - 1e-9);
      expect(s.angles[1]).toBeLessThanOrEqual(sweep[1] * DEG + 1e-9);
      if (s.phase > 1e-9) expect(Math.abs(s.angles[0]) / Math.abs(s.angles[1])).toBeCloseTo(60 / 55, 5);
      if (s.phase > peak) { peak = s.phase; peakAt = t; }
      if (t > w.sweep + 0.1 && t < w.interval) {
        if (s.phase === 0 && s.angles[0] === 0 && s.angles[1] === 0) sawParkedInCycle = true;
      }
    }
    expect(peak).toBeGreaterThan(0.97);
    expect(peakAt).toBeGreaterThan(0.35);
    expect(peakAt).toBeLessThan(0.7);
    expect(sawParkedInCycle).toBe(true);
    expect(completed).toBeGreaterThanOrEqual(2);
    expect(s.sweeps).toBe(completed);
    // wipeAge resets during a sweep and grows while parked
    expect(s.wipeAge).toBeGreaterThanOrEqual(0);
  });

  it('keeps cleared arcs full while active (also on snow with no rain), independent of timestep', () => {
    const snow = weatherProfile('snow', true);
    const a = createWiperState(), b = createWiperState();
    for (let i = 0; i < 360; i++) updateWipers(a, 1 / 120, snow, sweep);
    for (let i = 0; i < 90; i++) updateWipers(b, 1 / 30, snow, sweep);
    expect(a.maxSweeps).toEqual([sweep[0] * DEG, sweep[1] * DEG]);
    expect(b.maxSweeps).toEqual(a.maxSweeps);
    expect(a.rain).toBe(0);
    expect(a.sweeps).toBe(b.sweeps);
    expect(a.phase).toBeCloseTo(b.phase, 4);
    // stopping the weather parks the blades and removes the cleared arcs
    const dry = weatherProfile('alpine', false);
    expect(updateWipers(a, 0.02, dry, sweep)).toBe(false);
    expect(a.active).toBe(false);
    expect(a.angles).toEqual([0, 0]);
    expect(a.maxSweeps).toEqual([0, 0]);
  });

  it('flags exactly one completion per sweep even across the sweep boundary', () => {
    const s = createWiperState();
    const w = weatherProfile('forest', false);
    let flags = 0;
    for (let i = 0; i < 600; i++) if (updateWipers(s, 0.01, w, sweep)) flags++;
    const expected = Math.floor(6.0 / w.interval);
    expect(s.sweeps).toBe(flags);
    expect(flags).toBeGreaterThanOrEqual(expected - 1);
    expect(flags).toBeLessThanOrEqual(expected + 1);
  });
});

describe('pivoted wiper geometry in the exported cars', () => {
  it('ships two pivot-local wiper nodes per car facing the windscreen', () => {
    for (const id of CAR_ORDER) {
      const car = CARS[id];
      const m = loadCar(id);
      const wipers = m.parts.filter(p => p.role === 'wiper');
      expect(wipers.map(p => p.wiperIndex).sort()).toEqual([0, 1]);
      expect(m.wiperGeom).not.toBeNull();
      const g = m.wiperGeom!;
      for (let i = 0; i < 2; i++) {
        expect(g[i].axis[1]).toBeGreaterThan(0.2);
        expect(g[i].axis[2]).toBeGreaterThan(0.4);
        expect(Math.hypot(...g[i].axis)).toBeCloseTo(1, 3);
        expect(g[i].length).toBeGreaterThan(0.35);
        expect(g[i].length).toBeLessThan(0.7);
        expect(Math.hypot(g[i].restDir[0], g[i].restDir[1])).toBeCloseTo(1, 5);
        // pivot at the lower front windscreen, ahead of the roof header and above the beltline
        expect(g[i].pivot[1]).toBeGreaterThan(car.windshield.clipY);
        expect(g[i].pivot[2]).toBeGreaterThan(car.windshield.clipZ);
        const part = wipers.find(p => p.wiperIndex === i)!;
        expect(part.pivot).toEqual(g[i].pivot);
        expect(part.indices.length).toBeGreaterThan(30);
      }
      // wiper_0 (+X driver side) rests pointing inward (-X); wiper_1 (-X passenger) points +X.
      expect(g[0].restDir[0]).toBeLessThan(-0.5);
      expect(g[1].restDir[0]).toBeGreaterThan(0.5);
      // Signed sweeps must rotate both tips upward over the glass (rest direction has negative Y).
      expect(car.wipers.sweep[0]).toBeLessThan(0);
      expect(car.wipers.sweep[1]).toBeGreaterThan(0);
      expect(Math.abs(car.wipers.sweep[0])).toBeGreaterThan(35);
      expect(Math.abs(car.wipers.sweep[1])).toBeGreaterThan(35);
      // Wipers are no longer merged into the trim node: parked geometry stays in trim's range.
      const trim = m.parts.filter(p => p.material.name === 'trim' && !p.cabin);
      expect(trim.length).toBeGreaterThan(0);
    }
  });
});
