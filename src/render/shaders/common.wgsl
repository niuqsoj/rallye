// Shared frame uniforms, helpers, sky model, shadows and PBR lighting.

struct Frame {
  viewProj: mat4x4f,
  invViewProj: mat4x4f,
  camPosTime: vec4f,        // xyz, time
  camRightTan: vec4f,       // right.xyz, tanHalfFov
  camUpAspect: vec4f,       // up.xyz, aspect
  camFwdNear: vec4f,        // forward.xyz, near
  sunDirFar: vec4f,         // toSun.xyz, far
  sunColorExposure: vec4f,  // sun rgb (pre-multiplied), exposure
  skyZenithCloud: vec4f,    // zenith rgb, cloudCoverage
  skyHorizonSharp: vec4f,   // horizon rgb, cloudSharpness
  skyGroundStars: vec4f,    // ground rgb, stars
  sunGlowWarmth: vec4f,     // glow rgb, warmth
  fogColorDensity: vec4f,   // rgb, density
  fogParams: vec4f,         // heightFalloff, baseHeight, snowCover, dustMotes
  ambientSkySat: vec4f,     // sky ambient rgb, saturation
  ambientGroundContrast: vec4f, // ground ambient rgb, contrast
  cascade0: mat4x4f,
  cascade1: mat4x4f,
  cascade2: mat4x4f,
  cascadeSplits: vec4f,     // far0, far1, far2, shadowTexel
  shadowParams: vec4f,      // normalBias, enabled, cascadeCount, pcfSoft
  resolution: vec4f,        // w, h, 1/w, 1/h
  stageParams: vec4f,       // surfaceType(0 tarmac,1 gravel,2 snow), wetness, icePatches, snowLineY
  stageParams2: vec4f,      // startS, finishS, snowfall, headlightsOn
  carPosDirt: vec4f,        // car xyz, dirt
  carDyn: vec4f,            // speedNorm, braking, stageTime, night
  lightPosRange: array<vec4f, 6>,
  lightColorInt: array<vec4f, 6>,
  lightDirType: array<vec4f, 6>, // dir xyz, type (0 off, 1 omni, 2 spot)
  windshield0: vec4f,      // cockpit impacts: local x, y, strength, seed
  windshield1: vec4f,
  windshield2: vec4f,
  windshieldParams: vec4f, // x = dirt/crack effects enabled
  wiperGeom0: vec4f,       // pivot xy, rest direction xy (model space)
  wiperGeom1: vec4f,       // passenger wiper pivot xy, rest direction xy
  wiperSweep0: vec4f,      // length, current signed angle (rad), max cleared sweep (rad), blade half-width
  wiperSweep1: vec4f,
  wiperState: vec4f,       // x = rain strength, y = seconds since last sweep completed
  tunnelP0: vec4f,         // tunnel centreline point 0 xyz, w = startS
  tunnelP1: vec4f,         // tunnel centreline point 1 xyz, w = endS
  tunnelP2: vec4f,         // tunnel centreline point 2 xyz, w = interior mask radius
  tunnelP3: vec4f,         // tunnel centreline point 3 xyz, w = 1 when a tunnel is present
};

struct Object {
  model: mat4x4f,
  tint: vec4f,       // rgb, alpha
  matParams: vec4f,  // roughness, metallic, emissive, dirt
  extra: vec4f,      // flags (meaning depends on pipeline)
};

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var shadowTex: texture_depth_2d_array;
@group(0) @binding(2) var shadowSamp: sampler_comparison;
@group(1) @binding(0) var<uniform> obj: Object;

const PI = 3.14159265359;

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------
fn hash12(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  p3 = p3 + dot(p3, vec3f(p3.y, p3.z, p3.x) + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn hash13(p: vec3f) -> f32 {
  var p3 = fract(p * 0.1031);
  p3 = p3 + dot(p3, vec3f(p3.y, p3.z, p3.x) + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash12(i);
  let b = hash12(i + vec2f(1.0, 0.0));
  let c = hash12(i + vec2f(0.0, 1.0));
  let d = hash12(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm4(p0: vec2f) -> f32 {
  var p = p0;
  var s = 0.0;
  var a = 0.5;
  for (var i = 0; i < 4; i = i + 1) {
    s = s + a * vnoise(p);
    p = p * 2.03 + vec2f(17.1, 9.2);
    a = a * 0.5;
  }
  return s;
}

fn fbm5(p0: vec2f) -> f32 {
  var p = p0;
  var s = 0.0;
  var a = 0.5;
  for (var i = 0; i < 5; i = i + 1) {
    s = s + a * vnoise(p);
    p = p * 2.05 + vec2f(11.3, 7.7);
    a = a * 0.5;
  }
  return s;
}

fn ridge4(p0: vec2f) -> f32 {
  var p = p0;
  var s = 0.0;
  var a = 0.5;
  var norm = 0.0;
  for (var i = 0; i < 4; i = i + 1) {
    let n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
    s = s + n * n * a;
    norm = norm + a;
    a = a * 0.5;
    p = p * 2.07 + vec2f(13.7, 7.1);
  }
  return s / norm;
}

// ---------------------------------------------------------------------------
// Sky / environment
// ---------------------------------------------------------------------------

fn skyGradient(dir: vec3f) -> vec3f {
  let zenith = frame.skyZenithCloud.rgb;
  let horizon = frame.skyHorizonSharp.rgb;
  let ground = frame.skyGroundStars.rgb;
  let y = dir.y;
  var col: vec3f;
  if (y >= 0.0) {
    let t = pow(clamp(y, 0.0, 1.0), 0.48);
    col = mix(horizon, zenith, t);
    // warm/cool atmospheric transition near horizon
    let haze = vec3f(frame.fogColorDensity.rgb);
    col = mix(haze, col, smoothstep(0.0, 0.16, y));
  } else {
    col = mix(mix(horizon, vec3f(frame.fogColorDensity.rgb), 0.55), ground, smoothstep(0.0, 0.18, -y));
  }
  return col;
}

fn cloudLayer(dir: vec3f, detail: f32) -> f32 {
  let y = max(dir.y, 0.0);
  if (y < 0.015) { return 0.0; }
  let t = frame.camPosTime.w;
  let uv = dir.xz / (y + 0.16) * 0.72 + vec2f(t * 0.006, t * 0.0025);
  let n = fbm5(uv * 1.35 + vec2f(3.1, 7.4)) * 0.68 + fbm4(uv * 3.4 - vec2f(1.7, 2.2)) * 0.32;
  let cov = frame.skyZenithCloud.w;
  let sharp = mix(0.12, 0.5, frame.skyHorizonSharp.w);
  var c = smoothstep(1.0 - cov - sharp * 0.5, 1.0 - cov + sharp, n);
  c = c * smoothstep(0.015, 0.2, dir.y);
  return mix(c, c * 0.55, 1.0 - detail);
}

// Sky seen directly (with clouds, sun disc and stars).
fn skyFull(dir0: vec3f) -> vec3f {
  let dir = normalize(dir0);
  var col = skyGradient(dir);
  let sunDir = normalize(frame.sunDirFar.xyz);
  let sd = max(dot(dir, sunDir), 0.0);
  let glow = frame.sunGlowWarmth.rgb;
  let sunCol = frame.sunColorExposure.rgb;
  let nightF = clamp(frame.carDyn.w, 0.0, 1.0);

  // stars (dusk / night stages)
  let stars = frame.skyGroundStars.w;
  if (stars > 0.01 && dir.y > 0.02) {
    let sp = dir * 220.0;
    let cell = floor(sp);
    let rnd = hash13(cell);
    let starPos = cell + vec3f(hash13(cell + 1.7), hash13(cell + 5.3), hash13(cell + 9.1));
    let d = length(sp - starPos);
    let star = (1.0 - smoothstep(0.02, 0.42, d)) * step(0.986, rnd) * (0.5 + hash13(cell + 3.3) * 1.8);
    col += vec3f(0.8, 0.88, 1.0) * star * stars * smoothstep(0.02, 0.25, dir.y) * 1.6;
  }

  // cloud deck
  let cl = cloudLayer(dir, 1.0);
  let cloudShade = mix(vec3f(0.3, 0.33, 0.42), vec3f(1.0, 0.94, 0.86), 0.5 + 0.5 * clamp(sd * 1.4, 0.0, 1.0));
  let moonCloud = mix(vec3f(1.0, 0.86, 0.7) * 1.35, vec3f(0.12, 0.16, 0.28) * 1.05, nightF);
  let cloudCol = mix(cloudShade * (frame.ambientSkySat.rgb + frame.skyHorizonSharp.rgb) * 0.62, moonCloud, clamp(sd * 1.7, 0.0, 1.0) * 0.55);
  col = mix(col, cloudCol, cl * 0.86);

  // sun halo + disc
  col += glow * pow(sd, 5.0) * 0.24;
  col += glow * pow(sd, 22.0) * 0.32;
  let disc = smoothstep(0.99972, 0.99992, sd);
  col += sunCol * disc * 18.0;
  col += sunCol * pow(sd, 600.0) * 1.2;

  // Distant mountain silhouettes layered into the sky for depth beyond the terrain mesh.
  if (dir.y > -0.05 && dir.y < 0.36) {
    let az = normalize(vec2f(dir.x, dir.z) + vec2f(0.00001, 0.0));
    let sunXZ = normalize(vec2f(sunDir.x, sunDir.z) + vec2f(0.00001, 0.0));
    let sunAz = max(dot(az, sunXZ), 0.0);
    let hor = frame.skyHorizonSharp.rgb;
    let fogC = frame.fogColorDensity.rgb;
    let zen = frame.skyZenithCloud.rgb;
    let snowCapAllowed = select(select(0.0, 1.0, frame.stageParams.x > 1.5), 0.75, frame.stageParams.x < 0.5);

    // Far range: tall, hazy, snow-dusted crest.
    let rFar = ridge4(az * 2.35 + vec2f(13.7, 4.9)) * 0.62 + ridge4(az * 6.1 - vec2f(3.3, 8.2)) * 0.38;
    let hFar = mix(0.042, 0.18, rFar);
    let coverFar = smoothstep(hFar + 0.004, hFar - 0.007, dir.y) * smoothstep(-0.035, 0.012, dir.y);
    if (coverFar > 0.001) {
      let depthFar = clamp(dir.y / max(hFar, 0.001), 0.0, 1.0);
      let lightFar = 0.4 + 0.6 * pow(sunAz, 1.5);
      var farCol = mix(mix(fogC, hor, 0.35) * 0.58, mix(fogC, vec3f(0.19, 0.25, 0.36), 0.45) * 0.82, depthFar * 0.42);
      farCol = farCol * (0.76 + 0.38 * lightFar);
      let capNoise = fbm4(az * 9.0 + vec2f(2.7, 5.1)) * 0.075 + 0.045;
      let snowAmt = smoothstep(hFar - capNoise, hFar - capNoise * 0.22, dir.y) * snowCapAllowed;
      let capTone = mix(vec3f(0.76, 0.81, 0.9), hor, 0.45) * (0.78 + 0.3 * lightFar) * mix(1.0, 0.09, nightF);
      farCol = mix(farCol, capTone, snowAmt * 0.72);
      col = mix(col, farCol, coverFar * 0.92);
    }

    // Nearer foothills: darker, lower ridge line.
    let rNear = ridge4(az * 4.2 - vec2f(7.1, 2.6)) * 0.58 + ridge4(az * 9.3 + vec2f(5.7, 11.2)) * 0.42;
    let hNear = mix(0.018, 0.102, rNear);
    let coverNear = smoothstep(hNear + 0.003, hNear - 0.006, dir.y) * smoothstep(-0.035, 0.01, dir.y);
    if (coverNear > 0.001) {
      let depthNear = clamp(dir.y / max(hNear, 0.001), 0.0, 1.0);
      let lightNear = 0.36 + 0.64 * pow(sunAz, 1.2);
      var nearCol = mix(mix(fogC, vec3f(0.15, 0.18, 0.21), 0.48) * 0.68, zen * 0.55 + fogC * 0.28, depthNear * 0.4);
      nearCol = nearCol * (0.74 + 0.44 * lightNear);
      col = mix(col, nearCol, coverNear * 0.94);
    }
  }

  // horizon haze
  let hazeAmt = 1.0 - smoothstep(0.0, 0.09, abs(dir.y));
  col = mix(col, vec3f(frame.fogColorDensity.rgb) * (0.85 + 0.35 * pow(sd, 4.0)), hazeAmt * 0.5);

  return max(col, vec3f(0.0));
}

// Environment color used for ambient reflections at a given roughness.
fn envColor(dir0: vec3f, roughness: f32) -> vec3f {
  let dir = normalize(dir0);
  let r = clamp(roughness, 0.0, 1.0);
  let sunDir = normalize(frame.sunDirFar.xyz);
  let sd = max(dot(dir, sunDir), 0.0);
  var col = skyGradient(dir);
  let detail = 1.0 - smoothstep(0.08, 0.55, r);
  let cl = cloudLayer(dir, detail);
  let cloudCol = mix(frame.ambientSkySat.rgb * 1.15, frame.sunGlowWarmth.rgb * 1.15, clamp(sd * 1.3, 0.0, 1.0));
  col = mix(col, cloudCol, cl * 0.8);
  let glow = frame.sunGlowWarmth.rgb;
  let sunCol = frame.sunColorExposure.rgb;
  let lobePow = mix(900.0, 6.0, pow(r, 0.62));
  let lobeAmp = mix(2.2, 0.28, r);
  col += glow * pow(sd, max(4.0, 34.0 * (1.0 - r))) * 0.22 * r;
  col += sunCol * pow(sd, lobePow) * lobeAmp;
  return max(col, vec3f(0.0));
}

// ---------------------------------------------------------------------------
// Shadow sampling (3 cascades, 3x3 PCF)
// ---------------------------------------------------------------------------
fn cascadeMatrix(ci: i32) -> mat4x4f {
  if (ci <= 0) { return frame.cascade0; }
  if (ci == 1) { return frame.cascade1; }
  return frame.cascade2;
}

fn sampleCascade(ci: i32, worldPos: vec3f, n: vec3f, viewDepth: f32) -> f32 {
  let m = cascadeMatrix(ci);
  let bias = frame.shadowParams.x * (1.0 + f32(ci) * 0.7);
  let p = worldPos + n * bias;
  let clip = m * vec4f(p, 1.0);
  let ndc = clip.xyz / clip.w;
  let uv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  if (uv.x < 0.002 || uv.x > 0.998 || uv.y < 0.002 || uv.y > 0.998) { return 1.0; }
  let depthRef = clamp(ndc.z - 0.0016 - 0.0004 * f32(ci), 0.0, 1.0);
  let texel = frame.cascadeSplits.w * (1.0 + f32(ci) * 0.4);
  let radius = frame.shadowParams.w;
  var sum = 0.0;
  for (var oy = -1; oy <= 1; oy = oy + 1) {
    for (var ox = -1; ox <= 1; ox = ox + 1) {
      let off = (vec2f(f32(ox), f32(oy)) + vec2f(0.5, -0.35)) * texel * radius;
      sum = sum + textureSampleCompareLevel(shadowTex, shadowSamp, uv + off, ci, depthRef);
    }
  }
  return sum / 9.0;
}

fn sunShadow(worldPos: vec3f, n: vec3f) -> f32 {
  if (frame.shadowParams.y < 0.5) { return 1.0; }
  let viewDepth = dot(worldPos - frame.camPosTime.xyz, frame.camFwdNear.xyz);
  let s0 = frame.cascadeSplits.x;
  let s1 = frame.cascadeSplits.y;
  let s2 = frame.cascadeSplits.z;
  let count = i32(frame.shadowParams.z);
  var ci = 0;
  if (count > 1 && viewDepth > s0) { ci = 1; }
  if (count > 2 && viewDepth > s1) { ci = 2; }
  if (viewDepth > s2) { return 1.0; }
  var sh = sampleCascade(ci, worldPos, n, viewDepth);
  // blend near the split boundary to hide cascade transitions
  if (ci == 0 && count > 1) {
    let b = smoothstep(s0 * 0.9, s0, viewDepth);
    if (b > 0.001) { sh = mix(sh, sampleCascade(1, worldPos, n, viewDepth), b); }
  } else if (ci == 1 && count > 2) {
    let b = smoothstep(s1 * 0.9, s1, viewDepth);
    if (b > 0.001) { sh = mix(sh, sampleCascade(2, worldPos, n, viewDepth), b); }
  }
  let fade = 1.0 - smoothstep(s2 * 0.92, s2, viewDepth);
  return mix(1.0, sh, fade);
}

// ---------------------------------------------------------------------------
// Fog
// ---------------------------------------------------------------------------
fn applyFog(color: vec3f, worldPos: vec3f) -> vec3f {
  let toP = worldPos - frame.camPosTime.xyz;
  let dist = length(toP);
  let dir = toP / max(dist, 0.0001);
  let sunDir = normalize(frame.sunDirFar.xyz);
  let midY = 0.5 * (worldPos.y + frame.camPosTime.y);
  let h = max(midY - frame.fogParams.y, 0.0);
  let dens = frame.fogColorDensity.w * exp(-frame.fogParams.x * h);
  let amount = clamp(1.0 - exp(-dist * dens), 0.0, 0.94);
  let sunAmt = pow(max(dot(dir, sunDir), 0.0), 7.0) * 0.55 + 0.12;
  let fogCol = mix(frame.fogColorDensity.rgb, frame.sunGlowWarmth.rgb * 1.25, sunAmt * 0.55);
  // thicker ground mist
  let lowMist = (1.0 - smoothstep(0.0, 14.0, abs(worldPos.y - frame.camPosTime.y))) * 0.0;
  return mix(color, fogCol, clamp(amount + lowMist, 0.0, 0.95));
}

// ---------------------------------------------------------------------------
// BRDF helpers
// ---------------------------------------------------------------------------
fn distributionGGX(nDotH: f32, roughness: f32) -> f32 {
  let a = roughness * roughness;
  let a2 = a * a;
  let d = nDotH * nDotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 1e-5);
}

fn geometrySchlick(nDotV: f32, roughness: f32) -> f32 {
  let r = roughness + 1.0;
  let k = (r * r) / 8.0;
  return nDotV / max(nDotV * (1.0 - k) + k, 1e-5);
}

fn geometrySmith(nDotV: f32, nDotL: f32, roughness: f32) -> f32 {
  return geometrySchlick(nDotV, roughness) * geometrySchlick(nDotL, roughness);
}

fn fresnelSchlick(cosTheta: f32, F0: vec3f) -> vec3f {
  return F0 + (vec3f(1.0) - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

fn ambientLight(n: vec3f) -> vec3f {
  let hemi = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  return mix(frame.ambientGroundContrast.rgb, frame.ambientSkySat.rgb, hemi);
}

// Evaluate a single dynamic light (headlights, gantry lamps).
fn dynamicLights(worldPos: vec3f, n: vec3f, viewDir: vec3f, albedo: vec3f, roughness: f32, metallic: f32, F0: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  let diffuseCol = albedo * (1.0 - metallic) / PI;
  for (var i = 0; i < 6; i = i + 1) {
    let typ = frame.lightDirType[i].w;
    if (typ < 0.5) { continue; }
    let lp = frame.lightPosRange[i].xyz;
    let range = max(frame.lightPosRange[i].w, 0.1);
    let toL = lp - worldPos;
    let d = length(toL);
    if (d > range) { continue; }
    let L = toL / max(d, 0.001);
    var att: f32;
    if (typ > 1.5) {
      // Headlight spot: softer distance falloff so the beam reaches down the road
      // instead of blowing out only the first few metres, with a focused cone.
      att = pow(clamp(1.0 - d / range, 0.0, 1.0), 1.6) / (d * 0.8 + 3.0);
      let sd = dot(-L, normalize(frame.lightDirType[i].xyz));
      att = att * smoothstep(0.8, 0.97, sd);
    } else {
      att = pow(clamp(1.0 - d / range, 0.0, 1.0), 2.0) / (d * d + 0.6);
    }
    let radiance = frame.lightColorInt[i].rgb * frame.lightColorInt[i].w * att;
    let nDotL = max(dot(n, L), 0.0);
    if (nDotL <= 0.0) { continue; }
    let H = normalize(viewDir + L);
    let nDotH = max(dot(n, H), 0.0);
    let nDotV = max(dot(n, viewDir), 0.001);
    let D = distributionGGX(nDotH, max(roughness, 0.08));
    let G = geometrySmith(nDotV, nDotL, roughness);
    let F = fresnelSchlick(max(dot(H, viewDir), 0.0), F0);
    let spec = (D * G * F) / max(4.0 * nDotV * nDotL, 1e-4);
    sum += (diffuseCol * (vec3f(1.0) - F) + spec) * radiance * nDotL;
  }
  return sum;
}

// 1 inside the tunnel volume, 0 outside (fades near portals). Uses the four-point
// centreline polyline packed in the frame-uniform tail; an empty span loops nothing.
fn tunnelInterior(worldPos: vec3f) -> f32 {
  if (frame.tunnelP3.w < 0.5) { return 0.0; }
  let pts = array<vec3f, 4>(frame.tunnelP0.xyz, frame.tunnelP1.xyz, frame.tunnelP2.xyz, frame.tunnelP3.xyz);
  let R = max(frame.tunnelP2.w, 0.5);
  var bestD = 1e9;
  var bestU = -1.0;
  for (var i = 0; i < 3; i = i + 1) {
    let p = pts[i];
    let q = pts[i + 1];
    let v = q - p;
    let t = clamp(dot(worldPos - p, v) / max(dot(v, v), 1e-4), 0.0, 1.0);
    let cp = p + v * t;
    let d = length(worldPos - cp);
    if (d < bestD) { bestD = d; bestU = (f32(i) + t) / 3.0; }
  }
  let along = smoothstep(0.0, 0.025, bestU) * (1.0 - smoothstep(0.975, 1.0, bestU));
  let radial = 1.0 - smoothstep(R - 1.0, R + 0.6, bestD);
  return along * radial;
}

// Full PBR lighting for a surface point. `ao` fakes small-scale occlusion.
fn shadeSurface(
  worldPos: vec3f, normalIn: vec3f, albedo: vec3f, roughnessIn: f32, metallicIn: f32,
  emission: vec3f, ao: f32, clearcoat: f32, dirt: f32,
) -> vec3f {
  var alb = max(albedo, vec3f(0.0));
  var rough = clamp(roughnessIn, 0.04, 1.0);
  let metal = clamp(metallicIn, 0.0, 1.0);
  let N = normalize(normalIn);
  let V = normalize(frame.camPosTime.xyz - worldPos);
  if (dot(N, V) < 0.0) { /* keep geometric normal; two-sided props may face away */ }
  let inTunnel = tunnelInterior(worldPos);
  let skyVis = mix(1.0, 0.055, inTunnel);
  let sunVis = 1.0 - inTunnel * 0.985;

  let NdotV = max(dot(N, V), 0.001);
  let sunDir = normalize(frame.sunDirFar.xyz);
  let sunCol = frame.sunColorExposure.rgb;
  let F0 = mix(vec3f(0.04), alb, metal);
  let diffuseCol = alb * (1.0 - metal) / PI;

  // Direct sun
  let nDotL = max(dot(N, sunDir), 0.0);
  var direct = vec3f(0.0);
  if (nDotL > 0.0) {
    let sh = sunShadow(worldPos, N) * sunVis;
    let H = normalize(V + sunDir);
    let nDotH = max(dot(N, H), 0.0);
    let D = distributionGGX(nDotH, max(rough, 0.06));
    let G = geometrySmith(NdotV, nDotL, rough);
    let F = fresnelSchlick(max(dot(H, V), 0.0), F0);
    let spec = (D * G * F) / max(4.0 * NdotV * nDotL, 1e-4);
    // grazing sheen for rough natural materials
    let sheen = pow(1.0 - NdotV, 5.0) * (1.0 - rough) * 0.06;
    direct = (diffuseCol * (vec3f(1.0) - F) + spec + vec3f(sheen)) * sunCol * nDotL * sh;
    if (clearcoat > 0.01) {
      let Dc = distributionGGX(nDotH, 0.055);
      let Fc = fresnelSchlick(max(dot(H, V), 0.0), vec3f(0.04));
      let Gc = geometrySmith(NdotV, nDotL, 0.075);
      let cc = (Dc * Gc * Fc) / max(4.0 * NdotV * nDotL, 1e-4);
      direct = direct + cc * sunCol * nDotL * sh * clearcoat;
    }
  }

  // Ambient / environment
  let amb = ambientLight(N) * skyVis;
  let diffuseAmb = alb * (1.0 - metal * 0.85) * amb * (0.72 + 0.28 * ao);
  let R = reflect(-V, N);
  let env = envColor(R, rough) * skyVis;
  let Fenv = F0 + (max(vec3f(1.0 - rough), F0) - F0) * pow(1.0 - NdotV, 5.0);
  var specAmb = env * Fenv * (1.0 - rough * 0.72) * (0.55 + 0.45 * ao);
  // non-metal surfaces get a weak environment term
  if (metal < 0.5) { specAmb = specAmb * mix(0.45, 1.0, metal) + env * 0.035 * (1.0 - rough) * ao; }
  if (clearcoat > 0.01) {
    let ec = envColor(R, 0.07) * skyVis;
    let Fcc = fresnelSchlick(NdotV, vec3f(0.04));
    specAmb = specAmb + ec * Fcc * clearcoat * 0.9 * ao;
  }

  let dyn = dynamicLights(worldPos, N, V, alb, rough, metal, F0) * (0.55 + 0.45 * ao);

  // Dirt overlay darkens ambient spec a little
  let color = direct + diffuseAmb + specAmb + dyn + emission;
  return color;
}
