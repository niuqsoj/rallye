import { describe, it, expect } from 'vitest';
import { STAGES, STAGE_ORDER, stageEnv } from '../src/config';
import { computeRumble, type RumbleInput } from '../src/rumble';

const sum = (c: [number, number, number]) => c[0] + c[1] + c[2];

describe('day/night stage environments', () => {
  it('provides a dark, readable night environment for every circuit', () => {
    for (const id of STAGE_ORDER) {
      const def = STAGES[id];
      // day returns the canonical environment untouched
      expect(stageEnv(def, 'day')).toBe(def.env);

      const night = stageEnv(def, 'night');
      expect(night).not.toBe(def.env);
      // headlights and stars are on at night
      expect(night.headlights).toBe(true);
      expect(night.stars).toBeGreaterThan(0.7);
      // moonlight is much weaker than the day sun
      expect(night.sunIntensity).toBeLessThan(def.env.sunIntensity * 0.5);
      // sky and ambient light drop significantly
      expect(sum(night.ambientSky)).toBeLessThan(sum(def.env.ambientSky) * 0.6);
      expect(sum(night.ambientGround)).toBeLessThan(sum(def.env.ambientGround) * 0.7);
      expect(sum(night.skyZenith)).toBeLessThan(sum(def.env.skyZenith) * 0.6);
      expect(sum(night.skyHorizon)).toBeLessThan(sum(def.env.skyHorizon) * 0.6);
      expect(sum(night.fogColor)).toBeLessThan(sum(def.env.fogColor) * 0.6);
      // exposure lifts the night scene instead of hiding it
      expect(night.exposure).toBeGreaterThanOrEqual(def.env.exposure);
      // surface identity and weather are inherited from the day setup
      expect(night.snowCover).toBe(def.env.snowCover);
      expect(night.snowfall).toBe(def.env.snowfall);
      expect(night.wetness).toBeGreaterThanOrEqual(def.env.wetness - 0.05);
      // cool moonlight palette
      expect(night.sunColor[2]).toBeGreaterThan(night.sunColor[0]);
      // valid HDR/color values everywhere
      for (const v of [
        ...night.skyZenith, ...night.skyHorizon, ...night.skyGround, ...night.ambientSky, ...night.ambientGround,
        ...night.fogColor, ...night.sunGlow, ...night.sunColor,
      ]) expect(Number.isFinite(v) && v >= 0).toBe(true);
    }
    // original day environments are not mutated by building/reading night ones
    expect(STAGES.alpine.env.headlights).toBe(false);
    expect(STAGES.snow.env.headlights).toBe(true);
    expect(STAGES.snow.env.stars).toBeGreaterThan(0.7);
  });
});

describe('gamepad rumble mapping', () => {
  const base: RumbleInput = {
    speed: 0, throttle: 0, brake: 0, handbrake: 0, slipFront: 0, slipRear: 0,
    surface: 'tarmac', onRoad: true, airborne: false, collision: 0, landing: 0,
  };

  it('scales gently with speed and surface roughness', () => {
    const idle = computeRumble(base);
    const tarmac = computeRumble({ ...base, speed: 28 });
    const gravel = computeRumble({ ...base, speed: 28, surface: 'gravel' });
    const snow = computeRumble({ ...base, speed: 28, surface: 'snow' });
    const offroad = computeRumble({ ...base, speed: 28, onRoad: false });
    expect(tarmac.weak).toBeGreaterThan(idle.weak);
    expect(tarmac.strong).toBeGreaterThan(idle.strong);
    expect(gravel.weak).toBeGreaterThan(tarmac.weak);
    expect(snow.weak).toBeGreaterThan(tarmac.weak);
    expect(offroad.weak).toBeGreaterThan(gravel.weak);
    expect(gravel.strong).toBeGreaterThan(tarmac.strong);
    // negative speeds (reverse) use magnitude
    const reverse = computeRumble({ ...base, speed: -28 });
    expect(reverse.strong).toBeCloseTo(tarmac.strong, 5);
    expect(reverse.weak).toBeCloseTo(tarmac.weak, 5);
  });

  it('reacts to slides, handbrake, landings and collisions', () => {
    const cruise = computeRumble({ ...base, speed: 24, surface: 'gravel' });
    const slide = computeRumble({ ...base, speed: 24, surface: 'gravel', throttle: 1, slipFront: 0.7, slipRear: 0.9 });
    expect(slide.weak).toBeGreaterThan(cruise.weak);
    expect(slide.strong).toBeGreaterThan(cruise.strong);
    const handbrake = computeRumble({ ...base, speed: 24, handbrake: 1 });
    expect(handbrake.weak).toBeGreaterThan(computeRumble({ ...base, speed: 24 }).weak);
    const landing = computeRumble({ ...base, speed: 24, landing: 8 });
    expect(landing.strong).toBeGreaterThan(cruise.strong);
    expect(landing.weak).toBeGreaterThan(cruise.weak);
    const hit = computeRumble({ ...base, speed: 24, collision: 4200 });
    expect(hit.strong).toBeGreaterThan(0.8);
    expect(hit.weak).toBeGreaterThan(0.5);
    // airborne removes tyre/surface vibration but keeps the engine alive
    const airborne = computeRumble({ ...base, speed: 24, surface: 'gravel', airborne: true });
    const grounded = computeRumble({ ...base, speed: 24, surface: 'gravel' });
    expect(airborne.weak).toBeLessThan(grounded.weak);
    expect(airborne.strong).toBeLessThan(grounded.strong);
    expect(airborne.strong).toBeGreaterThan(0);
  });

  it('always clamps both motors to 0..1', () => {
    const extreme = computeRumble({
      ...base, speed: 200, throttle: 5, brake: 5, handbrake: 5, slipFront: 10, slipRear: -10,
      surface: 'gravel', onRoad: false, collision: 999999, landing: 999,
    });
    expect(extreme.strong).toBeLessThanOrEqual(1);
    expect(extreme.weak).toBeLessThanOrEqual(1);
    expect(extreme.strong).toBeGreaterThanOrEqual(0);
    expect(extreme.weak).toBeGreaterThanOrEqual(0);
    const nan = computeRumble({ ...base, speed: NaN, collision: NaN, landing: NaN });
    expect(Number.isFinite(nan.strong)).toBe(true);
    expect(Number.isFinite(nan.weak)).toBe(true);
  });
});
