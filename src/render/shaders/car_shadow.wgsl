struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
};

@vertex
fn vsShadow(v: VIn) -> @builtin(position) vec4f {
  return frame.viewProj * (obj.model * vec4f(v.pos, 1.0));
}
