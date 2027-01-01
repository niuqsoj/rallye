import { describe, expect, it } from 'vitest';
import { flatTrack } from './helpers';
import type { CarTelemetry } from '../src/types';
import {
  SKID_FLOATS_PER_VERTEX, SKID_MAX_SEGMENTS, clearSkidState, createSkidState,
  resetSkidTrail, updateSkidMarks,
} from '../src/skidmarks';

function makeTel(over: Partial<CarTelemetry> & { z?: number } = {}): CarTelemetry {
  const z = over.z ?? 10;
  return {
    x: 0, y: 0.33, z, qx: 0, qy: 0, qz: 0, qw: 1,
    speed: 18, speedAbs: 18, rpm: 4000, gear: 3, throttle: 1, brake: 0, steer: 0, handbrake: 0,
    airborne: false, onRoad: true, lateral: 0, s: z, sampleIndex: z,
    wheelSpin: [50, 50, 50, 50], wheelSteer: 0, wheelCompression: [0.3, 0.3, 0.3, 0.3],
    wheelSlip: [0.9, 0.9, 0.9, 0.9], wheelSurface: [0, 0, 0, 0],
    wheelX: [-0.7, 0.7, -0.7, 0.7], wheelY: [0.33, 0.33, 0.33, 0.33], wheelZ: [z, z, z - 2.5, z - 2.5],
    slipRear: 0.9, slipFront: 0.9, shifting: false, collision: 0, landed: 0, gLat: 0, gLong: 0, yawRate: 0,
    ...over,
  };
}

describe('tyre marks', () => {
  it('emits ribbon quads only while slipping on a grounded road wheel', () => {
    const st = createSkidState();
    const tr = flatTrack('tarmac');
    updateSkidMarks(st, tr, makeTel({ z: 10 }), 0.33);
    expect(st.count).toBe(0);
    updateSkidMarks(st, tr, makeTel({ z: 10.6 }), 0.33);
    expect(st.count).toBeGreaterThan(0);
    const firstCount = st.count;
    // All four wheels grounded/slipping at speed → one segment per wheel.
    expect(firstCount).toBe(4);
    const d = st.data;
    for (let s = 0; s < firstCount; s++) {
      const o = s * 4 * SKID_FLOATS_PER_VERTEX;
      for (let v = 0; v < 4; v++) {
        const p = o + v * SKID_FLOATS_PER_VERTEX;
        expect(Number.isFinite(d[p]) && Number.isFinite(d[p + 1]) && Number.isFinite(d[p + 2])).toBe(true);
        expect(d[p + 6]).toBeGreaterThanOrEqual(0);
        expect(d[p + 6]).toBeLessThanOrEqual(1);
        expect([0, 1]).toContain(d[p + 7]); // soft edge coordinate
      }
      // left/right vertices bracket the wheel centre across the ribbon width
      const left = d[o], right = d[o + SKID_FLOATS_PER_VERTEX];
      expect(Math.abs(right - left)).toBeGreaterThan(0.15);
    }
    // No slip / airborne / off-road breaks the ribbon without adding quads.
    const before = st.count;
    updateSkidMarks(st, tr, makeTel({ z: 11.2, wheelSlip: [0.1, 0.1, 0.1, 0.1] }), 0.33);
    expect(st.count).toBe(before);
    expect(st.wheels.every(w => !w.valid)).toBe(true);
    updateSkidMarks(st, tr, makeTel({ z: 11.8, airborne: true }), 0.33);
    expect(st.count).toBe(before);
    updateSkidMarks(st, tr, makeTel({ z: 12.4, wheelX: [9, 9, 9, 9] }), 0.33); // off-road zone
    expect(st.count).toBe(before);
  });

  it('uses surface-specific colours, caps the ring buffer and clears cleanly', () => {
    for (const surface of ['tarmac', 'gravel', 'snow'] as const) {
      const st = createSkidState();
      const tr = flatTrack(surface);
      updateSkidMarks(st, tr, makeTel({ z: 10 }), 0.33);
      updateSkidMarks(st, tr, makeTel({ z: 10.6 }), 0.33);
      expect(st.count).toBe(4);
      const o = 3; // colour r for the first vertex
      const rgb = [st.data[o], st.data[o + 1], st.data[o + 2]];
      if (surface === 'tarmac') expect(rgb[0]).toBeLessThan(0.05);
      if (surface === 'snow') expect(rgb[2]).toBeGreaterThan(rgb[0]);
      if (surface === 'gravel') expect(rgb[0]).toBeGreaterThan(0.03);
    }
    const st = createSkidState();
    const tr = flatTrack('tarmac');
    for (let i = 0; i < SKID_MAX_SEGMENTS / 4 + 20; i++) {
      updateSkidMarks(st, tr, makeTel({ z: 10 + i * 0.5 }), 0.33);
    }
    expect(st.count).toBe(SKID_MAX_SEGMENTS);
    // Ring buffer keeps the newest quad at the previous cursor slot.
    expect(st.dirty).toBe(true);
    resetSkidTrail(st);
    expect(st.wheels.every(w => !w.valid)).toBe(true);
    expect(st.count).toBe(SKID_MAX_SEGMENTS);
    clearSkidState(st);
    expect(st.count).toBe(0);
    expect(st.cursor).toBe(0);
  });

  it('breaks the ribbon on teleports / resets instead of connecting across the map', () => {
    const st = createSkidState();
    const tr = flatTrack('tarmac');
    updateSkidMarks(st, tr, makeTel({ z: 10 }), 0.33);
    expect(st.count).toBe(0);
    resetSkidTrail(st);
    updateSkidMarks(st, tr, makeTel({ z: 500 }), 0.33);
    expect(st.count).toBe(0);
    updateSkidMarks(st, tr, makeTel({ z: 100 }), 0.33); // 400 m jump must not connect
    expect(st.count).toBe(0);
  });
});
