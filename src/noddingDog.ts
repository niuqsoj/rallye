// Pure spring-damper model for the cockpit nodding dog. No DOM/GPU imports so
// the motion can be tested headlessly (and is deterministic for fixed steps).
//
// The head is mounted on a spring at the neck: two damped angular springs
// (nod about the car's lateral +X axis, tilt about its forward +Z axis) are
// driven by body-frame accelerations, landing/collision impulses and small
// road-bump kicks derived from wheel-compression changes.
//
// Sign conventions (model space, +Y up, +Z front, +X car-left):
//   nod  > 0  head tips forward (+Z)  -> braking (gLong < 0)
//   tilt > 0  head tips right  (-X)   -> centripetal acceleration left (gLat > 0)

export interface NoddingDogState {
  /** Nod angle in radians (+ tips forward). */
  nod: number;
  /** Side tilt angle in radians (+ tips to the car's right). */
  tilt: number;
  nodVel: number;
  tiltVel: number;
  /** Previous wheel compression (physics order FL, FR, RL, RR) for bump excitation. */
  prevComp: [number, number, number, number];
  /** False until the first call captures the resting compression (skips the launch kick). */
  primed: boolean;
}

export interface NoddingDogInput {
  /** Filtered body-frame longitudinal acceleration in g (+ accelerating forward). */
  gLong: number;
  /** Filtered body-frame lateral acceleration in g (+ toward car-left). */
  gLat: number;
  /** Normalised wheel compressions (physics order FL, FR, RL, RR); drives road-bump kicks. */
  wheelCompression: readonly number[];
  /** Touchdown impact strength from the physics landing event (m/s; 0 when none). */
  landing: number;
  /** Hard collision impulse for this step (0 when none). */
  collision: number;
}

/** Hard angle limit for nod/tilt (radians, ~32 deg). */
export const NODDING_DOG_LIMIT = 0.55;
const NOD_K = 190;       // nod spring stiffness (omega ~13.8 rad/s)
const NOD_C = 5.6;       // nod damping (zeta ~0.20: lively overshoot)
const TILT_K = 170;      // tilt spring stiffness
const TILT_C = 5.0;      // tilt damping (zeta ~0.19)
const NOD_GAIN = 58;     // inertial torque per g (static deflection ~0.31 rad at 1 g)
const TILT_GAIN = 46;    // per g lateral (static tilt ~0.27 rad at 1 g)
const SUBSTEP = 1 / 240;

const num = (v: number, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function createNoddingDogState(): NoddingDogState {
  return { nod: 0, tilt: 0, nodVel: 0, tiltVel: 0, prevComp: [0, 0, 0, 0], primed: false };
}

export function resetNoddingDog(state: NoddingDogState): void {
  state.nod = 0; state.tilt = 0; state.nodVel = 0; state.tiltVel = 0;
  state.prevComp = [0, 0, 0, 0]; state.primed = false;
}

/**
 * Advance the nodding dog by `dt` seconds. Impulses (`landing`, `collision`) are
 * treated as one-shot events for this call; acceleration/bump inputs are held
 * across the internal substeps so the result is frame-rate independent.
 */
export function updateNoddingDog(state: NoddingDogState, dt: number, input: NoddingDogInput): void {
  const step = clamp(num(dt), 0, 0.05);
  if (step > 0) {
    const comp = input.wheelCompression ?? [];
    const c0 = num(comp[0]), c1 = num(comp[1]), c2 = num(comp[2]), c3 = num(comp[3]);
    if (state.primed) {
      const prevAvg = (state.prevComp[0] + state.prevComp[1] + state.prevComp[2] + state.prevComp[3]) * 0.25;
      const curAvg = (c0 + c1 + c2 + c3) * 0.25;
      // Springs compressing (curAvg rising) pushes the body up: the head lags down/forward.
      const compDelta = curAvg - prevAvg;
      state.nodVel += clamp(compDelta * 11.0, -0.42, 0.42);
      // Right-side compression (indices 1, 3) minus left-side (0, 2) rolls the body: head lags opposite.
      const prevLat = ((state.prevComp[1] + state.prevComp[3]) - (state.prevComp[0] + state.prevComp[2])) * 0.5;
      const curLat = ((c1 + c3) - (c0 + c2)) * 0.5;
      state.tiltVel -= clamp((curLat - prevLat) * 8.0, -0.34, 0.34);
    }
    state.prevComp = [c0, c1, c2, c3];
    state.primed = true;

    const landing = Math.max(0, num(input.landing));
    const collision = Math.max(0, num(input.collision));
    if (landing > 0) state.nodVel += clamp(landing * 0.22, 0, 2.6);
    if (collision > 0) state.nodVel += clamp(collision / 4500, 0, 3.8);

    const gLong = clamp(num(input.gLong), -3, 3);
    const gLat = clamp(num(input.gLat), -3, 3);
    let remaining = step;
    while (remaining > 1e-9) {
      const h = Math.min(SUBSTEP, remaining);
      remaining -= h;
      const nodAcc = -NOD_K * state.nod - NOD_C * state.nodVel - NOD_GAIN * gLong;
      const tiltAcc = -TILT_K * state.tilt - TILT_C * state.tiltVel + TILT_GAIN * gLat;
      state.nodVel += nodAcc * h;
      state.tiltVel += tiltAcc * h;
      state.nod += state.nodVel * h;
      state.tilt += state.tiltVel * h;
      if (state.nod > NODDING_DOG_LIMIT) { state.nod = NODDING_DOG_LIMIT; if (state.nodVel > 0) state.nodVel = 0; }
      else if (state.nod < -NODDING_DOG_LIMIT) { state.nod = -NODDING_DOG_LIMIT; if (state.nodVel < 0) state.nodVel = 0; }
      if (state.tilt > NODDING_DOG_LIMIT) { state.tilt = NODDING_DOG_LIMIT; if (state.tiltVel > 0) state.tiltVel = 0; }
      else if (state.tilt < -NODDING_DOG_LIMIT) { state.tilt = -NODDING_DOG_LIMIT; if (state.tiltVel < 0) state.tiltVel = 0; }
    }
  }
}
