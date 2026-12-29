// Spectator camera flashes: instanced additive billboards that fire brief
// pseudo-random pulses in world space (time-frozen in Photo Mode).

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32, @location(0) inst: vec4f) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0)
  );
  let c = corners[vi % 6];
  let pos = inst.xyz;
  let phase = inst.w;
  let t = frame.camPosTime.w;

  // Each camera has its own irregular firing window; h selects whether this
  // cycle flashes and the envelope makes it a brief intense pop.
  let cycle = t * 0.72 + phase * 17.31;
  let slot = floor(cycle);
  let fr = fract(cycle);
  let h = hash13(vec3f(phase * 91.7, slot * 0.713, 4.2));
  let pulse = select(0.0, 1.0, h > 0.76) * pow(max(0.0, 1.0 - fr * 2.4), 2.5);
  let h2 = hash13(vec3f(phase * 37.1, slot * 1.31 + 8.0, 9.4));
  let pulse2 = select(0.0, 1.0, h2 > 0.86) * pow(max(0.0, 1.0 - abs(fr - 0.55) * 4.0), 2.0);
  let alpha = clamp(pulse + pulse2, 0.0, 1.0);

  let dist = length(pos - frame.camPosTime.xyz);
  let size = clamp(0.1 + dist * 0.017, 0.14, 1.9) *
    (0.8 + 0.4 * hash13(vec3f(phase * 13.1, 2.0, slot)));
  let wp = pos + (frame.camRightTan.xyz * c.x + frame.camUpAspect.xyz * c.y) * size;

  var o: VOut;
  if (alpha <= 0.001 || dist > 230.0) {
    o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  } else {
    o.clip = frame.viewProj * vec4f(wp, 1.0);
  }
  o.uv = c;
  o.color = vec4f(1.0, 0.92, 0.76, alpha);
  return o;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let d = length(v.uv);
  let core = exp(-d * d * 22.0);
  let halo = exp(-d * d * 4.2) * 0.26;
  let spikes = exp(-abs(v.uv.x) * 34.0) * exp(-abs(v.uv.y) * 5.0) +
    exp(-abs(v.uv.y) * 34.0) * exp(-abs(v.uv.x) * 5.0);
  let a = clamp((core + halo + spikes * 0.32) * v.color.a, 0.0, 1.5);
  var o: FOut;
  o.color = vec4f(v.color.rgb * a * 4.0, a);
  o.aux = vec4f(0.0);
  return o;
}
