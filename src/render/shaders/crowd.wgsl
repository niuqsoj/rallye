// Instanced spectators behind the barriers: per-instance outfit colours, bobbing
// and waving arm motion driven by cheer energy from the instance buffer.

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
  @location(2) albedo: vec3f,
  @location(3) rough: f32,
};

@vertex
fn vs(
  v: VIn,
  @location(4) a: vec4f, // x, y, z, scale
  @location(5) b: vec4f, // yaw, tint r, g, b
  @location(6) c: vec4f, // phase, cheer, seed, swayMul
) -> VOut {
  let scale = a.w;
  let yaw = b.x;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let phase = c.x;
  let cheer = clamp(c.y, 0.0, 1.0);
  let t = frame.camPosTime.w;
  let motion = max(obj.extra.x, 0.0);

  let lp = v.pos * scale;
  // Cheering fans bounce on the spot; arms and upper bodies sway with their own phase.
  let bounce = max(0.0, sin(t * (2.2 + cheer * 2.6) + phase)) * cheer * motion * 0.09 * scale;
  let waveW = v.colorSway.a;
  let wave = sin(t * (3.6 + cheer * 3.2) + phase * 1.9 + lp.y * 1.7) * waveW * (0.035 + cheer * 0.115) * motion;
  var local = vec3f(lp.x + wave, lp.y + bounce + wave * 0.5 * waveW, lp.z);
  let p = vec3f(a.x + local.x * cy + local.z * sy, a.y + local.y, a.z - local.x * sy + local.z * cy);
  let n = vec3f(v.normal.x * cy + v.normal.z * sy, v.normal.y, -v.normal.x * sy + v.normal.z * cy);

  // extra.y is repurposed as a tint mask: 1 = jacket/hat tinted by the instance colour.
  let tintMask = clamp(v.extra.y, 0.0, 1.0);
  let tinted = v.colorSway.rgb * mix(vec3f(1.0), b.yzw, tintMask);

  var o: VOut;
  o.clip = frame.viewProj * vec4f(p, 1.0);
  o.worldPos = p;
  o.normal = n;
  o.albedo = tinted;
  o.rough = clamp(v.extra.x, 0.05, 1.0);
  return o;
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
  let lit = shadeSurface(v.worldPos, N, v.albedo, v.rough, 0.0, vec3f(0.0), 1.0, 0.0, 0.0);
  var o: FOut;
  o.color = vec4f(applyFog(lit, v.worldPos), 1.0);
  o.aux = vec4f(N * 0.5 + 0.5, v.rough);
  return o;
}
