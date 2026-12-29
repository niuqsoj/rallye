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

@group(1) @binding(0) var hdrTex: texture_2d<f32>;
@group(1) @binding(1) var depthTex: texture_depth_2d;
@group(1) @binding(2) var auxTex: texture_2d<f32>;
@group(1) @binding(3) var ssrSamp: sampler;

fn viewPosAt(uv: vec2f, depth: f32) -> vec3f {
  let p = frame.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth, 1.0);
  return p.xyz / p.w;
}

fn linearDepthFromZ(d: f32, near: f32, far: f32) -> f32 {
  return (near * far) / max(far - d * (far - near), 0.0001);
}

@fragment
fn fs(v: VOut) -> @location(0) vec4f {
  let dims = vec2i(frame.resolution.xy);
  let ip = vec2i(v.pos.xy);
  let base = textureLoad(hdrTex, ip, 0).rgb;
  let depth = textureLoad(depthTex, ip, 0);
  if (depth >= 0.999995) { return vec4f(base, 1.0); }
  let aux = textureLoad(auxTex, ip, 0);
  let rough = aux.w;
  if (rough > 0.56) { return vec4f(base, 1.0); }
  let N = normalize(aux.xyz * 2.0 - 1.0);
  let wp = viewPosAt(v.uv, depth);
  let V = normalize(wp - frame.camPosTime.xyz);
  let R = reflect(V, N);
  if (R.y < -0.2) { return vec4f(base, 1.0); }

  let near = frame.camFwdNear.w;
  let far = frame.sunDirFar.w;
  let jitter = hash12(v.uv * frame.resolution.xy + vec2f(1.7, 9.1));
  var stepLen = 0.45 + rough * 1.9;
  var t = 0.12 + jitter * stepLen;
  var hit = false;
  var hitUV = v.uv;

  for (var i = 0; i < 18; i = i + 1) {
    let rp = wp + R * t;
    let clip = frame.viewProj * vec4f(rp, 1.0);
    if (clip.w <= 0.0001) { break; }
    let ndc = clip.xyz / clip.w;
    if (ndc.z <= 0.0 || ndc.z >= 1.0) { break; }
    let uv2 = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (uv2.x < 0.002 || uv2.x > 0.998 || uv2.y < 0.002 || uv2.y > 0.998) { break; }
    let px = clamp(vec2i(uv2 * vec2f(dims)), vec2i(0), dims - vec2i(1));
    let sd = textureLoad(depthTex, px, 0);
    let sceneZ = linearDepthFromZ(sd, near, far);
    let rayZ = linearDepthFromZ(ndc.z, near, far);
    let diff = rayZ - sceneZ;
    if (diff > max(0.2, t * 0.045) && diff < 1.8 + t * 0.45) {
      hit = true;
      hitUV = uv2;
      break;
    }
    t = t + stepLen;
    stepLen = stepLen * 1.165;
  }
  if (!hit) { return vec4f(base, 1.0); }

  let edge = smoothstep(0.0, 0.08, min(min(hitUV.x, 1.0 - hitUV.x), min(hitUV.y, 1.0 - hitUV.y)));
  let strength = (1.0 - smoothstep(0.08, 0.56, rough)) * 0.82 * edge;
  let hitCol = textureSampleLevel(hdrTex, ssrSamp, hitUV, 0.0).rgb;
  let NdV = max(dot(N, -V), 0.0);
  let fres = 0.05 + 0.95 * pow(1.0 - NdV, 5.0);
  let refl = hitCol * (0.32 + fres * 0.85) * strength;
  return vec4f(base + refl, 1.0);
}
