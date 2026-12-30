struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
};

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) normal: vec3f,
  @location(2) u: f32,
  @location(3) s: f32,
};

@vertex
fn vs(vin: VIn) -> VOut {
  var o: VOut;
  let wp = obj.model * vec4f(vin.pos, 1.0);
  o.clip = frame.viewProj * wp;
  o.worldPos = wp.xyz;
  o.normal = (obj.model * vec4f(vin.normal, 0.0)).xyz;
  o.u = vin.uv.x;
  o.s = vin.uv.y;
  return o;
}

@group(2) @binding(0) var atlasTex: texture_2d_array<f32>;
@group(2) @binding(1) var atlasSamp: sampler;

fn tile(index: i32, uv: vec2f) -> vec3f {
  return textureSample(atlasTex, atlasSamp, uv, index).rgb;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let st = i32(frame.stageParams.x + 0.5);
  let u = v.u;
  let au = abs(u);
  let side = select(-1.0, 1.0, u >= 0.0);
  let across = u * 3.55;
  let s = v.s;
  let N0 = normalize(v.normal);
  let lod = length(v.worldPos - frame.camPosTime.xyz);
  let detailFade = 1.0 - smoothstep(30.0, 110.0, lod);

  // Irregular, feathered frontier: multi-scale noise shifts the edge in/out along
  // each side of the road and varies the transition width, so no straight stripe
  // separates the road surface from the shoulder around the route.
  let edgeSlow = fbm4(vec2f(s * 0.082 + side * 7.3, side * 3.1 + 1.7)) - 0.5;
  let edgeMid = fbm4(vec2f(s * 0.215 + side * 2.9, side * 8.4 + 5.2)) - 0.5;
  let edgeFine = vnoise(vec2f(s * 0.71 + side * 11.6, side * 17.1 + 2.8)) - 0.5;
  let edgeWarp = clamp(edgeSlow * 0.62 + edgeMid * 0.36 + edgeFine * 0.16, -0.16, 0.15);
  let edgeFeather = 0.09 + 0.1 * smoothstep(0.25, 0.78, fbm4(vec2f(s * 0.13 + side * 4.1, side * 6.7 + 3.2)));
  let edge = smoothstep(0.92 - edgeFeather, 0.995 + edgeFeather, au + edgeWarp);
  let approach = smoothstep(0.96, 1.1, au);
  let rutPos = abs(au - 0.42);
  let rut = exp(-rutPos * rutPos * 42.0);
  let macroN = fbm4(vec2f(across * 0.35, s * 0.07) + vec2f(2.7, 5.1));
  let micro = vnoise(vec2f(across * 1.9, s * 0.9));

  // Shared shoulder patchwork: noisy dirt/road mix near the edge, dissolving into
  // stage-coloured ground cover toward the outer, terrain-intersecting skirt.
  let patchN = fbm4(vec2f(s * 0.105 + side * 5.7, across * 0.3 + side * 2.9));
  let patchFine = fbm4(vec2f(s * 0.33 + side * 3.4, across * 0.62 + side * 6.1));
  let shoulderOut = smoothstep(1.04, 1.72, au + (patchN - 0.5) * 0.48);
  let outerGrass = smoothstep(0.34, 0.72, patchN * 0.62 + patchFine * 0.38 + (au - 1.0) * 0.22);

  var alb: vec3f;
  var rough: f32;
  var flatMask: f32 = 0.0;

  if (st == 0) {
    // ---- Tarmac (wet alpine patches + puddles) ----
    let uvT = vec2f(across * 0.31, s * 0.31);
    alb = tile(0, uvT) * 0.64 + tile(0, uvT * 2.72 + vec2f(0.31, 0.17)) * 0.36;
    alb = alb * (0.84 + macroN * 0.3);
    let wet = frame.stageParams.y;
    let pn = fbm4(vec2f(across * 0.58 + 2.0, s * 0.085));
    let puddle = smoothstep(0.62 - wet * 0.22, 0.76 - wet * 0.16, pn + rut * 0.1) * clamp(wet * 3.4, 0.0, 1.0) * (1.0 - edge);
    let film = wet * (0.25 + rut * 0.75) * (0.45 + micro * 0.6);
    alb = alb * mix(1.0, 0.6, clamp(film * 0.85 + puddle, 0.0, 1.0));
    alb = mix(alb, alb * vec3f(0.6, 0.66, 0.74), puddle * 0.85);
    rough = mix(0.86, 0.34, clamp(film, 0.0, 1.0));
    rough = mix(rough, 0.035, puddle);
    flatMask = puddle;
    let edgeCol = tile(3, vec2f(across * 0.42, s * 0.42));
    let edgeChip = tile(1, vec2f(across * 0.57 + 0.31, s * 0.57)) * vec3f(0.84, 0.8, 0.72);
    let dirtCol = mix(edgeCol, edgeChip, smoothstep(0.28, 0.68, patchFine) * 0.55);
    let edgeAlpha = edge * (0.68 + 0.32 * smoothstep(0.22, 0.72, patchN));
    alb = mix(alb, mix(dirtCol, alb * 0.5, 0.3), edgeAlpha);
    rough = mix(rough, 0.95, edgeAlpha);
    let grassTone = mix(tile(1, vec2f(across * 0.78, s * 0.52)), tile(3, vec2f(across * 0.28 + 0.4, s * 0.28)), 0.34) * vec3f(0.54, 0.7, 0.32) * (0.82 + patchFine * 0.3);
    let shoulderCol = mix(dirtCol, grassTone, outerGrass);
    let outAlpha = shoulderOut * (0.72 + 0.26 * smoothstep(0.25, 0.75, patchFine));
    alb = mix(alb, shoulderCol, outAlpha);
    rough = mix(rough, mix(0.95, 0.94, outerGrass), outAlpha);
  } else if (st == 1) {
    // ---- Loose gravel forest road ----
    let uvG = vec2f(across * 0.4, s * 0.4);
    alb = tile(1, uvG) * 0.62 + tile(1, uvG * 2.55 + vec2f(0.13, 0.41)) * 0.38;
    alb = alb * (0.8 + macroN * 0.32);
    let loose = smoothstep(0.52, 0.76, fbm4(vec2f(across * 0.85, s * 0.14) + vec2f(9.1, 1.3)));
    alb = mix(alb, tile(1, vec2f(across * 1.15, s * 1.15)) * 0.92, loose * 0.35);
    alb = mix(alb, alb * vec3f(0.74, 0.7, 0.66), rut * 0.5);
    rough = mix(0.94, 0.8, rut * 0.45);
    let edgeCol = tile(3, vec2f(across * 0.45, s * 0.45));
    let edgeChip = tile(1, vec2f(across * 0.62 + 0.2, s * 0.62)) * vec3f(0.78, 0.75, 0.7);
    let dirtCol = mix(edgeCol, edgeChip, smoothstep(0.25, 0.7, patchFine) * 0.55);
    let edgeAlpha = edge * (0.7 + 0.3 * smoothstep(0.2, 0.7, patchN));
    alb = mix(alb, mix(dirtCol, alb * 0.8, 0.5), edgeAlpha);
    rough = mix(rough, 0.96, edgeAlpha);
    let forestGreen = mix(tile(1, vec2f(across * 0.72 + 0.4, s * 0.48)), tile(3, vec2f(across * 0.3, s * 0.3)), 0.42) * vec3f(0.32, 0.46, 0.23) * (0.78 + patchFine * 0.34);
    let shoulderCol = mix(dirtCol, forestGreen, outerGrass);
    let outAlpha = shoulderOut * (0.72 + 0.26 * smoothstep(0.25, 0.75, patchFine));
    alb = mix(alb, shoulderCol, outAlpha);
    rough = mix(rough, mix(0.96, 0.97, outerGrass), outAlpha);
  } else {
    // ---- Packed snow road with ice and wheel tracks ----
    let uvS = vec2f(across * 0.3, s * 0.3);
    var baseS = (tile(2, uvS) * 0.62 + tile(2, uvS * 2.7 + vec2f(0.21, 0.63)) * 0.38) * vec3f(0.8, 0.85, 0.94);
    baseS = baseS * (0.84 + macroN * 0.16);
    alb = baseS;
    let track = exp(-pow(abs(au - 0.42) * 6.0, 2.0));
    alb = mix(alb, alb * vec3f(0.6, 0.68, 0.82), track * 0.66);
    let iceN = fbm4(vec2f(across * 0.33 + 5.0, s * 0.07));
    let ice = smoothstep(0.56, 0.74, iceN + track * 0.14) * frame.stageParams.z * (1.0 - edge);
    alb = mix(alb, alb * vec3f(0.42, 0.56, 0.82), ice * 0.8);
    rough = mix(0.82, 0.3, track * 0.6);
    rough = mix(rough, 0.04, ice);
    flatMask = max(ice, track * 0.4);
    let edgeCol = tile(2, vec2f(across * 0.45, s * 0.45)) * vec3f(1.02, 1.03, 1.08);
    let slush = tile(3, vec2f(across * 0.5 + 0.2, s * 0.5)) * vec3f(0.68, 0.72, 0.78);
    let edgeAlpha = edge * (0.72 + 0.28 * smoothstep(0.25, 0.72, patchN));
    let edgeSnow = mix(edgeCol, slush, smoothstep(0.42, 0.76, patchFine) * 0.5);
    alb = mix(alb, edgeSnow, edgeAlpha);
    rough = mix(rough, 0.72, edgeAlpha);
    let bankSnow = tile(2, vec2f(across * 0.36 + 0.3, s * 0.36 + 0.6)) * vec3f(0.98, 1.0, 1.05) * (0.86 + patchFine * 0.22);
    let shoulderCol = mix(edgeSnow, bankSnow, outerGrass);
    let outAlpha = shoulderOut * (0.78 + 0.2 * smoothstep(0.25, 0.75, patchFine));
    alb = mix(alb, shoulderCol, outAlpha);
    rough = mix(rough, 0.82, outAlpha);
  }

  // Start / finish checkered bands painted on the road.
  let ds = min(abs(s - frame.stageParams2.x), abs(s - frame.stageParams2.y));
  let lineM = (1.0 - smoothstep(0.5, 0.62, ds)) * (1.0 - smoothstep(0.9, 0.97, au));
  if (lineM > 0.001) {
    let cx = i32(floor((u * 0.5 + 0.5) * 9.0 + 0.0001));
    let cy = i32(floor(s * 2.0 + 0.0001));
    let parity = f32((cx + cy) & 1);
    let checkCol = mix(vec3f(0.022, 0.024, 0.026), vec3f(0.82, 0.8, 0.74), parity);
    alb = mix(alb, checkCol, lineM);
    rough = mix(rough, 0.42, lineM);
    flatMask = max(flatMask, lineM * 0.7);
  }

  // Roughness variation + subtle normal detail.
  rough = clamp(rough + (micro - 0.5) * 0.07 * (1.0 - flatMask), 0.03, 1.0);
  let bump = vec2f(vnoise(vec2f(across * 2.3, s * 2.3)) - 0.5, vnoise(vec2f(across * 2.3 + 8.1, s * 2.3 + 3.3)) - 0.5);
  let bumpAmt = 0.3 * detailFade * (1.0 - edge) * (1.0 - flatMask * 0.92);
  let N = normalize(N0 + vec3f(bump.x, 0.0, bump.y) * bumpAmt);

  let color = shadeSurface(v.worldPos, N, alb, rough, 0.0, vec3f(0.0), 1.0, 0.0, 0.0);
  var o: FOut;
  o.color = vec4f(applyFog(color, v.worldPos), 1.0);
  o.aux = vec4f(N * 0.5 + 0.5, rough);
  return o;
}
