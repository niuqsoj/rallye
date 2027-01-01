import { describe, it, expect } from 'vitest';
import {
  PHOTO_FILTERS, PHOTO_SHUTTERS, DEFAULT_PHOTO_SETTINGS, photoDaylight, photoEnv, clampPhotoSettings,
  shutterLabel,
} from '../src/photo';
import { STAGES, STAGE_ORDER, stageEnv } from '../src/config';
import { selectGalleryEvictions, MAX_GALLERY_SHOTS, MAX_GALLERY_BYTES } from '../src/storage';

describe('photo settings', () => {
  it('clamps exposure, focus, blur, filter and hour and snapshots shutter speeds', () => {
    const s = clampPhotoSettings({
      exposureEv: 99, hour: -1, filter: 99, dof: true, dofFocus: 0.1, dofStrength: 5, shutter: 1 / 130, hideCar: true,
    });
    expect(s.exposureEv).toBe(3);
    expect(s.hour).toBe(23);
    expect(s.filter).toBe(PHOTO_FILTERS.length - 1);
    expect(s.dof).toBe(true);
    expect(s.dofFocus).toBe(1.5);
    expect(s.dofStrength).toBe(1);
    expect(s.shutter).toBeCloseTo(1 / 125, 6);
    expect(s.hideCar).toBe(true);
    const lo = clampPhotoSettings({ exposureEv: -99, filter: -3, hour: 30, shutter: 0.001 });
    expect(lo.exposureEv).toBe(-3);
    expect(lo.filter).toBe(0);
    expect(lo.hour).toBe(6);
    expect(lo.shutter).toBe(PHOTO_SHUTTERS[1]);
    expect(lo.dof).toBe(false);
    expect(lo.hideCar).toBe(false);
  });

  it('handles missing/garbage values and keeps defaults stable', () => {
    const d = clampPhotoSettings(null);
    expect(d).toEqual(DEFAULT_PHOTO_SETTINGS);
    const g = clampPhotoSettings({ exposureEv: NaN, hour: Infinity, filter: NaN, dofFocus: NaN, dofStrength: NaN, shutter: NaN });
    expect(g).toEqual(DEFAULT_PHOTO_SETTINGS);
    expect(PHOTO_FILTERS).toEqual(['none', 'warm', 'cool', 'vivid', 'matte', 'mono']);
    expect(PHOTO_SHUTTERS[0]).toBe(0);
    expect(shutterLabel(0)).toBe('Off');
    expect(shutterLabel(1 / 125)).toBe('1/125 s');
  });
});

describe('photo time-of-day environment', () => {
  it('maps the clock onto a daylight curve with sunrise/sunset transitions', () => {
    expect(photoDaylight(0)).toBe(0);
    expect(photoDaylight(5)).toBe(0);
    expect(photoDaylight(12)).toBe(1);
    expect(photoDaylight(17)).toBe(1);
    expect(photoDaylight(20)).toBe(0);
    expect(photoDaylight(24)).toBe(0);
    expect(photoDaylight(6.5)).toBeGreaterThan(0);
    expect(photoDaylight(6.5)).toBeLessThan(1);
    expect(photoDaylight(18.5)).toBeGreaterThan(0);
    expect(photoDaylight(18.5)).toBeLessThan(1);
  });

  it('matches the existing day and night rigs at noon and midnight for every stage', () => {
    for (const id of STAGE_ORDER) {
      const def = STAGES[id];
      const day = stageEnv(def, 'day');
      const night = stageEnv(def, 'night');
      const noon = photoEnv(def, 12);
      expect(noon.night).toBe(false);
      expect(noon.daylight).toBe(1);
      expect(noon.env.sunIntensity).toBeCloseTo(day.sunIntensity, 6);
      expect(noon.env.skyZenith).toEqual(day.skyZenith);
      expect(noon.env.skyHorizon).toEqual(day.skyHorizon);
      expect(noon.env.skyGround).toEqual(day.skyGround);
      expect(noon.env.ambientSky).toEqual(day.ambientSky);
      expect(noon.env.exposure).toBeCloseTo(day.exposure, 6);
      expect(noon.env.headlights).toBe(day.headlights);
      expect(noon.env.stars).toBeCloseTo(day.stars, 6);
      // weather / surface state stays anchored to the day rig
      expect(noon.env.snowfall).toBe(day.snowfall);
      expect(noon.env.wetness).toBe(day.wetness);
      expect(noon.env.snowCover).toBe(day.snowCover);

      const mid = photoEnv(def, 0);
      expect(mid.night).toBe(true);
      expect(mid.daylight).toBe(0);
      expect(mid.env.sunIntensity).toBeCloseTo(night.sunIntensity, 6);
      expect(mid.env.skyZenith).toEqual(night.skyZenith);
      expect(mid.env.skyHorizon).toEqual(night.skyHorizon);
      expect(mid.env.ambientSky).toEqual(night.ambientSky);
      expect(mid.env.exposure).toBeCloseTo(night.exposure, 6);
      expect(mid.env.headlights).toBe(true);
      expect(mid.env.stars).toBeCloseTo(night.stars, 6);
      expect(mid.env.snowfall).toBe(day.snowfall);
    }
  });

  it('produces finite values and a warm twilight accent at sunrise/sunset', () => {
    for (const id of STAGE_ORDER) {
      const def = STAGES[id];
      for (const h of [0, 2.5, 5, 6, 6.5, 7, 8, 12, 17, 18, 18.5, 19, 20, 23.75]) {
        const p = photoEnv(def, h);
        const e = p.env;
        const nums = [
          e.sunIntensity, e.fogDensity, e.fogHeightFalloff, e.fogBaseHeight, e.exposure, e.saturation, e.contrast, e.warmth,
          e.stars, e.cloudCoverage, e.cloudSharpness, ...e.sunDir, ...e.sunColor, ...e.skyZenith, ...e.skyHorizon,
          ...e.skyGround, ...e.sunGlow, ...e.fogColor, ...e.ambientSky, ...e.ambientGround,
        ];
        expect(nums.every(Number.isFinite), `${id}@${h}`).toBe(true);
        expect(Math.hypot(...e.sunDir)).toBeCloseTo(1, 5);
        expect(e.stars).toBeGreaterThanOrEqual(0);
        expect(e.stars).toBeLessThanOrEqual(1);
      }
      const plainLerp = stageEnv(def, 'night').sunGlow.map((v, i) => (v + stageEnv(def, 'day').sunGlow[i]) / 2);
      const dusk = photoEnv(def, 6.5).env.sunGlow;
      expect(dusk).not.toEqual(plainLerp);
      expect(dusk[0]).toBeGreaterThan(plainLerp[0]);
    }
  });
});

describe('gallery eviction policy', () => {
  const meta = (id: string, date: number, size: number) => ({ id, date, size });
  it('evicts oldest entries by count', () => {
    const metas = [meta('c', 30, 10), meta('a', 10, 10), meta('b', 20, 10)];
    expect(selectGalleryEvictions(metas, 10, 3, 1000)).toEqual(['a']);
    expect(selectGalleryEvictions(metas, 10, 5, 1000)).toEqual([]);
  });
  it('evicts oldest entries by byte budget', () => {
    const metas = [meta('c', 30, 400), meta('a', 10, 300), meta('b', 20, 200)];
    expect(selectGalleryEvictions(metas, 200, 12, 800)).toEqual(['a']);
    expect(selectGalleryEvictions(metas, 200, 12, 700)).toEqual(['a', 'b']);
    expect(selectGalleryEvictions(metas, 200, 12, 1200)).toEqual([]);
  });
  it('evicts everything when a single incoming shot exceeds the budget', () => {
    const metas = [meta('a', 10, 10), meta('b', 20, 10)];
    expect(selectGalleryEvictions(metas, 999999, MAX_GALLERY_SHOTS, 100)).toEqual(['a', 'b']);
  });
});
