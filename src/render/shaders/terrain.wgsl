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

  let macroN = fbm4(p.xz * 0.017 + vec2f(3.1, 8.7));
  let macroN2 = vnoise(p.xz * 0.09 + vec2f(1.3, 4.2));
  let lod = length(p - frame.camPosTime.xyz);
  let detailFade = 1.0 - smoothstep(35.0, 130.0, lod);

  // Rock on steep faces and high-noise patches.
  var rockW = smoothstep(0.2, 0.46, slope + (macroN - 0.5) * 0.22 + (macroN2 - 0.5) * 0.08);
  rockW = max(rockW, smoothstep(0.72, 0.9, macroN) * smoothstep(0.04, 0.16, slope));
  var snowW = 0.0;
  if (snowCover > 0.6) {
    snowW = (1.0 - rockW) * smoothstep(0.3, 0.62, N0.y + (macroN - 0.5) * 0.25);
  } else if (snowLine < 9000.0) {
    let n = (fbm4(p.xz * 0.006 + vec2f(7.0, 2.0)) - 0.5) * 90.0;
    snowW = smoothstep(snowLine, snowLine + 55.0, p.y + n) * (1.0 - rockW * 0.55);
  }
  let flatM = (1.0 - rockW) * (1.0 - snowW);
  // Dry earth patches in grass / forest floor.
  let dirtW = flatM * smoothstep(0.58, 0.76, macroN + (macroN2 - 0.5) * 0.24 + (0.92 - N0.y) * 1.4);
  let grassW = max(0.0, 1.0 - rockW - snowW - dirtW);
  let total = max(grassW + dirtW + rockW + snowW, 0.0001);
  let wG = grassW / total;
  let wD = dirtW / total;
  let wR = rockW / total;
  let wS = snowW / total;

  // Tile samples (two scales for near detail).
  let uvG = vec2f(p.x, -p.z) * 0.17;
  let uvD = vec2f(p.x, -p.z) * 0.2 + vec2f(0.3, 0.1);
  let uvR = vec2f(p.x, p.z) * 0.13;
  let uvS = vec2f(p.x, -p.z) * 0.095 + vec2f(0.4, 0.7);
  var g = tile(0, uvG) * 0.62 + tile(0, uvG * 3.7 + 0.23) * 0.38;
  var d = tile(1, uvD) * 0.62 + tile(1, uvD * 3.1 + 0.77) * 0.38;
  let r = tile(2, uvR) * 0.58 + tile(2, uvR * 2.9 + 0.41) * 0.42;
  let s = tile(3, uvS) * 0.6 + tile(3, uvS * 3.3 + 0.19) * 0.4;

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
  g = g * grassTint * (0.82 + macroN * 0.4);
  let rCol = r * rockTint * (0.82 + macroN * 0.35);
  let snowTint = mix(vec3f(0.92, 0.95, 1.0), vec3f(0.7, 0.78, 1.0), 0.35 * (1.0 - smoothstep(0.0, 0.5, N0.y)));
  let snowC = s * snowTint * 1.05;

  let albedo = g * wG + d * wD + rCol * wR + snowC * wS;
  let rough = (0.94 * wG + 0.96 * wD + 0.9 * wR + 0.74 * wS) + (macroN2 - 0.5) * 0.08;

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
