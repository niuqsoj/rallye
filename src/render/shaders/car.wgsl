struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
};

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) normal: vec3f,
  @location(2) localPos: vec3f,
  @location(3) localNormal: vec3f,
};

@vertex
fn vs(v: VIn) -> VOut {
  var o: VOut;
  let wp = obj.model * vec4f(v.pos, 1.0);
  o.clip = frame.viewProj * wp;
  o.worldPos = wp.xyz;
  o.normal = (obj.model * vec4f(v.normal, 0.0)).xyz;
  o.localPos = v.pos;
  o.localNormal = v.normal;
  return o;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fsOpaque(v: VOut, @builtin(front_facing) frontFacing: bool) -> FOut {
  let V = normalize(frame.camPosTime.xyz - v.worldPos);
  var N = normalize(v.normal);
  if (dot(N, V) < 0.0 && obj.extra.z > 0.5) { N = -N; }

  // Cockpit flags: obj.extra.w = 1 while the camera is inside the player's cabin;
  // obj.extra.z = 2 marks cabin-space parts (interior / steering wheel), 1 = body parts.
  let cockpit = obj.extra.w > 0.5;
  let cabinPart = obj.extra.z > 1.5;
  let insideFace = cockpit && !frontFacing;

  let baseCol = obj.tint.rgb;
  let clearcoatBase = obj.extra.x;
  let lampKind = obj.extra.y;
  var rough = clamp(obj.matParams.x, 0.04, 1.0);
  var metal = clamp(obj.matParams.y, 0.0, 1.0);
  var clearcoat = clearcoatBase;

  var emission = vec3f(0.0);
  if (lampKind > 1.5) {
    // Rear lamp: tail brightness + strong brake-light boost.
    let brake = clamp(frame.carDyn.y, 0.0, 1.0);
    emission = baseCol * (0.85 + brake * 7.5 + 0.35 * (1.0 - frame.stageParams2.w));
  } else if (lampKind > 0.5) {
    // Front lamp: dim daytime running light, bright when headlights are on.
    let on = frame.stageParams2.w;
    emission = baseCol * (0.55 + on * 8.5);
  } else {
    emission = baseCol * obj.matParams.z;
  }

  // Dust / mud / snow build-up on bodywork.
  let dirtBase = frame.carPosDirt.w * obj.matParams.w;
  let lower = clamp(1.08 - (v.localPos.y + 0.08) * 0.62, 0.12, 1.2);
  let streak = vnoise(vec2f((v.localPos.z + v.localPos.x * 0.68) * 2.4, v.localPos.y * 2.9) + vec2f(3.0, 7.0));
  let dirtAmt = clamp(dirtBase * lower * (0.45 + 0.85 * streak) * (1.0 - clamp(lampKind, 0.0, 1.0)), 0.0, 0.82);
  let snowMode = smoothstep(0.5, 1.0, frame.fogParams.z);
  let dirtColor = mix(vec3f(0.16, 0.105, 0.06), vec3f(0.7, 0.75, 0.84), snowMode);
  var albedo = mix(baseCol, dirtColor, dirtAmt * 0.8);
  rough = mix(rough, 0.92, dirtAmt);
  clearcoat = clearcoat * (1.0 - dirtAmt);

  // Inside faces of the exterior shell (roof underside, pillars, sills) read as matte
  // headliner/trim instead of glossy paint and dirt when viewed from the cabin.
  if (insideFace) {
    albedo = vec3f(0.145, 0.147, 0.155);
    rough = 0.9;
    metal = 0.0;
    clearcoat = 0.0;
    emission = vec3f(0.0);
  }

  var lit = shadeSurface(v.worldPos, N, albedo, rough, metal, emission, 1.0, clearcoat, 0.0);

  // Cabin shading in cockpit view: with the own glass hidden, raw sunlight would blow out
  // the trim; soften it (as glass would) and add a bounced-light fill so the dashboard,
  // gauges, roll cage and steering wheel stay readable both in daylight and at night.
  if (cockpit && (cabinPart || insideFace)) {
    let hemi = 0.75 + 0.25 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
    let nightF = clamp(frame.carDyn.w, 0.0, 1.0);
    let cabinFill = mix(vec3f(0.55, 0.54, 0.52), vec3f(0.16, 0.17, 0.21), nightF);
    lit = lit * 0.55 + albedo * cabinFill * hemi;
  }

  var o: FOut;
  o.color = vec4f(applyFog(lit, v.worldPos), 1.0);
  o.aux = vec4f(N * 0.5 + 0.5, rough);
  return o;
}

@fragment
fn fsGlass(v: VOut) -> @location(0) vec4f {
  let V = normalize(frame.camPosTime.xyz - v.worldPos);
  var N = normalize(v.normal);
  if (dot(N, V) < 0.0) { N = -N; }
  let NdotV = clamp(dot(N, V), 0.0, 1.0);
  let R = reflect(-V, N);
  let env = envColor(R, 0.05);
  let F = fresnelSchlick(NdotV, vec3f(0.05));
  let sunDir = normalize(frame.sunDirFar.xyz);
  let direct = shadeSurface(v.worldPos, N, obj.tint.rgb * 0.35, 0.08, 0.0, vec3f(0.0), 1.0, 0.0, 0.0) * 0.45;
  var rgb = direct + env * (F * 1.15 + vec3f(0.045)) * 0.85;
  rgb = applyFog(rgb, v.worldPos);
  let alpha = clamp(obj.tint.a + (1.0 - NdotV) * 0.38 + F.x * 0.5, 0.12, 0.93);
  return vec4f(rgb, alpha);
}

@fragment
fn fsGhost(v: VOut) -> @location(0) vec4f {
  let V = normalize(frame.camPosTime.xyz - v.worldPos);
  var N = normalize(v.normal);
  if (dot(N, V) < 0.0) { N = -N; }
  let ndv = clamp(dot(N, V), 0.0, 1.0);
  let fres = pow(1.0 - ndv, 2.2);
  let R = reflect(-V, N);
  let env = envColor(R, 0.25);
  let scan = 0.86 + 0.14 * sin(v.worldPos.y * 21.0 - frame.camPosTime.w * 6.0 + v.localPos.z * 1.5);
  let col = vec3f(0.52, 0.98, 0.86) * (0.5 + fres * 1.5) * scan + env * 0.22;
  let alpha = clamp(0.24 + fres * 0.34, 0.0, 0.7);
  return vec4f(col, alpha);
}

// ---------------------------------------------------------------------------
// Cockpit windscreen overlay (pCarWindshield): the player's canopy glass is
// clipped to the front windscreen, then gets faint sky reflection, dust/spray
// build-up and up to three hairline impact chips. Premultiplied output blended
// over the finished scene (drawn last in the main pass, depth-tested).
// obj.extra.xy = windscreen clip in model space (local Z min, local Y min).
// ---------------------------------------------------------------------------
fn windscreenSegDist(q: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let t = clamp(dot(q - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  return length(q - (a + ab * t));
}

// A hairline made of two kinked segments so cracks wander instead of reading
// as a perfect star. `bend` offsets the midpoint perpendicular to the arm.
fn windscreenCrackRay(q: vec2f, ang: f32, len: f32, bend: f32, width: f32) -> f32 {
  let dir = vec2f(cos(ang), sin(ang));
  let perp = vec2f(-dir.y, dir.x);
  let mid = dir * (len * 0.52) + perp * (len * bend);
  let end = dir * len + perp * (len * bend * 1.65);
  let d = min(windscreenSegDist(q, vec2f(0.0), mid), windscreenSegDist(q, mid, end));
  return 1.0 - smoothstep(width, width * 2.4, d);
}

// Returns (hairline mask, crushed chip mask) for one impact centre in the
// local windscreen XY plane. Arms are deterministic in `seed`; rings are
// broken into angular sectors so they read as fractured glass, not targets.
fn windscreenCrack(p: vec2f, c: vec2f, str: f32, seed: f32) -> vec2f {
  let q = p - c;
  let r = length(q);
  var line = 0.0;
  for (var i = 0; i < 10; i = i + 1) {
    let fi = f32(i);
    let h1 = hash12(vec2f(seed * 31.7 + fi * 3.13, fi * 1.71 + 2.3));
    let h2 = hash12(vec2f(fi * 5.37 + seed * 17.1, seed * 7.3 + 1.9));
    let a = (fi / 10.0) * 6.2831853 + (h1 - 0.5) * 0.55 + seed * 3.1;
    let primary = select(0.58, 1.0, i < 7);
    let len = str * primary * (0.035 + 0.090 * h2) * (0.70 + 0.30 * str);
    let w = 0.0010 + 0.0008 * h1;
    let bend = (hash12(vec2f(fi * 9.1 + 4.7, seed * 29.0)) - 0.5) * 0.34;
    let hit = windscreenCrackRay(q, a, len, bend, w);
    line = max(line, hit * (0.55 + 0.45 * primary) * str);
  }
  let ang01 = (atan2(q.y, q.x) + PI) / (2.0 * PI);
  let sector = floor(ang01 * 16.0 + seed * 7.0);
  let segA = step(0.44, hash12(vec2f(sector, seed * 23.0 + 4.0)));
  let segB = step(0.62, hash12(vec2f(sector + 7.0, seed * 11.0 + 2.0)));
  let r1 = 0.017 * (0.55 + 0.45 * str);
  let r2 = 0.031 * (0.55 + 0.45 * str);
  let ring1 = (1.0 - smoothstep(0.0011, 0.0038, abs(r - r1))) * segA;
  let ring2 = (1.0 - smoothstep(0.0010, 0.0028, abs(r - r2))) * segB;
  line = max(line, max(ring1 * 0.78, ring2 * 0.62) * str);
  let chip = 1.0 - smoothstep(0.0025 + 0.002 * str, 0.0070 + 0.005 * str, r);
  return vec2f(clamp(line, 0.0, 1.0), clamp(chip, 0.0, 1.0));
}

// Swept sector left clear by one windscreen wiper. geom = pivot xy, restDir xy;
// sweep = length, current angle (informational), max signed cleared arc, blade half-width.
fn windscreenWiperSector(p: vec2f, geom: vec4f, sweep: vec4f) -> f32 {
  let sw = sweep.z;
  if (abs(sw) < 0.03) { return 0.0; }
  let q = p - geom.xy;
  let r = length(q);
  let len = sweep.x;
  let halfW = sweep.w;
  if (r < 0.012 || r > len + 0.06) { return 0.0; }
  let rel = atan2(q.y, q.x) - atan2(geom.w, geom.z);
  let a = atan2(sin(rel), cos(rel));
  let lo = min(0.0, sw);
  let hi = max(0.0, sw);
  let edge = atan2(halfW, max(r, 0.06));
  let ang = smoothstep(lo - edge, lo - edge * 0.15, a) * (1.0 - smoothstep(hi + edge * 0.15, hi + edge, a));
  let radial = smoothstep(0.010, 0.032, r) * (1.0 - smoothstep(len - 0.014, len + 0.055, r));
  return clamp(ang * radial, 0.0, 1.0) * smoothstep(0.03, 0.10, abs(sw));
}

@fragment
fn fsWindshield(v: VOut) -> @location(0) vec4f {
  let lp = v.localPos;
  let ln = normalize(v.localNormal);
  // Front windscreen only: ahead of the roof header, above the beltline, and
  // facing forward/up (local +Z, +Y) rather than sideways (side glass / roof).
  if (lp.z < obj.extra.x || lp.y < obj.extra.y || ln.z < 0.16 || ln.y < 0.02) { discard; }

  let V = normalize(frame.camPosTime.xyz - v.worldPos);
  var N = normalize(v.normal);
  if (dot(N, V) < 0.0) { N = -N; }
  let NdotV = clamp(dot(N, V), 0.0, 1.0);
  let R = reflect(-V, N);
  let F = fresnelSchlick(NdotV, vec3f(0.04));
  let sunDir = normalize(frame.sunDirFar.xyz);
  let sunCol = frame.sunColorExposure.rgb;
  let envR = envColor(R, 0.04);
  let envN = envColor(N, 0.35);
  let envLum = dot(envN, vec3f(0.299, 0.587, 0.114));
  let sunLum = dot(sunCol, vec3f(0.299, 0.587, 0.114));
  let nightF = clamp(frame.carDyn.w, 0.0, 1.0);
  let fxOn = frame.windshieldParams.x > 0.5;

  // Clean film: mostly additive sky reflection + a small grazing attenuation so
  // the glass reads as present without tinting the whole cockpit view.
  let baseA = clamp(0.028 + 0.11 * (1.0 - NdotV) + 0.12 * F.x, 0.0, 0.30);
  let baseCol = envR * (F.x * 1.65 + 0.050);
  var col = baseCol * baseA;
  var trans = 1.0 - baseA;

  // Wipers keep the swept arcs clear of dirt and rain beads (maxSweeps is zero
  // when parked/disabled, so no extra work on dry stages).
  let wipe0 = windscreenWiperSector(lp.xy, frame.wiperGeom0, frame.wiperSweep0);
  let wipe1 = windscreenWiperSector(lp.xy, frame.wiperGeom1, frame.wiperSweep1);
  let wiperMask = max(wipe0, wipe1);
  let rainAmt = clamp(frame.wiperState.x, 0.0, 1.0);

  // Dust film, lower-edge grime, corner build-up and spray specks. Tarmac stays
  // a light haze; gravel/snow/wet stages respond faster to the shared stage dirt.
  var dirtMask = 0.0;
  if (fxOn) {
    let dirt = clamp(frame.carPosDirt.w, 0.0, 1.0);
    // A small persistent road-film even on a fresh tarmac stage keeps the glass
    // readable in cockpit view; dirt adds the heavier dust/spray on top.
    let dust = clamp((dirt - 0.025) * 1.35 + 0.15, 0.0, 1.0);
    let snowMode = smoothstep(0.5, 1.0, frame.fogParams.z);
    let roughRoad = select(0.0, 1.0, frame.stageParams.x > 0.5);
    let wet = clamp(frame.stageParams.y, 0.0, 1.0);
    let yEdge = clamp((obj.extra.y + 0.34 - lp.y) / 0.34, 0.0, 1.0);
    let lower = yEdge * yEdge;
    let corner = smoothstep(0.30, 0.56, abs(lp.x));
    let grain = vnoise(vec2f(lp.x * 13.0 + 2.3, lp.y * 21.0 - 1.7));
    let streak = vnoise(vec2f(lp.x * 38.0 - 4.1, lp.y * 5.5 + 6.2));
    let speck = vnoise(vec2f(lp.x * 88.0 + 9.0, lp.y * 112.0 - 3.0));
    let speck2 = vnoise(vec2f(lp.x * 47.0 - 7.0, lp.y * 61.0 + 4.0));
    let speckThresh = 0.88 - 0.09 * roughRoad - 0.05 * wet;
    let specks = smoothstep(speckThresh, speckThresh + 0.06, speck) * clamp(0.30 + dust * 0.85, 0.0, 1.0) * (0.28 + 0.72 * roughRoad);
    // Second set of small spots biased to the lower half where road spray lands.
    let drops = smoothstep(0.80, 0.88, speck2) * (0.18 + 0.82 * lower) * dust * (0.30 + 0.70 * roughRoad);
    let film = dust * (0.13 + 0.16 * grain + 0.13 * streak);
    let grime = dust * (0.52 * lower * (0.45 + 0.55 * grain) + 0.20 * corner * (0.40 + 0.60 * streak));
    let wetEdge = dust * wet * 0.20 * lower * lower;
    dirtMask = clamp(film + grime + specks * 0.76 + drops * 0.55 + wetEdge, 0.0, 0.70);
    dirtMask = dirtMask * (1.0 - wiperMask * 0.95);
  }
  if (dirtMask > 0.002) {
    let snowMode = smoothstep(0.5, 1.0, frame.fogParams.z);
    let dirtCol = mix(vec3f(0.31, 0.255, 0.175), vec3f(0.76, 0.80, 0.87), snowMode);
    let ndl = max(dot(N, sunDir), 0.0);
    let skyFill = frame.ambientSkySat.rgb + frame.ambientGroundContrast.rgb * 0.25;
    // A touch of cabin bounce keeps dust readable under trees and at night
    // without making it glow.
    let cabin = mix(vec3f(0.030, 0.028, 0.024), vec3f(0.010, 0.011, 0.014), nightF);
    let lit = dirtCol * (skyFill * 1.25 + sunCol * (0.08 + 0.20 * ndl) + cabin);
    col = col + trans * lit * dirtMask;
    trans = trans * (1.0 - dirtMask);
  }

  // Light-rain beading: pale droplets and thin runnels that wipers sweep away;
  // inside a cleared arc they slowly return with wipeAge (frame.wiperState.y).
  if (rainAmt > 0.01) {
    let beadA = vnoise(vec2f(lp.x * 64.0 + 3.0, lp.y * 46.0 - 7.0));
    let beadB = vnoise(vec2f(lp.x * 113.0 - 9.0, lp.y * 87.0 + 5.0));
    let n1 = smoothstep(0.80, 0.90, beadA);
    let n2 = smoothstep(0.83, 0.92, beadB) * 0.65;
    let runnel = smoothstep(0.72, 0.86, vnoise(vec2f(lp.x * 38.0 + 11.0, lp.y * 3.2))) * 0.35;
    let recovery = smoothstep(0.0, 2.6, frame.wiperState.y);
    let keep = 1.0 - wiperMask * (1.0 - 0.82 * recovery);
    let beads = clamp((n1 + n2 + runnel) * rainAmt * keep, 0.0, 0.72);
    if (beads > 0.002) {
      let ndl = max(dot(N, sunDir), 0.0);
      let skyFill = frame.ambientSkySat.rgb + frame.ambientGroundContrast.rgb * 0.25;
      let cabin = mix(vec3f(0.030, 0.028, 0.024), vec3f(0.010, 0.011, 0.014), nightF);
      let water = vec3f(0.55, 0.66, 0.82) * (skyFill * 0.85 + sunCol * (0.045 + 0.09 * ndl) + cabin);
      col = col + trans * water * beads * 0.60;
      trans = trans * (1.0 - beads * 0.46);
    }
  }

  // Cracks from at most three hard impacts. Only evaluated when enabled/a chip
  // exists, so a clean or effects-off windscreen pays no crack cost.
  var lineMask = 0.0;
  var chipMask = 0.0;
  if (fxOn) {
    let p = lp.xy;
    let i0 = frame.windshield0;
    let i1 = frame.windshield1;
    let i2 = frame.windshield2;
    if (i0.z > 0.001) {
      let c = windscreenCrack(p, i0.xy, i0.z, i0.w);
      lineMask = max(lineMask, c.x); chipMask = max(chipMask, c.y);
    }
    if (i1.z > 0.001) {
      let c = windscreenCrack(p, i1.xy, i1.z, i1.w);
      lineMask = max(lineMask, c.x); chipMask = max(chipMask, c.y);
    }
    if (i2.z > 0.001) {
      let c = windscreenCrack(p, i2.xy, i2.z, i2.w);
      lineMask = max(lineMask, c.x); chipMask = max(chipMask, c.y);
    }
  }
  if (lineMask > 0.001 || chipMask > 0.001) {
    // A faint dark refraction halo under the bright hairline keeps the cracks
    // legible against both bright sky and pale snow.
    let aHalo = clamp(lineMask * 0.44 + chipMask * 0.28, 0.0, 0.56);
    col = col + trans * vec3f(0.020, 0.027, 0.038) * aHalo;
    trans = trans * (1.0 - aHalo);
    let ndl = max(dot(N, sunDir), 0.0);
    let glint = 0.085 + envLum * 0.95 + sunLum * (0.09 + 0.14 * ndl) + nightF * 0.022;
    let crackCol = vec3f(0.82, 0.89, 0.96) * glint;
    let aLine = clamp(lineMask * 0.86, 0.0, 0.92);
    col = col + trans * crackCol * aLine;
    trans = trans * (1.0 - aLine);
    let chipCol = mix(vec3f(0.64, 0.73, 0.82) * glint, vec3f(0.90, 0.93, 0.97), 0.45);
    let aChip = clamp(chipMask * 0.90, 0.0, 0.94);
    col = col + trans * chipCol * aChip;
    trans = trans * (1.0 - aChip);
  }

  return vec4f(col, clamp(1.0 - trans, 0.0, 1.0));
}
