// Spectator camera flashes: instanced additive billboards that fire brief
// pseudo-random pulses in world space (time-frozen in Photo Mode). Flashes are
// bright HDR pops and only fire when the player's car is within 50 m, fading
// out between 40 m and 50 m so distant crowds do not twinkle in the skyline.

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

  // Distance to the car (not the camera) gates the flash: only spectators within
  // 50 m of the player's car fire, fading cleanly over the last 10 m.
  let carDist = length(pos - frame.carPosDirt.xyz);
  let nearFade = 1.0 - smoothstep(40.0, 50.0, carDist);
  let alpha = clamp(pulse + pulse2, 0.0, 1.0) * nearFade;

  let dist = length(pos - frame.camPosTime.xyz);
  let size = clamp(0.17 + dist * 0.022, 0.22, 2.7) *
    (0.8 + 0.4 * hash13(vec3f(phase * 13.1, 2.0, slot)));
  let wp = pos + (frame.camRightTan.xyz * c.x + frame.camUpAspect.xyz * c.y) * size;

  var o: VOut;
  if (alpha <= 0.001 || dist > 230.0 || carDist > 50.0) {
    o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  } else {
    o.clip = frame.viewProj * vec4f(wp, 1.0);
  }
  o.uv = c;
  o.color = vec4f(1.0, 0.95, 0.82, alpha);
  return o;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let d = length(v.uv);
  let core = exp(-d * d * 20.0);
  let halo = exp(-d * d * 3.6) * 0.34;
  let spikes = exp(-abs(v.uv.x) * 30.0) * exp(-abs(v.uv.y) * 4.6) +
    exp(-abs(v.uv.y) * 30.0) * exp(-abs(v.uv.x) * 4.6);
  let a = clamp((core * 1.35 + halo + spikes * 0.5) * v.color.a, 0.0, 2.2);
  var o: FOut;
  o.color = vec4f(v.color.rgb * a * 9.5, a);
  o.aux = vec4f(0.0);
  return o;
}
