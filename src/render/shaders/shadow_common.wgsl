// Minimal bindings for the depth-only shadow passes (one cascade per draw).

struct ShadowFrame {
  viewProj: mat4x4f,
  camPosTime: vec4f,
};

struct Object {
  model: mat4x4f,
  tint: vec4f,
  matParams: vec4f,
  extra: vec4f,
};

@group(0) @binding(0) var<uniform> frame: ShadowFrame;
@group(1) @binding(0) var<uniform> obj: Object;
