struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
};

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) normal: vec3f,
  @location(2) localPos: vec3f,
};

@vertex
fn vs(v: VIn) -> VOut {
  var o: VOut;
  let wp = obj.model * vec4f(v.pos, 1.0);
  o.clip = frame.viewProj * wp;
  o.worldPos = wp.xyz;
  o.normal = (obj.model * vec4f(v.normal, 0.0)).xyz;
  o.localPos = v.pos;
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
