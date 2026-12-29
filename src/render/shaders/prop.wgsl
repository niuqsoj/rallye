struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
  @location(2) colorSway: vec4f,
  @location(3) extra: vec4f,
};

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
  @location(3) extra: vec4f,
};

fn buildOut(worldPosIn: vec3f, normalIn: vec3f, colorIn: vec4f, extra: vec4f) -> VOut {
  var o: VOut;
  o.clip = frame.viewProj * vec4f(worldPosIn, 1.0);
  o.worldPos = worldPosIn;
  o.normal = normalIn;
  o.color = colorIn;
  o.extra = extra;
  return o;
}

@vertex
fn vsStatic(v: VIn) -> VOut {
  var p = v.pos;
  let sway = v.colorSway.a * obj.extra.x;
  let ph = frame.camPosTime.w * 1.65 + p.x * 0.11 + p.z * 0.13;
  p = p + vec3f(sin(ph), 0.0, cos(ph * 0.83)) * (sway * 0.14);
  return buildOut(p, v.normal, vec4f(v.colorSway.rgb * obj.tint.rgb, 1.0), v.extra);
}

@vertex
fn vsInstanced(v: VIn, @location(4) instA: vec4f, @location(5) instB: vec4f) -> VOut {
  let yaw = instB.x;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let lp = v.pos * instA.w;
  var p = vec3f(instA.x + lp.x * cy + lp.z * sy, instA.y + lp.y, instA.z - lp.x * sy + lp.z * cy);
  let n = vec3f(v.normal.x * cy + v.normal.z * sy, v.normal.y, -v.normal.x * sy + v.normal.z * cy);
  let sway = v.colorSway.a * obj.extra.x * instB.w;
  let ph = frame.camPosTime.w * 1.75 + instB.z + p.x * 0.05 + p.z * 0.04;
  p.x = p.x + sin(ph) * sway * 0.2;
  p.z = p.z + cos(ph * 0.83 + 1.2) * sway * 0.14;
  let col = vec4f(v.colorSway.rgb * instB.y, 1.0);
  return buildOut(p, n, col, v.extra);
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let N0 = normalize(v.normal);
  let V = normalize(frame.camPosTime.xyz - v.worldPos);
  var N = N0;
  if (dot(N, V) < 0.0) { N = -N; }

  let emis = v.extra.w;
  let baseCol = v.color.rgb;
  let isEmissive = clamp(emis * 2.0, 0.0, 1.0);
  var albedo = mix(min(baseCol, vec3f(1.0)), baseCol * 0.1, isEmissive);
  let emission = baseCol * emis * 1.55;

  // Snow accumulation on upward-facing geometry.
  let snowCover = frame.fogParams.z;
  let snowResp = v.extra.z * (1.0 - isEmissive);
  let nOrig = v.normal;
  let wobble = 0.7 + 0.3 * vnoise(v.worldPos.xz * 1.3 + vec2f(v.worldPos.y * 0.7));
  let snowAmt = clamp(snowCover * snowResp * smoothstep(0.12, 0.72, nOrig.y) * wobble, 0.0, 0.95);
  let snowCol = vec3f(0.78, 0.84, 0.95) * (0.82 + 0.18 * N0.y);
  albedo = mix(albedo, snowCol, snowAmt);

  let rough = clamp(mix(v.extra.x, 0.62, snowAmt), 0.05, 1.0);
  let metal = mix(v.extra.y, 0.0, snowAmt);
  let lit = shadeSurface(v.worldPos, N, albedo, rough, metal, emission, 1.0, 0.0, 0.0);
  var o: FOut;
  o.color = vec4f(applyFog(lit, v.worldPos), 1.0);
  o.aux = vec4f(N * 0.5 + 0.5, rough);
  return o;
}
