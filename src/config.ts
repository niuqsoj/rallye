import type { SurfaceKind } from './types';

export type CarId = 'aigle' | 'nord' | 'vif';
export type StageId = 'alpine' | 'forest' | 'snow';
export type QualityId = 'low' | 'balanced' | 'high' | 'ultra';
export type ModeId = 'championship' | 'timeattack';
export type DifficultyId = 'club' | 'national' | 'elite';
export type TimeOfDay = 'day' | 'night';

export interface LiveryDef {
  id: string;
  primary: [number, number, number];
  secondary: [number, number, number];
  rim: [number, number, number];
}

export interface CarViews {
  /** Driver eye point in GLB model space (metres; ground origin, +Y up, +Z front, +X car-left). */
  eye: [number, number, number];
  /** Bonnet camera point in GLB model space, just above the hood and ahead of the windscreen base. */
  hood: [number, number, number];
  /** Interior rear-view mirror glass centre in GLB model space, tucked under the windscreen header at the centreline. */
  mirror: [number, number, number];
}

/**
 * Front-windscreen definition in GLB model space (metres, ground origin).
 * `clipZ/clipY` select the windscreen from the shared canopy glass in cockpit
 * view; the remaining bounds place dirt/cracks and keep the driver's forward
 * sightline (`sightX/Y/R`) free of chips.
 */
export interface WindshieldDef {
  clipZ: number; clipY: number;
  xMin: number; xMax: number;
  yMin: number; yMax: number;
  sightX: number; sightY: number; sightR: number;
}

/** Automatic cockpit wiper sweep (signed degrees around the outward windscreen normal; parked = 0). */
export interface WiperDef {
  sweep: [number, number];
}

export interface CarDef {
  id: CarId;
  model: string; // glb filename in public/models
  classKey: string;
  nameKey: string;
  descKey: string;
  drive: 'awd' | 'rwd' | 'fwd';
  power: number; // hp, display
  weight: number; // kg, display
  stats: { speed: number; accel: number; grip: number; drift: number }; // 0..1 for UI bars
  /** First-person camera anchors measured from the GLB interior (steering wheel / seat / cowl). */
  views: CarViews;
  /** Front windscreen clip/placement bounds (canopy stations at the roof header, measured from the GLBs). */
  windshield: WindshieldDef;
  /** Signed max sweep angles for wiper_0 (driver +X side, negative) and wiper_1 (passenger -X side, positive). */
  wipers: WiperDef;
  liveries: LiveryDef[];
  physics: {
    mass: number;
    wheelBase: number;
    trackWidth: number;
    wheelRadius: number;
    restLength: number;
    maxTravel: number; // extra droop from rest
    springF: number; springR: number;
    damperF: number; damperR: number;
    arbF: number; arbR: number;
    comHeightOffset: number; // COM above nominal resting height (usually 0)
    Ix: number; Iy: number; Iz: number;
    idleRpm: number; redline: number; shiftUp: number; shiftDown: number;
    torqueCurve: [number, number][];
    turboBoost: number; // extra torque fraction at full boost
    turboLag: number; // seconds to build
    gears: number[];
    reverseRatio: number;
    finalDrive: number;
    driveSplitFront: number; // AWD
    shiftTime: number;
    drivetrainEff: number;
    maxSteer: number; // rad at low speed
    steerRate: number; // input units / s keyboard
    brakeTorqueF: number; brakeTorqueR: number; handbrakeTorque: number;
    gripMul: number;
    /** Rear-axle lateral grip multiplier (1 = same as front; lower = looser, more willing to slide). */
    rearGrip: number;
    /** Per-wheel drive torque ceiling as a multiple of current tyre grip; >1 lets driven wheels spin up. */
    tractionCap: number;
    aeroDrag: number; // N / (m/s)^2
    downforce: number;
    rollingRes: number;
    wheelInertia: number;
  };
}

export interface EnvDef {
  sunDir: [number, number, number]; // toward sun
  sunColor: [number, number, number]; // linear-ish HDR
  sunIntensity: number;
  skyZenith: [number, number, number];
  skyHorizon: [number, number, number];
  skyGround: [number, number, number];
  sunGlow: [number, number, number];
  fogColor: [number, number, number];
  fogDensity: number;
  fogHeightFalloff: number;
  fogBaseHeight: number;
  ambientSky: [number, number, number];
  ambientGround: [number, number, number];
  cloudCoverage: number; // 0..1
  cloudSharpness: number;
  stars: number; // 0..1
  exposure: number;
  saturation: number;
  contrast: number;
  warmth: number;
  wetness: number; // 0..1 puddle amount on road (tarmac)
  snowCover: number; // 0..1 snow on terrain / props / trees
  headlights: boolean;
  snowfall: number; // 0..1
  dustMotes: number; // 0..1
  grassTint: [number, number, number];
  terrainSnowLine: number; // 0..1
}

export interface StageDef {
  id: StageId;
  number: number;
  nameKey: string;
  shortKey: string;
  descKey: string;
  surface: SurfaceKind;
  lengthTarget: number;
  roadHalfWidth: number;
  grip: number;
  wetGrip: number;
  icePatches: number; // 0..1
  seed: number;
  terrain: {
    base: number;
    macroAmp: number;
    ridgeAmp: number;
    hillFreq: number;
    rough: number;
    outlandRise: number;
  };
  trees: {
    pines: number;
    birches: number;
    dense: boolean;
    grass: number;
    rocks: number;
  };
  env: EnvDef;
  benchmarks: { gold: number; silver: number; bronze: number }; // seconds
}

export interface QualityDef {
  id: QualityId;
  nameKey: string;
  shadowRes: number;
  cascades: number;
  baseScale: number;
  minScale: number;
  maxScale: number;
  ssr: boolean;
  bloom: boolean;
  fxaa: boolean;
  particleBudget: number;
  grassMul: number;
  treeMul: number;
  shadowTrees: boolean;
  motionBlur: boolean;
  weatherMul: number;
  anisotropy: number;
}

export const QUALITY: Record<QualityId, QualityDef> = {
  low: {
    id: 'low', nameKey: 'settings.quality.low', shadowRes: 1024, cascades: 2, baseScale: 0.6, minScale: 0.5, maxScale: 0.85,
    ssr: false, bloom: true, fxaa: true, particleBudget: 0.45, grassMul: 0.25, treeMul: 0.6, shadowTrees: false,
    motionBlur: false, weatherMul: 0.5, anisotropy: 1,
  },
  balanced: {
    id: 'balanced', nameKey: 'settings.quality.balanced', shadowRes: 1536, cascades: 3, baseScale: 0.78, minScale: 0.6, maxScale: 1.0,
    ssr: false, bloom: true, fxaa: true, particleBudget: 0.7, grassMul: 0.55, treeMul: 0.85, shadowTrees: true,
    motionBlur: true, weatherMul: 0.8, anisotropy: 4,
  },
  high: {
    id: 'high', nameKey: 'settings.quality.high', shadowRes: 2048, cascades: 3, baseScale: 0.95, minScale: 0.65, maxScale: 1.0,
    ssr: true, bloom: true, fxaa: true, particleBudget: 1.0, grassMul: 1.0, treeMul: 1.0, shadowTrees: true,
    motionBlur: true, weatherMul: 1.0, anisotropy: 8,
  },
  ultra: {
    id: 'ultra', nameKey: 'settings.quality.ultra', shadowRes: 3072, cascades: 3, baseScale: 1.0, minScale: 0.72, maxScale: 1.25,
    ssr: true, bloom: true, fxaa: true, particleBudget: 1.35, grassMul: 1.35, treeMul: 1.25, shadowTrees: true,
    motionBlur: true, weatherMul: 1.35, anisotropy: 16,
  },
};

const AIGLE: CarDef = {
  id: 'aigle', model: 'aigle_r4.glb', classKey: 'car.aigle.class', nameKey: 'car.aigle.name', descKey: 'car.aigle.desc',
  drive: 'awd', power: 310, weight: 1230,
  stats: { speed: 0.82, accel: 0.88, grip: 0.86, drift: 0.7 },
  // Steering wheel centre (0.36, 0.90, 0.235), backrest f ≈ -0.475, roof ≈ 1.38, cowl f ≈ 0.93.
  // Eye sits above the seated cushion, ~0.13 m below the headliner and ~0.32 m above the hood.
  // Mirror hangs at the centreline just under the windscreen header (glass header y ≈ 1.37 at z ≈ 0.32).
  views: { eye: [0.36, 1.225, -0.29], hood: [0.0, 1.005, 1.07], mirror: [0.0, 1.305, 0.32] },
  // Windscreen: canopy front stations z > 0.25 (roof header at f=0.27), belt at y ≈ 0.90.
  windshield: { clipZ: 0.25, clipY: 0.90, xMin: -0.48, xMax: 0.45, yMin: 1.04, yMax: 1.20, sightX: 0.34, sightY: 1.14, sightR: 0.14 },
  wipers: { sweep: [-58, 54] },
  liveries: [
    { id: 'bleu', primary: [0.035, 0.16, 0.48], secondary: [0.92, 0.9, 0.84], rim: [0.9, 0.88, 0.82] },
    { id: 'rouge', primary: [0.62, 0.055, 0.035], secondary: [0.93, 0.86, 0.68], rim: [0.13, 0.13, 0.14] },
    { id: 'ivoire', primary: [0.82, 0.78, 0.68], secondary: [0.06, 0.26, 0.17], rim: [0.86, 0.7, 0.24] },
  ],
  physics: {
    mass: 1230, wheelBase: 2.52, trackWidth: 1.6, wheelRadius: 0.335, restLength: 0.3, maxTravel: 0.14,
    springF: 38000, springR: 32000, damperF: 3400, damperR: 2900, arbF: 14000, arbR: 10000, comHeightOffset: 0,
    Ix: 1950, Iy: 1850, Iz: 495,
    idleRpm: 1000, redline: 7400, shiftUp: 6900, shiftDown: 3200,
    torqueCurve: [[900, 160], [2000, 265], [3200, 355], [4300, 425], [5300, 445], [6300, 405], [7000, 330], [7600, 140]],
    turboBoost: 0.24, turboLag: 0.12,
    gears: [3.28, 2.12, 1.52, 1.16, 0.93, 0.77], reverseRatio: 3.15, finalDrive: 4.35, driveSplitFront: 0.34,
    shiftTime: 0.10, drivetrainEff: 0.88,
    maxSteer: 0.56, steerRate: 4.4, brakeTorqueF: 3100, brakeTorqueR: 1800, handbrakeTorque: 4600,
    gripMul: 1.07, rearGrip: 0.86, tractionCap: 1.14, aeroDrag: 0.52, downforce: 0.45, rollingRes: 0.017, wheelInertia: 2.4,
  },
};

const NORD: CarDef = {
  id: 'nord', model: 'nord_73.glb', classKey: 'car.nord.class', nameKey: 'car.nord.name', descKey: 'car.nord.desc',
  drive: 'rwd', power: 225, weight: 1080,
  stats: { speed: 0.78, accel: 0.78, grip: 0.7, drift: 0.96 },
  // Steering wheel centre (0.36, 0.885, 0.02), backrest f ≈ -0.655, roof ≈ 1.29, cowl f ≈ 0.47.
  // Low coupé roof: eye ~0.085 m below the headliner and ~0.30 m above the long hood.
  // Mirror sits just behind the short windscreen header (glass header y ≈ 1.26 at z ≈ 0.08).
  views: { eye: [0.36, 1.185, -0.51], hood: [0.0, 0.975, 0.65], mirror: [0.0, 1.22, 0.08] },
  // Windscreen: canopy front stations z > 0.00 (roof header at f=0.005), belt at y ≈ 0.88.
  windshield: { clipZ: 0.0, clipY: 0.88, xMin: -0.44, xMax: 0.42, yMin: 1.00, yMax: 1.17, sightX: 0.34, sightY: 1.10, sightR: 0.14 },
  wipers: { sweep: [-56, 52] },
  liveries: [
    { id: 'ivoire', primary: [0.86, 0.82, 0.72], secondary: [0.04, 0.22, 0.14], rim: [0.74, 0.72, 0.66] },
    { id: 'noir', primary: [0.045, 0.05, 0.055], secondary: [0.85, 0.52, 0.08], rim: [0.72, 0.6, 0.26] },
    { id: 'vert', primary: [0.05, 0.24, 0.14], secondary: [0.9, 0.86, 0.74], rim: [0.88, 0.86, 0.8] },
  ],
  physics: {
    mass: 1080, wheelBase: 2.48, trackWidth: 1.52, wheelRadius: 0.32, restLength: 0.3, maxTravel: 0.14,
    springF: 31000, springR: 29000, damperF: 2800, damperR: 2500, arbF: 9000, arbR: 7000, comHeightOffset: 0,
    Ix: 1720, Iy: 1580, Iz: 435,
    idleRpm: 900, redline: 7000, shiftUp: 6500, shiftDown: 2900,
    torqueCurve: [[900, 128], [1800, 202], [2800, 265], [3800, 305], [4800, 330], [5800, 315], [6600, 250], [7100, 110]],
    turboBoost: 0.0, turboLag: 0.2,
    gears: [3.15, 2.0, 1.42, 1.08, 0.86], reverseRatio: 3.35, finalDrive: 4.1, driveSplitFront: 0,
    shiftTime: 0.12, drivetrainEff: 0.88,
    maxSteer: 0.59, steerRate: 4.4, brakeTorqueF: 2600, brakeTorqueR: 1700, handbrakeTorque: 4000,
    gripMul: 1.0, rearGrip: 0.95, tractionCap: 1.08, aeroDrag: 0.48, downforce: 0.15, rollingRes: 0.016, wheelInertia: 2.2,
  },
};

const VIF: CarDef = {
  id: 'vif', model: 'vif_s2.glb', classKey: 'car.vif.class', nameKey: 'car.vif.name', descKey: 'car.vif.desc',
  drive: 'fwd', power: 265, weight: 1050,
  stats: { speed: 0.8, accel: 0.84, grip: 0.82, drift: 0.58 },
  // Steering wheel centre (0.36, 0.892, 0.205), backrest f ≈ -0.495, roof ≈ 1.33, cowl f ≈ 0.865.
  // Eye ~0.085 m below the headliner and ~0.36 m above the hood.
  // Mirror sits just behind the windscreen header (ceiling ≈ 1.31–1.32 through z 0.0–0.35).
  views: { eye: [0.36, 1.225, -0.325], hood: [0.0, 0.97, 1.03], mirror: [0.0, 1.255, 0.29] },
  // Windscreen: canopy front stations z > 0.40 (roof header at f=0.405), belt at y ≈ 0.88.
  windshield: { clipZ: 0.40, clipY: 0.88, xMin: -0.45, xMax: 0.43, yMin: 1.01, yMax: 1.18, sightX: 0.34, sightY: 1.11, sightR: 0.14 },
  wipers: { sweep: [-58, 54] },
  liveries: [
    { id: 'rouge', primary: [0.74, 0.085, 0.04], secondary: [0.92, 0.9, 0.85], rim: [0.9, 0.88, 0.83] },
    { id: 'jaune', primary: [0.92, 0.62, 0.045], secondary: [0.05, 0.05, 0.055], rim: [0.14, 0.14, 0.15] },
    { id: 'blanc', primary: [0.88, 0.86, 0.8], secondary: [0.72, 0.07, 0.035], rim: [0.14, 0.14, 0.15] },
  ],
  physics: {
    mass: 1050, wheelBase: 2.5, trackWidth: 1.54, wheelRadius: 0.315, restLength: 0.29, maxTravel: 0.13,
    springF: 35000, springR: 27000, damperF: 3100, damperR: 2500, arbF: 13500, arbR: 12000, comHeightOffset: 0,
    Ix: 1580, Iy: 1480, Iz: 398,
    idleRpm: 950, redline: 7600, shiftUp: 7050, shiftDown: 3400,
    torqueCurve: [[1000, 150], [2000, 245], [3000, 335], [4000, 390], [5200, 382], [6200, 330], [7100, 250], [7700, 110]],
    turboBoost: 0.16, turboLag: 0.09,
    gears: [3.28, 2.12, 1.52, 1.16, 0.93, 0.77], reverseRatio: 3.15, finalDrive: 4.4, driveSplitFront: 1,
    shiftTime: 0.095, drivetrainEff: 0.88,
    maxSteer: 0.57, steerRate: 4.6, brakeTorqueF: 3000, brakeTorqueR: 1500, handbrakeTorque: 4300,
    gripMul: 1.07, rearGrip: 0.84, tractionCap: 1.04, aeroDrag: 0.5, downforce: 0.3, rollingRes: 0.017, wheelInertia: 2.2,
  },
};

export const CARS: Record<CarId, CarDef> = { aigle: AIGLE, nord: NORD, vif: VIF };
export const CAR_ORDER: CarId[] = ['aigle', 'nord', 'vif'];

const ENV_ALPINE: EnvDef = {
  sunDir: [-0.58, 0.29, 0.5], sunColor: [1.0, 0.68, 0.38], sunIntensity: 5.7,
  skyZenith: [0.065, 0.18, 0.44], skyHorizon: [1.0, 0.53, 0.25], skyGround: [0.27, 0.2, 0.16], sunGlow: [1.0, 0.55, 0.24],
  fogColor: [0.82, 0.55, 0.36], fogDensity: 0.0009, fogHeightFalloff: 0.012, fogBaseHeight: 6,
  ambientSky: [0.33, 0.45, 0.68], ambientGround: [0.32, 0.24, 0.16],
  cloudCoverage: 0.34, cloudSharpness: 0.42, stars: 0, exposure: 0.8, saturation: 1.1, contrast: 1.07, warmth: 0.12,
  wetness: 0.2, snowCover: 0, headlights: false, snowfall: 0, dustMotes: 0.45,
  grassTint: [0.36, 0.35, 0.13], terrainSnowLine: 0.86,
};

const ENV_FOREST: EnvDef = {
  sunDir: [0.38, 0.42, 0.6], sunColor: [1.0, 0.86, 0.66], sunIntensity: 3.4,
  skyZenith: [0.25, 0.38, 0.55], skyHorizon: [0.86, 0.8, 0.69], skyGround: [0.22, 0.25, 0.2], sunGlow: [1.0, 0.85, 0.62],
  fogColor: [0.68, 0.73, 0.68], fogDensity: 0.0042, fogHeightFalloff: 0.022, fogBaseHeight: 4,
  ambientSky: [0.48, 0.58, 0.68], ambientGround: [0.22, 0.24, 0.16],
  cloudCoverage: 0.2, cloudSharpness: 0.5, stars: 0, exposure: 0.86, saturation: 1.02, contrast: 1.04, warmth: -0.02,
  wetness: 0.34, snowCover: 0, headlights: false, snowfall: 0, dustMotes: 0.8,
  grassTint: [0.23, 0.32, 0.13], terrainSnowLine: 2,
};

const ENV_SNOW: EnvDef = {
  sunDir: [0.42, 0.17, -0.42], sunColor: [1.0, 0.58, 0.48], sunIntensity: 2.6,
  skyZenith: [0.025, 0.065, 0.17], skyHorizon: [0.55, 0.36, 0.47], skyGround: [0.2, 0.22, 0.32], sunGlow: [1.0, 0.5, 0.38],
  fogColor: [0.26, 0.34, 0.5], fogDensity: 0.0024, fogHeightFalloff: 0.018, fogBaseHeight: 5,
  ambientSky: [0.22, 0.32, 0.54], ambientGround: [0.28, 0.31, 0.42],
  cloudCoverage: 0.3, cloudSharpness: 0.55, stars: 0.9, exposure: 1.0, saturation: 1.04, contrast: 1.05, warmth: -0.08,
  wetness: 0.0, snowCover: 1.0, headlights: true, snowfall: 0.85, dustMotes: 0.2,
  grassTint: [0.5, 0.52, 0.55], terrainSnowLine: 0,
};

export const STAGES: Record<StageId, StageDef> = {
  alpine: {
    id: 'alpine', number: 1, nameKey: 'stage.alpine.name', shortKey: 'stage.alpine.short', descKey: 'stage.alpine.desc',
    surface: 'tarmac', lengthTarget: 3450, roadHalfWidth: 3.35, grip: 1.0, wetGrip: 0.9, icePatches: 0,
    seed: 0x51a1, terrain: { base: 62, macroAmp: 26, ridgeAmp: 44, hillFreq: 0.0021, rough: 3.0, outlandRise: 68 },
    trees: { pines: 460, birches: 70, dense: false, grass: 4200, rocks: 190 },
    env: ENV_ALPINE,
    benchmarks: { gold: 176, silver: 198, bronze: 224 },
  },
  forest: {
    id: 'forest', number: 2, nameKey: 'stage.forest.name', shortKey: 'stage.forest.short', descKey: 'stage.forest.desc',
    surface: 'gravel', lengthTarget: 3820, roadHalfWidth: 3.65, grip: 0.9, wetGrip: 0.86, icePatches: 0,
    seed: 0xf03e, terrain: { base: 8, macroAmp: 18, ridgeAmp: 20, hillFreq: 0.0031, rough: 2.2, outlandRise: 42 },
    trees: { pines: 1080, birches: 330, dense: true, grass: 6500, rocks: 150 },
    env: ENV_FOREST,
    benchmarks: { gold: 196, silver: 222, bronze: 250 },
  },
  snow: {
    id: 'snow', number: 3, nameKey: 'stage.snow.name', shortKey: 'stage.snow.short', descKey: 'stage.snow.desc',
    surface: 'snow', lengthTarget: 3280, roadHalfWidth: 3.4, grip: 0.6, wetGrip: 0.56, icePatches: 0.35,
    seed: 0x5f0a, terrain: { base: 8, macroAmp: 20, ridgeAmp: 38, hillFreq: 0.0026, rough: 2.5, outlandRise: 58 },
    trees: { pines: 640, birches: 0, dense: false, grass: 900, rocks: 110 },
    env: ENV_SNOW,
    benchmarks: { gold: 225, silver: 255, bronze: 290 },
  },
};

// Night variants of each circuit. Moonlight replaces the sun (cool, dim, still
// casting soft directional shadows), the sky drops to a deep blue with bright
// stars and a visible moon disc, ambient light drops hard, and every car runs
// headlights so the road stays readable. Snow cover, snowfall and surface
// wetness are inherited from the day environment.
// Values are linear HDR: because the ACES tonemap + 2.2 gamma lifts dark linear
// values a lot, night sky/ambient need to sit around 0.002–0.05 linear to read
// as a genuinely dark night once tone-mapped.
const ENV_ALPINE_NIGHT: EnvDef = {
  sunDir: [-0.34, 0.62, 0.44], sunColor: [0.55, 0.68, 1.0], sunIntensity: 0.42,
  skyZenith: [0.0025, 0.0045, 0.012], skyHorizon: [0.014, 0.022, 0.045], skyGround: [0.007, 0.009, 0.015], sunGlow: [0.1, 0.15, 0.28],
  fogColor: [0.012, 0.018, 0.036], fogDensity: 0.0012, fogHeightFalloff: 0.012, fogBaseHeight: 6,
  ambientSky: [0.028, 0.04, 0.075], ambientGround: [0.012, 0.015, 0.024],
  cloudCoverage: 0.24, cloudSharpness: 0.5, stars: 1.0, exposure: 1.02, saturation: 0.96, contrast: 1.08, warmth: -0.12,
  wetness: 0.24, snowCover: 0, headlights: true, snowfall: 0, dustMotes: 0,
  grassTint: [0.27, 0.3, 0.2], terrainSnowLine: 0.8,
};

const ENV_FOREST_NIGHT: EnvDef = {
  sunDir: [0.3, 0.52, 0.5], sunColor: [0.52, 0.66, 0.95], sunIntensity: 0.32,
  skyZenith: [0.002, 0.004, 0.01], skyHorizon: [0.012, 0.02, 0.035], skyGround: [0.006, 0.008, 0.011], sunGlow: [0.08, 0.12, 0.23],
  fogColor: [0.012, 0.018, 0.028], fogDensity: 0.0055, fogHeightFalloff: 0.024, fogBaseHeight: 4,
  ambientSky: [0.024, 0.034, 0.055], ambientGround: [0.009, 0.012, 0.011],
  cloudCoverage: 0.16, cloudSharpness: 0.5, stars: 0.85, exposure: 1.03, saturation: 0.93, contrast: 1.08, warmth: -0.1,
  wetness: 0.36, snowCover: 0, headlights: true, snowfall: 0, dustMotes: 0,
  grassTint: [0.16, 0.22, 0.16], terrainSnowLine: 2,
};

const ENV_SNOW_NIGHT: EnvDef = {
  sunDir: [0.35, 0.3, -0.36], sunColor: [0.5, 0.64, 1.0], sunIntensity: 0.3,
  skyZenith: [0.0015, 0.003, 0.009], skyHorizon: [0.01, 0.018, 0.038], skyGround: [0.007, 0.01, 0.02], sunGlow: [0.08, 0.12, 0.24],
  fogColor: [0.01, 0.016, 0.032], fogDensity: 0.0028, fogHeightFalloff: 0.018, fogBaseHeight: 5,
  ambientSky: [0.022, 0.034, 0.07], ambientGround: [0.016, 0.022, 0.04],
  cloudCoverage: 0.22, cloudSharpness: 0.55, stars: 1.0, exposure: 1.05, saturation: 0.98, contrast: 1.07, warmth: -0.12,
  wetness: 0, snowCover: 1.0, headlights: true, snowfall: 0.85, dustMotes: 0,
  grassTint: [0.5, 0.52, 0.55], terrainSnowLine: 0,
};

const NIGHT_ENV: Record<StageId, EnvDef> = {
  alpine: ENV_ALPINE_NIGHT,
  forest: ENV_FOREST_NIGHT,
  snow: ENV_SNOW_NIGHT,
};

/** Effective environment for a stage at the chosen time of day (day returns the canonical def.env). */
export function stageEnv(def: StageDef, timeOfDay: TimeOfDay = 'day'): EnvDef {
  return timeOfDay === 'night' ? NIGHT_ENV[def.id] : def.env;
}

export const STAGE_ORDER: StageId[] = ['alpine', 'forest', 'snow'];
/** Sector split positions as a fraction of the timed stage length. */
export const SPLIT_FRACTIONS = [0.25, 0.5, 0.75] as const;
export const DIFFICULTIES: DifficultyId[] = ['club', 'national', 'elite'];

export const DIFFICULTY_MEDAL: Record<DifficultyId, 'gold' | 'silver' | 'bronze'> = {
  club: 'bronze', national: 'silver', elite: 'gold',
};

export function formatTime(t: number | null | undefined, showSign = false): string {
  if (t == null || !isFinite(t)) return showSign ? '--:--.--' : '--:--.--';
  const neg = t < 0;
  const a = Math.abs(t);
  const m = Math.floor(a / 60);
  const s = Math.floor(a % 60);
  const cs = Math.floor((a - Math.floor(a)) * 100);
  const base = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  if (showSign) return `${neg ? '−' : '+'}${base}`;
  return base;
}

export function formatDelta(t: number): string {
  const sign = t < 0 ? '−' : '+';
  const a = Math.abs(t);
  if (a >= 60) {
    const m = Math.floor(a / 60), s = (a % 60).toFixed(1);
    return `${sign}${m}:${s.padStart(4, '0')}`;
  }
  return `${sign}${a.toFixed(2)}`;
}

export function formatDateStamp(): string {
  return 'SAISON 26';
}
