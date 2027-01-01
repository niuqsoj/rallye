import { describe, it, expect } from 'vitest';
import {
  pickNavTarget, createRepeatState, updateRepeat, stepRange, cycleIndex, dirFromVector,
  NAV_REPEAT_DELAY, NAV_REPEAT_RATE, type NavRect,
} from '../src/gamepadNav';

const rect = (id: string, x: number, y: number, w = 100, h = 40): NavRect & { id: string } => ({ id, x, y, w, h });

describe('gamepad spatial focus navigation', () => {
  const items = [
    rect('tl', 0, 0), rect('tr', 300, 0),
    rect('ml', 0, 80), rect('mr', 300, 80),
    rect('bl', 0, 160), rect('br', 300, 160),
  ];
  it('moves in the requested direction and prefers aligned targets', () => {
    expect(pickNavTarget(items, items[0], 'right')?.id).toBe('tr');
    expect(pickNavTarget(items, items[0], 'down')?.id).toBe('ml');
    expect(pickNavTarget(items, items[3], 'down')?.id).toBe('br');
    expect(pickNavTarget(items, items[4], 'up')?.id).toBe('ml');
    expect(pickNavTarget(items, items[2], 'up')?.id).toBe('tl');
    expect(pickNavTarget(items, items[3], 'left')?.id).toBe('ml');
    expect(pickNavTarget(items, items[1], 'right')).toBeNull();
    expect(pickNavTarget(items, items[0], 'up')).toBeNull();
  });
  it('starts from the first control when nothing is focused', () => {
    expect(pickNavTarget(items, null, 'down')?.id).toBe('tl');
    expect(pickNavTarget([], null, 'down')).toBeNull();
  });
  it('does not jump to a control that is mostly behind the current one', () => {
    const row = [rect('a', 0, 0), rect('b', 110, 0), rect('c', 220, 0)];
    expect(pickNavTarget(row, row[0], 'right')?.id).toBe('b');
    expect(pickNavTarget(row, row[2], 'right')).toBeNull();
    expect(pickNavTarget(row, row[1], 'left')?.id).toBe('a');
  });
  it('prefers the next form row over a farther aligned button', () => {
    const tab = rect('tab', 0, 0, 90, 30);
    const slider = rect('slider', 0, 42, 260, 24);
    const filterL = rect('filterL', 0, 110, 110, 30);
    const filterR = rect('filterR', 140, 110, 110, 30);
    const form = [tab, slider, filterL, filterR];
    expect(pickNavTarget(form, tab, 'down')?.id).toBe('slider');
    expect(pickNavTarget(form, slider, 'down')?.id).toBe('filterR');
    expect(pickNavTarget(form, filterL, 'right')?.id).toBe('filterR');
  });
});

describe('repeat timing', () => {
  it('fires once on press, waits the initial delay, then repeats at a steady rate', () => {
    const st = createRepeatState();
    expect(updateRepeat(st, 'down', 0.016)).toBe(1);
    let steps = 0;
    let t = 0.016;
    while (t < NAV_REPEAT_DELAY - 0.02) { t += 0.016; steps += updateRepeat(st, 'down', 0.016); }
    expect(steps).toBe(0);
    for (let i = 0; i < 20; i++) steps += updateRepeat(st, 'down', 0.016);
    expect(steps).toBeGreaterThanOrEqual(2);
    expect(steps).toBeLessThanOrEqual(4);
  });
  it('does not repeat when released or when the direction changes', () => {
    const st = createRepeatState();
    expect(updateRepeat(st, 'up', 0.016)).toBe(1);
    expect(updateRepeat(st, null, 0.016)).toBe(0);
    expect(updateRepeat(st, 'up', 0.016)).toBe(1);
    expect(updateRepeat(st, 'left', 0.016)).toBe(1);
    expect(updateRepeat(st, 'left', 0.02)).toBe(0);
    expect(updateRepeat(st, null, 0.02)).toBe(0);
  });
});

describe('range / select helpers', () => {
  it('steps and clamps range values on a snapped grid', () => {
    expect(stepRange(0, -3, 3, 0.25, 1)).toBe(0.25);
    expect(stepRange(3, -3, 3, 0.25, 1)).toBe(3);
    expect(stepRange(-3, -3, 3, 0.25, -1)).toBe(-3);
    expect(stepRange(0.55, 0, 1, 0.05, -1)).toBeCloseTo(0.5, 5);
    expect(stepRange(10, 0, 100, 0, 1)).toBe(11);
  });
  it('cycles select indices with wrap-around', () => {
    expect(cycleIndex(0, 3, 1)).toBe(1);
    expect(cycleIndex(2, 3, 1)).toBe(0);
    expect(cycleIndex(0, 3, -1)).toBe(2);
    expect(cycleIndex(0, 0, 1)).toBe(0);
  });
  it('derives a dominant direction above the deadzone', () => {
    expect(dirFromVector(0.1, 0.1)).toBeNull();
    expect(dirFromVector(0.8, 0.2)).toBe('right');
    expect(dirFromVector(-0.3, -0.9)).toBe('up');
    expect(dirFromVector(0, 0.6)).toBe('down');
    expect(dirFromVector(-0.6, 0)).toBe('left');
  });
});
