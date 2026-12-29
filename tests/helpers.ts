import { STAGES } from '../src/config';
import type { Track, LocateResult, SurfaceResult } from '../src/track';

/** Flat infinite straight used for repeatable physics measurements. */
export function flatTrack(surface: 'tarmac' | 'gravel' | 'snow', extra: Partial<Track['def']> = {}): Track {
  const base = STAGES.alpine;
  const def = { ...base, surface, grip: surface === 'tarmac' ? 1 : surface === 'gravel' ? 0.9 : 0.6, icePatches: 0, ...extra };
  const samples = [] as any[];
  for (let i = 0; i <= 6000; i++) {
    samples.push({
      s: i, x: 0, y: 0, z: i, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, ux: 0, uy: 1, uz: 0, nx: 0, ny: 1, nz: 0,
      k: 0, grade: 0, halfWidth: 4, bank: 0, barrierL: false, barrierR: false, crest: false, ice: 0,
    });
  }
  const stub = {
    def, samples, length: 6000, obstacles: [],
    centerAt(s: number, out: any) {
      out.x = 0; out.y = 0; out.z = s; out.fx = 0; out.fy = 0; out.fz = 1; out.rx = 1; out.rz = 0;
      out.nx = 0; out.ny = 1; out.nz = 0; out.halfWidth = 4; out.k = 0;
    },
    locate(x: number, z: number, _hint: number | undefined, out: LocateResult) {
      const i = Math.max(0, Math.min(6000, Math.floor(z)));
      out.i0 = i; out.i1 = Math.min(6000, i + 1); out.t = z - i; out.s = z; out.lateral = x; out.halfWidth = 4; out.bank = 0;
      out.roadY = 0; out.centerX = 0; out.centerZ = z; out.cx = 1; out.cz = 0; out.cy = 0;
      out.nx = 0; out.ny = 1; out.nz = 0; out.fx = 0; out.fz = 1;
      return out;
    },
    heightAt() { return 0; },
    surfaceAt(x: number, z: number, hint: number | undefined, out: SurfaceResult) {
      this.locate(x, z, hint, {} as any);
      out.s = z; out.lateral = x; out.sampleIndex = Math.floor(z);
      out.h = 0; out.nx = 0; out.ny = 1; out.nz = 0;
      if (Math.abs(x) <= 4.05) { out.zone = 0; out.gripMul = 1; out.ice = 0; }
      else if (Math.abs(x) <= 6.4) { out.zone = 1; out.gripMul = 0.72; out.ice = 0; }
      else { out.zone = 2; out.gripMul = surface === 'snow' ? 0.52 : 0.6; out.ice = 0; }
      return out;
    },
  };
  return stub as unknown as Track;
}
