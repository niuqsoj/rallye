import { describe, expect, it } from 'vitest';
import { CARS, CAR_ORDER, STAGES } from '../src/config';
import { Track } from '../src/track';
import { quatRotate } from '../src/math';
import { Vehicle, modelPose, type VehicleInput } from '../src/physics';
import { flatTrack } from './helpers';

// GLB wheel order [FL, FR, RL, RR] -> physics wheel index [FR, FL, RR, RL].
const GLB_TO_PHYS = [1, 0, 3, 2];

/** World-space Y of each rendered tyre bottom in the model frame (flat road is y = 0). */
function tyreBottomY(v: Vehicle, pose: { p: number[]; q: number[]; travel: number[] }): number[] {
  return GLB_TO_PHYS.map((pi, g) => {
    const up = quatRotate(pose.q as any, [0, 1, 0]);
    const offset = quatRotate(pose.q as any, [v.localX[pi], v.cfg.wheelRadius + pose.travel[g], v.localZ[pi]]);
    return pose.p[1] + offset[1] - up[1] * v.cfg.wheelRadius;
  });
}

function run(v: Vehicle, seconds: number, input: VehicleInput | ((t: number, v: Vehicle) => VehicleInput), each?: (t: number, v: Vehicle) => void) {
  const n = Math.round(seconds * 120);
  for (let i = 0; i < n; i++) {
    const t = i / 120;
    const inp = typeof input === 'function' ? input(t, v) : input;
    v.fixedStep({ shiftUp: false, shiftDown: false, handbrake: 0, ...inp });
    each?.(t, v);
  }
}

function summarize(v: Vehicle) {
  const t = v.telemetry;
  return {
    speedKmh: +(t.speed * 3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear, x: +t.x.toFixed(2), z: +t.z.toFixed(2),
    y: +t.y.toFixed(2), upY: +v.q?.length, lat: +t.lateral.toFixed(2), slipR: +t.slipRear.toFixed(2), slipF: +t.slipFront.toFixed(2),
    yaw: +t.yawRate.toFixed(2), comp: t.wheelCompression.map(c => +c.toFixed(2)), airborne: t.airborne,
  };
}

describe('vehicle physics', () => {
  it('accelerates, shifts and has sane straight-line stability', () => {
    for (const id of CAR_ORDER) {
      const v = new Vehicle(CARS[id], flatTrack('tarmac'));
      let t100 = 0;
      let maxSpeed = 0;
      run(v, 14, { throttle: 1, brake: 0, steer: 0 }, (t, car) => {
        if (!t100 && car.telemetry.speed * 3.6 >= 100) t100 = t + 1 / 120;
        maxSpeed = Math.max(maxSpeed, car.telemetry.speed * 3.6);
      });
      console.log(id, 'accel', { t100: t100.toFixed(2), maxSpeed: maxSpeed.toFixed(1), ...summarize(v) });
      expect(Number.isFinite(v.p[0] + v.p[1] + v.p[2])).toBe(true);
      expect(v.telemetry.speed * 3.6).toBeGreaterThan(95);
      expect(Math.abs(v.telemetry.lateral)).toBeLessThan(2);
    }
  });

  it('brakes from 100 km/h in a stable straight line', () => {
    const v = new Vehicle(CARS.aigle, flatTrack('tarmac'));
    // settle at ~100
    let t = 0;
    while (v.telemetry.speed * 3.6 < 100 && t < 15) { v.fixedStep({ throttle: 1, brake: 0, steer: 0, handbrake: 0 }); t += 1 / 120; }
    const z0 = v.p[2];
    let stopT = 0;
    while (v.telemetry.speed * 3.6 > 1 && stopT < 10) { v.fixedStep({ throttle: 0, brake: 1, steer: 0, handbrake: 0 }); stopT += 1 / 120; }
    console.log('brake', { dist: (v.p[2] - z0).toFixed(1), stopT: stopT.toFixed(2), ...summarize(v) });
    expect(v.p[2] - z0).toBeLessThan(55);
    expect(Math.abs(v.telemetry.lateral)).toBeLessThan(1.5);
  });

  it('turns with constant steering without flipping or resetting', () => {
    const v = new Vehicle(CARS.aigle, flatTrack('tarmac'));
    run(v, 3.6, { throttle: 0.9, brake: 0, steer: 0 });
    const yaw0 = Math.atan2(v.q[1], v.q[3]) * 2;
    const resets0 = v.events.reset;
    let maxRoll = 0, maxG = 0;
    run(v, 1.3, { throttle: 0.25, brake: 0, steer: 0.34 }, (_t, car) => {
      const up = [2 * (car.q[0] * car.q[1] - car.q[3] * car.q[2]), 1 - 2 * (car.q[0] * car.q[0] + car.q[2] * car.q[2]), 2 * (car.q[1] * car.q[2] + car.q[3] * car.q[0])];
      maxRoll = Math.max(maxRoll, Math.acos(Math.max(-1, Math.min(1, up[1]))) * 180 / Math.PI);
      maxG = Math.max(maxG, Math.abs(car.telemetry.gLat));
    });
    const yaw1 = Math.atan2(v.q[1], v.q[3]) * 2;
    console.log('corner', { yawDelta: ((yaw1 - yaw0) * 180 / Math.PI).toFixed(1), maxRoll: maxRoll.toFixed(1), maxG: maxG.toFixed(2), ...summarize(v) });
    expect(Math.abs(yaw1 - yaw0)).toBeGreaterThan(0.4);
    expect(maxRoll).toBeLessThan(15);
    expect(maxG).toBeGreaterThan(0.6);
    expect(v.events.reset).toBe(resets0);
  });

  it('turns in eagerly with rear slip under mid-corner throttle', () => {
    for (const id of CAR_ORDER) {
      const v = new Vehicle(CARS[id], flatTrack('tarmac'));
      let t = 0;
      while (v.telemetry.speed * 3.6 < 70 && t < 20) { v.fixedStep({ throttle: 0.85, brake: 0, steer: 0, handbrake: 0 }); t += 1 / 120; }
      const yaw0 = Math.atan2(v.q[1], v.q[3]) * 2;
      const resets0 = v.events.reset;
      let maxSlipRear = 0;
      run(v, 0.8, { throttle: 0.25, brake: 0, steer: 0.7, handbrake: 0 }, (_t, car) => {
        maxSlipRear = Math.max(maxSlipRear, car.telemetry.slipRear);
      });
      let dy = Math.atan2(v.q[1], v.q[3]) * 2 - yaw0;
      while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      console.log(id, 'turn-in', { yawDeg: (dy * 180 / Math.PI).toFixed(1), maxSlipRear: maxSlipRear.toFixed(2) });
      // Eager rack/yaw response plus a real rear slide in a normal mid-speed corner.
      expect(Math.abs(dy)).toBeGreaterThan(0.35);
      expect(maxSlipRear).toBeGreaterThan(0.45);
      expect(v.events.reset).toBe(resets0);
    }
  });

  it('handbrake produces a rotation', () => {
    const v = new Vehicle(CARS.aigle, flatTrack('gravel'));
    run(v, 5, { throttle: 0.8, brake: 0, steer: 0 });
    const yaw0 = Math.atan2(v.q[1], v.q[3]) * 2;
    run(v, 1.2, { throttle: 0.1, brake: 0, steer: 0.8, handbrake: 1 });
    const yaw1 = Math.atan2(v.q[1], v.q[3]) * 2;
    let dy = yaw1 - yaw0;
    while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    console.log('handbrake', { yawDelta: (dy * 180 / Math.PI).toFixed(1), ...summarize(v) });
    expect(Math.abs(dy)).toBeGreaterThan(0.5);
  });

  it('surface grip ordering: tarmac > gravel > snow', () => {
    const results: Record<string, number> = {};
    for (const surf of ['tarmac', 'gravel', 'snow'] as const) {
      const v = new Vehicle(CARS.aigle, flatTrack(surf));
      let t = 0;
      while (v.telemetry.speed * 3.6 < 65 && t < 25) { v.fixedStep({ throttle: 0.9, brake: 0, steer: 0, handbrake: 0 }); t += 1 / 120; }
      // Peak lateral acceleration in a steady steering input.
      let peakLat = 0;
      run(v, 1.1, { throttle: 0.22, brake: 0, steer: 0.34 }, (t2, car) => {
        if (t2 > 0.2) peakLat = Math.max(peakLat, Math.abs(car.telemetry.gLat));
      });
      results[surf] = peakLat;
    }
    console.log('surface lateral g', results);
    expect(results.tarmac).toBeGreaterThan(results.gravel);
    expect(results.gravel).toBeGreaterThan(results.snow);
  });

  it('engages reverse promptly and accelerates in automatic and manual modes', () => {
    for (const id of CAR_ORDER) {
      const v = new Vehicle(CARS[id], flatTrack('tarmac'));
      // Let the car settle on the handbrake without requesting reverse.
      run(v, 0.3, { throttle: 0, brake: 0, steer: 0, handbrake: 1 });
      expect(v.gear).toBe(1);
      let engageT = -1;
      run(v, 1.8, { throttle: 0, brake: 1, steer: 0 }, (t, car) => {
        if (engageT < 0 && car.gear === -1) engageT = t;
      });
      console.log(id, 'auto reverse', { engageT: engageT.toFixed(2), ...summarize(v) });
      // Holding brake selects R quickly, then the brake pedal becomes the accelerator.
      expect(engageT).toBeGreaterThan(0);
      expect(engageT).toBeLessThan(0.3);
      expect(v.telemetry.gear).toBe(-1);
      expect(v.telemetry.speed * 3.6).toBeLessThan(-12);
      // Pressing forward brakes the reverse motion and cleanly selects first.
      run(v, 2.0, { throttle: 1, brake: 0, steer: 0 });
      expect(v.gear).toBeGreaterThan(0);
      expect(v.telemetry.speed).toBeGreaterThan(1);
    }

    // Manual: downshift from first at rest selects R, throttle drives backwards, shift up returns to first.
    const m = new Vehicle(CARS.aigle, flatTrack('tarmac'));
    m.autoTransmission = false;
    run(m, 0.3, { throttle: 0, brake: 0, steer: 0, handbrake: 1 });
    run(m, 0.04, { throttle: 0, brake: 0, steer: 0, shiftDown: true });
    expect(m.gear).toBe(-1);
    run(m, 1.6, { throttle: 1, brake: 0, steer: 0 });
    console.log('manual reverse', summarize(m));
    expect(m.telemetry.speed * 3.6).toBeLessThan(-20);
    run(m, 0.04, { throttle: 0, brake: 1, steer: 0, shiftUp: true });
    expect(m.gear).toBe(1);
  });

  it('renders the car in the GLB model frame with tyres on the road', () => {
    for (const id of CAR_ORDER) {
      const car = CARS[id];
      const tr = flatTrack('tarmac');
      const v = new Vehicle(car, tr);
      // Static equilibrium: the physics chassis origin sits ~0.52-0.55 m above
      // the road, while the model root must land on the ground-contact plane.
      run(v, 2.5, { throttle: 0, brake: 0.3, steer: 0 });
      const pose = v.visualPose(1);
      expect(v.rideHeight).toBeGreaterThan(0.5);
      // The physics chassis origin really is half a metre above the road...
      expect(v.p[1]).toBeGreaterThan(0.5);
      // ...but the model root (and every tyre bottom) lands on the road surface.
      expect(Math.abs(pose.p[1])).toBeLessThan(0.005);
      expect(v.wheelContact.every(Boolean)).toBe(true);
      for (const y of tyreBottomY(v, pose)) expect(Math.abs(y)).toBeLessThan(0.005);

      // Hard braking: tyres stay on the road while the body pitches on its springs.
      v.v = [0, 0, 100 / 3.6]; v.gear = 4;
      run(v, 2, { throttle: 0, brake: 1, steer: 0 }, () => {
        const p = v.visualPose(0.5);
        const ys = tyreBottomY(v, p);
        for (let g = 0; g < 4; g++) if (v.wheelContact[GLB_TO_PHYS[g]]) expect(Math.abs(ys[g])).toBeLessThan(0.008);
      });

      // Cornering: outside wheels compress and inside wheels extend via wheel travel.
      const v2 = new Vehicle(car, tr);
      run(v2, 0.6, { throttle: 0, brake: 0, steer: 0 });
      v2.v = [0, 0, 25 / 3.6]; v2.gear = 2;
      let maxSpread = 0;
      run(v2, 1.5, { throttle: 0.6, brake: 0, steer: 1 }, () => {
        const p = v2.visualPose(0.5);
        maxSpread = Math.max(maxSpread, Math.max(...p.travel) - Math.min(...p.travel));
        const ys = tyreBottomY(v2, p);
        for (let g = 0; g < 4; g++) if (v2.wheelContact[GLB_TO_PHYS[g]]) expect(Math.abs(ys[g])).toBeLessThan(0.008);
      });
      expect(maxSpread).toBeGreaterThan(0.03);
    }
  });

  it('modelPose maps a physics pose to the model frame (ghost playback)', () => {
    const car = CARS.aigle;
    const v = new Vehicle(car, flatTrack('tarmac'));
    run(v, 2.5, { throttle: 0, brake: 0.3, steer: 0 });
    const vp = v.visualPose(1);
    const m = modelPose(v.p, v.q, v.rideHeight);
    expect(m.p[0]).toBeCloseTo(vp.p[0], 6);
    expect(m.p[1]).toBeCloseTo(vp.p[1], 6);
    expect(m.p[2]).toBeCloseTo(vp.p[2], 6);
    expect(m.q).toEqual(vp.q);
    // Ghost frames only know the physics pose, so the nominal ride height cancels the offset.
    expect(Math.abs(m.p[1])).toBeLessThan(0.005);
  });

  it('settles on the real generated stage at the start line', () => {
    const tr = new Track(STAGES.alpine);
    const v = new Vehicle(CARS.aigle, tr);
    // Let the car settle on the handbrake (holding brake here now selects reverse after ~0.16 s).
    run(v, 0.6, { throttle: 0, brake: 0, steer: 0, handbrake: 1 });
    console.log('real stage settle', summarize(v), 'speed', v.telemetry.speed);
    expect(Number.isFinite(v.p[1])).toBe(true);
    expect(Math.abs(v.telemetry.speed)).toBeLessThan(1.5);
  });
});
