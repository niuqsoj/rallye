import { CAR_ORDER, CARS, STAGE_ORDER, type CarId, type StageId } from './config';
import type { GhostRecord } from './storage';

/**
 * Shareable ghost codes.
 *
 * Text form: `RLYG1.` + base64url(flags byte + payload) where flags bit 0 marks a
 * raw-DEFLATE payload. The payload stores everything needed to race the ghost:
 * stage, car, livery, time, splits and 20 Hz samples quantised to ~14 bytes each.
 * A CRC32 covers the payload so truncated or mistyped codes fail cleanly.
 */

export type GhostCodeErrorCode =
  | 'empty' | 'format' | 'version' | 'checksum' | 'corrupt'
  | 'stage' | 'car' | 'livery' | 'samples' | 'time' | 'splits' | 'unsupported';

export class GhostCodeError extends Error {
  code: GhostCodeErrorCode;
  constructor(code: GhostCodeErrorCode) {
    super(`ghost code: ${code}`);
    this.name = 'GhostCodeError';
    this.code = code;
  }
}

export const GHOST_CODE_PREFIX = 'RLYG1.';
export const GHOST_SAMPLE_RATE = 20;
export const GHOST_MAX_SAMPLES = 20 * 60 * 12;

const FLAG_DEFLATE = 1;
const VERSION = 1;
const POS_SCALE = 100; // centimetres
const STEER_SCALE = 30000;
const SPEED_MAX = 120; // m/s

class ByteWriter {
  private buf = new Uint8Array(256);
  private len = 0;
  private ensure(n: number) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < this.len + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  u8(v: number) { this.ensure(1); this.buf[this.len++] = v & 255; }
  u16(v: number) { this.ensure(2); this.buf[this.len++] = v & 255; this.buf[this.len++] = (v >>> 8) & 255; }
  u32(v: number) { this.ensure(4); this.buf[this.len++] = v & 255; this.buf[this.len++] = (v >>> 8) & 255; this.buf[this.len++] = (v >>> 16) & 255; this.buf[this.len++] = (v >>> 24) & 255; }
  i16(v: number) { this.u16(v < 0 ? v + 0x10000 : v); }
  i32(v: number) { this.u32(v < 0 ? v + 0x100000000 : v); }
  bytes(b: Uint8Array) { this.ensure(b.length); this.buf.set(b, this.len); this.len += b.length; }
  finish(): Uint8Array { return this.buf.slice(0, this.len); }
}

class ByteReader {
  pos = 0;
  private view: DataView;
  constructor(private buf: Uint8Array) { this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); }
  private need(n: number) { if (this.pos + n > this.buf.length) throw new GhostCodeError('corrupt'); }
  u8() { this.need(1); return this.buf[this.pos++]; }
  u16() { this.need(2); const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  u32() { this.need(4); const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  i16() { this.need(2); const v = this.view.getInt16(this.pos, true); this.pos += 2; return v; }
  i32() { this.need(4); const v = this.view.getInt32(this.pos, true); this.pos += 4; return v; }
  get remaining() { return this.buf.length - this.pos; }
}

// -- checksum ---------------------------------------------------------------
let crcTable: Uint32Array | null = null;
function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  crcTable = t;
  return t;
}
export function crc32(bytes: Uint8Array): number {
  const t = getCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// -- base64url --------------------------------------------------------------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_INV = (() => {
  const a = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) a[B64.charCodeAt(i)] = i;
  return a;
})();

export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >>> 18) & 63] + B64[(n >>> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >>> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}

export function fromBase64Url(text: string): Uint8Array {
  if (text.length % 4 === 1) throw new GhostCodeError('format');
  const outLen = Math.floor(text.length * 3 / 4);
  const out = new Uint8Array(outLen);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const c0 = text.charCodeAt(i), c1 = text.charCodeAt(i + 1);
    const c2 = i + 2 < text.length ? text.charCodeAt(i + 2) : -1;
    const c3 = i + 3 < text.length ? text.charCodeAt(i + 3) : -1;
    const v0 = c0 < 128 ? B64_INV[c0] : -1, v1 = c1 < 128 ? B64_INV[c1] : -1;
    const v2 = c2 >= 0 ? (c2 < 128 ? B64_INV[c2] : -1) : 0;
    const v3 = c3 >= 0 ? (c3 < 128 ? B64_INV[c3] : -1) : 0;
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) throw new GhostCodeError('format');
    const n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (o < outLen) out[o++] = (n >>> 16) & 255;
    if (i + 2 < text.length && o < outLen) out[o++] = (n >>> 8) & 255;
    if (i + 3 < text.length && o < outLen) out[o++] = n & 255;
  }
  return o === outLen ? out : out.slice(0, o);
}

// -- transforms -------------------------------------------------------------
async function transform(bytes: Uint8Array, kind: 'deflate' | 'inflate'): Promise<Uint8Array> {
  const Ctor = kind === 'deflate' ? (globalThis as any).CompressionStream : (globalThis as any).DecompressionStream;
  if (!Ctor) throw new Error('streams unavailable');
  const stream = new Ctor('deflate-raw');
  const readPromise = (async () => {
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); total += value.length;
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  })();
  const writePromise = (async () => {
    const writer = stream.writable.getWriter();
    await writer.write(bytes);
    await writer.close();
  })();
  // Promise.all attaches rejection handlers to both sides, so a broken/truncated
  // deflate stream cannot surface as an unhandled rejection in either browser or Node.
  const [, out] = await Promise.all([writePromise, readPromise]);
  return out;
}

export function hasGhostCompression(): boolean {
  return typeof (globalThis as any).CompressionStream === 'function' && typeof (globalThis as any).DecompressionStream === 'function';
}

// -- quantisation -----------------------------------------------------------
function quantPos(v: number): number {
  if (!Number.isFinite(v)) throw new GhostCodeError('corrupt');
  const cm = Math.round(v * POS_SCALE);
  if (cm < -2147483648 || cm > 2147483647) throw new GhostCodeError('corrupt');
  return cm;
}

const Q_SCALE = 1023;
const INV_SQRT2 = Math.SQRT1_2;

export function encodeQuat(qx: number, qy: number, qz: number, qw: number): number {
  const q = [qx, qy, qz, qw];
  const len = Math.hypot(qx, qy, qz, qw);
  if (!Number.isFinite(len) || len < 1e-6) return (3 << 30);
  for (let i = 0; i < 4; i++) q[i] /= len;
  let big = 0;
  for (let i = 1; i < 4; i++) if (Math.abs(q[i]) > Math.abs(q[big])) big = i;
  const sign = q[big] < 0 ? -1 : 1;
  const rest: number[] = [];
  for (let i = 0; i < 4; i++) if (i !== big) rest.push(q[i] * sign);
  // Largest component is implicit; each other component lies in [-1/√2, 1/√2].
  const enc = (v: number) => Math.max(0, Math.min(Q_SCALE, Math.round((v * INV_SQRT2 + 0.5) * Q_SCALE)));
  // big (2 bits) | a (10) | b (10) | c (10) = 32 bits
  return (((big & 3) << 30) | (enc(rest[0]) << 20) | (enc(rest[1]) << 10) | enc(rest[2])) >>> 0;
}

export function decodeQuat(code: number): [number, number, number, number] {
  const big = (code >>> 30) & 3;
  const dec = (v: number) => ((v & Q_SCALE) / Q_SCALE * 2 - 1) * INV_SQRT2;
  const a = dec(code >>> 20), b = dec(code >>> 10), c = dec(code);
  const l = Math.sqrt(Math.max(0, 1 - (a * a + b * b + c * c)));
  const q = [0, 0, 0, 0];
  q[big] = l;
  let k = 0;
  for (let i = 0; i < 4; i++) if (i !== big) q[i] = [a, b, c][k++];
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

// -- codec ------------------------------------------------------------------
export function encodeGhostPayload(rec: GhostRecord): Uint8Array {
  if (!STAGE_ORDER.includes(rec.stage)) throw new GhostCodeError('stage');
  if (!CAR_ORDER.includes(rec.car)) throw new GhostCodeError('car');
  const car = CARS[rec.car];
  const livery = Math.floor(rec.livery);
  if (!Number.isFinite(livery) || livery < 0 || livery >= car.liveries.length) throw new GhostCodeError('livery');
  const n = Math.floor(rec.samples.length / 9);
  if (!Number.isFinite(rec.time) || rec.time <= 0 || n < 2 || n > GHOST_MAX_SAMPLES) throw new GhostCodeError('samples');
  if (rec.samples.length !== n * 9) throw new GhostCodeError('corrupt');
  const maxExpected = (n - 1) / GHOST_SAMPLE_RATE + 3;
  if (rec.time > maxExpected) throw new GhostCodeError('time');
  const splits = rec.splitTimes ?? [];
  if (!Array.isArray(splits) || splits.length > 3) throw new GhostCodeError('splits');
  let prevSplit = -1;
  for (const s of splits) {
    if (!Number.isFinite(s) || s < prevSplit - 1e-6 || s > rec.time + 1e-3) throw new GhostCodeError('splits');
    prevSplit = s;
  }

  const w = new ByteWriter();
  w.u8(VERSION);
  w.u8(STAGE_ORDER.indexOf(rec.stage));
  w.u8(CAR_ORDER.indexOf(rec.car));
  w.u8(livery);
  w.u16(n);
  w.u32(Math.max(0, Math.round(rec.time * 1000)));
  w.u8(splits.length);
  for (const s of splits) w.u32(Math.max(0, Math.round(s * 1000)));

  let px = 0, py = 0, pz = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    const x = quantPos(rec.samples[o]), y = quantPos(rec.samples[o + 1]), z = quantPos(rec.samples[o + 2]);
    if (i === 0) {
      w.i32(x); w.i32(y); w.i32(z);
    } else {
      const dx = x - px, dy = y - py, dz = z - pz;
      // 16-bit centimetre deltas cover a 327 m jump between 20 Hz samples.
      if (Math.abs(dx) > 32767 || Math.abs(dy) > 32767 || Math.abs(dz) > 32767) throw new GhostCodeError('corrupt');
      w.i16(dx); w.i16(dy); w.i16(dz);
    }
    px = x; py = y; pz = z;
    const qx = rec.samples[o + 3], qy = rec.samples[o + 4], qz = rec.samples[o + 5], qw = rec.samples[o + 6];
    w.u32(encodeQuat(qx, qy, qz, qw));
    w.i16(Math.max(-32768, Math.min(32767, Math.round((rec.samples[o + 7] || 0) * STEER_SCALE))));
    const speed = Math.max(0, Math.min(SPEED_MAX, Number.isFinite(rec.samples[o + 8]) ? rec.samples[o + 8] : 0));
    w.u16(Math.round(speed / SPEED_MAX * 65535));
  }
  const payload = w.finish();
  const crc = crc32(payload);
  const out = new ByteWriter();
  out.bytes(payload);
  out.u32(crc);
  return out.finish();
}

export function decodeGhostPayload(bytes: Uint8Array): GhostRecord {
  if (bytes.length < 4) throw new GhostCodeError('corrupt');
  const body = bytes.subarray(0, bytes.length - 4);
  const expected = new DataView(bytes.buffer, bytes.byteOffset + bytes.byteLength - 4, 4).getUint32(0, true);
  if (crc32(body) !== expected) throw new GhostCodeError('checksum');
  const r = new ByteReader(body);
  const version = r.u8();
  if (version !== VERSION) throw new GhostCodeError('version');
  const stageIdx = r.u8(), carIdx = r.u8(), livery = r.u8();
  if (stageIdx >= STAGE_ORDER.length) throw new GhostCodeError('stage');
  if (carIdx >= CAR_ORDER.length) throw new GhostCodeError('car');
  const stage: StageId = STAGE_ORDER[stageIdx];
  const car: CarId = CAR_ORDER[carIdx];
  if (livery >= CARS[car].liveries.length) throw new GhostCodeError('livery');
  const n = r.u16();
  if (n < 2 || n > GHOST_MAX_SAMPLES) throw new GhostCodeError('samples');
  const time = r.u32() / 1000;
  if (!(time > 0) || time > (n - 1) / GHOST_SAMPLE_RATE + 3) throw new GhostCodeError('time');
  const splitCount = r.u8();
  if (splitCount > 3) throw new GhostCodeError('splits');
  const splitTimes: number[] = [];
  let prevSplit = -1;
  for (let i = 0; i < splitCount; i++) {
    const s = r.u32() / 1000;
    if (s < prevSplit - 1e-6 || s > time + 1e-3) throw new GhostCodeError('splits');
    splitTimes.push(s); prevSplit = s;
  }
  let px = r.i32(), py = r.i32(), pz = r.i32();
  const samples = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    if (i > 0) { px += r.i16(); py += r.i16(); pz += r.i16(); }
    const o = i * 9;
    samples[o] = px / POS_SCALE; samples[o + 1] = py / POS_SCALE; samples[o + 2] = pz / POS_SCALE;
    const q = decodeQuat(r.u32());
    samples[o + 3] = q[0]; samples[o + 4] = q[1]; samples[o + 5] = q[2]; samples[o + 6] = q[3];
    samples[o + 7] = r.i16() / STEER_SCALE;
    samples[o + 8] = r.u16() / 65535 * SPEED_MAX;
  }
  if (r.remaining !== 0) throw new GhostCodeError('corrupt');
  return { stage, car, livery, time, samples, splitTimes };
}

export async function encodeGhostCode(rec: GhostRecord): Promise<string> {
  const raw = encodeGhostPayload(rec);
  let flags = 0;
  let data = raw;
  if (hasGhostCompression()) {
    try {
      data = await transform(raw, 'deflate');
      flags = FLAG_DEFLATE;
    } catch {
      flags = 0; data = raw;
    }
  }
  const envelope = new Uint8Array(data.length + 1);
  envelope[0] = flags; envelope.set(data, 1);
  return GHOST_CODE_PREFIX + toBase64Url(envelope);
}

export async function decodeGhostCode(text: string): Promise<GhostRecord> {
  const clean = String(text ?? '').replace(/\s+/g, '');
  if (!clean) throw new GhostCodeError('empty');
  if (!clean.startsWith(GHOST_CODE_PREFIX)) throw new GhostCodeError('format');
  const body = clean.slice(GHOST_CODE_PREFIX.length);
  if (!body) throw new GhostCodeError('format');
  const envelope = fromBase64Url(body);
  if (envelope.length < 2) throw new GhostCodeError('format');
  const flags = envelope[0];
  if (flags & ~FLAG_DEFLATE) throw new GhostCodeError('version');
  let raw = envelope.subarray(1);
  if (flags & FLAG_DEFLATE) {
    if (typeof (globalThis as any).DecompressionStream !== 'function') throw new GhostCodeError('unsupported');
    try { raw = await transform(raw, 'inflate'); }
    catch { throw new GhostCodeError('corrupt'); }
  }
  return decodeGhostPayload(raw);
}
