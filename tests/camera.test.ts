import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { CARS, CAR_ORDER } from '../src/config';
import { parseGlb } from '../src/gpu/gltf';
import { DrivingCamera, buildMirrorCamera } from '../src/render/camera';
import { quatMul } from '../src/math';
import type { CarTelemetry } from '../src/types';
import { flatTrack } from './helpers';

function loadCar(id: (typeof CAR_ORDER)[number]) {
  const buf = fs.readFileSync(`public/models/${CARS[id].model}`);
  return parseGlb(id, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function idleTelemetry(): CarTelemetry {
  return {
    x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, speed: 0, speedAbs: 0, rpm: 1000, gear: 1,
    throttle: 0, brake: 0, steer: 0, handbrake: 0, airborne: false, onRoad: true, lateral: 0, s: 0, sampleIndex: 0,
    wheelSpin: [0, 0, 0, 0], wheelSteer: 0, wheelCompression: [0, 0, 0, 0], wheelSlip: [0, 0, 0, 0],
    wheelSurface: [0, 0, 0, 0], wheelX: [0, 0, 0, 0], wheelY: [0, 0, 0, 0], wheelZ: [0, 0, 0, 0],
    slipRear: 0, slipFront: 0, shifting: false, collision: 0, landed: 0, gLat: 0, gLong: 0, yawRate: 0,
  };
}

/** Cabin aperture boxes in model space (x half-width, z front/rear, y window checked for blocking deck geometry). */
const CABIN_APERTURE: Record<string, { xHalf: number; zFront: number; zRear: number }> = {
  aigle: { xHalf: 0.70, zFront: 0.62, zRear: -1.28 },
  nord: { xHalf: 0.675, zFront: 0.36, zRear: -1.29 },
  vif: { xHalf: 0.70, zFront: 0.58, zRear: -1.28 },
};

describe('first-person camera anchors and cockpit geometry', () => {
  it('anchors sit inside the cabin and the steering axis matches the steering-wheel tilt', () => {
    const expectedTilt: Record<string, number> = { aigle: 22, nord: 24, vif: 21 };
    for (const id of CAR_ORDER) {
      const car = CARS[id];
      const m = loadCar(id);
      const { eye, hood, mirror } = car.views;
      // Eye inside the model bounds, below the roof and above the beltline.
      expect(eye[0]).toBeGreaterThan(0.2);
      expect(eye[1]).toBeGreaterThan(1.0);
      expect(eye[1]).toBeLessThan(m.bounds.max[1] - 0.08);
      expect(eye[2]).toBeGreaterThan(m.bounds.min[2]);
      expect(eye[2]).toBeLessThan(m.bounds.max[2]);
      // Interior mirror: centred on the windscreen header, above eye level and ahead of the driver.
      expect(Math.abs(mirror[0])).toBeLessThan(0.06);
      expect(mirror[1]).toBeGreaterThan(eye[1]);
      expect(mirror[1]).toBeLessThan(m.bounds.max[1] - 0.04);
      expect(mirror[2]).toBeGreaterThan(eye[2]);
      expect(mirror[2]).toBeLessThan(m.bounds.max[2]);
      // Bonnet camera: on the centreline, ahead of the glasshouse front edge, below the eye.
      const glass = m.parts.filter(p => p.material.kind === 'glass');
      let glassFrontZ = -1e9;
      for (const p of glass) for (let i = 2; i < p.vertices.length; i += 6) glassFrontZ = Math.max(glassFrontZ, p.vertices[i]);
      expect(Math.abs(hood[0])).toBeLessThan(0.05);
      expect(hood[2]).toBeGreaterThan(glassFrontZ - 0.02);
      expect(hood[1]).toBeGreaterThan(0.8);
      expect(hood[1]).toBeLessThan(eye[1] - 0.1);
      // Steering column axis derived from the steering-wheel mesh plane (forward +Z, tilted back ~21-24°).
      const ax = m.steerAxis;
      expect(Math.hypot(ax[0], ax[1], ax[2])).toBeCloseTo(1, 5);
      expect(ax[2]).toBeGreaterThan(0.85);
      // Column axis points forward and up (the wheel plane is tilted back from vertical).
      const tiltDeg = Math.atan2(ax[1], ax[2]) * 180 / Math.PI;
      expect(tiltDeg).toBeGreaterThan(expectedTilt[id] - 2.5);
      expect(tiltDeg).toBeLessThan(expectedTilt[id] + 2.5);
      // Cabin parts exist in their own buckets, including the steering wheel.
      const cabin = m.parts.filter(p => p.cabin);
      expect(cabin.length).toBeGreaterThan(4);
      expect(cabin.some(p => p.role === 'steering')).toBe(true);
    }
  });

  it('hulls are open over the cabin with real headliner geometry (no runtime deck cut)', () => {
    for (const id of CAR_ORDER) {
      const m = loadCar(id);
      const box = CABIN_APERTURE[id];
      // No runtime cut buffers remain: cockpit view draws the same exported meshes as the exterior.
      expect(m.parts.every(p => !('cockpitIndices' in p))).toBe(true);

      // Exterior paint must not cross the cabin opening at beltline height.
      let blocking = 0;
      for (const p of m.parts) {
        if (p.role !== 'static' || p.cabin) continue;
        if (p.material.kind !== 'paint' && p.material.kind !== 'secondary') continue;
        const v = p.vertices, idx = p.indices;
        for (let t = 0; t + 2 < idx.length; t += 3) {
          const a = idx[t] * 6, b = idx[t + 1] * 6, c = idx[t + 2] * 6;
          const cx = (v[a] + v[b] + v[c]) / 3, cy = (v[a + 1] + v[b + 1] + v[c + 1]) / 3, cz = (v[a + 2] + v[b + 2] + v[c + 2]) / 3;
          if (Math.abs(cx) >= box.xHalf || cz <= box.zRear || cz >= box.zFront || cy <= 0.84 || cy >= 1.0) continue;
          const e1x = v[b] - v[a], e1y = v[b + 1] - v[a + 1], e1z = v[b + 2] - v[a + 2];
          const e2x = v[c] - v[a], e2y = v[c + 1] - v[a + 1], e2z = v[c + 2] - v[a + 2];
          const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
          const nl = Math.hypot(nx, ny, nz);
          if (nl > 1e-9 && ny / nl > 0.55) blocking++;
        }
      }
      expect(blocking).toBe(0);

      // A real interior-material headliner sits under the roof above the seats.
      let headlinerTris = 0;
      for (const p of m.parts) {
        if (!p.cabin || p.material.kind !== 'interior') continue;
        const v = p.vertices, idx = p.indices;
        for (let t = 0; t + 2 < idx.length; t += 3) {
          const a = idx[t] * 6, b = idx[t + 1] * 6, c = idx[t + 2] * 6;
          const cx = (v[a] + v[b] + v[c]) / 3, cy = (v[a + 1] + v[b + 1] + v[c + 1]) / 3, cz = (v[a + 2] + v[b + 2] + v[c + 2]) / 3;
          if (cy > m.bounds.max[1] - 0.16 && Math.abs(cx) < 0.3 && cz > -1.0 && cz < 0.35) headlinerTris++;
        }
      }
      expect(headlinerTris).toBeGreaterThan(100);
    }
  });

  it('cockpit and bonnet cameras use the per-car model-space anchors and fixed straight-ahead aim', () => {
    const track = flatTrack('tarmac');
    const car = { p: [0, 0, 0] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number] };
    for (const id of CAR_ORDER) {
      const views = CARS[id].views;
      const cam = new DrivingCamera();
      cam.baseFov = 62; cam.shakeAmount = 1;
      cam.mode = 'cockpit';
      const c = cam.update(1 / 60, car, idleTelemetry(), track, 0, 0, 16 / 9, views);
      expect(c.pos[0]).toBeCloseTo(views.eye[0], 4);
      expect(c.pos[1]).toBeCloseTo(views.eye[1], 4);
      expect(c.pos[2]).toBeCloseTo(views.eye[2], 4);
      expect(c.forward[2]).toBeGreaterThan(0.9);
      expect(c.near).toBeLessThanOrEqual(0.04);
      // Cockpit FOV stays close to the configured base FOV (no fish-eye at rest).
      expect((c.fovY * 180) / Math.PI).toBeGreaterThan(60);
      expect((c.fovY * 180) / Math.PI).toBeLessThan(68);
      cam.mode = 'hood';
      const h = cam.update(1 / 60, car, idleTelemetry(), track, 0, 0, 16 / 9, views);
      expect(h.pos[0]).toBeCloseTo(views.hood[0], 4);
      expect(h.pos[1]).toBeCloseTo(views.hood[1], 4);
      expect(h.pos[2]).toBeCloseTo(views.hood[2], 4);
      expect(h.forward[2]).toBeGreaterThan(0.9);
      expect((h.fovY * 180) / Math.PI).toBeGreaterThan(64);

      // Rear-view mirror camera sits at the mirror anchor and looks straight back, slightly down.
      const mc = buildMirrorCamera(car, views.mirror, 512 / 144);
      expect(mc.pos[0]).toBeCloseTo(views.mirror[0], 4);
      expect(mc.pos[1]).toBeCloseTo(views.mirror[1], 4);
      expect(mc.pos[2]).toBeCloseTo(views.mirror[2], 4);
      expect(mc.forward[2]).toBeLessThan(-0.98);
      expect(mc.forward[1]).toBeLessThan(-0.02);
      expect(mc.up[1]).toBeGreaterThan(0.99);
      expect(mc.far).toBeGreaterThanOrEqual(400);
    }
  });

  it('first-person camera ignores steering and body roll (fixed mount, yaw only)', () => {
    const track = flatTrack('tarmac');
    const views = CARS.aigle.views;
    const yaw = 0.42;
    const qYaw = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)] as [number, number, number, number];
    const roll = 0.16;
    const qRoll = [0, 0, Math.sin(roll / 2), Math.cos(roll / 2)] as [number, number, number, number];
    const qRolled = quatMul(qYaw, qRoll);
    const heading = [Math.sin(yaw), 0, Math.cos(yaw)];
    const left = [Math.cos(yaw), 0, -Math.sin(yaw)];

    for (const mode of ['cockpit', 'hood'] as const) {
      const camA = new DrivingCamera(); camA.mode = mode; camA.shakeAmount = 1;
      const camB = new DrivingCamera(); camB.mode = mode; camB.shakeAmount = 1;
      const a = camA.update(1 / 60, { p: [0, 0, 0], q: qYaw }, idleTelemetry(), track, 0, 0, 16 / 9, views);
      const b = camB.update(1 / 60, { p: [0, 0, 0], q: qRolled }, idleTelemetry(), track, 0, 0, 16 / 9, views);
      // Body roll does not move the mount or tilt the view.
      for (let k = 0; k < 3; k++) {
        expect(b.pos[k]).toBeCloseTo(a.pos[k], 6);
        expect(b.forward[k]).toBeCloseTo(a.forward[k], 6);
        expect(b.up[k]).toBeCloseTo(a.up[k], 6);
      }
      // The aim stays on the car heading: no lateral component, fixed slight downward pitch only.
      expect(a.forward[0] * left[0] + a.forward[2] * left[2]).toBeCloseTo(0, 6);
      expect(a.forward[0] * heading[0] + a.forward[2] * heading[2]).toBeGreaterThan(0.9999);
      expect(Math.abs(a.forward[1])).toBeLessThan(0.02);
      expect(a.up[1]).toBeCloseTo(1, 4);
    }
  });

  it('camera shake reacts to driving load and is disabled at shakeAmount 0', () => {
    const track = flatTrack('tarmac');
    const views = CARS.aigle.views;
    const car = { p: [0, 0, 0] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number] };
    // Same speed and steering as `hot`, but no cornering/acceleration/slip load.
    const steady: CarTelemetry = {
      ...idleTelemetry(), speed: 24, speedAbs: 24, steer: 0.9,
    };
    const hot: CarTelemetry = {
      ...steady, gLat: 1.05, gLong: 0.65, slipRear: 1.35, slipFront: 0.5, yawRate: 0.8, throttle: 1,
    };
    for (const mode of ['chase', 'hood', 'cockpit'] as const) {
      const off = new DrivingCamera(); off.mode = mode; off.shakeAmount = 0;
      const on = new DrivingCamera(); on.mode = mode; on.shakeAmount = 1;
      const ref = new DrivingCamera(); ref.mode = mode; ref.shakeAmount = 0;
      let a = off.update(1 / 60, car, hot, track, 0, 0, 16 / 9, views);
      let b = on.update(1 / 60, car, hot, track, 0, 0, 16 / 9, views);
      let c = ref.update(1 / 60, car, steady, track, 0, 0, 16 / 9, views);
      for (let i = 0; i < 40; i++) {
        a = off.update(1 / 60, car, hot, track, 0, 0, 16 / 9, views);
        b = on.update(1 / 60, car, hot, track, 0, 0, 16 / 9, views);
        c = ref.update(1 / 60, car, steady, track, 0, 0, 16 / 9, views);
      }
      // Shake 0 is exact: cornering/acceleration/slip load never perturbs the camera.
      for (let k = 0; k < 3; k++) {
        expect(a.pos[k]).toBeCloseTo(c.pos[k], 7);
        expect(a.forward[k]).toBeCloseTo(c.forward[k], 7);
      }
      expect(a.fovY).toBeCloseTo(c.fovY, 7);
      // Shake 1 is visible but deliberately small, and does not change the camera's forward aim much.
      const dPos = Math.hypot(b.pos[0] - c.pos[0], b.pos[1] - c.pos[1], b.pos[2] - c.pos[2]);
      expect(dPos).toBeGreaterThan(0.001);
      expect(dPos).toBeLessThan(0.035);
      const ang = Math.acos(Math.max(-1, Math.min(1, b.forward[0] * c.forward[0] + b.forward[1] * c.forward[1] + b.forward[2] * c.forward[2])));
      expect(ang).toBeLessThan(0.035);
    }
  });
});
