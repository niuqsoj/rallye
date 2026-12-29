struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec3f,
  @location(2) alpha: f32,
};

fn rnd(idx: f32, k: f32) -> f32 {
  return hash13(vec3f(idx * 0.713 + k * 17.31, k * 7.77 + 1.3, idx * 0.31 + k * 3.17));
}

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0)
  );
  let c = corners[vi % 6];
  let idx = f32(vi / 6);
  let mode = obj.extra.x;
  let t = frame.camPosTime.w;
  let cam = frame.camPosTime.xyz;
  var rel: vec3f;
  var size: f32;
  var alpha: f32;
  var col: vec3f;

  if (mode < 0.5) {
    // Falling snow
    let area = 44.0;
    let height = 20.0;
    let rx = rnd(idx, 1.0);
    let ry = rnd(idx, 2.0);
    let rz = rnd(idx, 3.0);
    let speed = 1.2 + rnd(idx, 4.0) * 1.5;
    // World-anchored flakes: the box wraps around the camera, so camera motion
    // shifts flakes through it in the opposite direction (they stream past faster
    // the quicker the car drives) while the wind drift stays fixed in world space.
    let x = (fract(rx + (t * 1.35 - cam.x) / area) - 0.5) * area;
    let z = (fract(rz + (t * 0.45 - cam.z) / area) - 0.5) * area;
    let y = (fract(ry - (t * speed + cam.y) / height) - 0.42) * height;
    rel = vec3f(x + sin(t * 0.9 + idx * 1.7) * 0.45, y, z + cos(t * 0.7 + idx) * 0.4);
    size = 0.032 + rnd(idx, 5.0) * 0.042;
    alpha = 0.55 + rnd(idx, 6.0) * 0.35;
    col = vec3f(0.78, 0.85, 0.98);
  } else {
    // Sun-lit dust motes
    let area = 15.0;
    let height = 6.5;
    let rx = rnd(idx, 11.0);
    let ry = rnd(idx, 12.0);
    let rz = rnd(idx, 13.0);
    // Dust motes are world-anchored the same way (relative motion = drift - camera velocity).
    let x = (fract(rx + (t * 0.22 - cam.x) / area) - 0.5) * area;
    let z = (fract(rz + (-t * 0.12 - cam.z) / area) - 0.5) * area;
    let y = (fract(ry + (t * 0.015 - cam.y) / height) - 0.3) * height;
    rel = vec3f(x + sin(t * 0.5 + idx * 2.1) * 0.6, y + sin(t * 0.6 + idx) * 0.35, z);
    size = 0.014 + rnd(idx, 14.0) * 0.024;
    alpha = 0.22 + rnd(idx, 15.0) * 0.35;
    col = vec3f(1.0, 0.8, 0.48);
  }
  let fadeArea = select(15.0, 44.0, mode < 0.5) * 0.42;
  let edgeFade = 1.0 - smoothstep(fadeArea, fadeArea + 4.0, length(rel.xz));
  alpha = alpha * edgeFade;
  let wp = cam + rel + (frame.camRightTan.xyz * c.x + frame.camUpAspect.xyz * c.y) * size;
  var o: VOut;
  o.clip = frame.viewProj * vec4f(wp, 1.0);
  o.uv = c;
  o.color = col;
  o.alpha = alpha;
  return o;
}

struct FOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f,
};

@fragment
fn fs(v: VOut) -> FOut {
  let d = length(v.uv);
  let soft = 1.0 - smoothstep(0.1, 1.0, d);
  let a = clamp(soft * v.alpha, 0.0, 1.0);
  let night = clamp(frame.carDyn.w, 0.0, 1.0);
  let tint = mix(vec3f(1.0), vec3f(0.55, 0.62, 0.78), night);
  var o: FOut;
  o.color = vec4f(v.color * tint * a, a);
  o.aux = vec4f(0.0);
  return o;
}
