struct VIn {
  @location(0) pos: vec3f,
  @location(1) normal: vec3f,
  @location(2) colorSway: vec4f,
  @location(3) extra: vec4f,
};

@vertex
fn vsStatic(v: VIn) -> @builtin(position) vec4f {
  var p = v.pos;
  let sway = v.colorSway.a * obj.extra.x;
  let ph = frame.camPosTime.w * 1.65 + p.x * 0.11 + p.z * 0.13;
  p = p + vec3f(sin(ph), 0.0, cos(ph * 0.83)) * (sway * 0.14);
  return frame.viewProj * vec4f(p, 1.0);
}

@vertex
fn vsInstanced(v: VIn, @location(4) instA: vec4f, @location(5) instB: vec4f) -> @builtin(position) vec4f {
  let yaw = instB.x;
  let cy = cos(yaw);
  let sy = sin(yaw);
  let lp = v.pos * instA.w;
  var p = vec3f(instA.x + lp.x * cy + lp.z * sy, instA.y + lp.y, instA.z - lp.x * sy + lp.z * cy);
  let sway = v.colorSway.a * obj.extra.x * instB.w;
  let ph = frame.camPosTime.w * 1.75 + instB.z + p.x * 0.05 + p.z * 0.04;
  p.x = p.x + sin(ph) * sway * 0.14;
  p.z = p.z + cos(ph * 0.83 + 1.2) * sway * 0.1;
  return frame.viewProj * vec4f(p, 1.0);
}
