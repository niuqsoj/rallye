import { expect, it } from 'vitest';
import { CARS, STAGES, STAGE_ORDER } from '../src/config';
import { Track } from '../src/track';
import { generateWorld } from '../src/world';
import { Vehicle } from '../src/physics';
import { autopilot } from '../src/autopilot';

it('autopilot completes every stage', () => {
  for (const sid of STAGE_ORDER) {
    const def = STAGES[sid];
    const tr = new Track(def);
    generateWorld(tr, def, { start: 'DÉPART', finish: 'ARRIVÉE', stageName: 'x', number: '01' });
    for (const cid of ['aigle', 'nord', 'vif'] as const) {
      const v = new Vehicle(CARS[cid], tr);
      let t = 0, resets = 0, offroad = 0, maxLat = 0, maxSpeed = 0, finished = false, finishT = 0;
      const dt = 1 / 120;
      while (t < 420) {
        const input = autopilot(v, tr);
        v.fixedStep(input, dt);
        t += dt;
        const e = v.consumeEvents();
        resets += e.reset;
        if (!v.telemetry.onRoad) offroad += dt;
        maxLat = Math.max(maxLat, Math.abs(v.telemetry.lateral));
        maxSpeed = Math.max(maxSpeed, v.telemetry.speed);
        if (v.telemetry.s >= tr.finishS) { finished = true; finishT = t; break; }
      }
      console.log(sid, cid, { finished, finishT: finishT.toFixed(1), t: t.toFixed(1), resets, offroad: offroad.toFixed(1), maxLat: maxLat.toFixed(1), maxKmh: (maxSpeed * 3.6).toFixed(0), s: v.telemetry.s.toFixed(0), finishS: tr.finishS.toFixed(0) });
      // Regression guard: every stage/car combination must finish cleanly in AI/demo runs.
      expect(finished, `${sid} ${cid} did not finish`).toBe(true);
      expect(offroad, `${sid} ${cid} left the road for ${offroad.toFixed(1)} s`).toBe(0);
      expect(resets, `${sid} ${cid} needed extra resets`).toBe(1);
    }
  }
}, 120000);
