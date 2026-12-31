// Light weather + automatic cockpit wiper controller. Pure logic (no DOM/GPU)
// so scheduling and sweep kinematics can be tested headlessly.
import type { StageId } from './config';

export interface WeatherProfile {
  /** 0..1 light-rain strength (streaks, windscreen beading, wet sheen). */
  rain: number;
  /** 0..1 extra mist added to stage fog. */
  mist: number;
  /** Automatic wipers run while the weather demands them (rain or falling snow). */
  wiper: boolean;
  /** Seconds for one out-and-back sweep (0 -> 1 -> 0). */
  sweep: number;
  /** Seconds from one sweep start to the next (sweep + parked dwell). */
  interval: number;
  /** 0..1 tyre rooster-tail/mist boost on gravel. */
  spray: number;
}

/**
 * Light weather per circuit/time of day. The Nordic forest gets a steady light
 * rain/mist (wipers cycle), the snow stage keeps its snowfall and sweeps its
 * wipers slowly to clear slush, and the golden-hour alpine tarmac stays dry
 * with parked wipers.
 */
export function weatherProfile(stage: StageId, night: boolean): WeatherProfile {
  if (stage === 'forest') {
    return night
      ? { rain: 0.56, mist: 0.48, wiper: true, sweep: 1.08, interval: 3.15, spray: 0.72 }
      : { rain: 0.62, mist: 0.36, wiper: true, sweep: 1.04, interval: 2.95, spray: 0.78 };
  }
  if (stage === 'snow') {
    return { rain: 0, mist: 0.18, wiper: true, sweep: 1.26, interval: 3.6, spray: 0.25 };
  }
  return { rain: 0, mist: 0, wiper: false, sweep: 1.0, interval: 4.0, spray: 0 };
}

export type SweepPair = [number, number];

export interface WiperState {
  /** True while the weather auto-wiper is enabled (rain/snow stage). */
  active: boolean;
  /** Seconds into the current sweep+park cycle, 0..interval. */
  cycleT: number;
  /** 0..1 out-and-back progress during the sweep, 0 when parked. */
  phase: number;
  /** Signed angles (radians) applied to wiper_0 / wiper_1, 0 at park. */
  angles: SweepPair;
  /** Signed full sweep arcs kept clear in the windscreen shader while active. */
  maxSweeps: SweepPair;
  /** Seconds since the last out-and-back sweep completed (drives rain-bead recovery in cleared sectors). */
  wipeAge: number;
  /** Completed out-and-back sweeps this stage (used for audio/debug). */
  sweeps: number;
  /** Current rain strength copied from the weather profile (0..1). */
  rain: number;
}

export function createWiperState(): WiperState {
  return { active: false, cycleT: 0, phase: 0, angles: [0, 0], maxSweeps: [0, 0], wipeAge: 0, sweeps: 0, rain: 0 };
}

function triangle(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return 1 - Math.abs(2 * u - 1);
}

/**
 * Advance automatic wipers. `sweepDeg` holds the signed full sweep arcs in
 * degrees (wiper_0 negative / passenger side positive around the outward glass
 * normal). Returns true on the frame a full sweep completes (for audio hooks).
 */
export function updateWipers(state: WiperState, dt: number, profile: WeatherProfile, sweepDeg: SweepPair): boolean {
  if (!profile.wiper) {
    state.active = false;
    state.cycleT = 0;
    state.phase = 0;
    state.angles = [0, 0];
    state.maxSweeps = [0, 0];
    state.wipeAge = 0;
    state.rain = profile.rain;
    return false;
  }
  const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
  const sweep = Math.max(0.2, profile.sweep);
  const interval = Math.max(sweep + 0.25, profile.interval);
  const rad: SweepPair = [sweepDeg[0] * Math.PI / 180, sweepDeg[1] * Math.PI / 180];
  if (!state.active) {
    // Start with a sweep immediately when the stage/weather activates.
    state.active = true;
    state.cycleT = 0;
  }
  const before = state.cycleT;
  const rawNext = before + step;
  // A sweep completes exactly once when the cycle crosses `sweep`; wrapping past
  // `interval` back to park does not add another completion.
  const completed = before < sweep && rawNext >= sweep;
  let next = rawNext;
  if (next >= interval) next -= interval;
  state.cycleT = next;
  state.phase = next < sweep ? triangle(next / sweep) : 0;
  state.angles = [state.phase * rad[0], state.phase * rad[1]];
  state.maxSweeps = [rad[0], rad[1]];
  state.wipeAge = next < sweep ? 0 : next - sweep;
  if (completed) state.sweeps++;
  state.rain = profile.rain;
  return completed;
}
