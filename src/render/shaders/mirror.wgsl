// Interior rear-view mirror: dark plastic housing/bezel/stem + mirror glass that
// samples the rear-view scene target (horizontally flipped like a real mirror).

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

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@group(2) @binding(0) var rearTex: texture_2d<f32>;
@group(2) @binding(1) var rearSamp: sampler;

@vertex
fn vs(v: VIn) -> VOut {
  var o: VOut;
  let wp = obj.model * vec4f(v.pos, 1.0);
  o.clip = frame.viewProj * wp;
  o.worldPos = wp.xyz;
  o.normal = (obj.model * vec4f(v.normal, 0.0)).xyz;
  o.uv = v.uv;
  return o;
}

// Signed distance to a rounded rectangle (negative inside).
fn rrect(p: vec2f, half: vec2f, r: f32) -> f32 {
  let q = abs(p) - (half - vec2f(r, r));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

@fragment
fn fs(v: VOut) -> FOut {
  // obj.extra.x: 0 = housing bezel (rounded), 1 = mirror glass (rounded), 2 = stem (plain)
  let mode = obj.extra.x;
  let aspect = max(obj.extra.y, 1.0);
  if (mode < 0.5) {
    let p = (v.uv * 2.0 - vec2f(1.0)) * vec2f(aspect, 1.0);
    if (rrect(p, vec2f(aspect, 1.0), 0.42) > 0.0) { discard; }
  }
  let N = normalize(v.normal);
  if (mode > 0.5 && mode < 1.5) {
    // Mirror glass: rounded mask, slight bevel darkening, flipped rear view.
    let p = (v.uv * 2.0 - vec2f(1.0)) * vec2f(aspect, 1.0);
    let d = rrect(p, vec2f(aspect, 1.0), 0.42);
    if (d > 0.0) { discard; }
    let edge = smoothstep(0.0, 0.18, -d);
    let uvM = vec2f(1.0 - v.uv.x, v.uv.y);
    var col = textureSampleLevel(rearTex, rearSamp, uvM, 0.0).rgb;
    col = col * vec3f(0.93, 0.96, 1.0) * (0.70 + 0.30 * edge);
    var o: FOut;
    o.color = vec4f(col, 1.0);
    // High roughness so the main pass SSR ignores the mirror face.
    o.aux = vec4f(0.5, 0.5, 1.0, 0.92);
    return o;
  }
  // Matte dark plastic housing / stem, lightly lit by the cabin environment.
  let sunDir = normalize(frame.sunDirFar.xyz);
  let sunCol = frame.sunColorExposure.rgb;
  let albedo = vec3f(0.052, 0.055, 0.06);
  let amb = ambientLight(N);
  var lit = albedo * (amb * 1.9 + sunCol * max(dot(N, sunDir), 0.0) * 0.35);
  // Soft top-edge highlight so the housing reads against a dark headliner.
  lit = lit + vec3f(0.045, 0.047, 0.05) * smoothstep(0.25, 0.9, N.y);
  let col = applyFog(lit, v.worldPos);
  var o: FOut;
  o.color = vec4f(col, 1.0);
  o.aux = vec4f(N * 0.5 + 0.5, 0.86);
  return o;
}
