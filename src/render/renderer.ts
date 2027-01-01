import {
  m4identity, m4mul, m4ortho, m4lookAt, m4fromRT, m4basis, quatFromAxisAngle, quatMul, quatRotate,
  v3norm, v3add, v3mul, v3sub, v3cross, v3dot, type V3, type Mat4, type Quat,
} from '../math';
import type { EnvDef, LiveryDef, QualityDef, StageDef } from '../config';
import type { CarModel, CarPart, CarMatKind, WiperGeom } from '../gpu/gltf';
import type { WorldData, InstanceSet, BannerSpec } from '../world';
import { makePineMesh, makeBirchMesh, makeRockMesh, makeGrassMesh, makeCrowdMesh } from '../world';
import {
  makeTerrainLayers, makeRoadLayers, makeBannerData, uploadTexture, uploadTextureArray, type UploadedTexture,
} from '../gpu/textures';
import { buildMirrorCamera, type CameraState } from './camera';
import type { ParticleSystem } from './particles';
import type { WindshieldImpact } from '../windshield';
import { SKID_MAX_SEGMENTS, SKID_FLOATS_PER_VERTEX } from '../skidmarks';

import commonWgsl from './shaders/common.wgsl?raw';
import skyWgsl from './shaders/sky.wgsl?raw';
import terrainWgsl from './shaders/terrain.wgsl?raw';
import roadWgsl from './shaders/road.wgsl?raw';
import meshPbrWgsl from './shaders/mesh_pbr.wgsl?raw';
import propWgsl from './shaders/prop.wgsl?raw';
import crowdWgsl from './shaders/crowd.wgsl?raw';
import flashWgsl from './shaders/flash.wgsl?raw';
import propShadowWgsl from './shaders/prop_shadow.wgsl?raw';
import shadowWgsl from './shaders/shadow.wgsl?raw';
import carWgsl from './shaders/car.wgsl?raw';
import mirrorWgsl from './shaders/mirror.wgsl?raw';
import carShadowWgsl from './shaders/car_shadow.wgsl?raw';
import particleWgsl from './shaders/particle.wgsl?raw';
import skidWgsl from './shaders/skid.wgsl?raw';
import weatherWgsl from './shaders/weather.wgsl?raw';
import ssrWgsl from './shaders/ssr.wgsl?raw';
import bloomWgsl from './shaders/bloom.wgsl?raw';
import compositeWgsl from './shaders/composite.wgsl?raw';
import photoWgsl from './shaders/photo.wgsl?raw';
import finalizeWgsl from './shaders/finalize.wgsl?raw';
import shadowCommonWgsl from './shaders/shadow_common.wgsl?raw';

export interface RenderLight {
  pos: V3;
  range: number;
  color: [number, number, number];
  intensity: number;
  dir: V3;
  type: 0 | 1 | 2;
}

/** Photo-only post parameters (depth of field, synthetic panning, exposure, filter). */
export interface PhotoRender {
  /** Exposure compensation in stops. */
  exposureEv: number;
  /** Index into PHOTO_FILTERS. */
  filter: number;
  dof: boolean;
  focusDist: number;
  dofStrength: number;
  /** Shutter duration in seconds (0 = no panning blur). */
  shutter: number;
  /** Subject speed captured at pause, m/s. */
  speed: number;
  /** Unit world-space travel direction captured at pause. */
  motion: V3;
  /** Camera-to-subject distance (m) used by focus/panning blur. */
  subjectDist: number;
  /** Car is hidden for this shot: skip spray/dust particles emitted around it. */
  hideCar?: boolean;
}

export interface RenderCar {
  modelId: string;
  livery: LiveryDef;
  p: V3;
  q: Quat;
  steer: number;
  wheels: { steer: number; spin: number }[];
  /** Per-wheel visual suspension travel along model +Y in metres (GLB order FL, FR, RL, RR). */
  travel?: number[];
  /** Cockpit windscreen clip in model space: local Z and Y minima selecting the front screen from the canopy glass. */
  windshieldClip?: [number, number];
  /** Signed wiper angles in radians (wiper_0 driver +X, wiper_1 passenger -X); omitted = parked. */
  wipers?: [number, number];
  /** Cockpit nodding dog pose (radians: + nod tips forward, + tilt tips to the car's right); null/omitted hides it. */
  noddingDog?: { nod: number; tilt: number } | null;
}

export interface RenderFrame {
  camera: CameraState;
  aspect: number;
  env: EnvDef;
  stage: StageDef;
  snowLineY: number;
  time: number;
  stageTime: number;
  startS: number;
  finishS: number;
  car: RenderCar | null;
  ghost: RenderCar | null;
  dirt: number;
  speedNorm: number;
  braking: number;
  headlights: boolean;
  lights: RenderLight[];
  particles: ParticleSystem;
  weatherSnow: number;
  weatherDust: number;
  noSpeedBlur?: boolean;
  /** True while the player camera is inside the cabin (cockpit view, not Photo Mode): hides own glass, enables cabin fill/headliner shading. */
  interiorView?: boolean;
  /** Interior rear-view mirror anchors (model space); set only while rendering the cockpit view. */
  mirror?: { anchor: V3; eye: V3 } | null;
  /** Accumulated windscreen impacts (cockpit view only; absent/empty = clean glass). */
  windshield?: readonly WindshieldImpact[] | null;
  /** False disables windscreen dirt/cracks while keeping the clean glass film. */
  windshieldFx?: boolean;
  /** Light rain particle instance weight (0 = none); drives weather.wgsl rain streaks. */
  weatherRain?: number;
  /** Light-rain strength (0..1) for wet sheen, windscreen beading and mist tint. */
  rain?: number;
  /** Extra mist fraction added to stage fog (0..1). */
  mist?: number;
  /** Automatic wiper state for the player's car (mesh angles + shader-cleared arcs). */
  wipers?: { angles: [number, number]; maxSweeps: [number, number]; rain: number; wipeAge: number } | null;
  /** True when the stage is running at night (drives particle/weather/sky night grading). */
  night?: boolean;
  /** Enclosed tunnel interior mask (Alpine): 4 centreline points + interior radius. */
  tunnel?: { points: [V3, V3, V3, V3]; radius: number; startS: number; endS: number } | null;
  /** Active tyre-mark ribbon vertices (ring buffer state from src/skidmarks.ts). */
  skid?: { data: Float32Array; count: number } | null;
  /** Photo Mode resolve parameters; absent while racing/menus use the normal composite. */
  photo?: PhotoRender | null;
}

export interface RendererInfo {
  vendor: string; architecture: string; device: string; description: string; software: boolean;
  webgpu: boolean; format: string; width: number; height: number; internalWidth: number; internalHeight: number;
  renderScale: number; adapterFeatures: string[];
}

const FRAME_FLOATS = 288;
const MAX_SLOTS = 900;
const SLOT_FLOATS = 64;
const FRAME_BYTES = FRAME_FLOATS * 4;
const MIRROR_W = 512;
const MIRROR_H = 144;
const MIRROR_ASPECT = MIRROR_W / MIRROR_H;
const MIRROR_GLASS_W = 0.19;
const MIRROR_GLASS_H = 0.054;
const MIRROR_BEZEL_W = 0.204;
const MIRROR_BEZEL_H = 0.068;

interface GPUMesh { vb: GPUBuffer; ib: GPUBuffer; indexCount: number; }
interface GPUInstances { vb: GPUBuffer; count: number; }
interface GpuCarPart { part: CarPart; mesh: GPUMesh; }
interface GpuCar { modelId: string; parts: GpuCarPart[]; bounds: { min: V3; max: V3 }; steerAxis: V3; wiperGeom: [WiperGeom, WiperGeom] | null }
interface Draw { mesh: GPUMesh; slot: number; }
interface WorldGpu {
  terrain: GPUMesh; road: GPUMesh; props: GPUMesh; banners: GPUMesh;
  instances: { set: InstanceSet; gpu: GPUInstances; unit: GPUMesh; slot: number }[];
  crowd: { gpu: GPUInstances; unit: GPUMesh; ends: boolean }[];
  flashes: { gpu: GPUInstances; count: number } | null;
  flashesEnds: { gpu: GPUInstances; count: number } | null;
  bannerBG: GPUBindGroup;
}
interface CarDrawState { opaque: Draw[]; glass: Draw[]; windshield: Draw[]; ghost: Draw[]; partKinds: Map<GpuCarPart, CarMatKind> }

const TYPE_ID: Record<string, number> = { alpine: 0, forest: 1, snow: 2 };

function alignUp(v: number, a: number) { return Math.ceil(v / a) * a; }

/** Flat quad mesh (layoutStatic32: pos3, normal3, uv2) in mirror-local space, +Z facing the driver. */
function makeMirrorQuad(w: number, h: number, z: number, bottom?: number, top?: number): { vertices: Float32Array; indices: Uint32Array } {
  const hw = w / 2;
  const yb = bottom ?? -h / 2;
  const yt = top ?? h / 2;
  const vertices = new Float32Array([
    -hw, yb, z, 0, 0, 1, 0, 1,
     hw, yb, z, 0, 0, 1, 1, 1,
     hw, yt, z, 0, 0, 1, 1, 0,
    -hw, yt, z, 0, 0, 1, 0, 0,
  ]);
  return { vertices, indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };
}

function computeCascades(cam: CameraState, sunDirIn: V3, cascadeCount: number, res: number, aspect: number) {
  const sun = v3norm(sunDirIn);
  const splitsAll = cascadeCount >= 3 ? [24, 70, 215] : cascadeCount === 2 ? [30, 150] : [150];
  const splits = [splitsAll[0] ?? 150, splitsAll[1] ?? 150, splitsAll[2] ?? 215];
  const mats: Mat4[] = [m4identity(), m4identity(), m4identity()];
  const tanH = Math.tan(cam.fovY / 2);
  for (let ci = 0; ci < cascadeCount; ci++) {
    const nearD = ci === 0 ? 0.5 : splits[ci - 1];
    const farD = splits[ci] + (ci === cascadeCount - 1 ? 35 : 0);
    const corners: V3[] = [];
    for (const d of [nearD, farD]) {
      const hh = tanH * d, hw = hh * aspect;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        corners.push(v3add(cam.pos, v3add(v3mul(cam.forward, d), v3add(v3mul(cam.right, hw * sx), v3mul(cam.up, hh * sy)))));
      }
    }
    let center: V3 = [0, 0, 0];
    for (const c of corners) center = v3add(center, c);
    center = v3mul(center, 1 / corners.length);
    let radius = 0;
    for (const c of corners) radius = Math.max(radius, Math.hypot(c[0] - center[0], c[1] - center[1], c[2] - center[2]));
    const dist = radius * 2 + 20;
    const eye = v3add(center, v3mul(sun, dist));
    const up: V3 = Math.abs(sun[1]) > 0.97 ? [0, 0, 1] : [0, 1, 0];
    const view = m4lookAt(eye, center, up);
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const c of corners) {
      const x = view[0] * c[0] + view[4] * c[1] + view[8] * c[2] + view[12];
      const y = view[1] * c[0] + view[5] * c[1] + view[9] * c[2] + view[13];
      const z = view[2] * c[0] + view[6] * c[1] + view[10] * c[2] + view[14];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const texel = (maxX - minX) / res;
    // snap extents to texel increments
    minX = Math.floor(minX / texel) * texel; maxX = Math.ceil(maxX / texel) * texel;
    minY = Math.floor(minY / texel) * texel; maxY = Math.ceil(maxY / texel) * texel;
    const near = Math.max(0.5, -maxZ - 5);
    const far = -minZ + 5;
    const proj = m4ortho(minX, maxX, minY, maxY, near, far);
    mats[ci] = m4mul(proj, view);
  }
  return { mats, splits };
}

export class Renderer {
  canvas: HTMLCanvasElement;
  device!: GPUDevice;
  context!: GPUCanvasContext;
  format!: GPUTextureFormat;
  adapterInfo = { vendor: '', architecture: '', device: '', description: '', software: true };
  adapterFeatures: string[] = [];
  quality!: QualityDef;
  onError: ((msg: string) => void) | null = null;

  // sizes
  cssW = 1; cssH = 1; dpr = 1; renderScale = 1;
  internalW = 1; internalH = 1;
  private targetsDirty = true;
  private shadowDirty = true;
  private fxaaDirty = true;

  // base resources
  private frameBuffer!: GPUBuffer;
  private mirrorFrameBuffer!: GPUBuffer;
  private objectBuffer!: GPUBuffer;
  private objectData = new Float32Array(MAX_SLOTS * SLOT_FLOATS);
  private slotCount = 0;
  private particleBuffer!: GPUBuffer;
  private particleData = new Float32Array(1400 * 8);
  private skidBuffer!: GPUBuffer;
  private skidIndexBuffer!: GPUBuffer;
  private skidCount = 0;
  private fxaaBuffer!: GPUBuffer;
  private identity = m4identity();

  // layouts
  private b0Layout!: GPUBindGroupLayout;
  private b0ShadowLayout!: GPUBindGroupLayout;
  private b1Layout!: GPUBindGroupLayout;
  private b2TexLayout!: GPUBindGroupLayout;
  private b2ArrayLayout!: GPUBindGroupLayout;
  private ssrLayout!: GPUBindGroupLayout;
  private postTexLayout!: GPUBindGroupLayout;
  private compositeLayout!: GPUBindGroupLayout;
  private photoLayout!: GPUBindGroupLayout;
  private finalizeLayout!: GPUBindGroupLayout;

  // bind groups
  private bg0Shadow: GPUBindGroup[] = [];
  private shadowFrameBuffers: GPUBuffer[] = [];
  private bg0!: GPUBindGroup;
  private bg0Mirror!: GPUBindGroup;
  private bgObj!: GPUBindGroup;
  private shadowSampler!: GPUSampler;
  private linearClamp!: GPUSampler;

  // pipelines
  private pShadowStatic!: GPURenderPipeline;
  private pShadowProp!: GPURenderPipeline;
  private pShadowPropInst!: GPURenderPipeline;
  private pShadowCar!: GPURenderPipeline;
  private pSky!: GPURenderPipeline;
  private pTerrain!: GPURenderPipeline;
  private pRoad!: GPURenderPipeline;
  private pBanner!: GPURenderPipeline;
  private pPropStatic!: GPURenderPipeline;
  private pPropInst!: GPURenderPipeline;
  private pCrowd!: GPURenderPipeline;
  private pFlash!: GPURenderPipeline;
  private pCarOpaque!: GPURenderPipeline;
  private pCarGlass!: GPURenderPipeline;
  private pCarWindshield!: GPURenderPipeline;
  private pCarGhost!: GPURenderPipeline;
  private pMirror!: GPURenderPipeline;
  private pParticle!: GPURenderPipeline;
  private pSkid!: GPURenderPipeline;
  private pWeather!: GPURenderPipeline;
  private pSsr!: GPURenderPipeline;
  private pBloomExtract!: GPURenderPipeline;
  private pBloomDown!: GPURenderPipeline;
  private pBloomUp!: GPURenderPipeline;
  private pComposite!: GPURenderPipeline;
  private pPhoto!: GPURenderPipeline;
  private pFinalize!: GPURenderPipeline;

  // textures / targets
  private terrainAtlas!: UploadedTexture;
  private roadAtlas!: UploadedTexture;
  private bgTerrain!: GPUBindGroup;
  private bgRoad!: GPUBindGroup;
  private shadowTex: GPUTexture | null = null;
  private shadowLayerViews: GPUTextureView[] = [];
  private shadowRes = 2048;

  private sceneColor: GPUTexture | null = null;
  private sceneColor2: GPUTexture | null = null;
  private auxTex: GPUTexture | null = null;
  private depthTex: GPUTexture | null = null;
  private ldrTex: GPUTexture | null = null;
  private bloomTex: GPUTexture[] = [];
  private views!: { sceneColor: GPUTextureView; sceneColor2: GPUTextureView; aux: GPUTextureView; depth: GPUTextureView; ldr: GPUTextureView; bloom: GPUTextureView[] };
  private bgSsr: GPUBindGroup | null = null;
  private bgExtract: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];
  private bgBloomDown: GPUBindGroup[] = [];
  private bgBloomUp: GPUBindGroup[] = [];
  private bgComposite: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];
  private bgPhoto: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];
  private photoBuffer!: GPUBuffer;
  private photoData = new Float32Array(12);
  private bgFinalize: GPUBindGroup | null = null;

  private bgMirrorTex!: GPUBindGroup;
  private mirrorMeshes: { bezel: GPUMesh; glass: GPUMesh; stem: GPUMesh } | null = null;
  private mirrorViews: { color: GPUTextureView; aux: GPUTextureView; depth: GPUTextureView } | null = null;

  // world / cars
  private world: WorldGpu | null = null;
  private unitMeshes: Record<string, GPUMesh> = {};
  private crowdMeshes: GPUMesh[] = [];
  private carModels = new Map<string, GpuCar>();
  private worldRef: WorldData | null = null;
  private useSSR = false;
  private bannerKey = '';
  private frameData = new Float32Array(FRAME_FLOATS);
  private mirrorFrameData = new Float32Array(FRAME_FLOATS);
  private shadowFrameData = new Float32Array(30);

  // stats
  lastFrameInternal = { w: 1, h: 1 };
  ready = false;

  constructor(canvas: HTMLCanvasElement, quality: QualityDef) {
    this.canvas = canvas;
    this.quality = quality;
  }

  async init() {
    if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No compatible GPU adapter was found.');
    const device = await adapter.requestDevice();
    this.device = device;
    this.adapterFeatures = [...adapter.features];
    const info = (adapter as any).info ?? {};
    const combined = `${info.vendor ?? ''} ${info.architecture ?? ''} ${info.device ?? ''} ${info.description ?? ''}`;
    this.adapterInfo = {
      vendor: info.vendor ?? '', architecture: info.architecture ?? '', device: info.device ?? '', description: info.description ?? '',
      software: /swift|llvmpipe|software|basic render/i.test(combined),
    };
    device.lost.then((l) => {
      console.error('[rallye] WebGPU device lost:', l.message);
      this.onError?.('GPU device lost: ' + l.message);
    });
    device.addEventListener('uncapturederror', (ev: any) => {
      console.error('[rallye] WebGPU error:', ev.error?.message ?? ev.error);
    });

    this.context = this.canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device, format: this.format, alphaMode: 'opaque' });

    this.linearClamp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', maxAnisotropy: 1 });
    this.shadowSampler = device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

    // Fixed low-res rear-view target for the interior mirror.
    const mRT = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const mirrorColor = device.createTexture({ label: 'mirror-color', size: [MIRROR_W, MIRROR_H, 1], format: 'rgba16float', usage: mRT });
    const mirrorAux = device.createTexture({ label: 'mirror-aux', size: [MIRROR_W, MIRROR_H, 1], format: 'rgba16float', usage: mRT });
    const mirrorDepth = device.createTexture({ label: 'mirror-depth', size: [MIRROR_W, MIRROR_H, 1], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.mirrorViews = { color: mirrorColor.createView(), aux: mirrorAux.createView(), depth: mirrorDepth.createView() };

    this.frameBuffer = device.createBuffer({ label: 'frame-uniforms', size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.mirrorFrameBuffer = device.createBuffer({ label: 'mirror-uniforms', size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.objectBuffer = device.createBuffer({ label: 'object-uniforms', size: MAX_SLOTS * SLOT_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.particleBuffer = device.createBuffer({ label: 'particle-instances', size: this.particleData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.skidBuffer = device.createBuffer({
      label: 'skid-vertices',
      size: SKID_MAX_SEGMENTS * 4 * SKID_FLOATS_PER_VERTEX * 4,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    const skidIndices = new Uint32Array(SKID_MAX_SEGMENTS * 6);
    for (let i = 0; i < SKID_MAX_SEGMENTS; i++) {
      const b = i * 4, o = i * 6;
      skidIndices[o] = b; skidIndices[o + 1] = b + 1; skidIndices[o + 2] = b + 2;
      skidIndices[o + 3] = b; skidIndices[o + 4] = b + 2; skidIndices[o + 5] = b + 3;
    }
    this.skidIndexBuffer = device.createBuffer({ label: 'skid-indices', size: skidIndices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.skidIndexBuffer, 0, skidIndices as any);
    this.fxaaBuffer = device.createBuffer({ label: 'fxaa-params', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.photoBuffer = device.createBuffer({ label: 'photo-params', size: this.photoData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    // ---- bind group layouts ----
    const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const FR = GPUShaderStage.FRAGMENT;
    this.b0Layout = device.createBindGroupLayout({
      label: 'frame-layout',
      entries: [
        { binding: 0, visibility: VF, buffer: { type: 'uniform', minBindingSize: FRAME_BYTES } },
        { binding: 1, visibility: FR, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
        { binding: 2, visibility: FR, sampler: { type: 'comparison' } },
      ],
    });
    this.b0ShadowLayout = device.createBindGroupLayout({
      label: 'frame-shadow-layout',
      entries: [{ binding: 0, visibility: VF, buffer: { type: 'uniform', minBindingSize: 80 } }],
    });
    for (let c = 0; c < 3; c++) {
      const buf = device.createBuffer({ label: `shadow-frame-${c}`, size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.shadowFrameBuffers.push(buf);
      this.bg0Shadow.push(device.createBindGroup({
        layout: this.b0ShadowLayout,
        entries: [{ binding: 0, resource: { buffer: buf, offset: 0, size: 80 } }],
      }));
    }
    this.b1Layout = device.createBindGroupLayout({
      label: 'object-layout',
      entries: [{ binding: 0, visibility: VF, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 112 } }],
    });
    this.b2TexLayout = device.createBindGroupLayout({
      label: 'texture-layout',
      entries: [
        { binding: 0, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: FR, sampler: { type: 'filtering' } },
      ],
    });
    this.b2ArrayLayout = device.createBindGroupLayout({
      label: 'texture-array-layout',
      entries: [
        { binding: 0, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d-array' } },
        { binding: 1, visibility: FR, sampler: { type: 'filtering' } },
      ],
    });
    this.bgMirrorTex = device.createBindGroup({
      layout: this.b2TexLayout,
      entries: [{ binding: 0, resource: this.mirrorViews!.color }, { binding: 1, resource: this.linearClamp }],
    });
    this.ssrLayout = device.createBindGroupLayout({
      label: 'ssr-layout',
      entries: [
        { binding: 0, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: FR, texture: { sampleType: 'depth', viewDimension: '2d' } },
        { binding: 2, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 3, visibility: FR, sampler: { type: 'filtering' } },
      ],
    });
    this.postTexLayout = device.createBindGroupLayout({
      label: 'post-tex-layout',
      entries: [
        { binding: 0, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: FR, sampler: { type: 'filtering' } },
      ],
    });
    this.compositeLayout = device.createBindGroupLayout({
      label: 'composite-layout',
      entries: [
        { binding: 0, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 2, visibility: FR, sampler: { type: 'filtering' } },
      ],
    });
    this.photoLayout = device.createBindGroupLayout({
      label: 'photo-layout',
      entries: [
        { binding: 0, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 2, visibility: FR, texture: { sampleType: 'depth', viewDimension: '2d' } },
        { binding: 3, visibility: FR, sampler: { type: 'filtering' } },
        { binding: 4, visibility: FR, buffer: { type: 'uniform', minBindingSize: 48 } },
      ],
    });
    this.finalizeLayout = device.createBindGroupLayout({
      label: 'finalize-layout',
      entries: [
        { binding: 0, visibility: FR, texture: { sampleType: 'float', viewDimension: '2d' } },
        { binding: 1, visibility: FR, sampler: { type: 'filtering' } },
        { binding: 2, visibility: FR, buffer: { type: 'uniform', minBindingSize: 16 } },
      ],
    });
    this.bgObj = device.createBindGroup({
      layout: this.b1Layout,
      entries: [{ binding: 0, resource: { buffer: this.objectBuffer, offset: 0, size: 112 } }],
    });

    // ---- shader modules ----
    const modules: Record<string, GPUShaderModule> = {};
    const add = (name: string, code: string, base = commonWgsl) => {
      modules[name] = device.createShaderModule({ label: name, code: base + '\n' + code });
    };
    add('sky', skyWgsl); add('terrain', terrainWgsl); add('road', roadWgsl); add('mesh_pbr', meshPbrWgsl);
    add('prop', propWgsl); add('crowd', crowdWgsl); add('flash', flashWgsl);
    add('car', carWgsl); add('mirror', mirrorWgsl); add('particle', particleWgsl); add('skid', skidWgsl); add('weather', weatherWgsl);
    add('composite', compositeWgsl); add('photo', photoWgsl); add('finalize', finalizeWgsl);
    add('shadow', shadowWgsl, shadowCommonWgsl); add('prop_shadow', propShadowWgsl, shadowCommonWgsl); add('car_shadow', carShadowWgsl, shadowCommonWgsl);
    // SSR and bloom need the full common helpers too.
    add('ssr', ssrWgsl); add('bloom', bloomWgsl);
    const infos = await Promise.all(Object.entries(modules).map(async ([name, mod]) => ({ name, info: await mod.getCompilationInfo() })));
    for (const { name, info } of infos) {
      const errs = info.messages.filter(m => m.type === 'error');
      if (errs.length) {
        const msg = `Shader "${name}" failed:\n` + errs.slice(0, 6).map(e => `  line ${e.lineNum}:${e.linePos} ${e.message}`).join('\n');
        console.error(msg);
        throw new Error(msg);
      }
    }

    // ---- vertex layouts ----
    const layoutStatic32: GPUVertexBufferLayout = {
      arrayStride: 32, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
      ],
    };
    const layoutProp: GPUVertexBufferLayout = {
      arrayStride: 56, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x4' },
        { shaderLocation: 3, offset: 40, format: 'float32x4' },
      ],
    };
    const layoutInstance: GPUVertexBufferLayout = {
      arrayStride: 32, stepMode: 'instance', attributes: [
        { shaderLocation: 4, offset: 0, format: 'float32x4' },
        { shaderLocation: 5, offset: 16, format: 'float32x4' },
      ],
    };
    const layoutCar: GPUVertexBufferLayout = {
      arrayStride: 24, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
      ],
    };
    const layoutParticle: GPUVertexBufferLayout = {
      arrayStride: 32, stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' },
        { shaderLocation: 1, offset: 16, format: 'float32x4' },
      ],
    };
    const layoutCrowdInst: GPUVertexBufferLayout = {
      arrayStride: 48, stepMode: 'instance', attributes: [
        { shaderLocation: 4, offset: 0, format: 'float32x4' },
        { shaderLocation: 5, offset: 16, format: 'float32x4' },
        { shaderLocation: 6, offset: 32, format: 'float32x4' },
      ],
    };
    const layoutFlash: GPUVertexBufferLayout = {
      arrayStride: 16, stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' },
      ],
    };
    const layoutSkid: GPUVertexBufferLayout = {
      arrayStride: 32, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x4' },
        { shaderLocation: 2, offset: 28, format: 'float32' },
      ],
    };
    const pl = (b: GPUBindGroupLayout[]) => device.createPipelineLayout({ bindGroupLayouts: b });
    const depthMain: GPUDepthStencilState = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' };
    const depthShadow: GPUDepthStencilState = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 1, depthBiasSlopeScale: 2.0 };
    const depthSky: GPUDepthStencilState = { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'always' };
    const depthTransparent: GPUDepthStencilState = { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less-equal' };
    const colorOpaque: GPUColorTargetState[] = [{ format: 'rgba16float' }, { format: 'rgba16float' }];
    const colorTransparent = (blend: GPUBlendState): GPUColorTargetState[] => [
      { format: 'rgba16float', blend },
      { format: 'rgba16float', writeMask: 0 },
    ];
    const alphaBlend: GPUBlendState = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    const premulBlend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    const additive: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    };
    const cullNone: GPUPrimitiveState = { topology: 'triangle-list', cullMode: 'none' };
    const cullBack: GPUPrimitiveState = { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' };
    const bloomFmt: GPUTextureFormat = 'rgba16float';

    const make = (desc: GPURenderPipelineDescriptor) => device.createRenderPipeline(desc);

    // ---- shadow pipelines ----
    this.pShadowStatic = make({
      label: 'shadow-static', layout: pl([this.b0ShadowLayout, this.b1Layout]),
      vertex: { module: modules.shadow, entryPoint: 'vs', buffers: [layoutStatic32] },
      primitive: cullNone, depthStencil: depthShadow,
    });
    this.pShadowProp = make({
      label: 'shadow-prop', layout: pl([this.b0ShadowLayout, this.b1Layout]),
      vertex: { module: modules.prop_shadow, entryPoint: 'vsStatic', buffers: [layoutProp] },
      primitive: cullNone, depthStencil: depthShadow,
    });
    this.pShadowPropInst = make({
      label: 'shadow-prop-inst', layout: pl([this.b0ShadowLayout, this.b1Layout]),
      vertex: { module: modules.prop_shadow, entryPoint: 'vsInstanced', buffers: [layoutProp, layoutInstance] },
      primitive: cullNone, depthStencil: depthShadow,
    });
    this.pShadowCar = make({
      label: 'shadow-car', layout: pl([this.b0ShadowLayout, this.b1Layout]),
      vertex: { module: modules.car_shadow, entryPoint: 'vsShadow', buffers: [layoutCar] },
      primitive: cullNone, depthStencil: depthShadow,
    });

    // ---- main scene pipelines ----
    const matLayouts = pl([this.b0Layout, this.b1Layout, this.b2TexLayout]);
    const arrayLayouts = pl([this.b0Layout, this.b1Layout, this.b2ArrayLayout]);
    const objLayouts = pl([this.b0Layout, this.b1Layout]);
    this.pSky = make({
      label: 'sky', layout: pl([this.b0Layout]),
      vertex: { module: modules.sky, entryPoint: 'vs' },
      fragment: { module: modules.sky, entryPoint: 'fs', targets: [{ format: 'rgba16float' }, { format: 'rgba16float', writeMask: 0 }] },
      primitive: cullNone, depthStencil: depthSky,
    });
    this.pTerrain = make({
      label: 'terrain', layout: arrayLayouts,
      vertex: { module: modules.terrain, entryPoint: 'vs', buffers: [layoutStatic32] },
      fragment: { module: modules.terrain, entryPoint: 'fs', targets: colorOpaque },
      primitive: cullNone, depthStencil: depthMain,
    });
    this.pRoad = make({
      label: 'road', layout: arrayLayouts,
      vertex: { module: modules.road, entryPoint: 'vs', buffers: [layoutStatic32] },
      fragment: { module: modules.road, entryPoint: 'fs', targets: colorOpaque },
      primitive: cullNone, depthStencil: depthMain,
    });
    this.pBanner = make({
      label: 'banner', layout: matLayouts,
      vertex: { module: modules.mesh_pbr, entryPoint: 'vs', buffers: [layoutStatic32] },
      fragment: { module: modules.mesh_pbr, entryPoint: 'fs', targets: colorOpaque },
      primitive: cullNone, depthStencil: depthMain,
    });
    this.pPropStatic = make({
      label: 'prop-static', layout: objLayouts,
      vertex: { module: modules.prop, entryPoint: 'vsStatic', buffers: [layoutProp] },
      fragment: { module: modules.prop, entryPoint: 'fs', targets: colorOpaque },
      primitive: cullNone, depthStencil: depthMain,
    });
    this.pPropInst = make({
      label: 'prop-instanced', layout: objLayouts,
      vertex: { module: modules.prop, entryPoint: 'vsInstanced', buffers: [layoutProp, layoutInstance] },
      fragment: { module: modules.prop, entryPoint: 'fs', targets: colorOpaque },
      primitive: cullNone, depthStencil: depthMain,
    });
    this.pCrowd = make({
      label: 'crowd', layout: objLayouts,
      vertex: { module: modules.crowd, entryPoint: 'vs', buffers: [layoutProp, layoutCrowdInst] },
      fragment: { module: modules.crowd, entryPoint: 'fs', targets: colorOpaque },
      primitive: cullNone, depthStencil: depthMain,
    });
    this.pFlash = make({
      label: 'flash', layout: pl([this.b0Layout]),
      vertex: { module: modules.flash, entryPoint: 'vs', buffers: [layoutFlash] },
      fragment: { module: modules.flash, entryPoint: 'fs', targets: colorTransparent(additive) },
      primitive: cullNone, depthStencil: depthTransparent,
    });
    this.pCarOpaque = make({
      label: 'car-opaque', layout: objLayouts,
      vertex: { module: modules.car, entryPoint: 'vs', buffers: [layoutCar] },
      fragment: { module: modules.car, entryPoint: 'fsOpaque', targets: colorOpaque },
      primitive: cullNone, depthStencil: depthMain,
    });
    this.pCarGlass = make({
      label: 'car-glass', layout: objLayouts,
      vertex: { module: modules.car, entryPoint: 'vs', buffers: [layoutCar] },
      fragment: { module: modules.car, entryPoint: 'fsGlass', targets: colorTransparent(alphaBlend) },
      primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: depthTransparent,
    });
    this.pCarWindshield = make({
      label: 'car-windshield', layout: objLayouts,
      vertex: { module: modules.car, entryPoint: 'vs', buffers: [layoutCar] },
      fragment: { module: modules.car, entryPoint: 'fsWindshield', targets: colorTransparent(premulBlend) },
      primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: depthTransparent,
    });
    this.pCarGhost = make({
      label: 'car-ghost', layout: objLayouts,
      vertex: { module: modules.car, entryPoint: 'vs', buffers: [layoutCar] },
      fragment: { module: modules.car, entryPoint: 'fsGhost', targets: colorTransparent(alphaBlend) },
      primitive: cullNone, depthStencil: depthTransparent,
    });
    this.pMirror = make({
      label: 'mirror', layout: matLayouts,
      vertex: { module: modules.mirror, entryPoint: 'vs', buffers: [layoutStatic32] },
      fragment: { module: modules.mirror, entryPoint: 'fs', targets: colorOpaque },
      primitive: cullNone, depthStencil: depthMain,
    });
    this.pParticle = make({
      label: 'particles', layout: objLayouts,
      vertex: { module: modules.particle, entryPoint: 'vs', buffers: [layoutParticle] },
      fragment: { module: modules.particle, entryPoint: 'fs', targets: colorTransparent(premulBlend) },
      primitive: cullNone, depthStencil: depthTransparent,
    });
    this.pSkid = make({
      label: 'skid-marks', layout: pl([this.b0Layout]),
      vertex: { module: modules.skid, entryPoint: 'vs', buffers: [layoutSkid] },
      fragment: { module: modules.skid, entryPoint: 'fs', targets: colorTransparent(premulBlend) },
      primitive: cullNone, depthStencil: depthTransparent,
    });
    this.pWeather = make({
      label: 'weather', layout: objLayouts,
      vertex: { module: modules.weather, entryPoint: 'vs' },
      fragment: { module: modules.weather, entryPoint: 'fs', targets: colorTransparent(premulBlend) },
      primitive: cullNone, depthStencil: depthTransparent,
    });

    // ---- post pipelines ----
    this.pSsr = make({
      label: 'ssr', layout: pl([this.b0Layout, this.ssrLayout]),
      vertex: { module: modules.ssr, entryPoint: 'vs' },
      fragment: { module: modules.ssr, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] },
      primitive: cullNone,
    });
    const bloomLayouts = pl([this.b0Layout, this.postTexLayout]);
    this.pBloomExtract = make({
      label: 'bloom-extract', layout: bloomLayouts,
      vertex: { module: modules.bloom, entryPoint: 'vs' },
      fragment: { module: modules.bloom, entryPoint: 'fsExtract', targets: [{ format: bloomFmt }] },
      primitive: cullNone,
    });
    this.pBloomDown = make({
      label: 'bloom-down', layout: bloomLayouts,
      vertex: { module: modules.bloom, entryPoint: 'vs' },
      fragment: { module: modules.bloom, entryPoint: 'fsDown', targets: [{ format: bloomFmt }] },
      primitive: cullNone,
    });
    this.pBloomUp = make({
      label: 'bloom-up', layout: bloomLayouts,
      vertex: { module: modules.bloom, entryPoint: 'vs' },
      fragment: { module: modules.bloom, entryPoint: 'fsUp', targets: [{ format: bloomFmt, blend: additive }] },
      primitive: cullNone,
    });
    this.pComposite = make({
      label: 'composite', layout: pl([this.b0Layout, this.compositeLayout]),
      vertex: { module: modules.composite, entryPoint: 'vs' },
      fragment: { module: modules.composite, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: cullNone,
    });
    this.pPhoto = make({
      label: 'photo', layout: pl([this.b0Layout, this.photoLayout]),
      vertex: { module: modules.photo, entryPoint: 'vs' },
      fragment: { module: modules.photo, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: cullNone,
    });
    this.pFinalize = make({
      label: 'finalize', layout: pl([this.b0Layout, this.finalizeLayout]),
      vertex: { module: modules.finalize, entryPoint: 'vs' },
      fragment: { module: modules.finalize, entryPoint: 'fs', targets: [{ format: this.format }] },
      primitive: cullNone,
    });

    // ---- shared procedural atlases + unit meshes ----
    this.terrainAtlas = uploadTextureArray(device, makeTerrainLayers(), { srgb: true, repeat: true, label: 'terrain-layers', anisotropy: 8 });
    this.roadAtlas = uploadTextureArray(device, makeRoadLayers(), { srgb: true, repeat: true, label: 'road-layers', anisotropy: 8 });
    this.bgTerrain = device.createBindGroup({ layout: this.b2ArrayLayout, entries: [{ binding: 0, resource: this.terrainAtlas.view }, { binding: 1, resource: this.terrainAtlas.sampler }] });
    this.bgRoad = device.createBindGroup({ layout: this.b2ArrayLayout, entries: [{ binding: 0, resource: this.roadAtlas.view }, { binding: 1, resource: this.roadAtlas.sampler }] });
    this.unitMeshes.pine = this.uploadPropMesh(makePineMesh());
    this.unitMeshes.birch = this.uploadPropMesh(makeBirchMesh());
    this.unitMeshes.rock = this.uploadPropMesh(makeRockMesh());
    this.unitMeshes.grass = this.uploadPropMesh(makeGrassMesh());
    this.crowdMeshes = [0, 1, 2, 3].map((pose) => this.uploadPropMesh(makeCrowdMesh(pose)));
    this.mirrorMeshes = {
      bezel: this.uploadMesh(makeMirrorQuad(MIRROR_BEZEL_W, MIRROR_BEZEL_H, -0.0025)),
      glass: this.uploadMesh(makeMirrorQuad(MIRROR_GLASS_W, MIRROR_GLASS_H, 0.0008)),
      stem: this.uploadMesh(makeMirrorQuad(0.014, 0.1, -0.0035, MIRROR_GLASS_H / 2 - 0.004, 0.135)),
    };

    this.ready = true;
    this.setQuality(this.quality);
  }

  // -------------------------------------------------------------------------
  // Resource helpers
  // -------------------------------------------------------------------------
  private uploadMesh(data: { vertices: Float32Array; indices: Uint32Array }): GPUMesh {
    const device = this.device;
    const vb = device.createBuffer({ label: 'mesh-vb', size: data.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    const ib = device.createBuffer({ label: 'mesh-ib', size: data.indices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(vb, 0, data.vertices as any);
    device.queue.writeBuffer(ib, 0, data.indices as any);
    return { vb, ib, indexCount: data.indices.length };
  }

  private uploadPropMesh(data: { vertices: Float32Array; indices: Uint32Array }): GPUMesh {
    return this.uploadMesh(data);
  }

  private destroyMesh(mesh: GPUMesh | null | undefined) {
    if (!mesh) return;
    try { mesh.vb.destroy(); mesh.ib.destroy(); } catch { /* ignore */ }
  }

  private destroyWorldGpu(w: WorldGpu | null) {
    if (!w) return;
    this.destroyMesh(w.terrain);
    this.destroyMesh(w.road);
    this.destroyMesh(w.props);
    this.destroyMesh(w.banners);
    for (const inst of w.instances) { try { inst.gpu.vb.destroy(); } catch { /* ignore */ } }
    for (const c of w.crowd) { try { c.gpu.vb.destroy(); } catch { /* ignore */ } }
    for (const f of [w.flashes, w.flashesEnds]) { if (f) { try { f.gpu.vb.destroy(); } catch { /* ignore */ } } }
  }

  registerCarModel(model: CarModel) {
    if (this.carModels.has(model.id)) return;
    const parts: GpuCarPart[] = model.parts.map(p => ({
      part: p,
      mesh: this.uploadMesh({ vertices: p.vertices, indices: p.indices }),
    }));
    this.carModels.set(model.id, { modelId: model.id, parts, bounds: model.bounds, steerAxis: model.steerAxis, wiperGeom: model.wiperGeom });
  }

  private bannerTex: UploadedTexture | null = null;

  private uploadBanner(spec: BannerSpec): GPUBindGroup {
    const key = JSON.stringify(spec);
    try { this.bannerTex?.texture.destroy(); } catch { /* ignore */ }
    const tex = uploadTexture(this.device, makeBannerData(spec), { srgb: true, repeat: false, label: 'banner-atlas', anisotropy: 4, mips: true });
    this.bannerTex = tex;
    this.bannerKey = key;
    return this.device.createBindGroup({ layout: this.b2TexLayout, entries: [{ binding: 0, resource: tex.view }, { binding: 1, resource: tex.sampler }] });
  }

  updateBanners(spec: BannerSpec) {
    if (!this.world) return;
    if (this.bannerTex && this.bannerKey === JSON.stringify(spec)) return;
    this.world.bannerBG = this.uploadBanner(spec);
  }

  setWorld(world: WorldData) {
    if (this.worldRef === world && this.world) return;
    const device = this.device;
    const terrain = this.uploadMesh(world.terrain);
    const road = this.uploadMesh(world.road);
    const props = this.uploadMesh(world.props);
    const banners = this.uploadMesh(world.banners);
    const bannerBG = this.uploadBanner(world.bannerSpec);
    const instances = world.instances.map((set) => {
      const vb = device.createBuffer({ label: `inst-${set.kind}`, size: set.data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(vb, 0, set.data as any);
      return { set, gpu: { vb, count: set.count }, unit: this.unitMeshes[set.kind], slot: 0 };
    });
    const crowd = world.crowd.map((set) => {
      const vb = device.createBuffer({ label: `crowd-${set.ends ? 'ends' : 'route'}-${set.pose}`, size: Math.max(48, set.data.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      if (set.count > 0) device.queue.writeBuffer(vb, 0, set.data as any);
      return { gpu: { vb, count: set.count }, unit: this.crowdMeshes[set.pose] ?? this.crowdMeshes[0], ends: set.ends };
    });
    const uploadFlashes = (data: Float32Array, label: string): { gpu: GPUInstances; count: number } | null => {
      if (data.length < 4) return null;
      const vb = device.createBuffer({ label, size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(vb, 0, data as any);
      return { gpu: { vb, count: data.length / 4 }, count: data.length / 4 };
    };
    const flashes = uploadFlashes(world.flashes, 'crowd-flashes');
    const flashesEnds = uploadFlashes(world.flashesEnds, 'crowd-flashes-ends');
    this.destroyWorldGpu(this.world);
    this.worldRef = world;
    this.world = { terrain, road, props, banners, instances, crowd, flashes, flashesEnds, bannerBG };
  }

  setQuality(q: QualityDef) {
    const prev = this.quality;
    this.quality = q;
    if (!this.ready) return;
    if (!prev || prev.shadowRes !== q.shadowRes) this.shadowDirty = true;
    if (!prev || prev.fxaa !== q.fxaa) this.fxaaDirty = true;
  }

  resize(cssW: number, cssH: number, dpr: number, scale: number) {
    cssW = Math.max(1, cssW); cssH = Math.max(1, cssH);
    if (Math.abs(cssW - this.cssW) < 0.5 && Math.abs(cssH - this.cssH) < 0.5 && Math.abs(dpr - this.dpr) < 0.001 && Math.abs(scale - this.renderScale) < 0.0005) return;
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr; this.renderScale = scale;
    // canvas backing store tracks CSS size and device pixel ratio (crisp UI blit)
    const cw = Math.max(1, Math.round(cssW * dpr)), ch = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw; this.canvas.height = ch;
      this.context.configure({ device: this.device, format: this.format, alphaMode: 'opaque' });
    }
    this.targetsDirty = true;
  }

  private ensureShadow() {
    if (!this.shadowDirty && this.shadowTex) return;
    const device = this.device;
    const res = this.quality.shadowRes;
    this.shadowRes = res;
    this.shadowDirty = false;
    try { this.shadowTex?.destroy(); } catch { /* ignore */ }
    this.shadowTex = device.createTexture({
      label: 'shadow-array', size: [res, res, 3], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.shadowLayerViews = [0, 1, 2].map(layer => this.shadowTex!.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 }));
    const shadowView = this.shadowTex.createView({ dimension: '2d-array', arrayLayerCount: 3 });
    this.bg0 = device.createBindGroup({
      layout: this.b0Layout,
      entries: [
        { binding: 0, resource: { buffer: this.frameBuffer, offset: 0, size: FRAME_BYTES } },
        { binding: 1, resource: shadowView },
        { binding: 2, resource: this.shadowSampler },
      ],
    });
    this.bg0Mirror = device.createBindGroup({
      layout: this.b0Layout,
      entries: [
        { binding: 0, resource: { buffer: this.mirrorFrameBuffer, offset: 0, size: FRAME_BYTES } },
        { binding: 1, resource: shadowView },
        { binding: 2, resource: this.shadowSampler },
      ],
    });
  }

  private makeTarget(w: number, h: number, format: GPUTextureFormat, usage: GPUTextureUsageFlags, label: string) {
    return this.device.createTexture({ label, size: [w, h, 1], format, usage });
  }

  private ensureTargets() {
    if (this.targetsDirty || !this.sceneColor) this.createTargets();
  }

  private createTargets() {
    const device = this.device;
    const basePx = Math.min(this.dpr, 1.5);
    let w = Math.max(2, Math.round(this.cssW * basePx * this.renderScale));
    let h = Math.max(2, Math.round(this.cssH * basePx * this.renderScale));
    // clamp pathological sizes
    const maxPixels = 5.2e6;
    if (w * h > maxPixels) { const s = Math.sqrt(maxPixels / (w * h)); w = Math.round(w * s); h = Math.round(h * s); }
    const old = [this.sceneColor, this.sceneColor2, this.auxTex, this.depthTex, this.ldrTex, ...this.bloomTex];
    for (const t of old) { try { t?.destroy(); } catch { /* ignore */ } }
    this.internalW = w; this.internalH = h;
    const RT = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC;
    this.sceneColor = this.makeTarget(w, h, 'rgba16float', RT, 'scene-color');
    this.sceneColor2 = this.makeTarget(w, h, 'rgba16float', RT, 'scene-color2');
    this.auxTex = this.makeTarget(w, h, 'rgba16float', RT, 'aux');
    this.depthTex = this.makeTarget(w, h, 'depth32float', GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, 'depth');
    this.ldrTex = this.makeTarget(w, h, 'rgba8unorm', RT, 'ldr');
    this.bloomTex = [];
    let bw = Math.max(2, w >> 1), bh = Math.max(2, h >> 1);
    for (let i = 0; i < 4; i++) {
      this.bloomTex.push(this.makeTarget(bw, bh, 'rgba16float', RT, `bloom-${i}`));
      bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1);
    }
    this.views = {
      sceneColor: this.sceneColor.createView(),
      sceneColor2: this.sceneColor2.createView(),
      aux: this.auxTex.createView(),
      depth: this.depthTex.createView(),
      ldr: this.ldrTex.createView(),
      bloom: this.bloomTex.map(t => t.createView()),
    };
    const v = this.views;

    this.bgSsr = device.createBindGroup({
      layout: this.ssrLayout,
      entries: [
        { binding: 0, resource: v.sceneColor },
        { binding: 1, resource: v.depth },
        { binding: 2, resource: v.aux },
        { binding: 3, resource: this.linearClamp },
      ],
    });
    const extractBG = (view: GPUTextureView) => device.createBindGroup({
      layout: this.postTexLayout,
      entries: [{ binding: 0, resource: view }, { binding: 1, resource: this.linearClamp }],
    });
    this.bgExtract = [extractBG(v.sceneColor), extractBG(v.sceneColor2)];
    this.bgBloomDown = [];
    this.bgBloomUp = [];
    for (let i = 0; i < 3; i++) {
      this.bgBloomDown.push(extractBG(v.bloom[i]));
      this.bgBloomUp.push(extractBG(v.bloom[i + 1]));
    }
    const compBG = (view: GPUTextureView) => device.createBindGroup({
      layout: this.compositeLayout,
      entries: [{ binding: 0, resource: view }, { binding: 1, resource: v.bloom[0] }, { binding: 2, resource: this.linearClamp }],
    });
    this.bgComposite = [compBG(v.sceneColor), compBG(v.sceneColor2)];
    const photoBG = (view: GPUTextureView) => device.createBindGroup({
      layout: this.photoLayout,
      entries: [
        { binding: 0, resource: view },
        { binding: 1, resource: v.bloom[0] },
        { binding: 2, resource: v.depth },
        { binding: 3, resource: this.linearClamp },
        { binding: 4, resource: { buffer: this.photoBuffer } },
      ],
    });
    this.bgPhoto = [photoBG(v.sceneColor), photoBG(v.sceneColor2)];
    this.bgFinalize = null;
    this.targetsDirty = false;
    this.lastFrameInternal = { w, h };
  }

  private ensureFinalizeBG() {
    if (this.fxaaDirty || !this.bgFinalize) {
      this.device.queue.writeBuffer(this.fxaaBuffer, 0, new Float32Array([this.quality.fxaa ? 1 : 0, 0, 0, 0]));
      this.fxaaDirty = false;
    }
    if (!this.bgFinalize && this.ldrTex) {
      this.bgFinalize = this.device.createBindGroup({
        layout: this.finalizeLayout,
        entries: [
          { binding: 0, resource: this.ldrTex.createView() },
          { binding: 1, resource: this.linearClamp },
          { binding: 2, resource: { buffer: this.fxaaBuffer, offset: 0, size: 16 } },
        ],
      });
    }
  }

  // -------------------------------------------------------------------------
  // Per-frame preparation
  // -------------------------------------------------------------------------
  private allocSlot(model: Mat4, tint: [number, number, number, number], matParams: [number, number, number, number], extra: [number, number, number, number]): number {
    if (this.slotCount >= MAX_SLOTS) return 0;
    const s = this.slotCount++;
    const o = s * SLOT_FLOATS;
    this.objectData.set(model, o);
    this.objectData[o + 16] = tint[0]; this.objectData[o + 17] = tint[1]; this.objectData[o + 18] = tint[2]; this.objectData[o + 19] = tint[3];
    this.objectData[o + 20] = matParams[0]; this.objectData[o + 21] = matParams[1]; this.objectData[o + 22] = matParams[2]; this.objectData[o + 23] = matParams[3];
    this.objectData[o + 24] = extra[0]; this.objectData[o + 25] = extra[1]; this.objectData[o + 26] = extra[2]; this.objectData[o + 27] = extra[3];
    return s * 256;
  }

  private buildCarDraws(car: RenderCar, ghost: boolean, cockpit = false): CarDrawState {
    const gpu = this.carModels.get(car.modelId);
    const out: CarDrawState = { opaque: [], glass: [], windshield: [], ghost: [], partKinds: new Map() };
    if (!gpu) return out;
    const carWorld = m4fromRT(car.q, car.p);
    for (const gp of gpu.parts) {
      const part = gp.part;
      const mat = part.material;
      // The dashboard nodding dog exists only inside the player's cockpit view
      // (never on ghosts, exterior cameras, Photo Mode, recap or menus).
      const isDog = part.role === 'dogBase' || part.role === 'dogHead';
      if (isDog && (ghost || !cockpit || !car.noddingDog)) continue;
      let modelM = carWorld;
      if (part.role === 'wheel') {
        const w = car.wheels[part.wheelIndex] ?? { steer: 0, spin: 0 };
        // GLB uses +Z forward with +X on the car's left, so a right turn is a
        // negative rotation around +Y in model space.
        const steer = -((part.wheelIndex < 2 ? car.steer + w.steer : 0));
        const q = quatMul(quatFromAxisAngle([0, 1, 0], steer), quatFromAxisAngle([1, 0, 0], w.spin));
        const travel = car.travel?.[part.wheelIndex] ?? 0;
        const pivot: V3 = [part.pivot[0], part.pivot[1] + travel, part.pivot[2]];
        modelM = m4mul(carWorld, m4fromRT(q, pivot));
      } else if (part.role === 'steering') {
        // Rotate about the actual tilted steering-column axis (derived from the steering-wheel
        // mesh plane). +X is car-left and +Y up, so a right turn (positive car.steer) is a
        // positive rotation about the forward-pointing column axis.
        const q = quatFromAxisAngle(gpu.steerAxis, car.steer * 2.4);
        modelM = m4mul(carWorld, m4fromRT(q, part.pivot));
      } else if (part.role === 'wiper') {
        // Pivoted windscreen blade: vertices are mesh-local around part.pivot, so always
        // translate to the pivot and rotate about the outward glass normal by the signed sweep.
        const g = gpu.wiperGeom?.[part.wiperIndex] ?? null;
        const ang = car.wipers?.[part.wiperIndex] ?? 0;
        const axis = g?.axis ?? [0, 0, 1];
        const q = quatFromAxisAngle(axis, ang);
        modelM = m4mul(carWorld, m4fromRT(q, part.pivot));
      } else if (part.role === 'dogBase') {
        // Plush body/magnet/spring: mesh is pivot-local around the dashboard mount.
        modelM = m4mul(carWorld, m4fromRT([0, 0, 0, 1], part.pivot));
      } else if (part.role === 'dogHead') {
        // Spring-mounted head: mesh is pivot-local around the neck; nod about +X, tilt about +Z.
        const d = car.noddingDog!;
        const q = quatMul(quatFromAxisAngle([0, 0, 1], d.tilt), quatFromAxisAngle([1, 0, 0], d.nod));
        modelM = m4mul(carWorld, m4fromRT(q, part.pivot));
      }
      if (ghost) {
        if (mat.kind === 'glass' || mat.kind === 'interior' || mat.kind === 'chrome' || mat.kind === 'trim' || mat.kind === 'decal') continue;
        const slot = this.allocSlot(modelM, [0.6, 1.0, 0.88, 1], [0.3, 0, 0, 0], [0, 0, 0, 0]);
        out.ghost.push({ mesh: gp.mesh, slot });
        continue;
      }
      let col: [number, number, number] = [mat.color[0], mat.color[1], mat.color[2]];
      let rough = mat.roughness, metal = mat.metallic, clearcoat = 0, lamp = 0, dirtResp = 0.45, alpha = 1, emis = 0;
      switch (mat.kind) {
        case 'paint':
          col = car.livery.primary; rough = Math.min(mat.roughness, 0.28); metal = 0.4; clearcoat = 1.0; dirtResp = 0.9; break;
        case 'secondary':
          col = car.livery.secondary; rough = Math.min(mat.roughness, 0.34); metal = 0.3; clearcoat = 0.85; dirtResp = 0.85; break;
        case 'rim':
          col = car.livery.rim; rough = 0.28; metal = 0.7; dirtResp = 0.55; break;
        case 'glass':
          col = [0.02, 0.03, 0.035]; rough = 0.06; metal = 0.0; alpha = 0.42; dirtResp = 0; break;
        case 'lampFront':
          col = [1.0, 0.9, 0.7]; rough = 0.14; metal = 0.0; lamp = 1; dirtResp = 0.0; break;
        case 'lampRear':
          col = [0.82, 0.035, 0.016]; rough = 0.2; metal = 0.0; lamp = 2; dirtResp = 0.0; break;
        case 'rubber': dirtResp = 0.7; rough = Math.max(0.8, mat.roughness); break;
        case 'trim': dirtResp = 0.75; rough = Math.max(0.55, mat.roughness); metal = 0.0; break;
        case 'chrome': dirtResp = 0.35; rough = Math.min(mat.roughness, 0.2); metal = 0.95; break;
        case 'interior': dirtResp = 0.08; rough = Math.max(0.7, mat.roughness); metal = 0.0; break;
        case 'decal': dirtResp = 0.55; rough = 0.55; metal = 0.0; break;
        case 'plush': dirtResp = 0.05; rough = Math.max(0.9, mat.roughness); metal = 0.0; break;
        default: dirtResp = 0.45; break;
      }
      // Cockpit (first-person) mode for the player's car:
      // - draw the canopy glass through pCarWindshield, where fsWindshield clips it to
      //   the front windscreen and adds dust/spray/cracks (the full dark-tinted shell is
      //   never drawn over the cockpit view). clipZ/clipY arrive in obj.extra.xy;
      // - lift cabin material albedos (interior / steering-wheel nodes) and let car.wgsl
      //   add a cabin fill light (obj.extra.w = 1) plus matte underside shading on any
      //   remaining back faces (obj.extra.z = 2 marks cabin parts). The hulls are open
      //   over the cabin in the GLBs, so the full exterior body mesh is used as-is.
      if (cockpit) {
        if (mat.kind === 'glass') {
          const clip = car.windshieldClip ?? [0.3, 0.9];
          const slot = this.allocSlot(modelM, [col[0], col[1], col[2], 1], [rough, metal, emis, 0], [clip[0], clip[1], 0, 0]);
          out.windshield.push({ mesh: gp.mesh, slot });
          continue;
        }
        if (part.cabin) {
          const lift = mat.kind === 'chrome' ? 1.05 : mat.kind === 'decal' ? 1.4 : mat.kind === 'trim' ? 1.2
            : mat.kind === 'interior' ? 1.25 : mat.kind === 'plush' ? 1.18
            : mat.kind === 'secondary' ? 0.85 : 1.0;
          col = [Math.min(1, col[0] * lift + 0.012), Math.min(1, col[1] * lift + 0.012), Math.min(1, col[2] * lift + 0.015)];
          // Matte cabin plastics: kill glossy ambient sheen from the fill light, keep trim chrome bright.
          if (mat.kind === 'chrome') rough = Math.max(rough, 0.3);
          else if (mat.kind === 'trim') { rough = Math.max(rough, 0.82); metal = 0; }
          else if (mat.kind === 'interior') { rough = Math.max(rough, 0.85); metal = 0; }
          else if (mat.kind === 'decal') { rough = Math.max(rough, 0.68); metal = 0; }
          else if (mat.kind === 'secondary') rough = Math.max(rough, 0.5);
          else if (mat.kind === 'plush') { rough = Math.max(rough, 0.9); metal = 0; }
          dirtResp = Math.min(dirtResp, 0.12);
        }
      }
      if (mat.kind === 'glass') {
        const slot = this.allocSlot(modelM, [col[0], col[1], col[2], alpha], [rough, metal, emis, 0], [0, 0, 1, 0]);
        out.glass.push({ mesh: gp.mesh, slot });
      } else {
        const slot = this.allocSlot(modelM, [col[0], col[1], col[2], 1], [rough, metal, emis, dirtResp], [clearcoat, lamp, part.cabin ? 2 : 1, cockpit ? 1 : 0]);
        out.opaque.push({ mesh: gp.mesh, slot });
      }
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Main render
  // -------------------------------------------------------------------------
  render(frame: RenderFrame) {
    if (!this.ready || !this.world) return;
    const device = this.device;
    this.ensureShadow();
    this.ensureTargets();
    this.ensureFinalizeBG();
    const world = this.world;
    const quality = this.quality;
    const cam = frame.camera;
    const env = frame.env;
    const sunDir = v3norm(env.sunDir);
    const useSSR = quality.ssr;
    this.useSSR = useSSR;
    const cascadeCount = quality.cascades;

    // ---- cascades ----
    const casc = computeCascades(cam, sunDir, cascadeCount, this.quality.shadowRes, frame.aspect);

    // ---- object slots ----
    this.slotCount = 0;
    const ident = this.identity;
    const slotTerrain = this.allocSlot(ident, [1, 1, 1, 1], [0.9, 0, 0, 0], [0, 0, 0, 0]);
    const slotRoad = this.allocSlot(ident, [1, 1, 1, 1], [0.8, 0, 0, 0], [0, 0, 0, 0]);
    const slotProps = this.allocSlot(ident, [1, 1, 1, 1], [0, 0, 0, 0], [0.35, 0, 0, 0]);
    const slotBanner = this.allocSlot(ident, [1, 1, 1, 1], [0.62, 0, 0, 0], [0, 0, 0, 0]);
    for (const inst of world.instances) {
      const wind = inst.set.kind === 'grass' ? 0.42 : inst.set.kind === 'pine' ? 0.85 : inst.set.kind === 'birch' ? 0.95 : 0.1;
      inst.slot = this.allocSlot(ident, [1, 1, 1, 1], [0.8, 0, 0, 0], [wind, 0, 0, 0]);
    }
    const carDraws: { opaque: Draw[]; glass: Draw[]; windshield: Draw[]; ghost: Draw[] } = { opaque: [], glass: [], windshield: [], ghost: [] };
    if (frame.car) {
      const d = this.buildCarDraws(frame.car, false, !!frame.interiorView);
      carDraws.opaque = d.opaque; carDraws.glass = d.glass; carDraws.windshield = d.windshield;
    }
    if (frame.ghost) {
      const d = this.buildCarDraws(frame.ghost, true);
      carDraws.ghost = d.ghost;
    }
    const slotSnow = this.allocSlot(ident, [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]);
    const slotDust = this.allocSlot(ident, [1, 1, 1, 1], [0, 0, 0, 0], [1, 0, 0, 0]);
    const slotRain = this.allocSlot(ident, [1, 1, 1, 1], [0, 0, 0, 0], [2, 0, 0, 0]);
    const slotCrowd = this.allocSlot(ident, [1, 1, 1, 1], [0.8, 0, 0, 0], [1, 0, 0, 0]);

    // Interior rear-view mirror (cockpit only): rear-view camera + glass/bezel/stem slots.
    let mirrorCam: CameraState | null = null;
    let mirrorSlots: { bezel: number; glass: number; stem: number } | null = null;
    if (frame.mirror && frame.car && this.mirrorMeshes) {
      mirrorCam = buildMirrorCamera(frame.car, frame.mirror.anchor, MIRROR_ASPECT);
      const q = frame.car.q, p = frame.car.p;
      const centerW = v3add(p, quatRotate(q, frame.mirror.anchor));
      const eyeW = v3add(p, quatRotate(q, frame.mirror.eye));
      const nAxis = v3norm(v3sub(eyeW, centerW));
      const upCar = quatRotate(q, [0, 1, 0]);
      const yAxis = v3norm(v3sub(upCar, v3mul(nAxis, v3dot(upCar, nAxis))));
      const xAxis = v3norm(v3cross(yAxis, nAxis));
      const mirrorM = m4basis(xAxis, yAxis, nAxis, centerW);
      mirrorSlots = {
        bezel: this.allocSlot(mirrorM, [1, 1, 1, 1], [0, 0, 0, 0], [0, MIRROR_BEZEL_W / MIRROR_BEZEL_H, 0, 0]),
        glass: this.allocSlot(mirrorM, [1, 1, 1, 1], [0, 0, 0, 0], [1, MIRROR_GLASS_W / MIRROR_GLASS_H, 0, 0]),
        stem: this.allocSlot(mirrorM, [1, 1, 1, 1], [0, 0, 0, 0], [2, 1, 0, 0]),
      };
    }

    // ---- particles ----
    const pCount = frame.photo?.hideCar ? 0 : frame.particles.pack(this.particleData, cam.pos);
    if (pCount > 0) device.queue.writeBuffer(this.particleBuffer, 0, this.particleData as any, 0, pCount * 8);
    // ---- tyre marks ----
    this.skidCount = 0;
    if (frame.skid && frame.skid.count > 0) {
      const n = Math.min(SKID_MAX_SEGMENTS, frame.skid.count);
      device.queue.writeBuffer(this.skidBuffer, 0, frame.skid.data as any, 0, n * 4 * SKID_FLOATS_PER_VERTEX);
      this.skidCount = n;
    }

    // ---- uniforms ----
    const F = this.frameData;
    F.set(cam.viewProj, 0);
    F.set(cam.invViewProj, 16);
    F[32] = cam.pos[0]; F[33] = cam.pos[1]; F[34] = cam.pos[2]; F[35] = frame.time;
    F[36] = cam.right[0]; F[37] = cam.right[1]; F[38] = cam.right[2]; F[39] = Math.tan(cam.fovY / 2);
    F[40] = cam.up[0]; F[41] = cam.up[1]; F[42] = cam.up[2]; F[43] = frame.aspect;
    F[44] = cam.forward[0]; F[45] = cam.forward[1]; F[46] = cam.forward[2]; F[47] = cam.near;
    F[48] = sunDir[0]; F[49] = sunDir[1]; F[50] = sunDir[2]; F[51] = cam.far;
    F[52] = env.sunColor[0] * env.sunIntensity; F[53] = env.sunColor[1] * env.sunIntensity; F[54] = env.sunColor[2] * env.sunIntensity; F[55] = env.exposure;
    F[56] = env.skyZenith[0]; F[57] = env.skyZenith[1]; F[58] = env.skyZenith[2]; F[59] = env.cloudCoverage;
    F[60] = env.skyHorizon[0]; F[61] = env.skyHorizon[1]; F[62] = env.skyHorizon[2]; F[63] = env.cloudSharpness;
    F[64] = env.skyGround[0]; F[65] = env.skyGround[1]; F[66] = env.skyGround[2]; F[67] = env.stars;
    F[68] = env.sunGlow[0]; F[69] = env.sunGlow[1]; F[70] = env.sunGlow[2]; F[71] = env.warmth;
    F[72] = env.fogColor[0]; F[73] = env.fogColor[1]; F[74] = env.fogColor[2]; F[75] = env.fogDensity * (1 + (frame.mist ?? 0) * 0.30);
    F[76] = env.fogHeightFalloff; F[77] = env.fogBaseHeight; F[78] = env.snowCover; F[79] = env.dustMotes;
    F[80] = env.ambientSky[0]; F[81] = env.ambientSky[1]; F[82] = env.ambientSky[2]; F[83] = env.saturation;
    F[84] = env.ambientGround[0]; F[85] = env.ambientGround[1]; F[86] = env.ambientGround[2]; F[87] = env.contrast;
    F.set(casc.mats[0], 88); F.set(casc.mats[1], 104); F.set(casc.mats[2], 120);
    F[136] = casc.splits[0]; F[137] = casc.splits[1]; F[138] = casc.splits[2]; F[139] = 1 / this.shadowRes;
    F[140] = 0.055; F[141] = 1; F[142] = cascadeCount; F[143] = 1.15;
    F[144] = this.internalW; F[145] = this.internalH; F[146] = 1 / this.internalW; F[147] = 1 / this.internalH;
    F[148] = TYPE_ID[frame.stage.id] ?? 0; F[149] = Math.min(1, env.wetness + (frame.rain ?? 0) * 0.14); F[150] = frame.stage.icePatches; F[151] = frame.snowLineY;
    F[152] = frame.startS; F[153] = frame.finishS; F[154] = env.snowfall; F[155] = frame.headlights ? 1 : 0;
    const cp = frame.car?.p ?? cam.pos;
    F[156] = cp[0]; F[157] = cp[1]; F[158] = cp[2]; F[159] = frame.dirt;
    F[160] = frame.noSpeedBlur ? 0 : frame.speedNorm; F[161] = frame.braking; F[162] = frame.stageTime; F[163] = frame.night ? 1 : 0;
    for (let i = 0; i < 6; i++) {
      const L = frame.lights[i];
      const base = 164 + i * 4;
      if (L && L.type > 0) {
        F[base] = L.pos[0]; F[base + 1] = L.pos[1]; F[base + 2] = L.pos[2]; F[base + 3] = L.range;
        F[188 + i * 4] = L.color[0]; F[188 + i * 4 + 1] = L.color[1]; F[188 + i * 4 + 2] = L.color[2]; F[188 + i * 4 + 3] = L.intensity;
        F[212 + i * 4] = L.dir[0]; F[212 + i * 4 + 1] = L.dir[1]; F[212 + i * 4 + 2] = L.dir[2]; F[212 + i * 4 + 3] = L.type;
      } else {
        F[212 + i * 4 + 3] = 0;
      }
    }
    // Cockpit windscreen effects: up to three impacts (local x, y, strength, seed)
    // in the spare frame-uniform tail, plus an enabled flag (dirt comes from carPosDirt.w).
    const wImpacts = frame.interiorView && frame.windshield ? frame.windshield : [];
    for (let i = 0; i < 3; i++) {
      const imp = wImpacts[i];
      const base = 236 + i * 4;
      if (imp) { F[base] = imp.x; F[base + 1] = imp.y; F[base + 2] = imp.strength; F[base + 3] = imp.seed; }
      else { F[base] = 0; F[base + 1] = 0; F[base + 2] = 0; F[base + 3] = 0; }
    }
    F[248] = frame.windshieldFx === false ? 0 : 1; F[249] = 0; F[250] = 0; F[251] = 0;
    // Automatic wipers: geometry for the shader's cleared-arc mask + current signed
    // sweep angles (mesh rotation uses the same angles) and rain/wipeAge state.
    const wGeom = frame.car ? this.carModels.get(frame.car.modelId)?.wiperGeom ?? null : null;
    const wState = frame.wipers;
    for (let i = 0; i < 2; i++) {
      const g = wGeom?.[i];
      const gb = 252 + i * 4, sb = 260 + i * 4;
      if (g) {
        F[gb] = g.pivot[0]; F[gb + 1] = g.pivot[1]; F[gb + 2] = g.restDir[0]; F[gb + 3] = g.restDir[1];
        F[sb] = g.length; F[sb + 1] = wState?.angles?.[i] ?? 0; F[sb + 2] = wState?.maxSweeps?.[i] ?? 0; F[sb + 3] = 0.026;
      } else {
        F[gb] = 0; F[gb + 1] = 0; F[gb + 2] = 0; F[gb + 3] = 1;
        F[sb] = 0.1; F[sb + 1] = 0; F[sb + 2] = 0; F[sb + 3] = 0.026;
      }
    }
    F[268] = frame.rain ?? 0; F[269] = wState?.wipeAge ?? 0; F[270] = 0; F[271] = 0;
    // Tunnel interior mask: four centreline points in the frame tail (272..287).
    F.fill(0, 272, 288);
    if (frame.tunnel) {
      for (let i = 0; i < 4; i++) {
        const p = frame.tunnel.points[i];
        F[272 + i * 4] = p[0]; F[272 + i * 4 + 1] = p[1]; F[272 + i * 4 + 2] = p[2];
      }
      F[275] = frame.tunnel.startS; F[279] = frame.tunnel.endS;
      F[283] = frame.tunnel.radius; F[287] = 1;
    } else {
      F[283] = 1; F[287] = 0;
    }
    device.queue.writeBuffer(this.frameBuffer, 0, F as any, 0, FRAME_FLOATS);
    if (mirrorCam) {
      // Rear-view frame: own camera matrices/size, shadows disabled (reuses the main shadow
      // texture binding with sunShadow() returning 1). Everything else matches the main frame.
      const Fm = this.mirrorFrameData;
      Fm.set(F);
      Fm.set(mirrorCam.viewProj, 0); Fm.set(mirrorCam.invViewProj, 16);
      Fm[32] = mirrorCam.pos[0]; Fm[33] = mirrorCam.pos[1]; Fm[34] = mirrorCam.pos[2];
      Fm[36] = mirrorCam.right[0]; Fm[37] = mirrorCam.right[1]; Fm[38] = mirrorCam.right[2]; Fm[39] = Math.tan(mirrorCam.fovY / 2);
      Fm[40] = mirrorCam.up[0]; Fm[41] = mirrorCam.up[1]; Fm[42] = mirrorCam.up[2]; Fm[43] = MIRROR_ASPECT;
      Fm[44] = mirrorCam.forward[0]; Fm[45] = mirrorCam.forward[1]; Fm[46] = mirrorCam.forward[2]; Fm[47] = mirrorCam.near;
      Fm[51] = mirrorCam.far;
      Fm[140] = 0.055; Fm[141] = 0; Fm[142] = cascadeCount; Fm[143] = 1.15;
      Fm[144] = MIRROR_W; Fm[145] = MIRROR_H; Fm[146] = 1 / MIRROR_W; Fm[147] = 1 / MIRROR_H;
      device.queue.writeBuffer(this.mirrorFrameBuffer, 0, Fm as any, 0, FRAME_FLOATS);
    }
    device.queue.writeBuffer(this.objectBuffer, 0, this.objectData as any, 0, Math.max(1, this.slotCount) * SLOT_FLOATS);
    const shadowFrameData = this.shadowFrameData;
    for (let c = 0; c < cascadeCount; c++) {
      shadowFrameData.set(casc.mats[c], 0);
      shadowFrameData[16] = 0; shadowFrameData[17] = 0; shadowFrameData[18] = 0; shadowFrameData[19] = frame.time;
      device.queue.writeBuffer(this.shadowFrameBuffers[c], 0, shadowFrameData as any, 0, 20);
    }

    const enc = device.createCommandEncoder({ label: 'frame' });

    // ---- shadow passes ----
    for (let c = 0; c < cascadeCount; c++) {
      const pass = enc.beginRenderPass({
        label: `shadow-${c}`,
        colorAttachments: [],
        depthStencilAttachment: {
          view: this.shadowLayerViews[c], depthClearValue: 1.0, depthLoadOp: 'clear', depthStoreOp: 'store',
        },
      });
      pass.setBindGroup(0, this.bg0Shadow[c]);
      // terrain, road, banners
      pass.setPipeline(this.pShadowStatic);
      const drawStatic = (mesh: GPUMesh, slot: number) => {
        pass.setBindGroup(1, this.bgObj, [slot]);
        pass.setVertexBuffer(0, mesh.vb);
        pass.setIndexBuffer(mesh.ib, 'uint32');
        pass.drawIndexed(mesh.indexCount);
      };
      drawStatic(world.terrain, slotTerrain);
      drawStatic(world.road, slotRoad);
      drawStatic(world.banners, slotBanner);
      // static props
      pass.setPipeline(this.pShadowProp);
      drawStatic(world.props, slotProps);
      // instanced trees / rocks
      if (quality.shadowTrees) {
        pass.setPipeline(this.pShadowPropInst);
        for (const inst of world.instances) {
          if (!inst.set.castShadow) continue;
          pass.setBindGroup(1, this.bgObj, [inst.slot]);
          pass.setVertexBuffer(0, inst.unit.vb);
          pass.setVertexBuffer(1, inst.gpu.vb);
          pass.setIndexBuffer(inst.unit.ib, 'uint32');
          pass.drawIndexed(inst.unit.indexCount, inst.gpu.count);
        }
      }
      // car body
      pass.setPipeline(this.pShadowCar);
      if (frame.car) {
        const gpu = this.carModels.get(frame.car.modelId);
        if (gpu) {
          for (let i = 0; i < carDraws.opaque.length; i++) {
            const d = carDraws.opaque[i];
            pass.setBindGroup(1, this.bgObj, [d.slot]);
            pass.setVertexBuffer(0, d.mesh.vb);
            pass.setIndexBuffer(d.mesh.ib, 'uint32');
            pass.drawIndexed(d.mesh.indexCount);
          }
        }
      }
      pass.end();
    }

    const snowCount = Math.min(1500, Math.floor(1500 * frame.weatherSnow));
    const dustCount = Math.min(200, Math.floor(200 * frame.weatherDust));
    const rainCount = Math.min(1600, Math.floor(1600 * (frame.weatherRain ?? 0)));

    const sceneSlots = { terrain: slotTerrain, road: slotRoad, props: slotProps, banner: slotBanner, crowd: slotCrowd, snow: slotSnow, dust: slotDust, rain: slotRain };

    // ---- interior mirror rear-view scene pass (before the main pass; glass samples it) ----
    if (mirrorCam && this.mirrorViews) {
      const mp = enc.beginRenderPass({
        label: 'mirror-scene',
        colorAttachments: [
          { view: this.mirrorViews.color, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' },
          { view: this.mirrorViews.aux, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' },
        ],
        depthStencilAttachment: { view: this.mirrorViews.depth, depthClearValue: 1.0, depthLoadOp: 'clear', depthStoreOp: 'store' },
      });
      mp.setBindGroup(0, this.bg0Mirror);
      // Ghost and weather remain visible; the player's own car, glass and particles are skipped.
      this.recordScene(mp, frame, world, carDraws, sceneSlots, mirrorSlots, pCount, snowCount, dustCount, rainCount, true);
      mp.end();
    }

    // ---- main scene pass ----
    const scenePass = enc.beginRenderPass({
      label: 'scene',
      colorAttachments: [
        { view: this.views.sceneColor, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' },
        { view: this.views.aux, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' },
      ],
      depthStencilAttachment: { view: this.views.depth, depthClearValue: 1.0, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    scenePass.setBindGroup(0, this.bg0);
    this.recordScene(scenePass, frame, world, carDraws, sceneSlots, mirrorSlots, pCount, snowCount, dustCount, rainCount, false);
    scenePass.end();

    // ---- SSR ----
    if (useSSR && this.bgSsr) {
      const pass = enc.beginRenderPass({
        label: 'ssr',
        colorAttachments: [{ view: this.views.sceneColor2, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
      });
      pass.setPipeline(this.pSsr);
      pass.setBindGroup(0, this.bg0);
      pass.setBindGroup(1, this.bgSsr);
      pass.draw(3);
      pass.end();
    }

    // ---- bloom ----
    const doBloom = quality.bloom;
    if (doBloom) {
      const runFS = (view: GPUTextureView, pipeline: GPURenderPipeline, bg1: GPUBindGroup, loadOp: GPULoadOp) => {
        const pp = enc.beginRenderPass({
          label: 'bloom', colorAttachments: [{ view, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp, storeOp: 'store' }],
        });
        pp.setPipeline(pipeline);
        pp.setBindGroup(0, this.bg0);
        pp.setBindGroup(1, bg1);
        pp.draw(3);
        pp.end();
      };
      runFS(this.views.bloom[0], this.pBloomExtract, this.bgExtract[useSSR ? 1 : 0]!, 'clear');
      for (let i = 0; i < 3; i++) runFS(this.views.bloom[i + 1], this.pBloomDown, this.bgBloomDown[i], 'clear');
      for (let i = 2; i >= 0; i--) runFS(this.views.bloom[i], this.pBloomUp, this.bgBloomUp[i], 'load');
    }

    // ---- composite (racing/menus) or photo resolve (Photo Mode) ----
    {
      const photo = frame.photo ?? null;
      if (photo) {
        // Project the world travel direction into screen space; the shader uses
        // it to streak the background while keeping the driven line sharp.
        const dir = v3norm(photo.motion) as V3;
        let px = v3dot(dir, cam.right);
        let py = -v3dot(dir, cam.up);
        const pl = Math.hypot(px, py);
        if (pl < 0.04) { px = 1; py = 0; } else { px /= pl; py /= pl; }
        const P = this.photoData;
        P[0] = photo.exposureEv; P[1] = photo.filter; P[2] = photo.dof ? photo.dofStrength : 0; P[3] = 0;
        P[4] = photo.focusDist; P[5] = photo.subjectDist; P[6] = px; P[7] = py;
        P[8] = photo.shutter; P[9] = photo.speed; P[10] = 0; P[11] = 0;
        device.queue.writeBuffer(this.photoBuffer, 0, P as any, 0, 12);
      }
      const pass = enc.beginRenderPass({
        label: photo ? 'photo-resolve' : 'composite',
        colorAttachments: [{ view: this.views.ldr, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
      });
      pass.setPipeline(photo ? this.pPhoto : this.pComposite);
      pass.setBindGroup(0, this.bg0);
      pass.setBindGroup(1, photo ? this.bgPhoto[useSSR ? 1 : 0]! : this.bgComposite[useSSR ? 1 : 0]!);
      pass.draw(3);
      pass.end();
    }

    // ---- finalize (FXAA -> swapchain) ----
    {
      const swapView = this.context.getCurrentTexture().createView();
      const pass = enc.beginRenderPass({
        label: 'finalize', colorAttachments: [{ view: swapView, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
      });
      pass.setPipeline(this.pFinalize);
      pass.setBindGroup(0, this.bg0);
      pass.setBindGroup(1, this.bgFinalize);
      pass.draw(3);
      pass.end();
    }

    device.queue.submit([enc.finish()]);
    this.lastFrameInternal = { w: this.internalW, h: this.internalH };
  }

  /** Encode the shared opaque/transparent scene draws (used for both the main view and the mirror). */
  private recordScene(
    pass: GPURenderPassEncoder,
    frame: RenderFrame,
    world: WorldGpu,
    carDraws: { opaque: Draw[]; glass: Draw[]; windshield: Draw[]; ghost: Draw[] },
    slots: { terrain: number; road: number; props: number; banner: number; crowd: number; snow: number; dust: number; rain: number },
    mirrorSlots: { bezel: number; glass: number; stem: number } | null,
    pCount: number,
    snowCount: number,
    dustCount: number,
    rainCount: number,
    mirror: boolean,
  ) {
    // sky
    pass.setPipeline(this.pSky);
    pass.draw(3);
    // terrain
    pass.setPipeline(this.pTerrain);
    pass.setBindGroup(1, this.bgObj, [slots.terrain]);
    pass.setBindGroup(2, this.bgTerrain);
    pass.setVertexBuffer(0, world.terrain.vb); pass.setIndexBuffer(world.terrain.ib, 'uint32');
    pass.drawIndexed(world.terrain.indexCount);
    // road
    pass.setPipeline(this.pRoad);
    pass.setBindGroup(1, this.bgObj, [slots.road]);
    pass.setBindGroup(2, this.bgRoad);
    pass.setVertexBuffer(0, world.road.vb); pass.setIndexBuffer(world.road.ib, 'uint32');
    pass.drawIndexed(world.road.indexCount);
    // tyre marks sit just above the road surface
    if (this.skidCount > 0) {
      pass.setPipeline(this.pSkid);
      pass.setVertexBuffer(0, this.skidBuffer);
      pass.setIndexBuffer(this.skidIndexBuffer, 'uint32');
      pass.drawIndexed(this.skidCount * 6);
    }
    // static props
    pass.setPipeline(this.pPropStatic);
    pass.setBindGroup(1, this.bgObj, [slots.props]);
    pass.setVertexBuffer(0, world.props.vb); pass.setIndexBuffer(world.props.ib, 'uint32');
    pass.drawIndexed(world.props.indexCount);
    // instanced nature
    pass.setPipeline(this.pPropInst);
    for (const inst of world.instances) {
      pass.setBindGroup(1, this.bgObj, [inst.slot]);
      pass.setVertexBuffer(0, inst.unit.vb);
      pass.setVertexBuffer(1, inst.gpu.vb);
      pass.setIndexBuffer(inst.unit.ib, 'uint32');
      pass.drawIndexed(inst.unit.indexCount, inst.gpu.count);
    }
    // gantry banners
    pass.setPipeline(this.pBanner);
    pass.setBindGroup(1, this.bgObj, [slots.banner]);
    pass.setBindGroup(2, world.bannerBG);
    pass.setVertexBuffer(0, world.banners.vb); pass.setIndexBuffer(world.banners.ib, 'uint32');
    pass.drawIndexed(world.banners.indexCount);
    // roadside spectators (at night only the start/finish public remains)
    if (world.crowd.length) {
      pass.setPipeline(this.pCrowd);
      pass.setBindGroup(1, this.bgObj, [slots.crowd]);
      for (const c of world.crowd) {
        if (!c.gpu.count || (frame.night && !c.ends)) continue;
        pass.setVertexBuffer(0, c.unit.vb);
        pass.setVertexBuffer(1, c.gpu.vb);
        pass.setIndexBuffer(c.unit.ib, 'uint32');
        pass.drawIndexed(c.unit.indexCount, c.gpu.count);
      }
    }
    if (!mirror) {
      // player car (opaque)
      pass.setPipeline(this.pCarOpaque);
      for (const d of carDraws.opaque) {
        pass.setBindGroup(1, this.bgObj, [d.slot]);
        pass.setVertexBuffer(0, d.mesh.vb); pass.setIndexBuffer(d.mesh.ib, 'uint32');
        pass.drawIndexed(d.mesh.indexCount);
      }
      // interior rear-view mirror (bezel, stem, glass)
      if (mirrorSlots && this.mirrorMeshes) {
        pass.setPipeline(this.pMirror);
        pass.setBindGroup(2, this.bgMirrorTex);
        const mm = this.mirrorMeshes;
        const drawMirrorPart = (slot: number, mesh: GPUMesh) => {
          pass.setBindGroup(1, this.bgObj, [slot]);
          pass.setVertexBuffer(0, mesh.vb); pass.setIndexBuffer(mesh.ib, 'uint32');
          pass.drawIndexed(mesh.indexCount);
        };
        drawMirrorPart(mirrorSlots.bezel, mm.bezel);
        drawMirrorPart(mirrorSlots.stem, mm.stem);
        drawMirrorPart(mirrorSlots.glass, mm.glass);
      }
    }
    // ghost (also visible in the mirror)
    if (carDraws.ghost.length) {
      pass.setPipeline(this.pCarGhost);
      for (const d of carDraws.ghost) {
        pass.setBindGroup(1, this.bgObj, [d.slot]);
        pass.setVertexBuffer(0, d.mesh.vb); pass.setIndexBuffer(d.mesh.ib, 'uint32');
        pass.drawIndexed(d.mesh.indexCount);
      }
    }
    if (!mirror) {
      // glass
      if (carDraws.glass.length) {
        pass.setPipeline(this.pCarGlass);
        for (const d of carDraws.glass) {
          pass.setBindGroup(1, this.bgObj, [d.slot]);
          pass.setVertexBuffer(0, d.mesh.vb); pass.setIndexBuffer(d.mesh.ib, 'uint32');
          pass.drawIndexed(d.mesh.indexCount);
        }
      }
      // particles
      if (pCount > 0) {
        pass.setPipeline(this.pParticle);
        pass.setBindGroup(1, this.bgObj, [0]);
        pass.setVertexBuffer(0, this.particleBuffer);
        pass.draw(6, pCount);
      }
    }
    // ambient snow / dust motes
    if (snowCount > 0) {
      pass.setPipeline(this.pWeather);
      pass.setBindGroup(1, this.bgObj, [slots.snow]);
      pass.draw(6 * snowCount);
    }
    if (dustCount > 0) {
      pass.setPipeline(this.pWeather);
      pass.setBindGroup(1, this.bgObj, [slots.dust]);
      pass.draw(6 * dustCount);
    }
    if (rainCount > 0) {
      pass.setPipeline(this.pWeather);
      pass.setBindGroup(1, this.bgObj, [slots.rain]);
      pass.draw(6 * rainCount);
    }
    const flash = frame.night ? world.flashesEnds : world.flashes;
    if (flash && flash.count > 0) {
      pass.setPipeline(this.pFlash);
      pass.setVertexBuffer(0, flash.gpu.vb);
      pass.draw(6, flash.count);
    }
    // Cockpit windscreen: drawn last so dust/cracks sit on the glass in front of
    // weather, particles and flashes, while the opaque depth buffer still lets
    // pillars, headliner, dashboard, mirror and wipers occlude it.
    if (!mirror && carDraws.windshield.length) {
      pass.setPipeline(this.pCarWindshield);
      for (const d of carDraws.windshield) {
        pass.setBindGroup(1, this.bgObj, [d.slot]);
        pass.setVertexBuffer(0, d.mesh.vb); pass.setIndexBuffer(d.mesh.ib, 'uint32');
        pass.drawIndexed(d.mesh.indexCount);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Photo capture (read back the LDR composite of the latest rendered frame)
  // -------------------------------------------------------------------------
  async capturePNG(): Promise<Blob> {
    if (!this.ldrTex) throw new Error('Nothing rendered yet');
    const w = this.internalW, h = this.internalH;
    const bytesPerRow = alignUp(w * 4, 256);
    const buffer = this.device.createBuffer({ size: bytesPerRow * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = this.device.createCommandEncoder({ label: 'capture' });
    enc.copyTextureToBuffer({ texture: this.ldrTex }, { buffer, bytesPerRow, rowsPerImage: h }, [w, h, 1]);
    this.device.queue.submit([enc.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buffer.getMappedRange());
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const row = src.subarray(y * bytesPerRow, y * bytesPerRow + w * 4);
      img.data.set(row, y * w * 4);
    }
    ctx.putImageData(img, 0, 0);
    buffer.unmap();
    buffer.destroy();
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG encode failed')), 'image/png'));
  }

  getInfo(): RendererInfo {
    return {
      ...this.adapterInfo, webgpu: true, format: this.format,
      width: this.canvas.width, height: this.canvas.height, internalWidth: this.internalW, internalHeight: this.internalH,
      renderScale: this.renderScale, adapterFeatures: this.adapterFeatures,
    };
  }
}
