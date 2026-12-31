import { describe, it, expect } from 'vitest';
import {
  ReplayRecorder, planRecap, recapAt, sampleReplay, REPLAY_SAMPLE_HZ,
  type StageReplay, type ReplaySample, type RecapClipKind, type ReplayEvent,
} from '../src/replay';
import { buildReplayCamera, isStaticReplayShot } from '../src/render/replayCamera';
import { Track } from '../src/track';
import { STAGES } from '../src/config';

function makeSample(t: number, opts: { z?: number; speed?: number; slip?: number; s?: number; steer?: number } = {}): ReplaySample {
  const z = opts.z ?? t * 20;
  const speed = opts.speed ?? 25;
  return {
    t,
    p: [0, 0.7, z],
    q: [0, 0, 0, 1],
    travel: [0.01, -0.01, 0.02, -0.02],
    steer: opts.steer ?? 0,
    wheelSpin: [t * speed, t * speed, t * speed, t * speed],
    throttle: 0.8, brake: 0, steerInput: 0.2, handbrake: 0, gear: 3,
    speed, rpm: 4500, s: opts.s ?? z, lateral: 0,
    slip: opts.slip ?? 0.2, onRoad: true,
  };
}

function makeReplay(duration: number, opts: { finish?: number; events?: ReplayEvent[]; fastWindow?: [number, number] } = {}): StageReplay {
  const n = Math.round(duration * REPLAY_SAMPLE_HZ) + 1;
  const samples: ReplaySample[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / REPLAY_SAMPLE_HZ;
    let speed = 20 + Math.sin(t * 0.15) * 6;
    let slip = 0.1;
    if (opts.fastWindow && t >= opts.fastWindow[0] && t <= opts.fastWindow[1]) { speed = 45; slip = 1.8; }
    samples.push(makeSample(t, {
      z: t * 20, speed, slip, steer: t % 10 < 5 ? 0.3 : -0.2,
      s: t * 20,
    }));
  }
  const finish = opts.finish ?? duration - 1.2;
  return {
    stage: 'alpine', car: 'aigle', livery: 0, samples,
    events: opts.events ?? [{ t: finish, type: 'finish', value: finish }],
    splits: [finish * 0.33, finish * 0.66, finish * 0.85],
    finishTime: finish, duration,
  };
}

function overlaps(a: { start: number; end: number }, b: number, c: number): boolean {
  return a.start < c && a.end > b;
}

describe('ReplayRecorder + sampling', () => {
  it('keeps monotonic samples and builds a replay only with at least two samples', () => {
    const rec = new ReplayRecorder('forest', 'nord', 1);
    expect(rec.finish()).toBeNull();
    rec.add(makeSample(1 / 30)); rec.add(makeSample(0)); // out of order -> ignored
    expect(rec.finish()).toBeNull();
    rec.add(makeSample(2 / 30));
    rec.addEvent(0.05, 'collision', 900);
    rec.markFinish(0.06, 0.06);
    const rep = rec.finish()!;
    expect(rep.stage).toBe('forest'); expect(rep.car).toBe('nord'); expect(rep.livery).toBe(1);
    expect(rep.samples.map(s => s.t)).toEqual([1 / 30, 2 / 30]);
    expect(rep.events.map(e => e.type)).toEqual(['collision', 'finish']);
    expect(rep.duration).toBeCloseTo(2 / 30, 6);
    expect(rep.finishTime).toBeCloseTo(0.06, 6);
  });

  it('interpolates pose, inputs, travel, spinning wheels and clamps outside the range', () => {
    const rep = makeReplay(3, { finish: 2 });
    const a = sampleReplay(rep, 0.5)!;
    expect(a.p[2]).toBeCloseTo(10, 5);
    const mid = sampleReplay(rep, 1 / 60)!; // halfway between 0 and 1/30
    expect(mid.p[2]).toBeCloseTo(10 / 30, 5);
    expect(mid.q[3]).toBeCloseTo(1, 6);
    expect(mid.travel[0]).toBeCloseTo(0.01, 6);
    expect(mid.wheelSpin[0]).toBeGreaterThan(0);
    expect(sampleReplay(rep, -5)!.t).toBe(0);
    expect(sampleReplay(rep, 99)!.t).toBeCloseTo(rep.duration, 6);
    expect(sampleReplay({ ...rep, samples: [] }, 1)).toBeNull();
  });
});

describe('recap planning', () => {
  it('builds a 15–20 s ordered montage with launch, action and finish for a long run', () => {
    const rep = makeReplay(180, { finish: 178.5 });
    const plan = planRecap(rep)!;
    expect(plan.duration).toBeGreaterThanOrEqual(15);
    expect(plan.duration).toBeLessThanOrEqual(20);
    const kinds = plan.clips.map(c => c.kind);
    expect(kinds[0]).toBe('start');
    expect(kinds[kinds.length - 1]).toBe('finish');
    expect(kinds.filter(k => k === 'action').length).toBe(2);
    for (let i = 1; i < plan.clips.length; i++) expect(plan.clips[i].start).toBeGreaterThanOrEqual(plan.clips[i - 1].end - 1e-6);
    expect(plan.clips[0].start).toBe(0);
    const fin = plan.clips[plan.clips.length - 1];
    expect(fin.start).toBeLessThan(rep.finishTime);
    expect(fin.end).toBeGreaterThan(rep.finishTime);
    // every clip is covered exactly by contiguous shots
    for (const c of plan.clips) {
      expect(c.shots.length).toBeGreaterThan(0);
      expect(c.shots[0].start).toBeCloseTo(c.start, 6);
      expect(c.shots[c.shots.length - 1].end).toBeCloseTo(c.end, 6);
      for (let i = 1; i < c.shots.length; i++) expect(c.shots[i].start).toBeCloseTo(c.shots[i - 1].end, 6);
    }
    expect(fin.shots[fin.shots.length - 1].kind).toBe('finish');
  });

  it('replays a short run as one full clip including the finish coast', () => {
    const rep = makeReplay(12, { finish: 10.8 });
    const plan = planRecap(rep)!;
    expect(plan.clips.length).toBe(1);
    expect(plan.clips[0].kind).toBe('full');
    expect(plan.clips[0].start).toBe(0);
    expect(plan.clips[0].end).toBeCloseTo(rep.duration, 6);
    expect(plan.duration).toBeLessThanOrEqual(20);
  });

  it('keeps a 25 s run inside 15–20 s using launch, action windows and finish', () => {
    const rep = makeReplay(25, { finish: 23.8 });
    const plan = planRecap(rep)!;
    expect(plan.clips.map(c => c.kind)).toEqual(['start', 'action', 'action', 'finish']);
    expect(plan.duration).toBeGreaterThanOrEqual(15);
    expect(plan.duration).toBeLessThanOrEqual(20);
  });

  it('picks the fastest/slippiest clean window as the action highlight', () => {
    const rep = makeReplay(180, { finish: 178.5, fastWindow: [90, 96] });
    const plan = planRecap(rep)!;
    const actions = plan.clips.filter(c => c.kind === 'action');
    const covered = actions.reduce((n, c) => n + Math.max(0, Math.min(c.end, 96) - Math.max(c.start, 90)), 0);
    expect(actions.some(c => overlaps(c, 90, 96))).toBe(true);
    expect(covered).toBeGreaterThan(4);
  });

  it('never includes a reset discontinuity in a clip', () => {
    const rep = makeReplay(180, {
      finish: 178.5,
      events: [
        { t: 60, type: 'reset' }, { t: 61, type: 'reset' },
        { t: 178.5, type: 'finish', value: 178.5 },
      ],
    });
    const plan = planRecap(rep)!;
    expect(plan).not.toBeNull();
    for (const c of plan.clips) {
      for (const rt of [60, 61]) {
        expect(rt > c.start - 0.05 && rt < c.end + 0.35).toBe(false);
      }
    }
    expect(plan.duration).toBeLessThanOrEqual(20);
  });

  it('honours the 20 s upper bound even when a short-run tail overlaps the limit', () => {
    const rep = makeReplay(21.5, { finish: 20 });
    const plan = planRecap(rep)!;
    expect(plan.duration).toBeLessThanOrEqual(20 + 1e-6);
  });

  it('uses one continuous shot per clip under reduced motion', () => {
    const rep = makeReplay(180, { finish: 178.5 });
    const plan = planRecap(rep, { reduceMotion: true })!;
    for (const c of plan.clips) expect(c.shots.length).toBe(1);
    expect(plan.reduceMotion).toBe(true);
  });

  it('returns null for empty or unusably short replays', () => {
    const empty = makeReplay(1); empty.samples = [];
    expect(planRecap(empty)).toBeNull();
    const tiny = makeReplay(0.2, { finish: 0.2 });
    expect(planRecap(tiny)).toBeNull();
  });
});

describe('recap playback clock', () => {
  it('walks clips and shots in order and maps elapsed time to replay time', () => {
    const rep = makeReplay(180, { finish: 178.5 });
    const plan = planRecap(rep)!;
    let lastClip = -1;
    for (const [elapsed, expected] of [[0, 0], [1, 0], [plan.clips[0].end - 0.01, 0], [plan.clips[0].end + 0.01, 1], [plan.duration - 0.01, plan.clips.length - 1]] as const) {
      const pb = recapAt(plan, elapsed);
      expect(pb.clipIndex).toBeGreaterThanOrEqual(lastClip);
      lastClip = pb.clipIndex;
      expect(pb.clipIndex).toBe(expected);
      expect(pb.replayTime).toBeGreaterThanOrEqual(pb.clip.start - 1e-6);
      expect(pb.replayTime).toBeLessThanOrEqual(pb.clip.end + 1e-6);
      expect(Number.isFinite(pb.shot.start)).toBe(true);
    }
    const pb = recapAt(plan, plan.clips[0].end + 0.5);
    expect(pb.replayTime).toBeCloseTo(plan.clips[1].start + 0.5, 5);
    expect(recapAt(plan, plan.duration + 50).progress).toBe(1);
    // shot index advances within a multi-shot clip
    const first = plan.clips.find(c => c.shots.length > 1)!;
    const base = plan.clips.slice(0, plan.clips.indexOf(first)).reduce((n, c) => n + c.end - c.start, 0);
    const p0 = recapAt(plan, base + (first.shots[0].end - first.shots[0].start) * 0.5);
    const p1 = recapAt(plan, base + (first.shots[0].end - first.shots[0].start) + 0.05);
    expect(p1.shotIndex).toBe(1);
    expect(p0.shotIndex).toBe(0);
  });
});

describe('replay camera', () => {
  const track = new Track(STAGES.alpine);
  const rep = makeReplay(180, { finish: 178.5 });
  // Put the fake replay on the real road so terrain/barrier checks are meaningful.
  const sBase = 100;
  for (const s of rep.samples) {
    const roadS = sBase + s.t * 20;
    const c = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, nx: 0, ny: 1, nz: 0, halfWidth: 3.5, k: 0 };
    track.centerAt(roadS, c);
    s.s = roadS; s.p = [c.x, c.y, c.z]; s.lateral = 0;
  }
  const plan = planRecap(rep)!;
  const kinds = ['trackside', 'low', 'finish', 'orbit', 'chase'] as const;

  it('produces valid finite cameras above the ground and outside the car for every shot kind', () => {
    for (const kind of kinds) {
      const shot = { kind, start: 20, end: 22.4, seed: 37 + kinds.indexOf(kind) * 11 };
      for (const frac of [0.05, 0.5, 0.95]) {
        const time = shot.start + (shot.end - shot.start) * frac;
        const cam = buildReplayCamera(shot, rep, time, track, 16 / 9);
        const car = sampleReplay(rep, time)!;
        for (const v of [...cam.pos, ...cam.forward, ...cam.viewProj, ...cam.invViewProj]) expect(Number.isFinite(v)).toBe(true);
        expect(cam.fovY).toBeGreaterThan(0.3); expect(cam.fovY).toBeLessThan(1.4);
        const ground = track.heightAt(cam.pos[0], cam.pos[2]);
        expect(cam.pos[1]).toBeGreaterThanOrEqual(ground + 0.55);
        expect(Math.hypot(cam.pos[0] - car.p[0], cam.pos[1] - car.p[1], cam.pos[2] - car.p[2])).toBeGreaterThan(1.5);
        // camera looks towards the car (positive dot with direction to target)
        const dx = car.p[0] - cam.pos[0], dy = car.p[1] + 0.55 - cam.pos[1], dz = car.p[2] - cam.pos[2];
        const len = Math.hypot(dx, dy, dz);
        expect((dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2]) / len).toBeGreaterThan(0.7);
      }
    }
  });

  it('keeps static trackside/low/finish cameras fixed within a shot while panning', () => {
    for (const kind of ['trackside', 'low', 'finish'] as const) {
      const shot = { kind, start: 20, end: 22.4, seed: 37 };
      const a = buildReplayCamera(shot, rep, shot.start + 0.1, track, 16 / 9);
      const b = buildReplayCamera(shot, rep, shot.end - 0.1, track, 16 / 9);
      expect(isStaticReplayShot(kind)).toBe(true);
      expect(a.pos[0]).toBeCloseTo(b.pos[0], 6); expect(a.pos[1]).toBeCloseTo(b.pos[1], 6); expect(a.pos[2]).toBeCloseTo(b.pos[2], 6);
      expect(a.forward[0]).not.toBeCloseTo(b.forward[0], 3);
    }
    for (const kind of ['orbit', 'chase'] as const) {
      const shot = { kind, start: 20, end: 22.4, seed: 37 };
      const a = buildReplayCamera(shot, rep, shot.start + 0.1, track, 16 / 9);
      const b = buildReplayCamera(shot, rep, shot.end - 0.1, track, 16 / 9);
      expect(isStaticReplayShot(kind)).toBe(false);
      expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2])).toBeGreaterThan(5);
    }
  });

  it('plans only known shot kinds and deterministic shots', () => {
    const a = planRecap(rep)!; const b = planRecap(rep)!;
    expect(a).toEqual(b);
    const allowed: string[] = ['trackside', 'orbit', 'low', 'chase', 'finish'];
    for (const c of a.clips) for (const sh of c.shots) expect(allowed).toContain(sh.kind);
    expect(a.clips.map(c => c.kind as RecapClipKind).length).toBeGreaterThan(2);
  });
});
