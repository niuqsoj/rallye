// CPU particle pool rendered as soft camera-facing billboards.

export interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  size0: number; size1: number;
  r: number; g: number; b: number;
  alpha0: number; alpha1: number;
  gravity: number; drag: number;
  floorY: number;
  active: boolean;
}

export interface SpawnOpts {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  life?: number; size0?: number; size1?: number;
  color?: [number, number, number]; alpha?: number;
  gravity?: number; drag?: number; floorY?: number;
}

const MAX_PARTICLES = 1400;

export class ParticleSystem {
  particles: Particle[] = [];
  private active: Particle[] = [];
  private cursor = 0;
  budget = 1;

  constructor() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size0: 1, size1: 1,
        r: 1, g: 1, b: 1, alpha0: 1, alpha1: 0, gravity: 0, drag: 0, floorY: -1e9, active: false,
      });
    }
  }

  clear() { for (const p of this.particles) p.active = false; }

  spawn(o: SpawnOpts): Particle | null {
    if (this.budget <= 0.01) return null;
    let p: Particle | null = null;
    for (let n = 0; n < 8; n++) {
      const cand = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      if (!cand.active) { p = cand; break; }
    }
    if (!p) {
      // Recycle the oldest-ish slot when saturated.
      p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    }
    const c = o.color ?? [0.5, 0.45, 0.35];
    p.x = o.x; p.y = o.y; p.z = o.z;
    p.vx = o.vx ?? 0; p.vy = o.vy ?? 1; p.vz = o.vz ?? 0;
    p.maxLife = p.life = o.life ?? 1.2;
    p.size0 = o.size0 ?? 0.25; p.size1 = o.size1 ?? 1.2;
    p.r = c[0]; p.g = c[1]; p.b = c[2];
    p.alpha0 = o.alpha ?? 0.5; p.alpha1 = 0;
    p.gravity = o.gravity ?? -1.5; p.drag = o.drag ?? 1.2;
    p.floorY = o.floorY ?? -1e9;
    p.active = true;
    return p;
  }

  update(dt: number, windX = 0.8, windZ = 0.3) {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.vy += p.gravity * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx = p.vx * d + windX * (1 - d) * 0.7;
      p.vz = p.vz * d + windZ * (1 - d) * 0.5;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.floorY) { p.y = p.floorY; p.vy = Math.abs(p.vy) * 0.15; p.vx *= 0.7; p.vz *= 0.7; }
    }
  }

  /** Pack active particles into instance data [x,y,z,size, r,g,b,alpha] sorted far-to-near. */
  pack(out: Float32Array, camPos: [number, number, number]): number {
    const active = this.active;
    active.length = 0;
    for (const p of this.particles) if (p.active) active.push(p);
    active.sort((a, b) => {
      const da = (a.x - camPos[0]) ** 2 + (a.y - camPos[1]) ** 2 + (a.z - camPos[2]) ** 2;
      const db = (b.x - camPos[0]) ** 2 + (b.y - camPos[1]) ** 2 + (b.z - camPos[2]) ** 2;
      return db - da;
    });
    const n = Math.min(active.length, out.length / 8);
    for (let i = 0; i < n; i++) {
      const p = active[i];
      const t = 1 - p.life / p.maxLife; // 0..1
      const size = p.size0 + (p.size1 - p.size0) * Math.pow(t, 0.65);
      const fadeIn = Math.min(1, t * 10);
      const fadeOut = 1 - Math.pow(t, 1.6);
      const alpha = p.alpha0 * fadeIn * fadeOut;
      out[i * 8] = p.x; out[i * 8 + 1] = p.y; out[i * 8 + 2] = p.z; out[i * 8 + 3] = size;
      out[i * 8 + 4] = p.r; out[i * 8 + 5] = p.g; out[i * 8 + 6] = p.b; out[i * 8 + 7] = alpha;
    }
    return n;
  }
}
