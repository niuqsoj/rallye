import { stageEnv, type EnvDef, type StageDef } from './config';

export const PHOTO_FILTERS = ['none', 'warm', 'cool', 'vivid', 'matte', 'mono'] as const;
export type PhotoFilter = (typeof PHOTO_FILTERS)[number];

/** Shutter speeds in seconds; 0 is "off" (no synthetic panning blur). */
export const PHOTO_SHUTTERS = [0, 1 / 1000, 1 / 500, 1 / 250, 1 / 125, 1 / 60, 1 / 30, 1 / 15] as const;

export const PHOTO_EXPOSURE_MIN = -3;
export const PHOTO_EXPOSURE_MAX = 3;
export const PHOTO_EXPOSURE_STEP = 0.25;
export const PHOTO_FOCUS_MIN = 1.5;
export const PHOTO_FOCUS_MAX = 100;

export interface PhotoSettings {
  /** Exposure compensation in stops, applied before tonemapping. */
  exposureEv: number;
  /** Photo-only clock in hours [0, 24). */
  hour: number;
  /** Index into PHOTO_FILTERS. */
  filter: number;
  dof: boolean;
  /** Manual focus distance in metres. */
  dofFocus: number;
  /** Aperture/blur strength [0, 1]. */
  dofStrength: number;
  /** Shutter speed in seconds (0 = off) for synthetic panning blur. */
  shutter: number;
  hideCar: boolean;
}

export const DEFAULT_PHOTO_SETTINGS: PhotoSettings = {
  exposureEv: 0,
  hour: 12,
  filter: 0,
  dof: false,
  dofFocus: 8,
  dofStrength: 0.55,
  shutter: 0,
  hideCar: false,
};

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
}

export function clampPhotoSettings(s: Partial<PhotoSettings> | null | undefined): PhotoSettings {
  const d = DEFAULT_PHOTO_SETTINGS;
  const p = s ?? {};
  let filter = Number.isFinite(Number(p.filter)) ? Math.round(Number(p.filter)) : d.filter;
  filter = Math.max(0, Math.min(PHOTO_FILTERS.length - 1, filter));
  let shutter = Number(p.shutter);
  if (!Number.isFinite(shutter) || shutter <= 0) shutter = 0;
  else {
    // Snap arbitrary values to the nearest supported shutter speed.
    let best = PHOTO_SHUTTERS[1];
    for (const s2 of PHOTO_SHUTTERS) if (s2 > 0 && Math.abs(s2 - shutter) < Math.abs(best - shutter)) best = s2;
    shutter = best;
  }
  let hour = Number.isFinite(Number(p.hour)) ? Number(p.hour) % 24 : d.hour;
  if (hour < 0) hour += 24;
  return {
    exposureEv: clamp(Number.isFinite(Number(p.exposureEv)) ? Number(p.exposureEv) : d.exposureEv, PHOTO_EXPOSURE_MIN, PHOTO_EXPOSURE_MAX),
    hour,
    filter,
    dof: p.dof === undefined ? d.dof : !!p.dof,
    dofFocus: clamp(Number.isFinite(Number(p.dofFocus)) ? Number(p.dofFocus) : d.dofFocus, PHOTO_FOCUS_MIN, PHOTO_FOCUS_MAX),
    dofStrength: clamp(Number.isFinite(Number(p.dofStrength)) ? Number(p.dofStrength) : d.dofStrength, 0, 1),
    shutter,
    hideCar: p.hideCar === undefined ? d.hideCar : !!p.hideCar,
  };
}

function mod24(h: number): number {
  const r = h % 24;
  return r < 0 ? r + 24 : r;
}

function smooth(lo: number, hi: number, x: number): number {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Daylight weight [0..1] for an hour of the day. 0 = deep night, 1 = full day,
 * with sunrise around 05:00–08:00 and sunset around 17:00–20:00.
 */
export function photoDaylight(hour: number): number {
  const h = mod24(hour);
  if (h <= 5 || h >= 20) return 0;
  if (h < 8) return smooth(5, 8, h);
  if (h <= 17) return 1;
  return 1 - smooth(17, 20, h);
}

const mix = (a: number, b: number, t: number) => (t <= 0 ? a : t >= 1 ? b : a + (b - a) * t);
const mix3 = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [
  mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t),
];
function norm3(v: readonly number[]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export interface PhotoEnvironment {
  env: EnvDef;
  /** True when the scene is in the darker half of the cycle (night grading, lit lamps). */
  night: boolean;
  daylight: number;
}

/**
 * Photo-only environment: blends the stage's hand-tuned day and night rigs with a
 * warm twilight accent. Weather, snow cover and surface wetness stay anchored to
 * the stage so the slider only changes light/sky, never the world state.
 */
export function photoEnv(def: StageDef, hour: number): PhotoEnvironment {
  const h = mod24(hour);
  const d = photoDaylight(h);
  const day = stageEnv(def, 'day');
  const night = stageEnv(def, 'night');
  // Peaks at the sunrise/sunset midpoint and is zero at full day / deep night.
  const tw = Math.pow(Math.sin(Math.PI * d), 2);
  const warm: [number, number, number] = [1.2, 0.48, 0.2];
  const horizon = mix3(mix3(night.skyHorizon, day.skyHorizon, d), warm, tw * 0.5);
  const glow = mix3(mix3(night.sunGlow, day.sunGlow, d), warm, tw * 0.72);
  const fog = mix3(mix3(night.fogColor, day.fogColor, d), warm, tw * 0.28);
  const sunColor = mix3(mix3(night.sunColor, day.sunColor, d), warm, tw * 0.45);

  const env: EnvDef = {
    sunDir: norm3(mix3(night.sunDir, day.sunDir, d)),
    sunColor,
    sunIntensity: mix(night.sunIntensity, day.sunIntensity, d) * (1 - 0.38 * tw),
    skyZenith: mix3(night.skyZenith, day.skyZenith, d),
    skyHorizon: horizon,
    skyGround: mix3(night.skyGround, day.skyGround, d),
    sunGlow: glow,
    fogColor: fog,
    fogDensity: mix(night.fogDensity, day.fogDensity, d),
    fogHeightFalloff: mix(night.fogHeightFalloff, day.fogHeightFalloff, d),
    fogBaseHeight: mix(night.fogBaseHeight, day.fogBaseHeight, d),
    ambientSky: mix3(night.ambientSky, day.ambientSky, d),
    ambientGround: mix3(night.ambientGround, day.ambientGround, d),
    cloudCoverage: mix(night.cloudCoverage, day.cloudCoverage, d),
    cloudSharpness: mix(night.cloudSharpness, day.cloudSharpness, d),
    stars: clamp(Math.max(day.stars * d, night.stars * (1 - smooth(0.05, 0.8, d))), 0, 1),
    exposure: mix(night.exposure, day.exposure, d),
    saturation: mix(night.saturation, day.saturation, d),
    contrast: mix(night.contrast, day.contrast, d),
    warmth: mix(night.warmth, day.warmth, d) + tw * 0.12,
    // World state is fixed for the stage; the photo clock only changes light.
    wetness: day.wetness,
    snowCover: day.snowCover,
    headlights: d < 0.55 || day.headlights,
    snowfall: day.snowfall,
    dustMotes: day.dustMotes * (0.22 + 0.78 * d),
    grassTint: mix3(night.grassTint, day.grassTint, d),
    terrainSnowLine: day.terrainSnowLine,
  };
  return { env, night: d < 0.5, daylight: d };
}

/** Shutter speed label in seconds, e.g. "1/125 s"; 0 = off. */
export function shutterLabel(seconds: number): string {
  if (!(seconds > 0)) return 'Off';
  const inv = Math.round(1 / seconds);
  return inv >= 1 ? `1/${inv} s` : `${seconds.toFixed(1)} s`;
}
