struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
};

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
};

@vertex
fn vs(vin: VIn) -> VOut {
  var o: VOut;
  let wp = obj.model * vec4f(vin.pos, 1.0);
  o.clip = frame.viewProj * wp;
  o.worldPos = wp.xyz;
  o.normal = (obj.model * vec4f(vin.normal, 0.0)).xyz;
  o.uv = vin.uv;
  return o;
}

@group(2) @binding(0) var tex: texture_2d<f32>;
@group(2) @binding(1) var texSamp: sampler;

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let albedo = textureSample(tex, texSamp, v.uv).rgb;
  let V = normalize(frame.camPosTime.xyz - v.worldPos);
  var N = normalize(v.normal);
  if (dot(N, V) < 0.0) { N = -N; }
  let emissive = albedo * 0.2;
  let lit = shadeSurface(v.worldPos, N, albedo, 0.62, 0.0, emissive, 1.0, 0.0, 0.0);
  var o: FOut;
  o.color = vec4f(applyFog(lit, v.worldPos), 1.0);
  o.aux = vec4f(N * 0.5 + 0.5, 0.62);
  return o;
}
