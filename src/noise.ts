// Deterministic RNG + 2D/1D value noise helpers.

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Rng = ReturnType<typeof mulberry32>;

const hash2 = (ix: number, iy: number, seed: number) => {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

export const hash1 = (x: number, seed = 0) => {
  const ix = Math.floor(x);
  const f = x - ix;
  const u = f * f * (3 - 2 * f);
  return hash2(ix, 7, seed) * (1 - u) + hash2(ix + 1, 7, seed) * u;
};

export const valueNoise2 = (x: number, y: number, seed = 0) => {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};

/** Value noise + analytic partial derivatives: out = [value, d/dx, d/dy]. */
export const valueNoise2Deriv = (x: number, y: number, seed: number, out: [number, number, number]) => {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const dux = 6 * fx * (1 - fx), duy = 6 * fy * (1 - fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  const cross = a - b - c + d;
  out[0] = a + (b - a) * ux + (c - a) * uy + cross * ux * uy;
  out[1] = dux * ((b - a) + cross * uy);
  out[2] = duy * ((c - a) + cross * ux);
};

export const fbm2 = (x: number, y: number, octaves = 4, seed = 0, lacunarity = 2.03, gain = 0.5) => {
  let sum = 0, amp = 0.5, norm = 0, fx = x, fy = y;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(fx, fy, seed + i * 101) * amp;
    norm += amp;
    amp *= gain;
    fx = fx * lacunarity + 17.13;
    fy = fy * lacunarity - 9.71;
  }
  return sum / norm;
};

export const ridged2 = (x: number, y: number, octaves = 4, seed = 0) => {
  let sum = 0, amp = 0.5, norm = 0, fx = x, fy = y;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise2(fx, fy, seed + i * 57) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    fx = fx * 2.07 + 31.7;
    fy = fy * 2.07 - 11.3;
  }
  return sum / norm;
};

// Tileable value noise for generating seamless textures.
export const tileNoise = (x: number, y: number, period: number, seed = 0) => {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const wrap = (v: number) => ((v % period) + period) % period;
  const x0 = wrap(ix), x1 = wrap(ix + 1), y0 = wrap(iy), y1 = wrap(iy + 1);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};

export const tileFbm = (x: number, y: number, period: number, octaves: number, seed = 0) => {
  let sum = 0, amp = 0.5, norm = 0, p = period, fx = x, fy = y;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(fx, fy, p, seed + i * 43) * amp;
    norm += amp; amp *= 0.5; fx *= 2; fy *= 2; p *= 2;
  }
  return sum / norm;
};
