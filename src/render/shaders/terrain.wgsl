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

  // Rock on steep faces and irregular high-noise patches.
  var rockW = smoothstep(0.2, 0.46, slope + (macroA - 0.5) * 0.3 + (macroC - 0.5) * 0.12);
  rockW = max(rockW, smoothstep(0.7, 0.89, macroB + (macroC - 0.5) * 0.16) * smoothstep(0.04, 0.16, slope));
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

  // Warped + rotated dual-scale samples per layer.
  var g = terrainTex(0, baseXZ, vec2f(0.0, 0.0), 0.31, macroB);
  var d = terrainTex(1, baseXZ, vec2f(0.3, 0.1), 0.87, macroA);
  // Steep rock faces blend toward a vertical projection so cliffs are not stretched
  // and repeat the horizontal tiling pattern.
  let steep = smoothstep(0.24, 0.68, slope);
  let rockBase = mix(baseXZ, vec2f((p.x - p.z) * 0.68, p.y * 1.5) + warp * vec2f(7.0, 4.0), steep);
  let r = terrainTex(2, rockBase, vec2f(0.6, 0.4), 1.39, macroB);
  let s = terrainTex(3, baseXZ, vec2f(0.4, 0.7), 0.11, macroA);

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
  let strata = fbm4(vec2f(p.y * 0.15 + macroA * 2.6, (p.x + p.z) * 0.008 + 4.2));
  let strataTone = mix(vec3f(0.82, 0.8, 0.76), vec3f(1.14, 1.06, 0.96), smoothstep(0.3, 0.72, strata));
  let rCol = r * rockTint * (0.74 + macroA * 0.42) * strataTone;
  let snowTint = mix(vec3f(0.92, 0.95, 1.0), vec3f(0.7, 0.78, 1.0), 0.35 * (1.0 - smoothstep(0.0, 0.5, N0.y)));
  let snowC = s * snowTint * 1.05 * mix(1.0, 1.08, macroB);

  let albedo = g * wG + d * wD + rCol * wR + snowC * wS;
  let rough = (0.94 * wG + 0.96 * wD + 0.9 * wR + 0.74 * wS) + (macroC - 0.5) * 0.1;

  // Subtle normal breakup near the camera (wind ripples / bumps).
  let bump = vec2f(vnoise(p.xz * 1.7) - 0.5, vnoise(p.xz * 1.7 + vec2f(9.3, 4.1)) - 0.5);
  var N = normalize(N0 + vec3f(bump.x, 0.0, bump.y) * (0.42 * detailFade * (1.0 - wS * 0.55)));
  N = normalize(N + N0 * 0.001);

  let color = shadeSurface(p, N, albedo, rough, 0.0, vec3f(0.0), 1.0, 0.0, 0.0);
  var o: FOut;
  o.color = vec4f(applyFog(color, p), 1.0);
  o.aux = vec4f(N * 0.5 + 0.5, rough);
  return o;
}
