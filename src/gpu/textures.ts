import { mulberry32, tileFbm, tileNoise } from '../noise';
import { smoothstep } from '../math';
import type { BannerSpec } from '../world';

export interface TextureData {
  width: number; height: number; data: Uint8ClampedArray;
}

export interface UploadedTexture {
  texture: GPUTexture;
  view: GPUTextureView;
  sampler: GPUSampler;
  mips: number;
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** 256x256 tile layers (terrain: 5 layers grass/dirt/rock/snow/cliff rock; road: 4 layers). */
function tileLayers(gen: (tile: number, u: number, v: number) => [number, number, number], layers = 4): TextureData[] {
  const T = 256;
  const out: TextureData[] = [];
  for (let tile = 0; tile < layers; tile++) {
    const data = new Uint8ClampedArray(T * T * 4);
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const [r, g, b] = gen(tile, x / T, y / T);
        const px = y * T + x;
        data[px * 4] = clamp255(r); data[px * 4 + 1] = clamp255(g); data[px * 4 + 2] = clamp255(b); data[px * 4 + 3] = 255;
      }
    }
    out.push({ width: T, height: T, data });
  }
  return out;
}

export function makeTerrainLayers(): TextureData[] {
  return tileLayers((tile, u, v) => {
    const fine = mulberry32((Math.floor(u * 256) * 73856093) ^ (Math.floor(v * 256) * 19349663) ^ 0x9e37);
    const f = fine();
    if (tile === 0) {
      // Grass
      const n = tileFbm(u * 4, v * 4, 4, 4, 11);
      const n2 = tileFbm(u * 16, v * 16, 16, 2, 23);
      const k = 0.55 + n * 0.65 + (n2 - 0.5) * 0.25;
      let r = 72 * k + f * 14, g = 98 * k + f * 16, b = 40 * k + f * 8;
      if (f > 0.965) { r += 50; g += 34; b += 12; }
      if (n2 > 0.67) { r += 18; g += 16; b += 6; }
      return [r, g, b];
    }
    if (tile === 1) {
      // Earth / forest floor
      const n = tileFbm(u * 5, v * 5, 5, 4, 37);
      const n2 = tileFbm(u * 20, v * 20, 20, 2, 51);
      const k = 0.6 + n * 0.6 + (n2 - 0.5) * 0.3;
      let r = 112 * k + f * 14, g = 86 * k + f * 12, b = 57 * k + f * 9;
      if (f > 0.955) { r += 46; g += 38; b += 26; }
      if (n > 0.62) { r -= 24; g -= 16; b -= 8; }
      return [r, g, b];
    }
    if (tile === 2) {
      // Stratified rock: warped strata ledges, fine grain and thin tileable cracks.
      const warp = tileFbm(u * 4, v * 4, 4, 3, 71) - 0.5;
      const warp2 = tileFbm(u * 2, v * 2, 2, 2, 73) - 0.5;
      const strataPhase = (v * 7 + warp * 2.2 + warp2 * 1.6) * Math.PI * 2;
      const ledge = Math.sin(strataPhase);
      const strata = ledge * 0.5 + 0.5;
      const n = tileFbm(u * 7, v * 7, 7, 4, 83);
      const n2 = tileFbm(u * 18, v * 18, 18, 3, 101);
      const crack = tileFbm(u * 5 + warp * 0.8, v * 5, 5, 3, 97);
      const crack2 = tileFbm(u * 11, v * 11 + warp * 0.6, 11, 2, 103);
      const k = 0.56 + n * 0.44 + strata * 0.18 + (n2 - 0.5) * 0.2 + (f - 0.5) * 0.16;
      let r = 126 * k, g = 119 * k, b = 110 * k;
      if (crack < 0.24) { r *= 0.72; g *= 0.72; b *= 0.75; }
      if (crack2 < 0.2) { r *= 0.82; g *= 0.82; b *= 0.84; }
      if (crack > 0.7) { r *= 1.12; g *= 1.1; b *= 1.06; }
      if (ledge > 0.72) { r *= 1.12; g *= 1.1; b *= 1.06; }
      if (ledge < -0.82) { r *= 0.76; g *= 0.76; b *= 0.78; }
      r += (n - 0.5) * 20 + (strata - 0.5) * 12; b += 7;
      return [r, g, b];
    }
    if (tile === 3) {
      // Snow
      const n = tileFbm(u * 4, v * 4, 4, 4, 113);
      const n2 = tileFbm(u * 14, v * 14, 14, 3, 127);
      const k = 0.88 + n * 0.15 + (n2 - 0.5) * 0.08;
      let r = 226 * k, g = 234 * k, b = 248 * k;
      if (f > 0.986) { r = 255; g = 255; b = 255; }
      if (n2 < 0.34) { r -= 16; g -= 10; b -= 2; }
      return [r, g, b];
    }
    // Fractured blocky cliff rock (periodic Worley cells + fissures + grain).
    const period = 4;
    const wu = u + (tileFbm(u * 3, v * 3, 3, 3, 331) - 0.5) * 0.18;
    const wv = v + (tileFbm(u * 3 + 0.4, v * 3 + 0.2, 3, 3, 337) - 0.5) * 0.18;
    const X = (((wu % 1) + 1) % 1) * period;
    const Y = (((wv % 1) + 1) % 1) * period;
    const ix = Math.floor(X), iy = Math.floor(Y);
    let f1 = 1e9, f2 = 1e9, cid = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = ix + ox, cy = iy + oy;
        const wx = ((cx % period) + period) % period, wy = ((cy % period) + period) % period;
        const jx = tileNoise(wx, wy, period, 347);
        const jy = tileNoise(wx, wy, period, 349);
        const dx = cx + 0.18 + 0.64 * jx - X;
        const dy = cy + 0.18 + 0.64 * jy - Y;
        const d = Math.hypot(dx, dy);
        if (d < f1) { f2 = f1; f1 = d; cid = wx + wy * period; } else if (d < f2) { f2 = d; }
      }
    }
    const edge = f2 - f1;
    const cellSeed = cid % (period * period);
    const shade = tileNoise(cellSeed % period, Math.floor(cellSeed / period), period, 353);
    const grain = tileFbm(u * 12, v * 12, 12, 3, 359);
    const veins = tileFbm(u * 7, v * 7, 7, 2, 367);
    const crack = 1 - smoothstep(0.015, 0.075, edge);
    const bevel = smoothstep(0.06, 0.17, edge) * (1 - smoothstep(0.22, 0.4, edge));
    const faceShade = 0.74 + 0.44 * shade - 0.16 * grain + (veins - 0.5) * 0.22;
    const warm = 0.5 + 0.5 * tileNoise(cellSeed % period, Math.floor(cellSeed / period), period, 373);
    let r = (126 + warm * 10) * faceShade, g = (116 + warm * 6) * faceShade, b = (102 + warm * 2) * faceShade;
    r += bevel * 20 * shade; g += bevel * 16 * shade; b += bevel * 12 * shade;
    if (crack > 0.01) { const k = 1 - crack * 0.62; r *= k; g *= k; b *= k; }
    if (f > 0.965) { r += 28; g += 26; b += 22; }
    return [r, g, b];
  }, 5);
}

export function makeRoadLayers(): TextureData[] {
  return tileLayers((tile, u, v) => {
    const px = Math.floor(u * 256), py = Math.floor(v * 256);
    const fine = mulberry32((px * 73856093) ^ (py * 19349663) ^ 0x51ed);
    const f = fine();
    if (tile === 0) {
      // Asphalt
      const n = tileFbm(u * 5, v * 5, 5, 4, 211);
      const grain = f * 32 - 16;
      const crackN = tileFbm(u * 4 + n * 0.6, v * 4, 4, 3, 223);
      let base = 48 + (n - 0.5) * 24 + grain;
      if (f > 0.93) base += 26;
      if (crackN < 0.29) base -= 20;
      return [base * 0.95, base * 0.97, base * 1.02 + 2];
    }
    if (tile === 1) {
      // Loose gravel: pebbles from quantised noise blobs
      const a = tileFbm(u * 18, v * 18, 18, 3, 241);
      const nb = tileFbm(u * 9 + 0.3, v * 9, 9, 3, 257);
      const peb = Math.floor(tileNoise(u * 44, v * 44, 44, 263) * 4) / 4;
      const k = 0.55 + a * 0.5 + (peb - 0.5) * 0.35 + (nb - 0.5) * 0.25 + (f - 0.5) * 0.18;
      let r = 136 * k, g = 124 * k, b = 108 * k;
      if (peb > 0.7) { r += 28; g += 26; b += 22; }
      if (peb < 0.3) { r -= 16; g -= 14; b -= 12; }
      return [r, g, b];
    }
    if (tile === 2) {
      // Packed snow
      const n = tileFbm(u * 10, v * 10, 10, 4, 271);
      const n2 = tileFbm(u * 18, v * 18, 18, 3, 283);
      const k = 0.87 + n * 0.15 + (n2 - 0.5) * 0.1;
      let r = 222 * k, g = 230 * k, b = 246 * k;
      if (n2 < 0.32) { r -= 22; g -= 16; b -= 4; }
      return [r, g, b];
    }
    // Dirt shoulder
    const n = tileFbm(u * 7, v * 7, 7, 4, 307);
    const peb = tileNoise(u * 46, v * 46, 46, 311);
    const k = 0.58 + n * 0.5 + (f - 0.5) * 0.22 + (peb - 0.5) * 0.2;
    let r = 118 * k, g = 100 * k, b = 78 * k;
    if (peb > 0.82) { r += 40; g += 34; b += 26; }
    return [r, g, b];
  });
}

// ---------------------------------------------------------------------------
// Banner atlas (localised text rendered with Canvas2D)
// ---------------------------------------------------------------------------

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight: string, family: string, style = '') {
  let s = size;
  ctx.font = `${style} ${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > maxW && s > 10) {
    s -= 2;
    ctx.font = `${style} ${weight} ${s}px ${family}`;
  }
}

function checker(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cell: number, c1 = '#f3efe4', c2 = '#111310') {
  for (let iy = 0; iy * cell < h; iy++) for (let ix = 0; ix * cell < w; ix++) {
    ctx.fillStyle = (ix + iy) % 2 ? c1 : c2;
    ctx.fillRect(x + ix * cell, y + iy * cell, Math.min(cell, w - ix * cell), Math.min(cell, h - iy * cell));
  }
}

export function makeBannerData(spec: BannerSpec): TextureData {
  const W = 1024, H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const disp = '"Barlow Condensed", "Arial Narrow", "Helvetica Neue", sans-serif';
  const mono = '"IBM Plex Mono", "Courier New", monospace';
  const orange = '#ff5a1f';
  const cream = '#f3efe4';
  const ink = '#0c0f0d';

  // ---- top-left: START banner ----
  ctx.fillStyle = cream; ctx.fillRect(0, 0, 512, 256);
  checker(ctx, 0, 0, 512, 30, 15, ink, cream);
  ctx.fillStyle = orange; ctx.fillRect(0, 30, 14, 196);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';
  fitText(ctx, spec.startLabel.toUpperCase(), 300, 104, '800', disp, 'italic');
  ctx.fillText(spec.startLabel.toUpperCase(), 36, 158);
  ctx.font = `600 20px ${mono}`;
  ctx.fillStyle = '#4c524b';
  ctx.fillText(`RALLYE · ${spec.stageName.toUpperCase()}`, 38, 190);
  // number block
  ctx.fillStyle = ink; ctx.fillRect(366, 44, 126, 170);
  ctx.fillStyle = orange; ctx.fillRect(366, 44, 126, 12);
  ctx.fillStyle = cream; ctx.textAlign = 'center';
  fitText(ctx, spec.numbers, 108, 100, '800', disp, 'italic');
  ctx.fillText(spec.numbers, 429, 166);
  ctx.textAlign = 'left';
  ctx.font = `600 14px ${mono}`; ctx.fillStyle = '#8a9087';
  ctx.fillText('ES / 01', 430, 196);
  checker(ctx, 0, 226, 512, 30, 15, ink, cream);

  // ---- top-right: FINISH banner ----
  ctx.save(); ctx.translate(512, 0);
  ctx.fillStyle = ink; ctx.fillRect(0, 0, 512, 256);
  checker(ctx, 0, 0, 512, 30, 15, ink, cream);
  ctx.fillStyle = orange; ctx.fillRect(498, 30, 14, 196);
  ctx.fillStyle = cream;
  fitText(ctx, spec.finishLabel.toUpperCase(), 380, 110, '800', disp, 'italic');
  ctx.fillText(spec.finishLabel.toUpperCase(), 34, 164);
  ctx.font = `600 20px ${mono}`; ctx.fillStyle = '#aab0a6';
  ctx.fillText(`RALLYE · ${spec.stageName.toUpperCase()}`, 38, 198);
  // finish orange slash block
  ctx.fillStyle = orange; ctx.fillRect(438, 54, 12, 150);
  ctx.fillStyle = cream; ctx.fillRect(456, 54, 30, 150);
  checker(ctx, 0, 226, 512, 30, 15, ink, cream);
  ctx.restore();

  // ---- bottom-left: championship sponsor panel ----
  ctx.save(); ctx.translate(0, 256);
  ctx.fillStyle = '#dfe5d3'; ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = ink; ctx.fillRect(0, 0, 512, 64);
  ctx.fillStyle = orange; ctx.fillRect(24, 18, 28, 28);
  ctx.fillStyle = cream; fitText(ctx, 'RALLYE', 260, 48, '800', disp, 'italic');
  ctx.fillText('RALLYE', 66, 51);
  ctx.font = `600 18px ${mono}`; ctx.fillStyle = cream; ctx.textAlign = 'right';
  ctx.fillText('SAISON 26', 486, 46); ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  fitText(ctx, spec.sponsors[0], 452, 96, '800', disp, 'italic');
  ctx.fillText(spec.sponsors[0], 26, 158);
  ctx.fillStyle = orange; ctx.fillRect(26, 180, 200, 8);
  ctx.font = `600 22px ${mono}`; ctx.fillStyle = '#333a33';
  ctx.fillText('TARMAC · GRAVEL · ICE', 26, 222);
  ctx.restore();

  // ---- bottom-right: event sponsor panel ----
  ctx.save(); ctx.translate(512, 256);
  ctx.fillStyle = orange; ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = ink; ctx.fillRect(0, 196, 512, 60);
  ctx.fillStyle = ink;
  fitText(ctx, spec.sponsors[1], 450, 98, '800', disp, 'italic');
  ctx.fillText(spec.sponsors[1], 26, 112);
  ctx.font = `600 20px ${mono}`;
  ctx.fillText(spec.sponsors[2].toUpperCase(), 28, 160);
  ctx.fillStyle = cream; ctx.font = `600 18px ${mono}`;
  ctx.fillText('ÉDITION OFFICIELLE · 2026', 26, 233);
  ctx.restore();

  const img = ctx.getImageData(0, 0, W, H);
  return { width: W, height: H, data: img.data };
}

// ---------------------------------------------------------------------------
// Upload + mip generation
// ---------------------------------------------------------------------------

export function generateMipChain(base: TextureData): TextureData[] {
  const chain: TextureData[] = [base];
  let cur = base;
  while (cur.width > 1 && cur.height > 1) {
    const w = cur.width >> 1, h = cur.height >> 1;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      for (let c = 0; c < 4; c++) {
        const a = cur.data[((y * 2) * cur.width + x * 2) * 4 + c];
        const b = cur.data[((y * 2) * cur.width + x * 2 + 1) * 4 + c];
        const d = cur.data[((y * 2 + 1) * cur.width + x * 2) * 4 + c];
        const e = cur.data[((y * 2 + 1) * cur.width + x * 2 + 1) * 4 + c];
        out[(y * w + x) * 4 + c] = (a + b + d + e + 2) >> 2;
      }
    }
    cur = { width: w, height: h, data: out };
    chain.push(cur);
  }
  return chain;
}

export function uploadTexture(
  device: GPUDevice, data: TextureData,
  opts: { srgb?: boolean; repeat?: boolean; mips?: boolean; anisotropy?: number; label?: string } = {},
): UploadedTexture {
  const srgb = opts.srgb ?? true;
  const mips = opts.mips ?? true;
  const chain = mips ? generateMipChain(data) : [data];
  const format: GPUTextureFormat = srgb ? 'rgba8unorm-srgb' : 'rgba8unorm';
  const texture = device.createTexture({
    label: opts.label ?? 'texture',
    size: [data.width, data.height, 1],
    format,
    mipLevelCount: chain.length,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  chain.forEach((lvl, i) => {
    device.queue.writeTexture(
      { texture, mipLevel: i },
      lvl.data.buffer as ArrayBuffer,
      { offset: lvl.data.byteOffset, bytesPerRow: lvl.width * 4, rowsPerImage: lvl.height },
      [lvl.width, lvl.height, 1],
    );
  });
  const addressMode = (opts.repeat ?? true) ? 'repeat' as const : 'clamp-to-edge' as const;
  const sampler = device.createSampler({
    magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
    addressModeU: addressMode, addressModeV: addressMode,
    maxAnisotropy: Math.max(1, Math.min(16, opts.anisotropy ?? 4)),
  });
  return {
    texture, view: texture.createView({ dimension: '2d', arrayLayerCount: 1 }), sampler, mips: chain.length,
  };
}

export function uploadTextureArray(
  device: GPUDevice, layers: TextureData[],
  opts: { srgb?: boolean; repeat?: boolean; anisotropy?: number; label?: string } = {},
): UploadedTexture {
  const srgb = opts.srgb ?? true;
  const chains = layers.map(l => generateMipChain(l));
  const w = layers[0].width, h = layers[0].height;
  const texture = device.createTexture({
    label: opts.label ?? 'texture-array', size: [w, h, layers.length], format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm',
    mipLevelCount: chains[0].length, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  chains.forEach((chain, layer) => {
    chain.forEach((lvl, i) => {
      device.queue.writeTexture(
        { texture, mipLevel: i, origin: [0, 0, layer] },
        lvl.data.buffer as ArrayBuffer,
        { offset: lvl.data.byteOffset, bytesPerRow: lvl.width * 4, rowsPerImage: lvl.height },
        [lvl.width, lvl.height, 1],
      );
    });
  });
  const addressMode = (opts.repeat ?? true) ? 'repeat' as const : 'clamp-to-edge' as const;
  const sampler = device.createSampler({
    magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: addressMode, addressModeV: addressMode,
    maxAnisotropy: Math.max(1, Math.min(16, opts.anisotropy ?? 4)),
  });
  return { texture, view: texture.createView({ dimension: '2d-array', arrayLayerCount: layers.length }), sampler, mips: chains[0].length };
}
