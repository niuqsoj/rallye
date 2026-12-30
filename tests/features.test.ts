import { describe, it, expect } from 'vitest';
import { STAGES, STAGE_ORDER, stageEnv } from '../src/config';
import { ambientProfile } from '../src/audio';
import {
  computeRumble, createRumbleMemory, updateRumble, RUMBLE_PULSE_DURATION, RUMBLE_COLLISION_THRESHOLD,
  type RumbleInput,
} from '../src/rumble';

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

  it('stays silent while driving on the road, whatever the surface or events', () => {
    for (const surface of ['tarmac', 'gravel', 'snow'] as const) {
      for (const speed of [0, 8, 28, -28, 55]) {
        const targets = computeRumble({
          ...base, speed, surface, throttle: 1, brake: 1, handbrake: 1, slipFront: 1.5, slipRear: 1.2, landing: 8,
        });
        expect(targets).toEqual({ strong: 0, weak: 0 });
      }
    }
  });

  it('rumbles only when off the road, scaling with speed and roughness', () => {
    const slow = computeRumble({ ...base, speed: 8, onRoad: false });
    const fast = computeRumble({ ...base, speed: 28, onRoad: false });
    expect(slow.strong).toBeGreaterThan(0);
    expect(slow.weak).toBeGreaterThan(0);
    expect(fast.strong).toBeGreaterThan(slow.strong);
    expect(fast.weak).toBeGreaterThan(slow.weak);
    for (const surface of ['tarmac', 'gravel', 'snow'] as const) {
      const off = computeRumble({ ...base, speed: 24, surface, onRoad: false });
      expect(off.strong).toBeGreaterThan(0);
      expect(off.weak).toBeGreaterThan(0);
    }
    // reverse uses speed magnitude; airborne over the verge stays silent; stopped is silent
    const reverse = computeRumble({ ...base, speed: -24, onRoad: false });
    expect(reverse.strong).toBeCloseTo(computeRumble({ ...base, speed: 24, onRoad: false }).strong, 5);
    expect(computeRumble({ ...base, speed: 24, onRoad: false, airborne: true })).toEqual({ strong: 0, weak: 0 });
    expect(computeRumble({ ...base, speed: 0, onRoad: false })).toEqual({ strong: 0, weak: 0 });
  });

  it('emits a strong burst for a barrier/tree collision and ignores light taps', () => {
    const hit = computeRumble({ ...base, speed: 24, collision: 4200 });
    expect(hit.strong).toBeGreaterThan(0.8);
    expect(hit.weak).toBeGreaterThan(0.5);
    const tap = computeRumble({ ...base, speed: 24, collision: RUMBLE_COLLISION_THRESHOLD - 1 });
    expect(tap).toEqual({ strong: 0, weak: 0 });
  });

  it('plays one collision pulse per contact, not continuously while scraping', () => {
    const mem = createRumbleMemory();
    const hitInput: RumbleInput = { ...base, speed: 24, collision: 4200 };
    const first = updateRumble(mem, hitInput, 1 / 60);
    expect(first.strong).toBeGreaterThan(0.8);
    // Continuous collision signal (e.g. scraping along a barrier) must not retrigger.
    let last = first;
    for (let i = 0; i < 60; i++) last = updateRumble(mem, hitInput, 1 / 60);
    expect(last.strong).toBeLessThan(0.05);
    expect(last.weak).toBeLessThan(0.05);
    // Pulse is over after its duration, and releasing contact allows a new pulse later.
    for (let i = 0; i < 30; i++) updateRumble(mem, base, 1 / 60);
    const again = updateRumble(mem, hitInput, 1 / 60);
    expect(again.strong).toBeGreaterThan(0.8);
    // Off-road vibration still shows underneath the pulse.
    const off = updateRumble(createRumbleMemory(), { ...base, speed: 24, onRoad: false }, 1 / 60);
    expect(off.strong).toBeGreaterThan(0);
    expect(off.weak).toBeGreaterThan(0);
    // First frame of the pulse is the strongest; it decays over RUMBLE_PULSE_DURATION.
    let decayMem = createRumbleMemory();
    const start = updateRumble(decayMem, hitInput, 1 / 60);
    let mid = start;
    for (let i = 0; i < Math.floor(RUMBLE_PULSE_DURATION * 60 * 0.6); i++) mid = updateRumble(decayMem, base, 1 / 60);
    expect(mid.strong).toBeLessThan(start.strong);
    expect(mid.strong).toBeGreaterThan(0);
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
    const nan = computeRumble({ ...base, speed: NaN, collision: NaN, landing: NaN, onRoad: false });
    expect(Number.isFinite(nan.strong)).toBe(true);
    expect(Number.isFinite(nan.weak)).toBe(true);
  });
});

describe('procedural stage ambience profiles', () => {
  it('gives daytime alpine/forest birds, keeps snow wind-led and swaps birds for crickets at night', () => {
    const alpineDay = ambientProfile('alpine', false);
    const forestDay = ambientProfile('forest', false);
    const snowDay = ambientProfile('snow', false);
    expect(alpineDay.birds).toBeGreaterThan(0.5);
    expect(forestDay.birds).toBeGreaterThan(alpineDay.birds);
    expect(snowDay.birds).toBeLessThan(0.2);
    expect(snowDay.wind).toBeGreaterThan(alpineDay.wind);
    expect(alpineDay.wind).toBeGreaterThan(forestDay.wind);
    for (const stage of ['alpine', 'forest', 'snow'] as const) {
      const night = ambientProfile(stage, true);
      expect(night.birds).toBe(0);
      expect(night.voices).toBe(1);
      expect(night.wind).toBeGreaterThan(ambientProfile(stage, false).wind);
      if (stage === 'snow') { expect(night.crickets).toBe(0); expect(night.wind).toBeGreaterThan(alpineDay.wind); }
      else expect(night.crickets).toBeGreaterThan(0);
    }
  });
});
