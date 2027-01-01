// Tyre marks: flat world-space ribbon quads lying just above the road surface.
// Colour/alpha come per vertex; edge fades the outer ribbon margins so the mark
// has soft shoulders and a slightly grainy rubber/scuff pattern.

struct VIn {
  @location(0) pos: vec3f,
  @location(1) color: vec4f,
  @location(2) edge: f32,
};

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) color: vec4f,
  @location(2) edge: f32,
};

@vertex
fn vs(v: VIn) -> VOut {
  var o: VOut;
  o.clip = frame.viewProj * vec4f(v.pos, 1.0);
  o.worldPos = v.pos;
  o.color = v.color;
  o.edge = v.edge;
  return o;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let e = clamp(v.edge, 0.0, 1.0);
  let profile = pow(max(sin(e * PI), 0.0), 0.55);
  let grain = 0.78 + 0.22 * vnoise(vec2f(v.worldPos.x * 5.1 + v.worldPos.z * 2.7, v.worldPos.z * 4.3 - v.worldPos.x * 1.3));
  let a = clamp(v.color.a * profile * grain, 0.0, 1.0);
  var o: FOut;
  o.color = vec4f(v.color.rgb * a, a);
  o.aux = vec4f(0.0);
  return o;
}
