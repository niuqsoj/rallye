struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
};

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) normal: vec3f,
};

@vertex
fn vs(vin: VIn) -> VOut {
  var o: VOut;
  let wp = obj.model * vec4f(vin.pos, 1.0);
  o.clip = frame.viewProj * wp;
  o.worldPos = wp.xyz;
  o.normal = (obj.model * vec4f(vin.normal, 0.0)).xyz;
  return o;
}

@group(2) @binding(0) var atlasTex: texture_2d_array<f32>;
@group(2) @binding(1) var atlasSamp: sampler;

fn tile(layer: i32, uv: vec2f) -> vec3f {
  return textureSample(atlasTex, atlasSamp, uv, layer).rgb;
}

fn rot2(v: vec2f, a: f32) -> vec2f {
  let c = cos(a);
  let s = sin(a);
  return vec2f(v.x * c - v.y * s, v.x * s + v.y * c);
}

// Two rotated, differently scaled crops break aligned tiling; the coarse crop
// carries the broad variation while the fine crop fades out in the distance.
fn terrainTex(layer: i32, base: vec2f, off: vec2f, seedRot: f32, mixNoise: f32) -> vec3f {
  let coarse = tile(layer, rot2(base, seedRot) * 0.083 + off);
  let fine = tile(layer, rot2(base, seedRot + 1.31) * 0.247 + off * 1.7 + vec2f(0.37, 0.61));
  return mix(coarse, fine, 0.34 + 0.2 * mixNoise);
}

// One explicit-gradient tap for cliff-only layers (called inside a non-uniform
// steepness branch, so implicit-derivative textureSample is not allowed).
fn cliffTex(layer: i32, base: vec2f, gradX: vec2f, gradY: vec2f, off: vec2f, seedRot: f32) -> vec3f {
  let u = rot2(base, seedRot) * 0.15 + off;
  let gx = rot2(gradX, seedRot) * 0.15;
  let gy = rot2(gradY, seedRot) * 0.15;
  return textureSampleGrad(atlasTex, atlasSamp, u, layer, gx, gy).rgb;
}

// Cheap 2-octave noise with the same mean/range as fbm4 (scaled by 1.25).
fn fbm2(p0: vec2f) -> f32 {
  var p = p0;
  var s = 0.0;
  var a = 0.5;
  for (var i = 0; i < 2; i = i + 1) {
    s = s + a * vnoise(p);
    p = p * 2.03 + vec2f(17.1, 9.2);
    a = a * 0.5;
  }
  return s * 1.25;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let p = v.worldPos;
  let N0 = normalize(v.normal);
  let slope = 1.0 - N0.y;
  let stage = frame.stageParams.x;
  let snowCover = frame.fogParams.z;
  let snowLine = frame.stageParams.w;
  let lod = length(p - frame.camPosTime.xyz);
  let detailFade = 1.0 - smoothstep(35.0, 130.0, lod);
  let cliffFade = 1.0 - smoothstep(150.0, 420.0, lod);
  // Explicit screen-space derivatives for the cliff-only explicit-gradient taps.
  let dPdx = dpdx(p);
  let dPdy = dpdy(p);
  let gradPXx = vec2f(dPdx.z, -dPdx.y) * 1.2;
  let gradPXy = vec2f(dPdy.z, -dPdy.y) * 1.2;
  let gradPZx = vec2f(dPdx.x, -dPdx.y) * 1.2;
  let gradPZy = vec2f(dPdy.x, -dPdy.y) * 1.2;

  // Low-frequency fields shared by masks, colour shifts and UV warping so large
  // mountain faces vary continuously instead of repeating the same tile motif.
  let macroA = fbm4(p.xz * 0.0062 + vec2f(3.1, 8.7));
  let macroB = fbm4(p.xz * 0.019 + vec2f(19.3, 4.2));
  let macroC = fbm4(p.xz * 0.071 + vec2f(7.7, 15.1));
  let warp = vec2f(
    fbm4(p.xz * 0.011 + vec2f(2.1, 5.3)) - 0.5,
    fbm4(p.xz * 0.011 + vec2f(11.7, 1.9)) - 0.5,
  );
  let baseXZ = vec2f(p.x, -p.z) + warp * 12.0;

  // Rock on steep faces and irregular high-noise patches; vertical cliffs are
  // always rock, while multi-scale noise breaks up the grass/rock/dirt boundaries
  // into natural ragged patches instead of straight bands on the cliff face.
  let slopeNoise = (macroA - 0.5) * 0.28 + (macroC - 0.5) * 0.2 +
    (vnoise(p.xz * 0.11 + vec2f(6.1, 3.3)) - 0.5) * 0.3 +
    (vnoise(vec2f((p.x + p.z) * 0.07, p.y * 0.09)) - 0.5) * 0.24;
  var rockW = smoothstep(0.18, 0.45, slope + slopeNoise);
  rockW = max(rockW, smoothstep(0.7, 0.89, macroB + (macroC - 0.5) * 0.16) * smoothstep(0.04, 0.16, slope));
  rockW = max(rockW, smoothstep(0.44, 0.68, slope + slopeNoise * 0.45));
  var snowW = 0.0;
  if (snowCover > 0.6) {
    snowW = (1.0 - rockW) * smoothstep(0.3, 0.62, N0.y + (macroA - 0.5) * 0.32 + (macroC - 0.5) * 0.12);
  } else if (snowLine < 9000.0) {
    let n = (fbm4(p.xz * 0.006 + vec2f(7.0, 2.0)) - 0.5) * 100.0 + (macroB - 0.5) * 42.0;
    snowW = smoothstep(snowLine, snowLine + 62.0, p.y + n) * (1.0 - rockW * 0.55);
  }
  let flatM = (1.0 - rockW) * (1.0 - snowW);
  // Dry earth patches in grass / forest floor.
  let dirtW = flatM * smoothstep(0.56, 0.77, macroB + (macroC - 0.5) * 0.34 + (0.92 - N0.y) * 1.5);
  let grassW = max(0.0, 1.0 - rockW - snowW - dirtW);
  let total = max(grassW + dirtW + rockW + snowW, 0.0001);
  let wG = grassW / total;
  let wD = dirtW / total;
  let wR = rockW / total;
  let wS = snowW / total;

  // Base grass/dirt/snow and flat rock layers (8 implicit-derivative taps in
  // uniform control flow, same order of cost as the pre-cliff shader).
  var g = terrainTex(0, baseXZ, vec2f(0.0, 0.0), 0.31, macroB);
  var d = terrainTex(1, baseXZ, vec2f(0.3, 0.1), 0.87, macroA);
  var s = terrainTex(3, baseXZ, vec2f(0.4, 0.7), 0.11, macroA);
  let strataFlat = terrainTex(2, baseXZ, vec2f(0.6, 0.4), 1.39, macroB);

  let steep = smoothstep(0.24, 0.68, slope);
  let nAbs = abs(N0);
  let wX = nAbs.x * nAbs.x * nAbs.x;
  let wZ = nAbs.z * nAbs.z * nAbs.z;
  let sideBlend = wX / max(wX + wZ, 0.0001);

  // Steep faces add the cliff-only work: triplanar rock projection,
  // second rock family, world-space strata/fissures/streaks/lichen. Flat ground
  // skips it entirely (the blend is continuous at steep→0); color projection stays
  // on at all distances (cliffFade only fades bump/tilt) so distant cliffs do not
  // revert to stretched flat projection.
  var r = strataFlat;
  var cliffTilt = 0.0;
  if (steep > 0.01) {
    let cliffWarp = vec2f(
      (macroC - 0.5) * 0.55 + (vnoise(vec2f(p.x * 0.032 + p.y * 0.011, p.z * 0.032 + 8.4)) - 0.5) * 0.8,
      (macroB - 0.5) * 0.45 + (vnoise(vec2f(p.z * 0.027 - p.y * 0.013 + 3.1, p.x * 0.027 + 5.7)) - 0.5) * 0.8,
    ) * 14.0;
    let uvPX = vec2f(p.z, -p.y) + cliffWarp;
    let uvPZ = vec2f(p.x, -p.y) + cliffWarp.yx;

    let strataX = cliffTex(2, uvPX, gradPXx, gradPXy, vec2f(0.6, 0.4), 1.39);
    let strataZ = cliffTex(2, uvPZ, gradPZx, gradPZy, vec2f(0.23, 0.71), 0.72);
    let blockX = cliffTex(4, uvPX * 1.03, gradPXx * 1.03, gradPXy * 1.03, vec2f(0.17, 0.31), 0.57);
    let blockZ = cliffTex(4, uvPZ * 1.03, gradPZx * 1.03, gradPZy * 1.03, vec2f(0.41, 0.09), 1.83);
    let strataCliff = mix(strataZ, strataX, sideBlend);
    let blockCliff = mix(blockZ, blockX, sideBlend);
    let strataTex = mix(strataFlat, strataCliff, steep);
    let blockTex = mix(strataFlat, blockCliff, steep);
    var rockStyle = smoothstep(0.38, 0.58, 0.5 + (macroB - 0.5) * 0.7 + (macroC - 0.5) * 0.24 + (macroA - 0.5) * 0.18);
    if (cliffFade > 0.01) {
      let styleN = vnoise(vec2f((p.x + p.z) * 0.018 + 4.1, p.y * 0.04 + 7.3)) * 0.9375;
      rockStyle = smoothstep(0.38, 0.58, styleN + (macroC - 0.5) * 0.24 + (macroA - 0.5) * 0.18);
    }
    r = mix(strataTex, blockTex, rockStyle * 0.86);

    // World-space strata bands, fracture lines and crevice darkening break up the
    // cliff at a scale much larger than the tile, independent of wall direction.
    // Near cliffs only: beyond cliffFade the triplanar projection above stays on,
    // but the micro detail is skipped (macro B/C still drive family/tone).
    if (cliffFade > 0.01) {
      let strataCoord = p.y + (macroB - 0.5) * 20.0;
      let angA = strataCoord * 0.58 + (macroA - 0.5) * 3.2 + p.x * 0.008;
      let angB = strataCoord * 2.15 + (macroC - 0.5) * 3.8;
      let sinA = sin(angA);
      let cosA = cos(angA);
      let sinB = sin(angB);
      let cosB = cos(angB);
      let bandCoarse = sinA * 0.5 + 0.5;
      let bandFine = sinB * 0.5 + 0.5;
      let strataTone = 0.82 + bandCoarse * 0.13 + bandFine * 0.07;
      let along = mix(p.x, p.z, sideBlend);
      let fissureField = fbm2(vec2f(along * 0.052 + p.y * 0.017, strataCoord * 0.078 - along * 0.009) + vec2f(6.7, 2.3));
      let fissure = (1.0 - smoothstep(0.0, 0.062, abs(fissureField - 0.5))) * steep;
      let creviceField = vnoise(vec2f(along * 0.14 + 9.1, strataCoord * 0.21 + 4.3)) * 0.9375;
      let crevice = smoothstep(0.28, 0.46, creviceField) * 0.22 * steep;
      let streakNoise = vnoise(vec2f(along * 0.11 + 2.7, strataCoord * 0.022 + 8.4)) * 0.9375;
      let streakGate = smoothstep(0.38, 0.62, macroB + (macroA - 0.5) * 0.4);
      let streak = smoothstep(0.58, 0.78, streakNoise) * streakGate * steep;
      r = r * strataTone * (1.0 - fissure * 0.44) * (1.0 - crevice) * (1.0 - streak * 0.24);

      let lichenField = mix(macroB * 0.62 + macroA * 0.38, creviceField * 0.62 + streakNoise * 0.38, steep);
      let lichen = smoothstep(0.58, 0.76, lichenField) * (1.0 - steep * 0.45);
      r = mix(r, r * vec3f(0.7, 0.8, 0.52), lichen * 0.42);
      cliffTilt = (cosA * 0.2 + cosB * 0.1) * steep * cliffFade * wR;
    }
  }

  // Stage palette modulation.
  var grassTint = vec3f(0.86, 0.9, 0.58);
  var rockTint = vec3f(1.0, 0.93, 0.84);
  if (stage > 0.5 && stage < 1.5) {
    grassTint = vec3f(0.62, 0.8, 0.52);
    rockTint = vec3f(0.86, 0.86, 0.8);
  } else if (stage > 1.5) {
    grassTint = vec3f(0.74, 0.78, 0.82);
    rockTint = vec3f(0.82, 0.87, 0.98);
    d = mix(d, vec3f(0.62, 0.68, 0.8), 0.55 * snowCover);
  }
  // Broad regional tints + lush/dry patches keep distant slopes from looking uniform.
  let region = 0.76 + macroA * 0.48;
  g = g * grassTint * region * (0.86 + macroB * 0.28);
  let lush = smoothstep(0.36, 0.68, macroB + (macroA - 0.5) * 0.45);
  g = mix(g * vec3f(1.14, 1.04, 0.84), g * vec3f(0.86, 1.0, 0.9), lush);
  d = d * (0.78 + macroA * 0.38);
  let rCol = r * rockTint * (0.76 + macroA * 0.38);
  let snowTint = mix(vec3f(0.92, 0.95, 1.0), vec3f(0.7, 0.78, 1.0), 0.35 * (1.0 - smoothstep(0.0, 0.5, N0.y)));
  let snowC = s * snowTint * 1.05 * mix(1.0, 1.08, macroB);

  let albedo = g * wG + d * wD + rCol * wR + snowC * wS;
  let rough = (0.94 * wG + 0.96 * wD + 0.88 * wR + 0.74 * wS) + (macroC - 0.5) * 0.1;

  // Cliff-aware normal breakup: ground uses horizontal wind-ripple noise,
  // steep faces use projection-aligned two-scale detail along the wall so it
  // never smears, plus strata-ledged tilt for crisp light/dark rock bands.
  // Only the relevant sample path is evaluated, and distant fades skip noise entirely.
  let bumpStrength = mix(0.42 * detailFade, 0.78 * cliffFade, steep) * (1.0 - wS * 0.55);
  var bumpV = vec3f(0.0);
  if (bumpStrength > 0.001) {
    if (steep > 0.01) {
      let wc = vec2f(mix(p.x, p.z, sideBlend), p.y);
      let wbx = vnoise(vec2f(wc.x * 1.05, wc.y * 1.05)) - 0.5 +
        (vnoise(vec2f(wc.x * 2.7 + 3.1, wc.y * 2.7 + 1.7)) - 0.5) * 0.45;
      let wby = vnoise(vec2f(wc.x * 1.05 + 8.1, wc.y * 1.05 + 3.3)) - 0.5 +
        (vnoise(vec2f(wc.x * 2.7 + 6.2, wc.y * 2.7 + 7.9)) - 0.5) * 0.45;
      let wallBump = vec3f(wbx * (1.0 - sideBlend), wby, wbx * sideBlend);
      if (steep < 0.99) {
        let gBump = vec2f(vnoise(p.xz * 1.7) - 0.5, vnoise(p.xz * 1.7 + vec2f(9.3, 4.1)) - 0.5);
        bumpV = mix(vec3f(gBump.x, 0.0, gBump.y), wallBump, steep);
      } else {
        bumpV = wallBump;
      }
    } else {
      let gBump = vec2f(vnoise(p.xz * 1.7) - 0.5, vnoise(p.xz * 1.7 + vec2f(9.3, 4.1)) - 0.5);
      bumpV = vec3f(gBump.x, 0.0, gBump.y);
    }
  }
  var N = normalize(N0 + bumpV * bumpStrength + vec3f(0.0, cliffTilt, 0.0));
  N = normalize(N + N0 * 0.001);

  let color = shadeSurface(p, N, albedo, rough, 0.0, vec3f(0.0), 1.0, 0.0, 0.0);
  var o: FOut;
  o.color = vec4f(applyFog(color, p), 1.0);
  o.aux = vec4f(N * 0.5 + 0.5, rough);
  return o;
}
