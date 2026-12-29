import {
  m4perspective, m4lookAt, m4mul, m4invert, v3add, v3sub, v3mul, v3norm, v3cross, v3dot,
  quatRotate, clamp, lerp, type V3, type Quat, type Mat4,
} from '../math';
import { makeSurfaceResult, type Track } from '../track';
import type { CarTelemetry } from '../types';
import type { CarViews } from '../config';
import { valueNoise2 } from '../noise';

/** Fallback first-person anchors (model space); cars supply their own via `CarDef.views`. */
export const DEFAULT_CAR_VIEWS: CarViews = { eye: [0.36, 1.13, -0.12], hood: [0.0, 0.98, 0.9], mirror: [0.0, 1.24, 0.1] };

export interface CameraState {
  pos: V3;
  forward: V3;
  right: V3;
  up: V3;
  fovY: number; // radians
  near: number;
  far: number;
  view: Mat4;
  proj: Mat4;
  viewProj: Mat4;
  invViewProj: Mat4;
}

export function buildCamera(pos: V3, forwardIn: V3, upHint: V3, fovYDeg: number, aspect: number, near = 0.12, far = 1700): CameraState {
  const forward = v3norm(forwardIn);
  let right = v3cross(upHint, forward);
  if (Math.hypot(right[0], right[1], right[2]) < 1e-4) right = v3cross([0, 0, 1], forward);
  right = v3norm(right);
  const up = v3norm(v3cross(forward, right));
  const view = m4lookAt(pos, v3add(pos, forward), up);
  const fovY = (fovYDeg * Math.PI) / 180;
  const proj = m4perspective(fovY, aspect, near, far);
  const viewProj = m4mul(proj, view);
  return { pos, forward, right, up, fovY, near, far, view, proj, viewProj, invViewProj: m4invert(viewProj) };
}

export type CameraMode = 'chase' | 'hood' | 'cockpit';

/**
 * Rear-view camera for the interior mirror: sits at the mirror glass centre and looks
 * straight back along the car (slightly downward to keep the road in frame). The mirror
 * shader flips the sampled image horizontally so it reads like a real rear-view mirror.
 */
export function buildMirrorCamera(car: { p: V3; q: Quat }, anchor: V3, aspect: number): CameraState {
  const carFwd = quatRotate(car.q, [0, 0, 1]);
  const carUp = quatRotate(car.q, [0, 1, 0]);
  const off = quatRotate(car.q, anchor);
  const pos: V3 = [car.p[0] + off[0], car.p[1] + off[1], car.p[2] + off[2]];
  const look = v3norm([
    -carFwd[0] - carUp[0] * 0.045,
    -carFwd[1] - carUp[1] * 0.045,
    -carFwd[2] - carUp[2] * 0.045,
  ]);
  return buildCamera(pos, look, carUp, 26, aspect, 0.15, 650);
}

export class DrivingCamera {
  mode: CameraMode = 'chase';
  private chasePos: V3 = [0, 0, 0];
  private chaseLook: V3 = [0, 0, 0];
  private shake = 0;
  private shakeT = 0;
  private initialized = false;
  private lastReset = 0;
  private smoothUp: V3 = [0, 1, 0];
  private fpUp: V3 = [0, 1, 0];
  private fpInit = false;
  private lastMode: CameraMode = 'chase';
  /** Smoothed driving-energy term for the livelier steering/acceleration/slide camera shake. */
  private dyn = 0;
  private surf = makeSurfaceResult();
  baseFov = 62;
  shakeAmount = 1;

  reset() {
    this.initialized = false;
    this.fpInit = false;
    this.shake = 0;
    this.dyn = 0;
  }

  cycle() {
    this.mode = this.mode === 'chase' ? 'hood' : this.mode === 'hood' ? 'cockpit' : 'chase';
    this.fpInit = false;
    return this.mode;
  }

  /**
   * `car.p/q` is the model-frame pose (see `Vehicle.visualPose`): the GLB origin sits on the
   * ground-contact plane, so local camera anchors use model space directly.
   *
   * First-person views (`hood` / `cockpit`) use a stabilised mount: the position and fixed
   * forward aim follow the car's heading and the road plane, never steering input or body
   * roll/pitch. The camera therefore stays planted in the cabin/hood and looks straight
   * ahead while the car turns underneath it; deliberate shake is layered on afterwards.
   */
  update(dt: number, car: { p: V3; q: Quat }, tel: CarTelemetry, track: Track, collisionImpulse: number, landing: number, aspect: number, views: CarViews = DEFAULT_CAR_VIEWS): CameraState {
    const q = car.q;
    const carFwd = quatRotate(q, [0, 0, 1]);
    const carUp = quatRotate(q, [0, 1, 0]);
    const speedNorm = clamp(tel.speedAbs / 42, 0, 1.25);
    const surfaceRough = tel.onRoad ? (track.def.surface === 'tarmac' ? 0.25 : 0.7) : 1.0;
    const speedShake = speedNorm * 0.018 * surfaceRough;
    this.shake = Math.min(1.6, this.shake * Math.exp(-dt * 5.5) + Math.min(1.2, collisionImpulse / 3500) + Math.min(0.8, landing * 0.22));
    // Driving-energy shake: steering load, acceleration/braking, rear/front slip and handbrake.
    // Fast attack, gentler release; `shakeAmount` still scales everything (0 = off).
    const slipDrive = Math.max(tel.slipRear, tel.slipFront * 0.72);
    const dynRaw = clamp(
      Math.abs(tel.gLat) * 0.42 +
      Math.abs(tel.gLong) * 0.24 +
      clamp((slipDrive - 0.35) / 1.45, 0, 1.25) * 0.46 +
      Math.abs(tel.steer) * Math.min(1, tel.speedAbs / 15) * 0.12,
      0, 1.5,
    );
    this.dyn += (dynRaw - this.dyn) * (1 - Math.exp(-dt * (dynRaw > this.dyn ? 9 : 4.0)));
    this.shakeT += dt;
    const sh = (freq: number) => [
      (valueNoise2(this.shakeT * freq, 1.3, 11) - 0.5) * 2,
      (valueNoise2(this.shakeT * freq, 7.7, 23) - 0.5) * 2,
      (valueNoise2(this.shakeT * freq, 13.1, 37) - 0.5) * 2,
    ] as V3;

    if (tel.sampleIndex < this.lastReset - 30 || tel.sampleIndex > this.lastReset + 8000) {
      this.initialized = false;
      this.fpInit = false;
    }
    this.lastReset = tel.sampleIndex;

    if (this.mode === 'hood' || this.mode === 'cockpit') {
      const cockpit = this.mode === 'cockpit';
      const anchor = cockpit ? views.eye : views.hood;
      const modelModeChanged = this.lastMode !== this.mode;
      this.lastMode = this.mode;

      // Heading follows the car; the up reference follows the road, not suspension roll/pitch.
      let heading: V3 = [carFwd[0], 0, carFwd[2]];
      const hl = Math.hypot(heading[0], heading[2]);
      heading = hl > 1e-4 ? [heading[0] / hl, 0, heading[2] / hl] : [0, 0, 1];
      const road = track.surfaceAt(car.p[0], car.p[2], tel.sampleIndex, this.surf);
      let targetUp: V3 = [road.nx, road.ny, road.nz];
      const ul = Math.hypot(targetUp[0], targetUp[1], targetUp[2]);
      targetUp = ul > 1e-4 && targetUp[1] > 0.25 ? [targetUp[0] / ul, targetUp[1] / ul, targetUp[2] / ul] : [0, 1, 0];
      if (!this.fpInit || modelModeChanged) {
        this.fpUp = [...targetUp] as V3;
        this.fpInit = true;
      } else {
        const kUp = 1 - Math.exp(-dt * 9);
        this.fpUp[0] = lerp(this.fpUp[0], targetUp[0], kUp);
        this.fpUp[1] = lerp(this.fpUp[1], targetUp[1], kUp);
        this.fpUp[2] = lerp(this.fpUp[2], targetUp[2], kUp);
        this.fpUp = v3norm(this.fpUp);
      }
      const up: V3 = this.fpUp;
      // Forward is the car heading projected on the stabilised road plane; fixed micro-pitch only.
      let fwd = v3sub(heading, v3mul(up, v3dot(heading, up)));
      const fl = Math.hypot(fwd[0], fwd[1], fwd[2]);
      fwd = fl > 1e-4 ? [fwd[0] / fl, fwd[1] / fl, fwd[2] / fl] : heading;
      const left = v3norm(v3cross(up, fwd));
      const pos: V3 = [
        car.p[0] + left[0] * anchor[0] + up[0] * anchor[1] + fwd[0] * anchor[2],
        car.p[1] + left[1] * anchor[0] + up[1] * anchor[1] + fwd[1] * anchor[2],
        car.p[2] + left[2] * anchor[0] + up[2] * anchor[1] + fwd[2] * anchor[2],
      ];

      const firstPersonScale = cockpit ? 0.55 : 0.75;
      const shakeAmp = (speedShake + this.shake * 0.085 + this.dyn * 0.012) * this.shakeAmount * firstPersonScale;
      const rotAmp = (this.shake * 0.028 + this.dyn * 0.0055) * this.shakeAmount * (cockpit ? 0.85 : 1);
      const sp = sh(cockpit ? 28 : 24);
      const sr = sh(cockpit ? 15 : 13);
      pos[0] += left[0] * sp[0] * shakeAmp + up[0] * sp[1] * shakeAmp * 0.75 + fwd[0] * sp[2] * shakeAmp;
      pos[1] += left[1] * sp[0] * shakeAmp + up[1] * sp[1] * shakeAmp * 0.75 + fwd[1] * sp[2] * shakeAmp;
      pos[2] += left[2] * sp[0] * shakeAmp + up[2] * sp[1] * shakeAmp * 0.75 + fwd[2] * sp[2] * shakeAmp;
      // Fixed aim (tiny constant downward pitch), with only a small rotational jitter from shake.
      const pitch = -0.0045;
      const lookDir: V3 = [
        fwd[0] + up[0] * (pitch + sr[1] * rotAmp) + left[0] * sr[0] * rotAmp,
        fwd[1] + up[1] * (pitch + sr[1] * rotAmp) + left[1] * sr[0] * rotAmp,
        fwd[2] + up[2] * (pitch + sr[1] * rotAmp) + left[2] * sr[0] * rotAmp,
      ];
      const upHint: V3 = [
        up[0] + left[0] * sr[2] * rotAmp * 0.7,
        up[1] + left[1] * sr[2] * rotAmp * 0.7,
        up[2] + left[2] * sr[2] * rotAmp * 0.7,
      ];
      const fovKick = this.dyn * (cockpit ? 0.6 : 0.9) * this.shakeAmount;
      const fov = cockpit
        ? this.baseFov + 2 + speedNorm * 8 + fovKick
        : this.baseFov + 6 + speedNorm * 12 + fovKick;
      return buildCamera(pos, lookDir, upHint, fov, aspect, cockpit ? 0.03 : 0.08, 1700);
    }
    this.lastMode = this.mode;

    // ---- Chase camera ----
    // Use a blend of body heading and actual velocity heading so slides look dramatic.
    const velDir = tel.speedAbs > 2 ? v3norm([tel.speed * carFwd[0], 0, tel.speed * carFwd[2]]) : [0, 0, 0] as V3;
    void velDir;
    const flatFwd = v3norm([carFwd[0], 0, carFwd[2]]);
    const dist = 5.9 + speedNorm * 1.2;
    const desired = v3add(car.p, v3add(v3mul(flatFwd, -dist), [0, 2.25 + speedNorm * 0.25, 0]));
    const lookTarget = v3add(car.p, v3add(v3mul(flatFwd, 2.6), [0, 0.95, 0]));
    if (!this.initialized) {
      this.chasePos = [...desired] as V3;
      this.chaseLook = [...lookTarget] as V3;
      this.smoothUp = [0, 1, 0];
      this.initialized = true;
    }
    const kPos = 1 - Math.exp(-dt * 7.5);
    const kLook = 1 - Math.exp(-dt * 9.0);
    this.chasePos[0] = lerp(this.chasePos[0], desired[0], kPos);
    this.chasePos[1] = lerp(this.chasePos[1], desired[1], kPos);
    this.chasePos[2] = lerp(this.chasePos[2], desired[2], kPos);
    // never get left too far behind on a jump / reset
    const lag = Math.hypot(this.chasePos[0] - desired[0], this.chasePos[2] - desired[2]);
    if (lag > 14) { this.chasePos = [...desired] as V3; }
    this.chaseLook[0] = lerp(this.chaseLook[0], lookTarget[0], kLook);
    this.chaseLook[1] = lerp(this.chaseLook[1], lookTarget[1], kLook);
    this.chaseLook[2] = lerp(this.chaseLook[2], lookTarget[2], kLook);

    // Keep the camera above the ground.
    const surf = track.surfaceAt(this.chasePos[0], this.chasePos[2], tel.sampleIndex, {
      h: 0, nx: 0, ny: 1, nz: 0, zone: 0, gripMul: 1, ice: 0, sampleIndex: 0, lateral: 0, s: 0,
    });
    const minY = surf.h + 0.75;
    if (this.chasePos[1] < minY) this.chasePos[1] = minY;
    const lookSurf = track.surfaceAt(this.chaseLook[0], this.chaseLook[2], tel.sampleIndex, {
      h: 0, nx: 0, ny: 1, nz: 0, zone: 0, gripMul: 1, ice: 0, sampleIndex: 0, lateral: 0, s: 0,
    });
    if (this.chaseLook[1] < lookSurf.h + 0.5) this.chaseLook[1] = lookSurf.h + 0.5;

    const toLook = v3sub(this.chaseLook, this.chasePos);
    let lookDir = v3norm(toLook);
    const desiredUp = v3norm(v3add(v3mul(carUp, 0.65), [0, 1, 0]));
    this.smoothUp[0] = lerp(this.smoothUp[0], desiredUp[0], 1 - Math.exp(-dt * 5));
    this.smoothUp[1] = lerp(this.smoothUp[1], desiredUp[1], 1 - Math.exp(-dt * 5));
    this.smoothUp[2] = lerp(this.smoothUp[2], desiredUp[2], 1 - Math.exp(-dt * 5));
    const shakeAmp = (speedShake + this.shake * 0.085 + this.dyn * 0.014) * this.shakeAmount;
    const s = sh(24);
    const sr = sh(17);
    const pos: V3 = [
      this.chasePos[0] + s[0] * shakeAmp,
      this.chasePos[1] + s[1] * shakeAmp * 0.85,
      this.chasePos[2] + s[2] * shakeAmp,
    ];
    // A little aim jitter sells the cornering load without moving the chase target.
    const rotAmp = (this.dyn * 0.0035 + this.shake * 0.025) * this.shakeAmount;
    lookDir = v3norm([
      lookDir[0] + sr[0] * rotAmp,
      lookDir[1] + sr[1] * rotAmp * 0.6,
      lookDir[2] + sr[2] * rotAmp,
    ]);
    const fov = this.baseFov + speedNorm * 14 + clamp(Math.abs(tel.steer) * 2.0, 0, 2) + clamp(this.dyn * 2.0, 0, 2.4) * this.shakeAmount;
    return buildCamera(pos, lookDir, v3norm(this.smoothUp), fov, aspect, 0.14, 1700);
  }
}
