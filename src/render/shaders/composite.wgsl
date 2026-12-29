struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  o.uv = vec2f(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5);
  return o;
}

@group(1) @binding(0) var colorTex: texture_2d<f32>;
@group(1) @binding(1) var bloomTex: texture_2d<f32>;
@group(1) @binding(2) var postSamp: sampler;

fn acesTonemap(x: vec3f) -> vec3f {
  let a = 2.51; let b = 0.03; let c = 2.43; let d = 0.59; let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

@fragment
fn fs(v: VOut) -> @location(0) vec4f {
  let uv = v.uv;
  let center = uv - vec2f(0.5);
  let speed = clamp(frame.carDyn.x, 0.0, 1.0);
  let blur = 0.05 * smoothstep(0.35, 1.0, speed) * smoothstep(0.12, 0.55, length(center));
  var c = textureSampleLevel(colorTex, postSamp, uv, 0.0).rgb * 0.5;
  c = c + textureSampleLevel(colorTex, postSamp, uv - center * blur, 0.0).rgb * 0.3;
  c = c + textureSampleLevel(colorTex, postSamp, uv - center * blur * 2.2, 0.0).rgb * 0.2;

  let bloom = textureSampleLevel(bloomTex, postSamp, uv, 0.0).rgb;
  c = c + bloom * 0.09;

  c = c * frame.sunColorExposure.w;
  let warmth = frame.sunGlowWarmth.w;
  c.r = c.r * (1.0 + warmth * 0.22);
  c.b = c.b * (1.0 - warmth * 0.2);

  c = acesTonemap(c);
  c = pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.2));

  let sat = frame.ambientSkySat.w;
  let con = frame.ambientGroundContrast.w;
  let luma = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  c = mix(vec3f(luma), c, sat);
  c = clamp((c - 0.5) * con + 0.5, vec3f(0.0), vec3f(1.0));

  // Cinematic vignette + faint cool shadows.
  let vig = 1.0 - smoothstep(0.32, 0.86, length(center * vec2f(1.12, 1.0)));
  c = c * mix(0.66, 1.0, vig);
  c = c + vec3f(-0.006, 0.004, 0.016) * (1.0 - smoothstep(0.0, 0.35, luma)) * 0.8;

  // Film grain (also breaks up banding in dark gradients).
  let grain = hash12(uv * frame.resolution.xy + vec2f(frame.camPosTime.w * 43.0, frame.camPosTime.w * 17.0)) - 0.5;
  c = clamp(c + grain * 0.016, vec3f(0.0), vec3f(1.0));
  return vec4f(c, 1.0);
}
