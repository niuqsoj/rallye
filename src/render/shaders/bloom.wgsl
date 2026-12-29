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

@group(1) @binding(0) var srcTex: texture_2d<f32>;
@group(1) @binding(1) var srcSamp: sampler;

@fragment
fn fsExtract(v: VOut) -> @location(0) vec4f {
  let c = textureSample(srcTex, srcSamp, v.uv).rgb;
  let br = max(c.r, max(c.g, c.b));
  let soft = clamp((br - 0.8) / 0.9, 0.0, 1.0);
  let w = soft * soft;
  return vec4f(min(c * w, vec3f(20.0)), 1.0);
}

@fragment
fn fsDown(v: VOut) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(srcTex, 0));
  var c = textureSample(srcTex, srcSamp, v.uv + vec2f(-t.x, -t.y)).rgb;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(t.x, -t.y)).rgb;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(-t.x, t.y)).rgb;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(t.x, t.y)).rgb;
  return vec4f(c * 0.25, 1.0);
}

@fragment
fn fsUp(v: VOut) -> @location(0) vec4f {
  let t = 0.5 / vec2f(textureDimensions(srcTex, 0));
  var c = textureSample(srcTex, srcSamp, v.uv + vec2f(-t.x, -t.y)).rgb;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(0.0, -t.y)).rgb * 2.0;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(t.x, -t.y)).rgb;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(-t.x, 0.0)).rgb * 2.0;
  c = c + textureSample(srcTex, srcSamp, v.uv).rgb * 4.0;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(t.x, 0.0)).rgb * 2.0;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(-t.x, t.y)).rgb;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(0.0, t.y)).rgb * 2.0;
  c = c + textureSample(srcTex, srcSamp, v.uv + vec2f(t.x, t.y)).rgb;
  return vec4f(c * 0.0625, 1.0);
}
