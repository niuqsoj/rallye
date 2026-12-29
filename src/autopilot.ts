import { clamp, quatRotate } from './math';
import type { Vehicle, VehicleInput } from './physics';
import type { Track } from './track';

interface AutoState { stuck: number; reverse: number; forward: number; wasOff: boolean; slipHold: number; }
const states = new WeakMap<Vehicle, AutoState>();

function stateFor(v: Vehicle): AutoState {
  let s = states.get(v);
  if (!s) { s = { stuck: 0, reverse: 0, forward: 0, wasOff: false, slipHold: 0 }; states.set(v, s); }
  return s;
}

/**
 * Centre-line follower used for automated verification and demo/screenshot
 * runs. It reads the road ahead, pure-pursuits the centre line, brakes for the
 * tightest curvature within its stopping distance and reverses out if it gets
 * pinned against a barrier.
 */
export function autopilot(v: Vehicle, track: Track): VehicleInput {
  const tel = v.telemetry;
  const cfg = v.cfg;
  const st = stateFor(v);
  const s = tel.s;
  const speed = Math.max(0, tel.speed);
  const fwd = quatRotate(v.q, [0, 0, 1]);
  const fl = Math.hypot(fwd[0], fwd[2]) || 1;
  const fx = fwd[0] / fl, fz = fwd[2] / fl;
  // Actual (screen) right of the car: forward x up.
  const rx = -fz, rz = fx;
  const p = v.p;
  const dt = 1 / 120;

  const surface = track.def.surface;
  const surfALat = surface === 'tarmac' ? 0.58 * 9.81 : surface === 'gravel' ? 0.43 * 9.81 : surface === 'snow' ? 0.16 * 9.81 : 0.5 * 9.81;
  const decel = surface === 'snow' ? 2.2 : surface === 'gravel' ? 3.4 : 4.2;
  const topSpeed = surface === 'tarmac' ? 36 : surface === 'gravel' ? 30 : 17;

  // --- Unstick state machine ---
  const wantsToMove = true;
  if (st.reverse > 0) {
    st.reverse -= dt;
    return { throttle: 0, brake: 1, steer: 0, handbrake: 0 };
  }
  if (speed < 0.7 && wantsToMove && !tel.airborne) st.stuck += dt; else st.stuck = Math.max(0, st.stuck - dt * 2);
  if (st.stuck > 1.0) {
    st.stuck = 0; st.reverse = 1.4;
    return { throttle: 0, brake: 1, steer: 0, handbrake: 0 };
  }

  // --- Pure-pursuit steering ---
  const look = clamp(6.8 + speed * 0.62, 7, 25);
  const c = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, rx: 0, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
  track.centerAt(Math.min(track.length - 2, s + look), c);
  const dx = c.x - p[0], dz = c.z - p[2];
  const lon = dx * fx + dz * fz;
  const latR = dx * rx + dz * rz;
  const d2 = lon * lon + latR * latR;
  const kappaRight = (2 * latR) / Math.max(d2, 1);
  const desiredAngle = Math.atan(cfg.wheelBase * kappaRight);

  // --- Speed planning from curvature ahead ---
  let desired = topSpeed;
  const horizon = clamp((speed * speed) / (2 * decel) + 46, 52, 210);
  const N = track.samples.length;
  for (let d = 2; d < horizon; d += 2) {
    const idx = Math.min(N - 1, Math.floor(s + d));
    const k = Math.abs(track.samples[idx].k);
    if (k < 1 / 450) continue;
    const vCorner = Math.min(topSpeed, Math.sqrt(surfALat / k));
    const vAllowed = Math.sqrt(vCorner * vCorner + 2 * decel * Math.max(0, d - 2));
    if (vAllowed < desired) desired = vAllowed;
  }
  // Steering input: positive = right. Account for the car's speed-sensitive rack.
  const steerFactor = 0.30 + 0.70 / (1 + Math.pow(Math.abs(speed) / 16, 1.8));
  const maxAngle = cfg.maxSteer * steerFactor;
  let steer = clamp(desiredAngle / Math.max(0.07, maxAngle), -1, 1);
  // Yaw-rate damping: if the car rotates faster than the path asks for (oversteer/slide),
  // countersteer promptly instead of letting the tail run wide.
  const desiredYaw = -kappaRight * speed;
  const yawErr = desiredYaw - tel.yawRate;
  const yawAssist = clamp(yawErr * 0.55, -0.9, 0.9);
  if (Math.abs(yawErr) > 0.22) {
    // Sliding/oversteering: countersteer dominates instead of adding to the path-following lock.
    steer = clamp(steer * 0.25 - yawAssist, -1, 1);
  } else {
    steer = clamp(steer - yawAssist, -1, 1);
  }
  // Keep a little margin from the road edges (they can hide barriers).
  const edgeLimit = Math.max(1.6, tel.sampleIndex >= 0 ? c.halfWidth - 1.0 : 2.6);
  if (Math.abs(tel.lateral) > edgeLimit - 0.5) {
    const towardCentre = -Math.sign(tel.lateral); // +1 means we must move toward +track.right ...
    // Track right (+X-ish) appears to the LEFT of the car, so steering toward
    // positive lateral requires a LEFT (negative) input.
    steer = clamp(steer - towardCentre * 0.18 * clamp((Math.abs(tel.lateral) - (edgeLimit - 0.5)) / 0.8, 0, 1), -1, 1);
  }

  // --- Pedals ---
  let throttle = 0, brake = 0;
  if (speed < desired - 0.4) {
    throttle = clamp(0.36 + (desired - speed) * 0.26, 0.24, 0.9);
  } else if (speed > desired + 0.4) {
    brake = clamp((speed - desired) * 0.36, 0.2, 1);
    throttle = 0;
  } else {
    throttle = 0.22;
  }
  // Slip throttle controller with hold/hysteresis so it never pulses full throttle against
  // the cut every other physics step (which unsettles a loose rear on snow/gravel).
  let cap = 1;
  if (speed > 7) {
    if (tel.slipRear > 1.45 || tel.slipFront > 2.0) cap = 0.3;
    if (tel.slipRear > 2.5 || tel.slipFront > 2.8) cap = 0.16;
  }
  if (speed > 0.2 && (tel.slipRear > 2.4 || tel.slipFront > 2.8)) cap = Math.min(cap, 0.48);
  if (cap < 1) st.slipHold = 0.28;
  else if (st.slipHold > 0) {
    st.slipHold = Math.max(0, st.slipHold - 1 / 120);
    cap = speed > 7 ? 0.3 : 0.48;
  }
  if (cap < 1) throttle = Math.min(throttle, cap);
  if (tel.airborne) { throttle = Math.min(throttle, 0.1); brake = 0; }
  return { throttle, brake, steer, handbrake: 0 };
}

export function resetAutopilot(v: Vehicle) { states.delete(v); }
