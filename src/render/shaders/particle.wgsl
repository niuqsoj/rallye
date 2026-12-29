struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
  @location(2) worldPos: vec3f,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32, @location(0) instA: vec4f, @location(1) instB: vec4f) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0)
  );
  let c = corners[vi];
  let right = frame.camRightTan.xyz;
  let up = frame.camUpAspect.xyz;
  let wp = instA.xyz + (right * c.x + up * c.y) * instA.w;
  var o: VOut;
  o.clip = frame.viewProj * vec4f(wp, 1.0);
  o.uv = c;
  o.color = instB;
  o.worldPos = wp;
  return o;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let d = length(v.uv);
  let distCam = length(v.worldPos - frame.camPosTime.xyz);
  let nearFade = smoothstep(0.3, 1.3, distCam);
  let soft = 1.0 - smoothstep(0.12, 1.0, d);
  let detail = 0.82 + 0.18 * vnoise(v.uv * 2.6 + vec2f(v.color.a * 17.0, v.worldPos.x * 0.7));
  let alpha = clamp(soft * detail * v.color.a * nearFade, 0.0, 1.0);
  let night = clamp(frame.carDyn.w, 0.0, 1.0);
  let tint = mix(vec3f(1.0), vec3f(0.28, 0.32, 0.42), night);
  var o: FOut;
  o.color = vec4f(v.color.rgb * tint * alpha, alpha);
  o.aux = vec4f(0.0);
  return o;
}
