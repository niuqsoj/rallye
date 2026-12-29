struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) ndc: vec2f,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[vi], 0.99999, 1.0);
  o.ndc = p[vi];
  return o;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let p = frame.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let dir = normalize(p.xyz / p.w - frame.camPosTime.xyz);
  var o: FOut;
  o.color = vec4f(skyFull(dir), 1.0);
  o.aux = vec4f(0.0);
  return o;
}
