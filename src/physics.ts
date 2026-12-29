import {
  clamp, lerp, smoothstep, quatIdentity, quatMul, quatNorm, quatRotate, quatConj,
  v3add, v3sub, v3cross, v3dot, v3len, v3mul, type V3, type Quat,
} from './math';
import type { CarDef } from './config';
import type { CarTelemetry } from './types';
import { Track, makeLocateResult, makeSurfaceResult, type LocateResult, type Obstacle, type SurfaceResult } from './track';
import { valueNoise2 } from './noise';

export interface VehicleInput {
  throttle?: number;
  brake?: number;
  steer?: number; // -1 left .. +1 right
  handbrake?: number;
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export interface VehicleEvents {
  collision: number; // total impulse magnitude since last read
  collisionHard: number;
  landed: number; // landing impact velocity m/s
  shifted: number; // +1 up, -1 down, 0 none
  boostOff: number;
  reset: number;
  scrape: number;
  airborneStart: number;
}

interface TreeCache { x: number; z: number; r: number; }

const GRAVITY = 9.81;

/**
 * Frame conventions:
 * - `Vehicle.p` is the chassis frame origin, at the suspension hardpoint plane.
 *   At rest on flat ground it sits `wheelRadius + restLength - comp` above the
 *   road (roughly 0.52-0.55 m for the three cars).
 * - GLB car models use a ground-origin frame (tyre bottoms at y = 0, wheel
 *   centres at y = wheelRadius). `modelRideHeight()` is the offset between the
 *   two at static equilibrium; `Vehicle.visualPose()` / `modelPose()` convert
 *   physics poses into the model frame used by the renderer, cameras and lights.
 */
export function modelRideHeight(cfg: CarDef['physics']): number {
  const mg = cfg.mass * GRAVITY;
  // Per-axle static spring compression (preload balances the weight split).
  const compF = 0.25 * mg / cfg.springF;
  const compR = 0.25 * mg / cfg.springR;
  return cfg.wheelRadius + cfg.restLength - (compF + compR) * 0.5;
}

export function modelPose(p: V3, q: Quat, rideHeight: number): { p: V3; q: Quat } {
  const up = quatRotate(q, [0, 1, 0]);
  return {
    p: [p[0] - up[0] * rideHeight, p[1] - up[1] * rideHeight, p[2] - up[2] * rideHeight],
    q: [q[0], q[1], q[2], q[3]],
  };
}

export interface VisualPose {
  p: V3;        // model-root position in world space (ground-contact plane)
  q: Quat;
  travel: [number, number, number, number]; // per-wheel visual suspension travel along model +Y in GLB order (FL, FR, RL, RR), metres
}

// Combined-slip tire force curve (normalised so f(1) = 1).
const TIRE_B = 2.8, TIRE_C = 1.5, TIRE_E = 0.35;
function rawTire(s: number) {
  const bs = TIRE_B * s;
  return Math.sin(TIRE_C * Math.atan(bs - TIRE_E * (bs - Math.atan(bs))));
}
let TIRE_PEAK = 1;
{
  let best = 0, bestS = 1;
  for (let s = 0.1; s <= 2.5; s += 0.005) {
    const v = rawTire(s);
    if (v > best) { best = v; bestS = s; }
  }
  TIRE_PEAK = best;
  // Curve peak is ~1.0 at bestS; scale so exactly 1.0 at peak.
  void bestS;
}
const tireCurve = (s: number) => rawTire(s) / TIRE_PEAK;

const KAPPA_PEAK: Record<string, number> = { tarmac: 0.17, gravel: 0.225, snow: 0.165 };
const ALPHA_PEAK: Record<string, number> = { tarmac: 0.195, gravel: 0.205, snow: 0.185 };
const ROAD_MU: Record<string, number> = { tarmac: 1.2, gravel: 1.0, snow: 0.86 };

export class Vehicle {
  readonly car: CarDef;
  readonly cfg: CarDef['physics'];
  track: Track;

  // --- chassis state ---
  p: V3 = [0, 0, 0];
  v: V3 = [0, 0, 0];
  q: Quat = quatIdentity();
  w: V3 = [0, 0, 0];
  prevP: V3 = [0, 0, 0];
  prevQ: Quat = quatIdentity();

  // --- inputs / drivetrain ---
  autoTransmission = true;
  throttle = 0; brake = 0; steer = 0; handbrake = 0;
  gear = 1;
  rpm = 1000;
  boost = 0;
  shiftTimer = 0;
  shiftCooldown = 0;
  private autoReverseTimer = 0;
  private throttlePrev = 0;

  // --- wheels (FL, FR, RL, RR) ---
  readonly localX: number[];
  readonly localZ: number[];
  wheelOmega = [0, 0, 0, 0];
  wheelComp = [0, 0, 0, 0];
  /** Raw suspension compression in metres per wheel (negative = extended), FL/FR/RL/RR. */
  rawComp: [number, number, number, number] = [0, 0, 0, 0];
  private prevRawComp: [number, number, number, number] = [0, 0, 0, 0];
  wheelContact = [false, false, false, false];
  wheelSurface: SurfaceResult[] = [makeSurfaceResult(), makeSurfaceResult(), makeSurfaceResult(), makeSurfaceResult()];
  wheelContactPt: V3[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  wheelLoad = [0, 0, 0, 0];
  wheelSlip = [0, 0, 0, 0];
  wheelSlipLong = [0, 0, 0, 0];
  wheelSlipLat = [0, 0, 0, 0];
  wheelSlipRatio = [0, 0, 0, 0];
  wheelSkid = [0, 0, 0, 0];
  wheelForceLong = [0, 0, 0, 0];
  wheelForceLat = [0, 0, 0, 0];
  wheelRadius = 0.33;
  wheelSteerAngle = 0;

  /** Static suspension compression per axle (m) and mean nominal compression. */
  readonly rideCompF: number;
  readonly rideCompR: number;
  readonly rideCompNominal: number;
  /** Vertical distance from the physics chassis origin to the GLB ground-origin model root at static ride height. */
  readonly rideHeight: number;

  // --- telemetry / events ---
  hint = 0;
  s = 0;
  telemetry: CarTelemetry = this.makeTelemetry();
  events: VehicleEvents = { collision: 0, collisionHard: 0, landed: 0, shifted: 0, boostOff: 0, reset: 0, scrape: 0, airborneStart: 0 };
  private wasAirborne = false;
  private prevDrivenOmega = 0;
  private rolloverTimer = 0;
  private offroadTimer = 0;
  private loc: LocateResult = makeLocateResult();
  private tmpSurf: SurfaceResult = makeSurfaceResult();
  private tmpV: V3 = [0, 0, 0];
  private gLatSmooth = 0;
  private gLongSmooth = 0;
  private stepCount = 0;

  // obstacle spatial cache
  private obsBuckets = new Map<number, number[]>();
  private static OBS_CELL = 8;

  constructor(car: CarDef, track: Track) {
    this.car = car;
    this.cfg = car.physics;
    this.track = track;
    this.wheelRadius = this.cfg.wheelRadius;
    const tw = this.cfg.trackWidth / 2, wb = this.cfg.wheelBase / 2;
    this.localX = [-tw, tw, -tw, tw];
    this.localZ = [wb, wb, -wb, -wb];
    const mg = this.cfg.mass * GRAVITY;
    this.rideCompF = 0.25 * mg / this.cfg.springF;
    this.rideCompR = 0.25 * mg / this.cfg.springR;
    this.rideCompNominal = (this.rideCompF + this.rideCompR) * 0.5;
    this.rideHeight = this.cfg.wheelRadius + this.cfg.restLength - this.rideCompNominal;
    this.indexObstacles();
    this.resetToTrack(track, 8);
  }

  private makeTelemetry(): CarTelemetry {
    return {
      x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 0, speedAbs: 0, rpm: 1000, gear: 1,
      throttle: 0, brake: 0, steer: 0, handbrake: 0, airborne: false, onRoad: true, lateral: 0, s: 0, sampleIndex: 0,
      wheelSpin: [0, 0, 0, 0], wheelSteer: 0, wheelCompression: [0, 0, 0, 0], wheelSlip: [0, 0, 0, 0],
      wheelSurface: [0, 0, 0, 0], wheelX: [0, 0, 0, 0], wheelY: [0, 0, 0, 0], wheelZ: [0, 0, 0, 0],
      slipRear: 0, slipFront: 0, shifting: false, collision: 0, landed: 0, gLat: 0, gLong: 0, yawRate: 0,
    };
  }

  setTrack(track: Track) {
    this.track = track;
    this.indexObstacles();
    this.resetToTrack(track, 8);
  }

  private indexObstacles() {
    this.obsBuckets.clear();
    const cs = Vehicle.OBS_CELL;
    for (let i = 0; i < this.track.obstacles.length; i++) {
      const o = this.track.obstacles[i];
      const bx = Math.floor(o.x / cs), bz = Math.floor(o.z / cs);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const key = (bx + ox + 2048) * 4096 + (bz + oz + 2048);
        let arr = this.obsBuckets.get(key);
        if (!arr) { arr = []; this.obsBuckets.set(key, arr); }
        arr.push(i);
      }
    }
  }

  resetToTrack(track: Track = this.track, s?: number, lateral = 0) {
    this.track = track;
    const targetS = s ?? clamp(this.s, 6, track.length - 20);
    const c = {
      x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0,
    };
    track.centerAt(targetS, c);
    const yaw = Math.atan2(c.fx, c.fz);
    this.q = quatNorm(quatMul([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], quatIdentity()));
    this.p = [c.x + c.rx * lateral, c.y + this.cfg.wheelRadius + this.cfg.restLength - 0.03, c.z + c.rz * lateral];
    this.prevP = [...this.p] as V3;
    this.prevQ = [...this.q] as Quat;
    this.v = [0, 0, 0];
    this.w = [0, 0, 0];
    this.gear = 1;
    this.rpm = this.cfg.idleRpm;
    this.boost = 0;
    this.throttle = 0; this.brake = 0; this.steer = 0; this.handbrake = 0;
    this.shiftTimer = 0; this.shiftCooldown = 0; this.autoReverseTimer = 0;
    this.wheelOmega = [0, 0, 0, 0];
    this.wheelComp = [0, 0, 0, 0];
    this.rawComp = [0.03, 0.03, 0.03, 0.03]; this.prevRawComp = [0.03, 0.03, 0.03, 0.03];
    this.wheelContact = [false, false, false, false];
    this.s = targetS;
    this.hint = clamp(Math.floor(targetS), 0, track.samples.length - 1);
    this.rolloverTimer = 0; this.offroadTimer = 0;
    this.wasAirborne = false; this.gLatSmooth = 0; this.gLongSmooth = 0;
    this.events.reset++;
  }

  // -------------------------------------------------------------------------
  // Public tick: advances one fixed 120 Hz step (two 240 Hz substeps).
  // -------------------------------------------------------------------------
  fixedStep(input: VehicleInput, dt = 1 / 120) {
    this.prevP = [...this.p] as V3;
    this.prevQ = [...this.q] as Quat;
    this.prevRawComp[0] = this.rawComp[0]; this.prevRawComp[1] = this.rawComp[1];
    this.prevRawComp[2] = this.rawComp[2]; this.prevRawComp[3] = this.rawComp[3];
    const resetBefore = this.events.reset;
    const vx0 = this.v[0], vz0 = this.v[2];

    // Smooth pedal/steering inputs at the tick rate.
    const rateT = clamp(dt * 14, 0, 1);
    this.throttle += (clamp(input.throttle ?? 0, 0, 1) - this.throttle) * rateT;
    this.brake += (clamp(input.brake ?? 0, 0, 1) - this.brake) * clamp(dt * 12, 0, 1);
    this.handbrake = clamp(input.handbrake ?? 0, 0, 1);
    const targetSteer = clamp(input.steer ?? 0, -1, 1);
    const sRate = (Math.sign(targetSteer) !== Math.sign(this.steer) ? this.cfg.steerRate * 2.0 : this.cfg.steerRate);
    const ds = targetSteer - this.steer;
    this.steer += clamp(ds, -sRate * dt, sRate * dt);

    // Manual shift requests.
    if (!this.autoTransmission && this.shiftTimer <= 0) {
      if (input.shiftUp) this.manualShift(1);
      else if (input.shiftDown) this.manualShift(-1);
    }

    const sub = 2;
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this.substep(h);

    this.stepCount++;
    // Filtered body-frame accelerometer values (g).
    {
      const q = this.q;
      const ax = (this.v[0] - vx0) / dt, az = (this.v[2] - vz0) / dt;
      // Horizontal forward / right axes.
      const fx = 2 * (q[0] * q[2] + q[3] * q[1]);
      const fz = 1 - 2 * (q[0] * q[0] + q[1] * q[1]);
      const rx = 1 - 2 * (q[1] * q[1] + q[2] * q[2]);
      const rz = 2 * (q[1] * q[2] - q[3] * q[0]);
      const fl = Math.hypot(fx, fz) || 1, rl = Math.hypot(rx, rz) || 1;
      const longG = (ax * fx + az * fz) / fl / GRAVITY;
      const latG = (ax * rx + az * rz) / rl / GRAVITY;
      if (this.events.reset !== resetBefore) {
        this.gLongSmooth = 0; this.gLatSmooth = 0;
      } else {
        this.gLongSmooth += (clamp(longG, -2.2, 2.2) - this.gLongSmooth) * 0.22;
        this.gLatSmooth += (clamp(latG, -2.2, 2.2) - this.gLatSmooth) * 0.22;
      }
    }
    this.wasAirborne = this.telemetry.airborne;
    this.updateTelemetry(dt);
    this.throttlePrev = this.throttle;
  }

  private manualShift(dir: 1 | -1) {
    if (dir > 0) {
      if (this.gear === -1) { this.shiftTo(1, 1); }
      else if (this.gear < this.cfg.gears.length) this.shiftTo(this.gear + 1, 1);
    } else {
      if (this.gear === 1) {
        const fwd = v3dot(this.v, quatRotate(this.q, [0, 0, 1]));
        if (fwd < 2.0) this.shiftTo(-1, -1);
      } else if (this.gear > 1) this.shiftTo(this.gear - 1, -1);
    }
  }

  private shiftTo(newGear: number, dir: number) {
    if (newGear === this.gear) return;
    this.gear = newGear;
    this.shiftTimer = this.cfg.shiftTime;
    this.shiftCooldown = this.cfg.shiftTime + 0.12;
    this.events.shifted = dir;
  }

  private transmissionRatio() {
    const gr = this.gear === -1 ? -this.cfg.reverseRatio : this.cfg.gears[clamp(this.gear - 1, 0, this.cfg.gears.length - 1)];
    return gr * this.cfg.finalDrive;
  }

  private drivenMask(): [boolean, boolean, boolean, boolean] {
    if (this.car.drive === 'awd') return [true, true, true, true];
    if (this.car.drive === 'fwd') return [true, true, false, false];
    return [false, false, true, true];
  }

  private torqueAt(rpm: number): number {
    const curve = this.cfg.torqueCurve;
    if (rpm <= curve[0][0]) return curve[0][1];
    for (let i = 0; i < curve.length - 1; i++) {
      const a = curve[i], b = curve[i + 1];
      if (rpm <= b[0]) return lerp(a[1], b[1], (rpm - a[0]) / (b[0] - a[0]));
    }
    return curve[curve.length - 1][1];
  }

  // -------------------------------------------------------------------------
  // Core 240 Hz substep
  // -------------------------------------------------------------------------
  private substep(dt: number) {
    const cfg = this.cfg;
    const track = this.track;
    const q = this.q;
    const m = cfg.mass;
    const R = this.wheelRadius;

    // Body-frame axes in world space.
    const carFwd = quatRotate(q, [0, 0, 1]);
    const carUp = quatRotate(q, [0, 1, 0]);
    const carRight = quatRotate(q, [1, 0, 0]);
    const down: V3 = [-carUp[0], -carUp[1], -carUp[2]];

    const fwdSpeed = v3dot(this.v, carFwd);

    // Steering angle (speed sensitive, eager mid-speed rack).
    const sp = Math.abs(fwdSpeed);
    const steerFactor = 0.30 + 0.70 / (1 + Math.pow(sp / 16, 1.8));
    // Positive steering input means "turn right". In our right-handed world a
    // car facing +Z turns right by rotating the front wheels toward -X.
    const steerAngle = -this.steer * cfg.maxSteer * steerFactor;
    this.wheelSteerAngle = steerAngle;

    // ---- Engine / clutch / gearbox state ----
    const driven = this.drivenMask();
    let drivenOmegaSum = 0, drivenCount = 0;
    for (let i = 0; i < 4; i++) if (driven[i]) { drivenOmegaSum += this.wheelOmega[i]; drivenCount++; }
    const avgDrivenOmega = drivenOmegaSum / Math.max(1, drivenCount);
    const totalRatio = this.transmissionRatio();
    const wheelRpm = Math.abs(avgDrivenOmega * totalRatio) * 60 / (2 * Math.PI);
    const idle = cfg.idleRpm, redline = cfg.redline;
    const launchRpm = idle + 0.58 * (redline - idle);
    const lock = smoothstep(0.2 * launchRpm, 0.58 * launchRpm, wheelRpm);
    // In automatic reverse the brake pedal is the accelerator, so the engine must rev with it too.
    const revThrottle = this.autoTransmission && this.gear === -1 ? this.brake : this.throttle;
    const slipRpm = Math.max(idle + revThrottle * (launchRpm - idle), wheelRpm);
    const lockedRpm = Math.max(wheelRpm, idle * 0.92);
    const engineRpm = clamp(lerp(slipRpm, lockedRpm, lock), idle * 0.85, redline + 250);

    // Auto gearbox.
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    if (this.autoTransmission) {
      if (this.shiftTimer <= 0 && this.shiftCooldown <= 0) {
        if (this.gear === -1) {
          if (this.throttle > 0.15 && fwdSpeed > -0.9) this.shiftTo(1, 1);
          this.autoReverseTimer = 0;
        } else if (this.gear === 1 && this.brake > 0.5 && this.throttle < 0.1 && fwdSpeed < 0.9) {
          this.autoReverseTimer += dt;
          // Quick, crisp engagement once the car is basically stopped and the brake is held.
          if (this.autoReverseTimer > 0.16) { this.shiftTo(-1, -1); this.autoReverseTimer = 0; }
        } else {
          this.autoReverseTimer = 0;
          const anyContact = this.wheelContact[0] || this.wheelContact[1] || this.wheelContact[2] || this.wheelContact[3];
          const outRpm = Math.abs(fwdSpeed / R) * Math.abs(totalRatio) * 9.5493;
          if (fwdSpeed > 0.7 && engineRpm > cfg.shiftUp && outRpm > cfg.shiftUp * 0.7 && this.gear < cfg.gears.length && this.throttle > 0.12 && anyContact) {
            this.shiftTo(this.gear + 1, 1);
          } else if (fwdSpeed > 2.0 && this.gear > 1 && engineRpm < cfg.shiftDown && anyContact) {
            this.shiftTo(this.gear - 1, -1);
          } else if (fwdSpeed > 2.0 && engineRpm < cfg.shiftDown * 0.72 && this.gear > 1) {
            this.shiftTo(this.gear - 1, -1);
          }
        }
      }
    }
    this.rpm = engineRpm;

    const throttleDrive = this.autoTransmission && this.gear === -1 ? this.brake : this.throttle;
    const brakePedal = this.autoTransmission && this.gear === -1 ? this.throttle : this.brake;

    // Turbo.
    const boostTarget = throttleDrive > 0.3 && engineRpm > idle * 1.3 ? 1 : 0;
    const prevBoost = this.boost;
    this.boost += (boostTarget - this.boost) * clamp(dt / Math.max(0.05, cfg.turboLag), 0, 1);
    if (prevBoost > 0.45 && throttleDrive < 0.15 && cfg.turboBoost > 0) this.events.boostOff = Math.max(this.events.boostOff, prevBoost);

    // Net engine torque (Nm at crank).
    let engineTorque = 0;
    if (this.shiftTimer <= 0) {
      const wot = this.torqueAt(engineRpm) * (1 + cfg.turboBoost * this.boost);
      const engBrake = 14 + 20 * clamp(engineRpm / redline, 0, 1);
      engineTorque = throttleDrive * wot - (1 - throttleDrive) * engBrake;
      if (engineRpm > redline) engineTorque *= clamp(1 - (engineRpm - redline) / 140, 0, 1) * 0.4;
    }
    const clutchFactor = lerp(clamp(0.055 + throttleDrive * 0.56, 0.055, 0.62), 1, lock);
    // Traction control is applied per driven wheel below (torque is capped to
    // the current tyre load), which keeps launches clean on every surface.
    const totalWheelTorque = (this.shiftTimer > 0 ? 0 : engineTorque) * totalRatio * cfg.drivetrainEff * clutchFactor;

    // Torque share per wheel.
    const wheelDriveT: number[] = [0, 0, 0, 0];
    if (this.car.drive === 'awd') {
      wheelDriveT[0] = wheelDriveT[1] = totalWheelTorque * cfg.driveSplitFront * 0.5;
      wheelDriveT[2] = wheelDriveT[3] = totalWheelTorque * (1 - cfg.driveSplitFront) * 0.5;
    } else if (this.car.drive === 'fwd') {
      wheelDriveT[0] = wheelDriveT[1] = totalWheelTorque * 0.5;
    } else {
      wheelDriveT[2] = wheelDriveT[3] = totalWheelTorque * 0.5;
    }
    // Lightweight viscous limited-slip differentials keep an unloaded inside
    // wheel from stealing all the drive torque.
    if (driven[0] && driven[1]) {
      const t = clamp((this.wheelOmega[0] - this.wheelOmega[1]) * 16, -340, 340);
      wheelDriveT[0] -= t; wheelDriveT[1] += t;
    }
    if (driven[2] && driven[3]) {
      const t = clamp((this.wheelOmega[2] - this.wheelOmega[3]) * 20, -460, 460);
      wheelDriveT[2] -= t; wheelDriveT[3] += t;
    }

    // Accumulated forces / torques.
    const F: V3 = [0, -m * GRAVITY, 0];
    const T: V3 = [0, 0, 0];
    const addForce = (force: V3, point: V3) => {
      F[0] += force[0]; F[1] += force[1]; F[2] += force[2];
      const r = v3sub(point, this.p);
      const tq = v3cross(r, force);
      T[0] += tq[0]; T[1] += tq[1]; T[2] += tq[2];
    };

    // ---- Suspension raycasts ----
    const hp: V3[] = [];
    for (let i = 0; i < 4; i++) {
      hp.push(v3add(this.p, quatRotate(q, [this.localX[i], 0, this.localZ[i]])));
    }
    // Ray travels from the hardpoint to the ground: wheel radius + suspension length.
    const maxLen = cfg.restLength + R + cfg.maxTravel;
    const comps = [0, 0, 0, 0];
    const vDowns = [0, 0, 0, 0];
    const baseSusp = [0, 0, 0, 0];
    const bumpStopLen = 0.085;

    for (let i = 0; i < 4; i++) {
      const lx = this.localX[i], lz = this.localZ[i];
      hp[i] = v3add(this.p, quatRotate(q, [lx, 0, lz]));
      this.wheelContact[i] = false;
      this.wheelComp[i] = 0;
      this.wheelLoad[i] = 0;
      this.wheelSlip[i] = 0;
      const hit = this.raycast(hp[i], down, maxLen, i);
      if (hit) {
        const l = hit.t;
        const comp = cfg.restLength + R - l; // suspension compression (wheel centre is R above contact)
        comps[i] = comp;
        this.wheelComp[i] = clamp(comp / cfg.restLength, 0, 1.25);
        this.wheelContact[i] = true;
        this.wheelContactPt[i] = hit.point;
        // copy surface info
        const ws = this.wheelSurface[i], ts = this.tmpSurf;
        ws.h = ts.h; ws.nx = ts.nx; ws.ny = ts.ny; ws.nz = ts.nz; ws.zone = ts.zone; ws.gripMul = ts.gripMul;
        ws.ice = ts.ice; ws.sampleIndex = ts.sampleIndex; ws.lateral = ts.lateral; ws.s = ts.s;
        // downward velocity of the hardpoint
        const r = v3sub(hp[i], this.p);
        const vp = v3add(this.v, v3cross(this.w, r));
        const vDown = v3dot(vp, down);
        vDowns[i] = vDown;
        let fS = cfg.springF * 0; // placeholder for type clarity
        const k = i < 2 ? cfg.springF : cfg.springR;
        const c = i < 2 ? cfg.damperF : cfg.damperR;
        // Static weight distribution: FWD is nose-heavy, RWD rear-biased.
        const frontShare = this.car.drive === 'fwd' ? 0.62 : this.car.drive === 'rwd' ? 0.46 : 0.5;
        const axleShare = i < 2 ? frontShare / 2 : (1 - frontShare) / 2;
        const preload = (axleShare - 0.25) * m * GRAVITY;
        fS = k * Math.max(0, comp) + c * vDown + preload;
        if (comp > cfg.restLength - bumpStopLen) {
          const bump = comp - (cfg.restLength - bumpStopLen);
          fS += bump * k * 5;
        }
        baseSusp[i] = fS;
      } else {
        comps[i] = 0;
        baseSusp[i] = 0;
      }
      // Raw compression for the visual model (metres, clamped to the travel range).
      const raw = hit ? comps[i] : 0;
      this.rawComp[i] = clamp(raw, -cfg.maxTravel, cfg.restLength);
    }

    // Anti-roll bars + apply suspension forces.
    const suspF = [0, 0, 0, 0];
    for (let axle = 0; axle < 2; axle++) {
      const l = axle * 2, r = l + 1;
      const kArb = axle === 0 ? cfg.arbF : cfg.arbR;
      const diff = comps[l] - comps[r];
      let fl = baseSusp[l] + kArb * diff;
      let fr = baseSusp[r] - kArb * diff;
      if (!this.wheelContact[l]) fl = 0;
      if (!this.wheelContact[r]) fr = 0;
      suspF[l] = Math.max(0, Math.min(fl, m * GRAVITY * 4));
      suspF[r] = Math.max(0, Math.min(fr, m * GRAVITY * 4));
    }

    const fwdBase = this.projectOnPlane(carFwd, [0, 1, 0]); // chassis forward horizontal
    let frontSlipSum = 0, rearSlipSum = 0;

    for (let i = 0; i < 4; i++) {
      if (!this.wheelContact[i]) {
        this.wheelLoad[i] = 0;
        // free-spinning wheel
        const drag = 0.04 * this.wheelOmega[i];
        this.wheelOmega[i] += (wheelDriveT[i] - drag) / cfg.wheelInertia * dt;
        this.wheelOmega[i] = clamp(this.wheelOmega[i], -350, 350);
        continue;
      }
      const ws = this.wheelSurface[i];
      const n: V3 = [ws.nx, ws.ny, ws.nz];
      const cp = this.wheelContactPt[i];
      // Apply suspension force along contact normal.
      const Fsusp = suspF[i];
      this.wheelLoad[i] = Fsusp;
      addForce(v3mul(n, Fsusp), cp);

      // Wheel heading frame on the contact plane.
      const isFront = i < 2;
      const delta = isFront ? steerAngle : 0;
      const fProj = this.projectOnPlane(carFwd, n);
      const rProj = this.projectOnPlane(carRight, n);
      const cosD = Math.cos(delta), sinD = Math.sin(delta);
      const fw: V3 = [
        fProj[0] * cosD + rProj[0] * sinD,
        fProj[1] * cosD + rProj[1] * sinD,
        fProj[2] * cosD + rProj[2] * sinD,
      ];
      // normalize & re-orthogonalise
      const fl = v3len(fw) || 1;
      fw[0] /= fl; fw[1] /= fl; fw[2] /= fl;
      const rw = v3cross(n, fw);
      const rl = v3len(rw) || 1;
      rw[0] /= rl; rw[1] /= rl; rw[2] /= rl;

      // Contact velocity.
      const rvec = v3sub(cp, this.p);
      const vc = v3add(this.v, v3cross(this.w, rvec));
      const vLong = v3dot(vc, fw);
      const vLat = v3dot(vc, rw);

      const surfKind = track.def.surface;
      const denom = Math.max(Math.abs(vLong), 1.6);
      const kappa = clamp((this.wheelOmega[i] * R - vLong) / denom, -4, 4);
      const tanAlpha = clamp(vLat / (Math.abs(vLong) + 0.75), -4, 4);
      const kPeak = KAPPA_PEAK[surfKind];
      const aPeak = ALPHA_PEAK[surfKind];
      const sx = kappa / kPeak;
      const sy = tanAlpha / aPeak;
      const slipMag = Math.hypot(sx, sy);
      const curve = slipMag > 1e-6 ? tireCurve(slipMag) : 0;

      // Surface friction coefficient.
      const zoneGrip = ws.gripMul;
      let mu = ROAD_MU[surfKind] * track.def.grip * cfg.gripMul * zoneGrip;
      if (ws.zone === 0) {
        mu = ROAD_MU[surfKind] * track.def.grip * cfg.gripMul * zoneGrip;
      }
      const fzNom = (m * GRAVITY) / 4;
      const loadSens = clamp(1 - 0.045 * (Fsusp / fzNom - 1), 0.86, 1.06);
      const fMax = mu * loadSens * Fsusp;
      const Fmag = fMax * curve;

      let fLong = 0, fLat = 0;
      if (slipMag > 1e-6) {
        fLong = Fmag * (sx / slipMag);
        // Rear axle lateral grip is tuned per car so power-on slides are progressive
        // without weakening longitudinal traction or braking. Snow already has low grip,
        // so only part of the loose-tail bias is applied there to keep snow recoverable.
        const rearLat = i >= 2 ? 1 - (1 - cfg.rearGrip) * (surfKind === 'snow' ? 0.35 : 1) : 1;
        fLat = -Fmag * (sy / slipMag) * rearLat;
      }
      // Low-speed lateral damping when nearly stopped (keeps the car planted).
      const lowBlend = clamp(1 - Math.abs(vLong) / 2.0, 0, 1);
      if (lowBlend > 0) {
        // A gentle viscous component that suppresses parking-lot jitter.
        fLat += -vLat * 380 * lowBlend * clamp(Fsusp / fzNom, 0, 1.5);
      }

      // Apply lateral force slightly above the contact patch (roll-centre
      // approximation) so body roll stays expressive without lifting a wheel
      // at every corner; longitudinal forces still act at the ground.
      const latPoint: V3 = [cp[0] + n[0] * 0.2, cp[1] + n[1] * 0.2, cp[2] + n[2] * 0.2];
      const latForce: V3 = [rw[0] * fLat, rw[1] * fLat, rw[2] * fLat];
      addForce(latForce, latPoint);
      const longForce: V3 = [fw[0] * fLong, fw[1] * fLong, fw[2] * fLong];
      addForce(longForce, cp);

      this.wheelForceLong[i] = fLong;
      this.wheelForceLat[i] = fLat;
      this.wheelSlip[i] = slipMag;
      this.wheelSlipLong[i] = kappa;
      this.wheelSlipLat[i] = tanAlpha;
      this.wheelSlipRatio[i] = this.wheelOmega[i] * R / Math.max(1, Math.abs(vLong));
      this.wheelSkid[i] = clamp((Math.abs(sx) + Math.abs(sy) - 0.75) / 2.2, 0, 1) * clamp(Math.abs(vLong) / 3, 0, 1);
      if (isFront) frontSlipSum += this.wheelSlip[i]; else rearSlipSum += this.wheelSlip[i];

      // ---- Wheel spin update ----
      const isRear = i >= 2;
      const brakeAxle = isFront ? cfg.brakeTorqueF : cfg.brakeTorqueR;
      const brakeT = brakePedal * brakeAxle * 0.5;
      const hb = isRear ? this.handbrake * cfg.handbrakeTorque : 0;
      let omega = this.wheelOmega[i];
      const rollT = cfg.rollingRes * Fsusp * R * Math.sign(omega);
      // Traction control: cap drive torque at what this wheel's current load
      // can actually put down (plus a little headroom for slip).
      const capMu = ROAD_MU[surfKind] * track.def.grip * cfg.gripMul * ws.gripMul * loadSens;
      // Per-car headroom past peak grip: AWD/RWD can spin driven wheels up under power
      // (powerslides) while the FWD hot hatch keeps a tighter launch ceiling. On snow only
      // part of that slip headroom is used so wheelspin does not make the car unclimbable.
      const tcGrip = 1 + (cfg.tractionCap - 1) * (surfKind === 'snow' ? 0.15 : 1);
      const driveCap = capMu * Fsusp * R * tcGrip + 20;
      const appliedDrive = clamp(wheelDriveT[i], -driveCap, driveCap);
      // Reaction of longitudinal tire force.
      omega += (appliedDrive - fLong * R - rollT) / cfg.wheelInertia * dt;
      // Brakes: ABS holds the wheel near peak-slip under normal braking; the
      // handbrake locks the rear wheels outright.
      if (hb > 5) {
        const totalBrakeT = brakeT + hb;
        const dw = (totalBrakeT / cfg.wheelInertia) * dt;
        if (Math.abs(omega) <= dw) omega = 0;
        else omega -= Math.sign(omega) * dw;
      } else if (brakeT > 0) {
        const vAbs = Math.abs(vLong);
        const targetAbsOmega = vAbs > 0.35 ? (vAbs / R) * (1 - 0.9 * KAPPA_PEAK[surfKind]) : 0;
        const absCap = Math.max(0, (Math.abs(omega) - targetAbsOmega) * cfg.wheelInertia / dt);
        const applied = Math.min(brakeT, absCap);
        if (applied > 0) {
          const dw = (applied / cfg.wheelInertia) * dt;
          if (Math.abs(omega) <= dw) omega = 0;
          else omega -= Math.sign(omega) * dw;
        }
      }
      this.wheelOmega[i] = clamp(omega, -350, 350);
    }

    // ---- Aerodynamics ----
    const speed = v3len(this.v);
    if (speed > 0.5) {
      const drag = -cfg.aeroDrag * speed;
      F[0] += this.v[0] * drag; F[1] += this.v[1] * drag; F[2] += this.v[2] * drag;
      const df = -cfg.downforce * speed * speed;
      F[0] += carUp[0] * df; F[1] += carUp[1] * df; F[2] += carUp[2] * df;
    }

    // ---- Chassis corner contacts (rollovers, hard landings, bellies) ----
    const corners: V3[] = [
      [-0.82, -0.34, 1.45], [0.82, -0.34, 1.45], [-0.82, -0.34, -1.45], [0.82, -0.34, -1.45],
      [0, -0.36, 1.9], [0, -0.36, -1.9],
    ];
    for (const lc of corners) {
      const wp = v3add(this.p, quatRotate(q, lc));
      const surf = track.surfaceAt(wp[0], wp[2], this.hint, this.tmpSurf);
      const pen = surf.h + 0.05 - wp[1];
      if (pen > 0) {
        const r = v3sub(wp, this.p);
        const vp = v3add(this.v, v3cross(this.w, r));
        const vn = vp[0] * surf.nx + vp[1] * surf.ny + vp[2] * surf.nz;
        if (vn < 0) {
          const fn = Math.min(pen * 55000 - vn * 1700, m * GRAVITY * 5);
          if (fn > 0) {
            addForce([surf.nx * fn, surf.ny * fn, surf.nz * fn], wp);
            this.events.scrape = Math.max(this.events.scrape, Math.min(1, Math.abs(vn) / 6 + pen * 4));
          }
        }
      }
    }

    // ---- Integrate linear motion ----
    const a: V3 = [F[0] / m, F[1] / m, F[2] / m];
    this.v[0] += a[0] * dt; this.v[1] += a[1] * dt; this.v[2] += a[2] * dt;
    this.p[0] += this.v[0] * dt; this.p[1] += this.v[1] * dt; this.p[2] += this.v[2] * dt;

    // ---- Integrate angular motion ----
    const qc = quatConj(q);
    const tLocal = quatRotate(qc, T);
    const wLocal = quatRotate(qc, this.w);
    const ix = cfg.Ix, iy = cfg.Iy, iz = cfg.Iz;
    const Iw: V3 = [ix * wLocal[0], iy * wLocal[1], iz * wLocal[2]];
    const gyro = v3cross(wLocal, Iw);
    const alphaLocal: V3 = [
      (tLocal[0] - gyro[0]) / ix,
      (tLocal[1] - gyro[1]) / iy,
      (tLocal[2] - gyro[2]) / iz,
    ];
    const alphaWorld = quatRotate(q, alphaLocal);
    this.w[0] += alphaWorld[0] * dt; this.w[1] += alphaWorld[1] * dt; this.w[2] += alphaWorld[2] * dt;
    // Symplectic-ish damping at very low speeds prevents floating point drift.
    const wl = v3len(this.w);
    if (wl > 14) { const k = 14 / wl; this.w[0] *= k; this.w[1] *= k; this.w[2] *= k; }
    const dq = quatMul([this.w[0] * dt * 0.5, this.w[1] * dt * 0.5, this.w[2] * dt * 0.5, 0], this.q);
    this.q = quatNorm([this.q[0] + dq[0], this.q[1] + dq[1], this.q[2] + dq[2], this.q[3] + dq[3]]);

    // ---- World collisions & hint update ----
    this.resolveTrackCollisions(dt);
  }

  private projectOnPlane(vec: V3, n: V3): V3 {
    const d = v3dot(vec, n);
    const out: V3 = [vec[0] - n[0] * d, vec[1] - n[1] * d, vec[2] - n[2] * d];
    const l = v3len(out);
    if (l < 1e-5) return [0, 1, 0];
    return [out[0] / l, out[1] / l, out[2] / l];
  }

  // Raycast along a line against the road/terrain. Uses this.tmpSurf for the result.
  private raycast(origin: V3, dir: V3, maxLen: number, _wheel: number): { t: number; point: V3 } | null {
    const track = this.track;
    const step = 0.055;
    const hint = this.hint;
    let prevT = 0;
    const evalG = (t: number) => {
      const x = origin[0] + dir[0] * t, z = origin[2] + dir[2] * t;
      const y = origin[1] + dir[1] * t;
      const s = track.surfaceAt(x, z, hint, this.tmpSurf);
      return y - s.h;
    };
    let g0 = evalG(0);
    if (g0 <= 0) {
      return { t: 0, point: [...origin] as V3 };
    }
    for (let t = step; t <= maxLen + 1e-6; t += step) {
      const tt = Math.min(t, maxLen);
      const g = evalG(tt);
      if (g <= 0) {
        let lo = prevT, hi = tt;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) * 0.5;
          const gm = evalG(mid);
          if (gm > 0) lo = mid; else hi = mid;
        }
        const tHit = (lo + hi) * 0.5;
        const px = origin[0] + dir[0] * tHit, py = origin[1] + dir[1] * tHit, pz = origin[2] + dir[2] * tHit;
        // Final surface sample at contact (leaves this.tmpSurf valid).
        track.surfaceAt(px, pz, hint, this.tmpSurf);
        return { t: tHit, point: [px, py, pz] };
      }
      prevT = tt;
      if (tt >= maxLen) break;
    }
    return null;
  }

  // Apply an impulse at a world point.
  private applyImpulse(J: V3, r: V3) {
    const m = this.cfg.mass;
    this.v[0] += J[0] / m; this.v[1] += J[1] / m; this.v[2] += J[2] / m;
    const tq = v3cross(r, J);
    const qc = quatConj(this.q);
    const tl = quatRotate(qc, tq);
    tl[0] /= this.cfg.Ix; tl[1] /= this.cfg.Iy; tl[2] /= this.cfg.Iz;
    const aw = quatRotate(this.q, tl);
    this.w[0] += aw[0]; this.w[1] += aw[1]; this.w[2] += aw[2];
  }

  // Inverse inertia applied to a world torque.
  private invInertia(tq: V3): V3 {
    const qc = quatConj(this.q);
    const tl = quatRotate(qc, tq);
    tl[0] /= this.cfg.Ix; tl[1] /= this.cfg.Iy; tl[2] /= this.cfg.Iz;
    return quatRotate(this.q, tl);
  }

  private resolveTrackCollisions(dt: number) {
    const track = this.track;
    const loc = track.locate(this.p[0], this.p[2], this.hint, this.loc);
    this.hint = loc.i0;
    this.s = loc.s;
    const m = this.cfg.mass;
    const hw = loc.halfWidth;
    const lim = hw + 0.16; // barrier sits just beyond the road edge; body half width accounted for
    const pad = 0.38; // effective chassis half-width margin

    // Guardrails / walls / fences.
    const s0 = track.samples[loc.i0], s1 = track.samples[loc.i1];
    const bL = s0.barrierL || s1.barrierL;
    const bR = s0.barrierR || s1.barrierR;
    if (bL && loc.lateral < -lim + pad) {
      this.collideWall(loc, 1, -lim + pad - loc.lateral, dt);
    } else if (bR && loc.lateral > lim - pad) {
      this.collideWall(loc, -1, loc.lateral - (lim - pad), dt);
    }

    // Obstacles (trees, boulders).
    const cs = Vehicle.OBS_CELL;
    const bx = Math.floor(this.p[0] / cs), bz = Math.floor(this.p[2] / cs);
    const key = (bx + 2048) * 4096 + (bz + 2048);
    const list = this.obsBuckets.get(key);
    if (list) {
      for (const oi of list) {
        const o: Obstacle = track.obstacles[oi];
        if (this.p[1] > o.y + o.height) continue;
        const dx = this.p[0] - o.x, dz = this.p[2] - o.z;
        const dist = Math.hypot(dx, dz);
        const minD = o.radius + 0.88;
        if (dist < minD && dist > 1e-4) {
          const nx = dx / dist, nz = dz / dist;
          const pen = minD - dist;
          this.p[0] += nx * pen; this.p[2] += nz * pen;
          const cp: V3 = [o.x + nx * o.radius, Math.max(this.p[1] - 0.15, o.y + 0.2), o.z + nz * o.radius];
          this.collidePlane([nx, 0, nz], cp, 0.22, 0.3);
        }
      }
    }

    // Off-road / rollover auto recovery.
    const al = Math.abs(loc.lateral);
    if (al > hw + 15 || this.p[1] < track.heightAt(this.p[0], this.p[2]) - 3.5) {
      this.offroadTimer += dt;
      if (this.offroadTimer > 0.45) {
        this.resetToTrack(track, this.s, 0);
        return;
      }
    } else this.offroadTimer = 0;

    // Rollover / stuck check.
    const upY = quatRotate(this.q, [0, 1, 0])[1];
    if (upY < 0.15 && v3len(this.v) < 3.5) {
      this.rolloverTimer += dt;
      if (this.rolloverTimer > 0.9) {
        this.resetToTrack(track, this.s, 0);
        return;
      }
    } else this.rolloverTimer = Math.max(0, this.rolloverTimer - dt * 2);

    // Fell through the world safety net.
    if (!isFinite(this.p[0] + this.p[1] + this.p[2] + this.v[0] + this.v[1] + this.v[2])) {
      this.resetToTrack(track, 8, 0);
    }
    void m;
  }

  private collideWall(loc: LocateResult, pushSign: number, penetration: number, _dt: number) {
    // Wall normal points back toward the road centre.
    const nx = loc.cx * pushSign, nz = loc.cz * pushSign;
    const n: V3 = [nx, 0, nz];
    this.p[0] += nx * penetration;
    this.p[2] += nz * penetration;
    const cp: V3 = [this.p[0] - nx * 0.92, this.p[1] - 0.16, this.p[2] - nz * 0.92];
    this.collidePlane(n, cp, 0.16, 0.32);
  }

  private collidePlane(n: V3, cp: V3, restitution: number, friction: number) {
    const r = v3sub(cp, this.p);
    const vc = v3add(this.v, v3cross(this.w, r));
    const vn = v3dot(vc, n);
    if (vn < 0) {
      const rn = v3cross(r, n);
      const invIrn = this.invInertia(rn);
      const k = 1 / this.cfg.mass + v3dot(v3cross(invIrn, r), n);
      const jn = -(1 + restitution) * vn / Math.max(1e-6, k);
      this.applyImpulse(v3mul(n, jn), r);
      // Coulomb friction along the contact tangent.
      const vc2 = v3add(this.v, v3cross(this.w, r));
      const vt = v3sub(vc2, v3mul(n, v3dot(vc2, n)));
      const vtl = v3len(vt);
      if (vtl > 1e-4) {
        const t = v3mul(vt, -1 / vtl);
        const rt = v3cross(r, t);
        const invIrt = this.invInertia(rt);
        const kt = 1 / this.cfg.mass + v3dot(v3cross(invIrt, r), t);
        const jt = clamp(vtl / Math.max(1e-6, kt), 0, friction * jn);
        this.applyImpulse(v3mul(t, jt), r);
      }
      this.events.collision += jn;
      if (jn > 1800) this.events.collisionHard = Math.max(this.events.collisionHard, jn);
    }
  }

  // -------------------------------------------------------------------------
  // Telemetry
  // -------------------------------------------------------------------------
  private updateTelemetry(dt: number) {
    const t = this.telemetry;
    t.x = this.p[0]; t.y = this.p[1]; t.z = this.p[2];
    t.qx = this.q[0]; t.qy = this.q[1]; t.qz = this.q[2]; t.qw = this.q[3];
    const carFwd = quatRotate(this.q, [0, 0, 1]);
    const carUp = quatRotate(this.q, [0, 1, 0]);
    const fwdH: V3 = [carFwd[0], 0, carFwd[2]];
    const fl = Math.hypot(fwdH[0], fwdH[2]) || 1;
    fwdH[0] /= fl; fwdH[2] /= fl;
    t.speed = v3dot(this.v, carFwd);
    t.speedAbs = Math.abs(t.speed);
    t.rpm = this.rpm;
    t.gear = this.gear;
    t.throttle = this.throttle;
    t.brake = this.brake;
    t.steer = this.steer;
    t.handbrake = this.handbrake;
    const anyContact = this.wheelContact[0] || this.wheelContact[1] || this.wheelContact[2] || this.wheelContact[3];
    t.airborne = !anyContact;
    const loc = this.track.locate(this.p[0], this.p[2], this.hint, this.loc);
    t.sampleIndex = loc.i0;
    t.s = loc.s;
    t.lateral = loc.lateral;
    t.onRoad = Math.abs(loc.lateral) < loc.halfWidth + 0.4;
    t.wheelSteer = this.wheelSteerAngle;
    t.shifting = this.shiftTimer > 0;
    for (let i = 0; i < 4; i++) {
      t.wheelSpin[i] = this.wheelOmega[i];
      t.wheelCompression[i] = clamp(this.wheelComp[i], 0, 1);
      t.wheelSlip[i] = this.wheelSlip[i];
      t.wheelSurface[i] = this.wheelSurface[i].zone;
      if (this.wheelContact[i]) {
        const cp = this.wheelContactPt[i];
        const n = [this.wheelSurface[i].nx, this.wheelSurface[i].ny, this.wheelSurface[i].nz] as V3;
        const wc: V3 = [cp[0] + n[0] * this.wheelRadius, cp[1] + n[1] * this.wheelRadius, cp[2] + n[2] * this.wheelRadius];
        t.wheelX[i] = wc[0]; t.wheelY[i] = wc[1]; t.wheelZ[i] = wc[2];
      } else {
        t.wheelX[i] = this.wheelContactPt[i][0]; t.wheelY[i] = this.wheelContactPt[i][1]; t.wheelZ[i] = this.wheelContactPt[i][2];
      }
    }
    t.slipFront = (this.wheelSlip[0] + this.wheelSlip[1]) * 0.5;
    t.slipRear = (this.wheelSlip[2] + this.wheelSlip[3]) * 0.5;
    t.landed = this.events.landed;
    t.collision = this.events.collision;
    t.yawRate = v3dot(this.w, carUp);

    // Accelerometer values are captured in fixedStep().
    t.gLat = this.gLatSmooth;
    t.gLong = this.gLongSmooth;

    // Landing event: became airborne then touched down.
    if (this.wasAirborne && anyContact) {
      const impact = Math.abs(v3dot(this.v, carUp));
      // Vertical speed at touchdown is approximated from hardpoint compression velocity.
      const landing = Math.max(impact, Math.max(...this.wheelComp.map(c => c * 4)));
      this.events.landed = Math.max(this.events.landed, landing);
      t.landed = this.events.landed;
    }
    void dt;
  }

  // Rendering interpolation.
  interpolated(alpha: number): { p: V3; q: Quat } {
    const p: V3 = [
      lerp(this.prevP[0], this.p[0], alpha),
      lerp(this.prevP[1], this.p[1], alpha),
      lerp(this.prevP[2], this.p[2], alpha),
    ];
    // nlerp is fine for tiny per-step rotations
    const a = this.prevQ, b = this.q;
    let [bx, by, bz, bw] = b;
    let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
    if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
    let q: Quat;
    if (dot > 0.9995) {
      q = quatNorm([lerp(a[0], bx, alpha), lerp(a[1], by, alpha), lerp(a[2], bz, alpha), lerp(a[3], bw, alpha)]);
    } else {
      const ang = Math.acos(clamp(dot, -1, 1));
      const s = Math.sin(ang);
      const wa = Math.sin((1 - alpha) * ang) / s, wb = Math.sin(alpha * ang) / s;
      q = [a[0] * wa + bx * wb, a[1] * wa + by * wb, a[2] * wa + bz * wb, a[3] * wa + bw * wb];
    }
    return { p, q };
  }

  /**
   * Render pose in the GLB model frame: root origin on the ground-contact plane
   * (tyre bottoms at y = 0) plus per-wheel visual suspension travel (model +Y).
   * The body follows physics heave/pitch/roll through `p`/`q`; each wheel's
   * travel (`rawComp - nominal static compression`) keeps tyres on their own
   * contact patch under braking/cornering and lets them droop when airborne.
   */
  visualPose(alpha = 1): VisualPose {
    alpha = clamp(alpha, 0, 1);
    const pose = this.interpolated(alpha);
    const m = modelPose(pose.p, pose.q, this.rideHeight);
    const travel: [number, number, number, number] = [0, 0, 0, 0];
    // Physics wheels are [FL(-X), FR(+X), RL(-X), RR(+X)]; GLB wheels/parts are
    // [FL(+X), FR(-X), RL(+X), RR(-X)], so permute physics [1, 0, 3, 2].
    const map = [1, 0, 3, 2];
    for (let g = 0; g < 4; g++) {
      const i = map[g];
      const comp = lerp(this.prevRawComp[i], this.rawComp[i], alpha);
      travel[g] = clamp(comp - this.rideCompNominal, -this.cfg.maxTravel, this.cfg.restLength - this.rideCompNominal);
    }
    return { p: m.p, q: m.q, travel };
  }

  // Consume transient events (audio, HUD, particles).
  consumeEvents(): VehicleEvents {
    const e = this.events;
    const copy = { ...e };
    e.collision = 0; e.collisionHard = 0; e.landed = 0; e.shifted = 0; e.boostOff = 0; e.scrape = 0; e.reset = 0;
    return copy;
  }
}
