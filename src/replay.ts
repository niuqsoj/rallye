import { clamp, lerp, quatSlerp, type Quat, type V3 } from './math';
import type { CarId, StageId } from './config';

/**
 * Rich replay buffer for the post-stage TV recap. Samples are recorded at 30 Hz
 * from the fixed simulation step, in the GLB model frame (grounded pose and
 * suspension travel), so playback can feed the renderer without any physics.
 * Like the ghost recorder this module is pure: no DOM, GPU or storage imports.
 */

export const REPLAY_SAMPLE_HZ = 30;
export const REPLAY_SAMPLE_DT = 1 / REPLAY_SAMPLE_HZ;

export interface ReplaySample {
  t: number;
  p: V3;
  q: Quat;
  travel: [number, number, number, number];
  /** Visual front-wheel steer, positive = right. */
  steer: number;
  /** Per-wheel spin in GLB order FL, FR, RL, RR (radians). */
  wheelSpin: [number, number, number, number];
  throttle: number;
  brake: number;
  /** Driver steer input, -1 left .. +1 right. */
  steerInput: number;
  handbrake: number;
  gear: number;
  speed: number;
  rpm: number;
  s: number;
  lateral: number;
  slip: number;
  onRoad: boolean;
}

export type ReplayEventType = 'reset' | 'collision' | 'landing' | 'finish' | 'split';
export interface ReplayEvent {
  t: number;
  type: ReplayEventType;
  value?: number;
}

export interface StageReplay {
  stage: StageId;
  car: CarId;
  livery: number;
  samples: ReplaySample[];
  events: ReplayEvent[];
  splits: number[];
  finishTime: number;
  /** Last recorded sample time. */
  duration: number;
}

export class ReplayRecorder {
  readonly stage: StageId;
  readonly car: CarId;
  readonly livery: number;
  readonly samples: ReplaySample[] = [];
  readonly events: ReplayEvent[] = [];
  splits: number[] = [];
  finishTime = 0;

  constructor(stage: StageId, car: CarId, livery: number) {
    this.stage = stage; this.car = car; this.livery = livery;
  }

  add(sample: ReplaySample) {
    if (!Number.isFinite(sample.t)) return;
    const last = this.samples[this.samples.length - 1];
    if (last && sample.t <= last.t + 1e-6) return;
    this.samples.push(sample);
  }

  addEvent(t: number, type: ReplayEventType, value = 0) {
    this.events.push({ t, type, value });
  }

  markFinish(t: number, finishTime: number) {
    this.finishTime = finishTime;
    this.addEvent(t, 'finish', finishTime);
  }

  finish(): StageReplay | null {
    if (this.samples.length < 2) return null;
    return {
      stage: this.stage, car: this.car, livery: this.livery,
      samples: this.samples, events: this.events, splits: [...this.splits],
      finishTime: this.finishTime || this.samples[this.samples.length - 1].t,
      duration: this.samples[this.samples.length - 1].t,
    };
  }
}

function lowerBound(samples: ReplaySample[], t: number): number {
  let lo = 0, hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t < t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Interpolate a replay sample at arbitrary time (clamped to the recorded range). */
export function sampleReplay(replay: StageReplay, t: number): ReplaySample | null {
  const ss = replay.samples;
  if (!ss.length) return null;
  if (t <= ss[0].t) return cloneSample(ss[0]);
  const last = ss[ss.length - 1];
  if (t >= last.t) return cloneSample(last);
  const hi = lowerBound(ss, t);
  const a = ss[Math.max(0, hi - 1)], b = ss[Math.min(ss.length - 1, hi)];
  const span = b.t - a.t;
  const u = span > 1e-9 ? (t - a.t) / span : 0;
  const mix = (x: number, y: number) => lerp(x, y, u);
  const travel: [number, number, number, number] = [
    mix(a.travel[0], b.travel[0]), mix(a.travel[1], b.travel[1]), mix(a.travel[2], b.travel[2]), mix(a.travel[3], b.travel[3]),
  ];
  const spin: [number, number, number, number] = [
    mix(a.wheelSpin[0], b.wheelSpin[0]), mix(a.wheelSpin[1], b.wheelSpin[1]), mix(a.wheelSpin[2], b.wheelSpin[2]), mix(a.wheelSpin[3], b.wheelSpin[3]),
  ];
  return {
    t,
    p: [mix(a.p[0], b.p[0]), mix(a.p[1], b.p[1]), mix(a.p[2], b.p[2])],
    q: quatSlerp(a.q, b.q, u),
    travel,
    steer: mix(a.steer, b.steer),
    wheelSpin: spin,
    throttle: mix(a.throttle, b.throttle),
    brake: mix(a.brake, b.brake),
    steerInput: mix(a.steerInput, b.steerInput),
    handbrake: mix(a.handbrake, b.handbrake),
    gear: u < 0.5 ? a.gear : b.gear,
    speed: mix(a.speed, b.speed),
    rpm: mix(a.rpm, b.rpm),
    s: mix(a.s, b.s),
    lateral: mix(a.lateral, b.lateral),
    slip: mix(a.slip, b.slip),
    onRoad: u < 0.5 ? a.onRoad : b.onRoad,
  };
}

function cloneSample(s: ReplaySample): ReplaySample {
  return {
    ...s,
    p: [s.p[0], s.p[1], s.p[2]], q: [s.q[0], s.q[1], s.q[2], s.q[3]],
    travel: [s.travel[0], s.travel[1], s.travel[2], s.travel[3]],
    wheelSpin: [s.wheelSpin[0], s.wheelSpin[1], s.wheelSpin[2], s.wheelSpin[3]],
  };
}

// ---------------------------------------------------------------------------
// Recap planning
// ---------------------------------------------------------------------------

export type RecapClipKind = 'start' | 'action' | 'finish' | 'full';
export type ReplayShotKind = 'trackside' | 'orbit' | 'low' | 'chase' | 'finish';

export interface RecapShot {
  kind: ReplayShotKind;
  start: number;
  end: number;
  seed: number;
}

export interface RecapClip {
  kind: RecapClipKind;
  start: number;
  end: number;
  shots: RecapShot[];
}

export interface RecapPlan {
  clips: RecapClip[];
  duration: number;
  reduceMotion: boolean;
}

export interface RecapPlayback {
  clipIndex: number;
  shotIndex: number;
  clip: RecapClip;
  shot: RecapShot;
  replayTime: number;
  elapsed: number;
  duration: number;
  progress: number;
}

export interface RecapOptions {
  reduceMotion?: boolean;
  /** Target upper bound for an automatic recap; kept inside 15–20 s where the run allows. */
  maxDuration?: number;
}

const CLIP_START = 3.8;
const CLIP_ACTION = 4.6;
const CLIP_FINISH = 5.2;
const CLIP_FINISH_TAIL = 1.2;
const FULL_CLIP_LIMIT = 21;

function actionScore(s: ReplaySample): number {
  return clamp(s.speed / 42, 0, 1.2) * 1.1
    + Math.min(2, s.slip) * 1.5
    + Math.abs(s.steerInput) * 0.75
    + (s.onRoad ? 0 : 0.25);
}

function hasResetBetween(resets: number[], a: number, b: number): boolean {
  for (const t of resets) if (t > a - 0.05 && t < b + 0.35) return true;
  return false;
}

function splitClipShots(clip: Omit<RecapClip, 'shots'>, clipIndex: number, clipCount: number, reduceMotion: boolean): RecapShot[] {
  const dur = Math.max(0.05, clip.end - clip.start);
  const seed = (clipIndex + 1) * 131 + clipCount * 17;
  if (reduceMotion) {
    const kind: ReplayShotKind = clip.kind === 'finish' ? 'finish' : clip.kind === 'start' ? 'trackside' : 'orbit';
    return [{ kind, start: clip.start, end: clip.end, seed }];
  }
  const count = dur > 5.0 ? 3 : dur > 2.5 ? 2 : 1;
  let kinds: ReplayShotKind[];
  if (clip.kind === 'finish') kinds = ['trackside', 'chase', 'finish'];
  else if (clip.kind === 'start') kinds = ['low', 'chase', 'orbit'];
  else if (clip.kind === 'action') kinds = clipIndex % 2 === 0 ? ['trackside', 'orbit', 'chase'] : ['chase', 'trackside', 'orbit'];
  else kinds = ['low', 'chase', 'finish'];
  const chosen: ReplayShotKind[] = count === 1
    ? [clip.kind === 'finish' ? 'finish' : clip.kind === 'start' ? 'low' : clip.kind === 'full' ? 'trackside' : 'orbit']
    : count === 2 ? [kinds[0], kinds[2]] : kinds;
  const shots: RecapShot[] = [];
  for (let i = 0; i < count; i++) {
    const a = clip.start + dur * (i / count);
    const b = clip.start + dur * ((i + 1) / count);
    shots.push({ kind: chosen[i], start: a, end: b, seed: seed + (i + 1) * 37 });
  }
  return shots;
}

/**
 * Pick a ~15–20 s montage: launch, the strongest action windows and the finish.
 * Short runs replay almost whole; reset discontinuities are never included.
 */
export function planRecap(replay: StageReplay, opts: RecapOptions = {}): RecapPlan | null {
  const ss = replay.samples;
  if (!ss || ss.length < 4) return null;
  const first = ss[0].t, last = ss[ss.length - 1].t;
  const finish = clamp(replay.finishTime > first ? replay.finishTime : last, first, last);
  const span = finish - first;
  if (span < 0.8) return null;
  const reduceMotion = !!opts.reduceMotion;
  const maxDuration = opts.maxDuration ?? 20;
  const resets = replay.events.filter(e => e.type === 'reset').map(e => e.t);
  const events = replay.events.filter(e => e.type === 'collision' || e.type === 'landing');

  const raw: Omit<RecapClip, 'shots'>[] = [];
  const addClip = (kind: RecapClipKind, a: number, b: number) => {
    a = clamp(a, first, last); b = clamp(b, first, last);
    if (b - a < 0.6) return;
    if (hasResetBetween(resets, a, b)) return;
    raw.push({ kind, start: a, end: b });
  };

  if (span <= FULL_CLIP_LIMIT) {
    addClip('full', first, last);
  } else {
    const finishTail = Math.min(last, finish + CLIP_FINISH_TAIL);
    const finishStart = Math.max(first, Math.min(finish - 4.0, finishTail - 2.6));
    const startEnd = Math.min(first + CLIP_START, finishStart - 1.5);
    const midStart = startEnd + 0.15;
    const midEnd = finishStart - 0.15;
    const midLen = Math.max(0, midEnd - midStart);
    const canTwo = midLen >= CLIP_ACTION * 2 + 0.25;

    if (canTwo) {
      addClip('start', first, startEnd);
      addClip('finish', finishStart, finishTail);
      // Rank every clean 4.6 s window in the middle by speed/slip/input/events.
      const prefix = new Float64Array(ss.length + 1);
      for (let i = 0; i < ss.length; i++) prefix[i + 1] = prefix[i] + actionScore(ss[i]);
      const evBonus = (a: number, b: number) => {
        let v = 0;
        for (const e of events) if (e.t >= a && e.t <= b) v += e.type === 'collision' ? 1.8 : 1.2;
        return v;
      };
      const candidates: { a: number; b: number; score: number }[] = [];
      for (let a = midStart; a + CLIP_ACTION <= midEnd + 1e-6; a += 0.25) {
        const b = a + CLIP_ACTION;
        if (hasResetBetween(resets, a, b)) continue;
        const i0 = lowerBound(ss, a), i1 = lowerBound(ss, b);
        const count = Math.max(1, i1 - i0);
        const score = (prefix[i1] - prefix[i0]) / count + evBonus(a, b) / Math.max(1, count) * 2.4;
        candidates.push({ a, b, score });
      }
      candidates.sort((x, y) => y.score - x.score || x.a - y.a);
      const chosen: { a: number; b: number; score: number }[] = [];
      for (const c of candidates) {
        if (chosen.length >= 2) break;
        if (chosen.some(p => c.a < p.b + 0.2 && p.a < c.b + 0.2)) continue;
        chosen.push(c);
      }
      chosen.sort((x, y) => x.a - y.a);
      for (const c of chosen) addClip('action', c.a, c.b);
    } else {
      // Medium runs: one longer middle clip with slightly longer start/finish clips, ~16 s total.
      const startEndM = Math.min(first + 4.2, finishStart - 1.0);
      const finishStartM = Math.max(first, finish - 4.4);
      const finishEndM = Math.min(last, finish + CLIP_FINISH_TAIL);
      const aStart = first, bStart = startEndM;
      const mStart = startEndM + 0.12, mEnd = finishStartM - 0.12;
      addClip('start', aStart, bStart);
      addClip('finish', finishStartM, finishEndM);
      if (mEnd - mStart >= 1.2) {
        const ad = Math.min(6.2, mEnd - mStart);
        // Pick the best-scoring sub-window if the middle is longer than the clip.
        let bestA = mStart, bestScore = -Infinity;
        const prefix = new Float64Array(ss.length + 1);
        for (let i = 0; i < ss.length; i++) prefix[i + 1] = prefix[i] + actionScore(ss[i]);
        const evBonus = (a: number, b: number) => {
          let v = 0;
          for (const e of events) if (e.t >= a && e.t <= b) v += e.type === 'collision' ? 1.8 : 1.2;
          return v;
        };
        for (let a = mStart; a + ad <= mEnd + 1e-6; a += 0.25) {
          if (hasResetBetween(resets, a, a + ad)) continue;
          const i0 = lowerBound(ss, a), i1 = lowerBound(ss, a + ad);
          const count = Math.max(1, i1 - i0);
          const sc = (prefix[i1] - prefix[i0]) / count + evBonus(a, a + ad) / count * 2.4;
          if (sc > bestScore) { bestScore = sc; bestA = a; }
        }
        addClip('action', bestA, bestA + ad);
      }
    }
  }

  raw.sort((a, b) => a.start - b.start);
  // Enforce the upper duration bound by trimming the longest clip's tail, preserving the finish.
  let total = raw.reduce((n, c) => n + (c.end - c.start), 0);
  if (total > maxDuration) {
    for (let guard = 0; guard < 8 && total > maxDuration; guard++) {
      let longest = 0;
      for (let i = 1; i < raw.length; i++) if (raw[i].end - raw[i].start > raw[longest].end - raw[longest].start) longest = i;
      const over = total - maxDuration;
      const c = raw[longest];
      const cut = Math.min(over, c.end - c.start - 0.8);
      if (cut <= 0.001) break;
      if (c.kind === 'finish') c.start += cut; else c.end -= cut;
      total -= cut;
    }
  }
  const clips = raw.filter(c => c.end - c.start >= 0.6).map((c, i) => ({
    ...c,
    shots: splitClipShots(c, i, raw.length, reduceMotion),
  }));
  if (!clips.length) return null;
  const duration = clips.reduce((n, c) => n + (c.end - c.start), 0);
  if (duration < 0.5) return null;
  return { clips, duration, reduceMotion };
}

/** Resolve the replay time and camera shot for a recap playback clock. */
export function recapAt(plan: RecapPlan, elapsed: number): RecapPlayback {
  const total = plan.duration;
  let t = clamp(elapsed, 0, Math.max(0, total - 1e-6));
  let clipIndex = 0;
  for (let i = 0; i < plan.clips.length; i++) {
    const d = plan.clips[i].end - plan.clips[i].start;
    if (t < d || i === plan.clips.length - 1) { clipIndex = i; break; }
    t -= d;
  }
  const clip = plan.clips[clipIndex];
  const local = Math.min(Math.max(0, t), clip.end - clip.start);
  const replayTime = clip.start + local;
  let shotIndex = 0;
  for (let i = 0; i < clip.shots.length; i++) {
    const s = clip.shots[i];
    if (replayTime < s.end || i === clip.shots.length - 1) { shotIndex = i; break; }
  }
  return {
    clipIndex, shotIndex, clip, shot: clip.shots[shotIndex], replayTime, elapsed: clamp(elapsed, 0, total),
    duration: total, progress: total > 0 ? clamp(elapsed / total, 0, 1) : 1,
  };
}
