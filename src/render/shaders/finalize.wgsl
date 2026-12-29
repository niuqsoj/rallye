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

@group(1) @binding(0) var finalTex: texture_2d<f32>;
@group(1) @binding(1) var finalSamp: sampler;
@group(1) @binding(2) var<uniform> fxaaParams: vec4f;

@fragment
fn fs(v: VOut) -> @location(0) vec4f {
  let rgbM = textureSampleLevel(finalTex, finalSamp, v.uv, 0.0).rgb;
  if (fxaaParams.x < 0.5) {
    return vec4f(rgbM, 1.0);
  }
  let t = frame.resolution.zw;
  let W = vec3f(0.299, 0.587, 0.114);
  let lumaM = dot(rgbM, W);
  let rgbNW = textureSampleLevel(finalTex, finalSamp, v.uv + vec2f(-t.x, -t.y), 0.0).rgb;
  let rgbNE = textureSampleLevel(finalTex, finalSamp, v.uv + vec2f(t.x, -t.y), 0.0).rgb;
  let rgbSW = textureSampleLevel(finalTex, finalSamp, v.uv + vec2f(-t.x, t.y), 0.0).rgb;
  let rgbSE = textureSampleLevel(finalTex, finalSamp, v.uv + vec2f(t.x, t.y), 0.0).rgb;
  let lumaNW = dot(rgbNW, W);
  let lumaNE = dot(rgbNE, W);
  let lumaSW = dot(rgbSW, W);
  let lumaSE = dot(rgbSE, W);
  let lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  let lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  let range = lumaMax - lumaMin;
  if (range < max(0.028, lumaMax * 0.11)) {
    return vec4f(rgbM, 1.0);
  }
  var dir = vec2f(-((lumaNW + lumaNE) - (lumaSW + lumaSE)), (lumaNW + lumaSW) - (lumaNE + lumaSE));
  let dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
  let rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2f(-8.0), vec2f(8.0)) * t;
  let rgbA = 0.5 * (
    textureSampleLevel(finalTex, finalSamp, v.uv + dir * (1.0 / 3.0 - 0.5), 0.0).rgb +
    textureSampleLevel(finalTex, finalSamp, v.uv + dir * (2.0 / 3.0 - 0.5), 0.0).rgb
  );
  let rgbB = rgbA * 0.5 + 0.25 * (
    textureSampleLevel(finalTex, finalSamp, v.uv + dir * -0.5, 0.0).rgb +
    textureSampleLevel(finalTex, finalSamp, v.uv + dir * 0.5, 0.0).rgb
  );
  let lumaB = dot(rgbB, W);
  if (lumaB < lumaMin || lumaB > lumaMax) {
    return vec4f(rgbA, 1.0);
  }
  return vec4f(rgbB, 1.0);
}
