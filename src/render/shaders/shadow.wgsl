struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
};

@vertex
fn vs(v: VIn) -> @builtin(position) vec4f {
  let wp = obj.model * vec4f(v.pos, 1.0);
  return frame.viewProj * wp;
}
