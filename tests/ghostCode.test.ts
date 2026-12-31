import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  encodeGhostCode, decodeGhostCode, encodeGhostPayload, decodeGhostPayload, GhostCodeError,
  crc32, toBase64Url, fromBase64Url, GHOST_CODE_PREFIX, GHOST_SAMPLE_RATE,
} from '../src/ghostCode';
import { ghostRunFits, resolveGhostPick, type GhostRecord, type GhostRun } from '../src/storage';
import { getTranslations } from '../src/i18n';

function makeGhost(seconds = 10, overrides: Partial<GhostRecord> = {}): GhostRecord {
  const n = Math.round(seconds * GHOST_SAMPLE_RATE) + 1;
  const samples = new Float32Array(n * 9);
  let x = 0, y = 0.7, z = 0;
  for (let i = 0; i < n; i++) {
    const t = i / GHOST_SAMPLE_RATE;
    const ang = t * 0.3;
    const speed = 12 + Math.sin(t * 0.8) * 9;
    x += Math.sin(ang) * speed / GHOST_SAMPLE_RATE * 0.2;
    z += Math.cos(ang) * speed / GHOST_SAMPLE_RATE;
    y = 0.7 + Math.sin(t * 1.7) * 0.05;
    const o = i * 9;
    samples[o] = x; samples[o + 1] = y; samples[o + 2] = z;
    // yaw-only quaternion
    samples[o + 3] = 0; samples[o + 4] = Math.sin(ang * 0.5); samples[o + 5] = 0; samples[o + 6] = Math.cos(ang * 0.5);
    samples[o + 7] = Math.sin(t * 0.9) * 0.35;
    samples[o + 8] = speed;
  }
  return {
    stage: 'alpine', car: 'aigle', livery: 1, time: seconds,
    samples, splitTimes: [seconds * 0.3, seconds * 0.62, seconds * 0.84],
    ...overrides,
  };
}

function resign(raw: Uint8Array): Uint8Array {
  const out = new Uint8Array(raw);
  const body = out.subarray(0, out.length - 4);
  const crc = crc32(body);
  new DataView(out.buffer).setUint32(out.length - 4, crc, true);
  return out;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('base64url + checksum helpers', () => {
  it('round-trips byte arrays of every tail length', () => {
    for (let n = 0; n < 12; n++) {
      const b = new Uint8Array(n);
      for (let i = 0; i < n; i++) b[i] = (i * 73 + n * 11) & 255;
      expect(Array.from(fromBase64Url(toBase64Url(b)))).toEqual(Array.from(b));
    }
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('ghost code round-trip', () => {
  it('compresses, decodes and preserves stage, car, livery, time, splits and samples', async () => {
    const rec = makeGhost(12, { stage: 'snow', car: 'vif', livery: 2, splitTimes: [3.1, 6.7, 10.2] });
    const code = await encodeGhostCode(rec);
    expect(code.startsWith(GHOST_CODE_PREFIX)).toBe(true);
    expect(code).toMatch(/^[A-Za-z0-9._-]+$/);
    const out = await decodeGhostCode(code);
    expect(out.stage).toBe('snow'); expect(out.car).toBe('vif'); expect(out.livery).toBe(2);
    expect(out.time).toBeCloseTo(rec.time, 3);
    expect(out.splitTimes).toEqual(rec.splitTimes);
    expect(out.samples.length).toBe(rec.samples.length);
    let maxPosErr = 0, maxSteerErr = 0, maxSpeedErr = 0, minDot = 1;
    for (let i = 0; i < rec.samples.length; i += 9) {
      for (let k = 0; k < 3; k++) maxPosErr = Math.max(maxPosErr, Math.abs(out.samples[i + k] - rec.samples[i + k]));
      maxSteerErr = Math.max(maxSteerErr, Math.abs(out.samples[i + 7] - rec.samples[i + 7]));
      maxSpeedErr = Math.max(maxSpeedErr, Math.abs(out.samples[i + 8] - rec.samples[i + 8]));
      const dot = (out.samples[i + 3] * rec.samples[i + 3] + out.samples[i + 4] * rec.samples[i + 4]
        + out.samples[i + 5] * rec.samples[i + 5] + out.samples[i + 6] * rec.samples[i + 6]);
      minDot = Math.min(minDot, Math.abs(dot));
    }
    expect(maxPosErr).toBeLessThanOrEqual(0.0051);
    expect(maxSteerErr).toBeLessThanOrEqual(1 / 30000);
    expect(maxSpeedErr).toBeLessThanOrEqual(120 / 65535);
    expect(minDot).toBeGreaterThan(0.99999);
  });

  it('tolerates whitespace/newlines and falls back to an uncompressed payload', async () => {
    const rec = makeGhost(4, { stage: 'forest', car: 'nord', livery: 0 });
    const raw = await encodeGhostCode(rec);
    const wrapped = raw.slice(0, 30) + '\n' + raw.slice(30);
    expect((await decodeGhostCode(wrapped)).samples.length).toBe(rec.samples.length);

    vi.stubGlobal('CompressionStream', undefined);
    const plain = await encodeGhostCode(rec);
    expect(plain.startsWith(GHOST_CODE_PREFIX)).toBe(true);
    expect(fromBase64Url(plain.slice(GHOST_CODE_PREFIX.length))[0]).toBe(0);
    const out = await decodeGhostCode(plain);
    expect(out.stage).toBe('forest'); expect(out.samples.length).toBe(rec.samples.length);
  });

  it('keeps a typical stage code compact', async () => {
    const rec = makeGhost(240);
    const code = await encodeGhostCode(rec);
    // 20 Hz × 4 min = 4801 samples; the text code must stay paste-friendly (tens of KB).
    expect(code.length).toBeLessThan(70000);
    expect(code.length).toBeGreaterThan(1000);
  });

  it('reports unsupported browsers instead of throwing when decompression is unavailable', async () => {
    const code = await encodeGhostCode(makeGhost(5));
    const payload = fromBase64Url(code.slice(GHOST_CODE_PREFIX.length));
    expect(payload[0] & 1).toBe(1);
    vi.stubGlobal('DecompressionStream', undefined);
    await expect(decodeGhostCode(code)).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('ghost code validation', () => {
  const expectCode = async (p: Promise<unknown>, code: string) => {
    await expect(p).rejects.toBeInstanceOf(GhostCodeError);
    await expect(p).rejects.toMatchObject({ code });
  };

  it('rejects empty, mistyped, truncated and tampered codes', async () => {
    const rec = makeGhost(5);
    const code = await encodeGhostCode(rec);
    await expectCode(decodeGhostCode(''), 'empty');
    await expectCode(decodeGhostCode('   \n '), 'empty');
    await expectCode(decodeGhostCode('hello world'), 'format');
    await expectCode(decodeGhostCode('RLYG2.' + code.slice(6)), 'format');
    await expectCode(decodeGhostCode(GHOST_CODE_PREFIX), 'format');
    await expect(decodeGhostCode(code.slice(0, code.length - 12))).rejects.toMatchObject({ code: expect.stringMatching(/^(checksum|corrupt)$/) });
    const mid = Math.floor(code.length / 2);
    const flip = code[mid] === 'A' ? 'B' : 'A';
    const bad = code.slice(0, mid) + flip + code.slice(mid + 1);
    await expect(decodeGhostCode(bad)).rejects.toBeInstanceOf(GhostCodeError);
  });

  it('rejects unknown envelope flags', async () => {
    const env = new Uint8Array([2, 1, 2, 3, 4]);
    await expectCode(decodeGhostCode(GHOST_CODE_PREFIX + toBase64Url(env)), 'version');
  });

  it('validates field ranges with a valid checksum', async () => {
    const base = encodeGhostPayload(makeGhost(3));
    const mutate = (fn: (b: Uint8Array) => void) => { const b = new Uint8Array(base); fn(b); return resign(b); };
    // byte layout: version, stage, car, livery, count lo/hi, time(4), splitCount...
    expect(decodeGhostPayload(base).stage).toBe('alpine');
    expect(() => decodeGhostPayload(mutate(b => { b[0] = 2; }))).toThrowError(expect.objectContaining({ code: 'version' }));
    expect(() => decodeGhostPayload(mutate(b => { b[1] = 99; }))).toThrowError(expect.objectContaining({ code: 'stage' }));
    expect(() => decodeGhostPayload(mutate(b => { b[2] = 99; }))).toThrowError(expect.objectContaining({ code: 'car' }));
    expect(() => decodeGhostPayload(mutate(b => { b[3] = 99; }))).toThrowError(expect.objectContaining({ code: 'livery' }));
    expect(() => decodeGhostPayload(mutate(b => { b[4] = 1; b[5] = 0; }))).toThrowError(expect.objectContaining({ code: 'samples' }));
    expect(() => decodeGhostPayload(mutate(b => { b[4] = 0; b[5] = 60; }))).toThrowError(expect.objectContaining({ code: 'samples' }));
    // truncating the body without updating the CRC is a checksum failure
    expect(() => decodeGhostPayload(base.subarray(0, base.length - 5))).toThrowError(expect.objectContaining({ code: 'checksum' }));
  });

  it('refuses to encode malformed records', () => {
    expect(() => encodeGhostPayload(makeGhost(2, { livery: 99 }))).toThrowError(expect.objectContaining({ code: 'livery' }));
    expect(() => encodeGhostPayload(makeGhost(2, { time: 999 }))).toThrowError(expect.objectContaining({ code: 'time' }));
    expect(() => encodeGhostPayload(makeGhost(2, { splitTimes: [3, 1] }))).toThrowError(expect.objectContaining({ code: 'splits' }));
    expect(() => encodeGhostPayload(makeGhost(2, { splitTimes: [1, 2, 3, 4] }))).toThrowError(expect.objectContaining({ code: 'splits' }));
    const short = makeGhost(2); short.samples = short.samples.slice(0, 9);
    expect(() => encodeGhostPayload(short)).toThrowError(expect.objectContaining({ code: 'samples' }));
  });
});

describe('ghost/share UI copy', () => {
  it('has EN + FR strings for every dynamic ghost error, recap clip and picker label', () => {
    const dict = getTranslations();
    const codes = ['empty', 'format', 'version', 'checksum', 'corrupt', 'stage', 'car', 'livery', 'samples', 'time', 'splits', 'unsupported', 'storage', 'encode'];
    const keys = [
      ...codes.map(c => `ghost.err.${c}`),
      'ghost.optBest', 'ghost.optArchive', 'ghost.optImport', 'ghost.imported', 'ghost.importedOther',
      'results.shareGhost', 'results.watchRecap', 'settings.stageRecap', 'settings.stageRecapNote',
      ...['start', 'action', 'finish', 'full'].map(k => `recap.clip.${k}`),
    ];
    for (const k of keys) {
      expect(dict[k]?.en?.trim().length, `${k}.en`).toBeGreaterThan(0);
      expect(dict[k]?.fr?.trim().length, `${k}.fr`).toBeGreaterThan(0);
    }
  });
});

describe('rival ghost selection rules', () => {
  const run = (id: string, source: 'archive' | 'import', stage: GhostRecord['stage'], car: GhostRecord['car']): GhostRun => ({
    ...makeGhost(1, { stage, car }), id, date: 1, source,
  });
  const runs = [
    run('a-alpine-aigle', 'archive', 'alpine', 'aigle'),
    run('a-alpine-nord', 'archive', 'alpine', 'nord'),
    run('i-alpine-vif', 'import', 'alpine', 'vif'),
    run('i-snow-aigle', 'import', 'snow', 'aigle'),
  ];

  it('matches archives to the player car and imports to the whole stage', () => {
    expect(ghostRunFits(runs[0], 'alpine', 'aigle')).toBe(true);
    expect(ghostRunFits(runs[1], 'alpine', 'aigle')).toBe(false);
    expect(ghostRunFits(runs[2], 'alpine', 'aigle')).toBe(true);
    expect(ghostRunFits(runs[2], 'alpine', 'nord')).toBe(true);
    expect(ghostRunFits(runs[2], 'snow', 'aigle')).toBe(false);
    expect(ghostRunFits(runs[3], 'alpine', 'aigle')).toBe(false);
  });

  it('resolves valid picks and falls back to best for unknown or mismatched ids', () => {
    expect(resolveGhostPick(runs, 'alpine', 'aigle', 'i-alpine-vif')?.id).toBe('i-alpine-vif');
    expect(resolveGhostPick(runs, 'alpine', 'aigle', 'a-alpine-aigle')?.id).toBe('a-alpine-aigle');
    expect(resolveGhostPick(runs, 'alpine', 'aigle', 'a-alpine-nord')).toBeNull();
    expect(resolveGhostPick(runs, 'alpine', 'aigle', 'i-snow-aigle')).toBeNull();
    expect(resolveGhostPick(runs, 'alpine', 'aigle', 'missing')).toBeNull();
    expect(resolveGhostPick(runs, 'alpine', 'aigle', 'best')).toBeNull();
    expect(resolveGhostPick(runs, 'alpine', 'aigle', undefined)).toBeNull();
  });
});
