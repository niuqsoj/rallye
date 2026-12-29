// Shared game types.

export type SurfaceKind = 'tarmac' | 'gravel' | 'snow';

export interface Pacenote {
  s: number;
  num: number; // 1 (hairpin) .. 6 (fast)
  dir: -1 | 1; // -1 left, 1 right
  tightens: boolean;
  opens: boolean;
  long: boolean;
  crest: boolean;
  callAt: number; // s where HUD should show it prominently
}

export interface CarTelemetry {
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
  speed: number; // m/s forward
  speedAbs: number;
  rpm: number;
  gear: number; // -1, 1..N
  throttle: number;
  brake: number;
  steer: number; // -1..1
  handbrake: number;
  airborne: boolean;
  onRoad: boolean;
  lateral: number;
  s: number;
  sampleIndex: number;
  wheelSpin: number[]; // 4 angular speeds
  wheelSteer: number; // rad
  wheelCompression: number[]; // 4, 0..1
  wheelSlip: number[]; // 4 combined slip magnitude (0..~2)
  wheelSurface: number[]; // 0 road, 1 shoulder, 2 offroad
  wheelX: number[]; wheelY: number[]; wheelZ: number[]; // world contact centers for particles
  slipRear: number;
  slipFront: number;
  shifting: boolean;
  collision: number; // impulse magnitude accumulated this step
  landed: number;
  gLat: number;
  gLong: number;
  yawRate: number;
}
