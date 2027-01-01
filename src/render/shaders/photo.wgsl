// Photo Mode resolve: depth-aware depth of field, synthetic panning blur,
// exposure compensation, film-style filters, then the usual tonemap/grade.
// Runs only while Photo Mode is active; racing keeps using composite.wgsl.

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

struct PhotoParams {
  a: vec4f, // exposure stops, filter index, depth-of-field strength (0 = off), unused
  b: vec4f, // focus distance, subject distance, screen-space pan direction xy
  c: vec4f, // shutter seconds, subject speed (m/s), unused, unused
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
@group(1) @binding(2) var depthTex: texture_depth_2d;
@group(1) @binding(3) var postSamp: sampler;
@group(1) @binding(4) var<uniform> photo: PhotoParams;

fn acesTonemap(x: vec3f) -> vec3f {
  let a = 2.51; let b = 0.03; let c = 2.43; let d = 0.59; let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

fn sceneAt(uv: vec2f) -> vec3f {
  return textureSampleLevel(colorTex, postSamp, clamp(uv, vec2f(0.0005), vec2f(0.9995)), 0.0).rgb;
}

fn sceneDistanceAt(uv: vec2f) -> f32 {
  let dims = vec2i(frame.resolution.xy);
  let px = clamp(vec2i(uv * frame.resolution.xy), vec2i(0, 0), dims - vec2i(1, 1));
  let d = textureLoad(depthTex, px, 0);
  if (d >= 0.99999) { return 500.0; }
  let clip = frame.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0);
  let world = clip.xyz / max(clip.w, 0.00001);
  return length(world - frame.camPosTime.xyz);
}

fn applyFilter(c0: vec3f, id: i32) -> vec3f {
  var c = c0;
  let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  if (id == 1) {
    // Warm film: amber highlights, slightly lifted warm shadows.
    c = c * vec3f(1.1, 1.01, 0.86) + vec3f(0.025, 0.014, 0.004);
    c = clamp((c - vec3f(0.5)) * 1.05 + vec3f(0.5), vec3f(0.0), vec3f(1.0));
  } else if (id == 2) {
    // Cool slate: blue shadows and a crisp cool cast.
    c = c * vec3f(0.9, 1.0, 1.13) + vec3f(0.0, 0.012, 0.028);
    c = clamp((c - vec3f(0.5)) * 1.07 + vec3f(0.5), vec3f(0.0), vec3f(1.0));
  } else if (id == 3) {
    // Vivid: stronger saturation and contrast.
    c = mix(vec3f(l), c, 1.42);
    c = clamp((c - vec3f(0.5)) * 1.13 + vec3f(0.5), vec3f(0.0), vec3f(1.0));
  } else if (id == 4) {
    // Matte: faded blacks, soft highlight rolloff.
    c = mix(vec3f(l), c, 0.84);
    c = c * 0.86 + vec3f(0.075, 0.08, 0.078);
  } else if (id == 5) {
    // Monochrome with a little extra bite.
    let m = (l - 0.5) * 1.14 + 0.5;
    c = vec3f(m);
  }
  return clamp(c, vec3f(0.0), vec3f(1.0));
}

@fragment
fn fs(v: VOut) -> @location(0) vec4f {
  let uv = v.uv;
  let center = uv - vec2f(0.5);
  let res = frame.resolution.xy;
  let dist = sceneDistanceAt(uv);
  let focusDist = max(photo.b.x, 0.25);
  let subjectDist = max(photo.b.y, 0.25);
  let panDir = photo.b.zw;
  let shutter = photo.c.x;
  let speed = photo.c.y;
  let dofStrength = clamp(photo.a.z, 0.0, 1.0);

  var c = sceneAt(uv);
  var usedPan = false;

  // Synthetic panning: the camera tracks the subject while the world sweeps past.
  // Relative angular blur grows with |1/subjectDist - 1/sceneDist|, so pixels at the
  // car's depth stay sharp while the background streaks.
  let panLen = abs(panDir.x) + abs(panDir.y);
  if (shutter > 0.00001 && speed > 0.2 && panLen > 0.01) {
    let focalPx = res.y * 0.5 / max(frame.camRightTan.w, 0.1);
    let rel = abs(1.0 / subjectDist - 1.0 / max(dist, 0.25));
    let panPx = clamp(focalPx * speed * shutter * rel, 0.0, 48.0);
    if (panPx > 0.6) {
      var acc = vec3f(0.0);
      for (var i = 0; i < 10; i = i + 1) {
        let t = (f32(i) / 9.0 - 0.5);
        acc = acc + sceneAt(uv + panDir * (t * panPx / res));
      }
      c = acc / 10.0;
      usedPan = true;
    }
  }

  // Depth of field: cheap golden-angle gather around the pixel with radius from
  // the circle of confusion. Frozen-frame only, so a dozen taps is plenty.
  if (!usedPan && dofStrength > 0.002) {
    // Keep a generous in-focus zone around the focal plane so a whole car stays
    // crisp; only the far background / close foreground falls out of focus.
    let inFocus = 2.4;
    let relF = max(abs(dist - focusDist) - inFocus, 0.0) / max(dist, 4.0);
    let coc = clamp(relF * 2.6, 0.0, 1.5);
    let radius = clamp(coc * dofStrength * 18.0 * (res.y / 900.0), 0.0, 28.0);
    if (radius > 0.35) {
      var acc = sceneAt(uv) * 1.6;
      var wsum = 1.6;
      // 4-pixel hash blocks: stable, clean bokeh without per-pixel speckle.
      let block = floor(uv * res / 4.0);
      let rot = hash12(block) * 6.2831853;
      for (var i = 0; i < 14; i = i + 1) {
        let fi = f32(i);
        let ang = rot + fi * 2.39996323;
        let rr = sqrt((fi + 0.5) / 14.0);
        let suv = clamp(uv + vec2f(cos(ang), sin(ang)) * (rr * radius / res), vec2f(0.0005), vec2f(0.9995));
        let sd = sceneDistanceAt(suv);
        let sharpen = 1.0 - clamp(max(abs(sd - focusDist) - inFocus, 0.0) / max(sd, focusDist), 0.0, 1.0);
        let sw = 1.0 + 0.4 * sharpen;
        acc = acc + sceneAt(suv) * sw;
        wsum = wsum + sw;
      }
      c = acc / wsum;
    }
  }

  let bloom = textureSampleLevel(bloomTex, postSamp, uv, 0.0).rgb;
  c = c + bloom * 0.09;

  c = c * frame.sunColorExposure.w * exp2(photo.a.x);
  let warmth = frame.sunGlowWarmth.w;
  c.r = c.r * (1.0 + warmth * 0.22);
  c.b = c.b * (1.0 - warmth * 0.2);

  c = acesTonemap(c);
  c = pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.2));

  let sat = frame.ambientSkySat.w;
  let con = frame.ambientGroundContrast.w;
  let luma = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  c = mix(vec3f(luma), c, sat);
  c = clamp((c - vec3f(0.5)) * con + vec3f(0.5), vec3f(0.0), vec3f(1.0));
  c = applyFilter(c, i32(photo.a.y + 0.5));

  // Cinematic vignette + faint cool shadows.
  let vig = 1.0 - smoothstep(0.32, 0.86, length(center * vec2f(1.12, 1.0)));
  c = c * mix(0.66, 1.0, vig);
  c = c + vec3f(-0.006, 0.004, 0.016) * (1.0 - smoothstep(0.0, 0.35, dot(c, vec3f(0.2126, 0.7152, 0.0722)))) * 0.8;

  // Film grain (also breaks up banding in dark gradients).
  let grain = hash12(uv * res + vec2f(frame.camPosTime.w * 43.0, frame.camPosTime.w * 17.0)) - 0.5;
  c = clamp(c + grain * 0.016, vec3f(0.0), vec3f(1.0));
  return vec4f(c, 1.0);
}
