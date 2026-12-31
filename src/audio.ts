// Fully procedural WebAudio soundtrack: engine, tyres, wind, impacts and a
// quiet ambient pad. No audio files required.
import type { StageId } from './config';
import { weatherProfile } from './wipers';

/** Stage/time-of-day ambience mix: relative wind bed, bird/cricket call rates and crowd voices. */
export interface AmbientProfile {
  wind: number;
  birds: number;
  crickets: number;
  voices: number;
}

export function ambientProfile(stage: StageId, night: boolean): AmbientProfile {
  if (night) {
    // Night is wind-led; alpine/forest keep sparse crickets, snow stays silent apart from the gale.
    return { wind: stage === 'snow' ? 0.078 : stage === 'alpine' ? 0.048 : 0.040, birds: 0, crickets: stage === 'snow' ? 0 : 0.7, voices: 1 };
  }
  if (stage === 'forest') return { wind: 0.026, birds: 1.0, crickets: 0, voices: 1 };
  if (stage === 'alpine') return { wind: 0.034, birds: 0.85, crickets: 0, voices: 1 };
  return { wind: 0.064, birds: 0.10, crickets: 0, voices: 1 };
}

export interface AudioState {
  rpm: number;
  throttle: number;
  speed: number;
  gear: number;
  surface: 'tarmac' | 'gravel' | 'snow';
  zone: number;
  slipRear: number;
  slipFront: number;
  airborne: boolean;
  braking: number;
  shifting: boolean;
  boost: number;
  paused: boolean;
  inRace: boolean;
  /** 0..1 roadside crowd proximity / excitement for the ambient cheer bed. */
  crowdLevel: number;
  /** Circuit id selects the procedural ambience palette (birds, wind, crickets). */
  stage: StageId;
  /** Night stages use wind/crickets instead of daytime birds. */
  night: boolean;
}

export class SoundEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private noiseBuffer!: AudioBuffer;
  private osc1!: OscillatorNode; private osc2!: OscillatorNode; private osc3!: OscillatorNode; private oscSub!: OscillatorNode;
  private g1!: GainNode; private g2!: GainNode; private g3!: GainNode; private gSub!: GainNode;
  private engFilter!: BiquadFilterNode; private engGain!: GainNode;
  private intakeGain!: GainNode; private intakeFilter!: BiquadFilterNode;
  private surfGain!: GainNode; private surfFilter!: BiquadFilterNode;
  private windGain!: GainNode; private windFilter!: BiquadFilterNode;
  private crowdGain!: GainNode; private crowdFilterA!: BiquadFilterNode; private crowdFilterB!: BiquadFilterNode;
  private ambWindGain!: GainNode; private ambWindFilter!: BiquadFilterNode;
  private rainGain!: GainNode; private rainFilter!: BiquadFilterNode;
  private nextBirdAt = 0; private nextYellAt = 0; private nextCricketAt = 0;
  private ambStage: StageId = 'alpine'; private ambNight = false;
  private ambCounts = { birds: 0, yells: 0, crickets: 0 };
  private turboOsc!: OscillatorNode; private turboGain!: GainNode;
  private padOscs: OscillatorNode[] = []; private padGain!: GainNode; private padFilter!: BiquadFilterNode;
  private musicTimer: number | null = null;
  private chordIndex = 0;
  private nextChordAt = 0;
  ready = false;
  muted = false;
  private volMaster = 0.8; private volSfx = 0.85; private volMusic = 0.42;
  private lastShift = 0;

  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      const ctx: AudioContext = new AC();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.008; comp.release.value = 0.2;
      comp.connect(ctx.destination);
      this.master = ctx.createGain(); this.master.gain.value = this.volMaster; this.master.connect(comp);
      this.sfx = ctx.createGain(); this.sfx.gain.value = this.volSfx; this.sfx.connect(this.master);
      this.music = ctx.createGain(); this.music.gain.value = this.volMusic; this.music.connect(this.master);

      // pink-ish noise buffer
      const len = Math.floor(ctx.sampleRate * 2);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.04 * w) / 1.04;
        data[i] = w * 0.55 + last * 2.2;
      }
      this.noiseBuffer = buf;

      // ---- engine ----
      this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 700; this.engFilter.Q.value = 1.2;
      this.engGain = ctx.createGain(); this.engGain.gain.value = 0.0001;
      this.engFilter.connect(this.engGain); this.engGain.connect(this.sfx);
      const mkOsc = (type: OscillatorType, g: number) => {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = 60;
        const gn = ctx.createGain(); gn.gain.value = g; o.connect(gn); gn.connect(this.engFilter); o.start(); return { o, gn };
      };
      const a = mkOsc('sawtooth', 0.5); this.osc1 = a.o; this.g1 = a.gn;
      const b = mkOsc('square', 0.22); this.osc2 = b.o; this.g2 = b.gn; this.osc2.detune.value = 7;
      const c = mkOsc('sawtooth', 0.18); this.osc3 = c.o; this.g3 = c.gn; this.osc3.detune.value = -11;
      this.oscSub = ctx.createOscillator(); this.oscSub.type = 'sine'; this.oscSub.frequency.value = 35;
      this.gSub = ctx.createGain(); this.gSub.gain.value = 0.4; this.oscSub.connect(this.gSub); this.gSub.connect(this.engGain); this.oscSub.start();

      // intake / exhaust growl
      const intake = ctx.createBufferSource(); intake.buffer = buf; intake.loop = true;
      this.intakeFilter = ctx.createBiquadFilter(); this.intakeFilter.type = 'bandpass'; this.intakeFilter.frequency.value = 240; this.intakeFilter.Q.value = 1.1;
      this.intakeGain = ctx.createGain(); this.intakeGain.gain.value = 0.0001;
      intake.connect(this.intakeFilter); this.intakeFilter.connect(this.intakeGain); this.intakeGain.connect(this.sfx); intake.start();

      // ---- tyre / surface noise ----
      const surf = ctx.createBufferSource(); surf.buffer = buf; surf.loop = true;
      this.surfFilter = ctx.createBiquadFilter(); this.surfFilter.type = 'bandpass'; this.surfFilter.frequency.value = 1100; this.surfFilter.Q.value = 0.65;
      this.surfGain = ctx.createGain(); this.surfGain.gain.value = 0.0001;
      surf.connect(this.surfFilter); this.surfFilter.connect(this.surfGain); this.surfGain.connect(this.sfx); surf.start();

      // ---- wind ----
      const wind = ctx.createBufferSource(); wind.buffer = buf; wind.loop = true; wind.playbackRate.value = 0.7;
      this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'lowpass'; this.windFilter.frequency.value = 400; this.windFilter.Q.value = 0.4;
      this.windGain = ctx.createGain(); this.windGain.gain.value = 0.0001;
      wind.connect(this.windFilter); this.windFilter.connect(this.windGain); this.windGain.connect(this.sfx); wind.start();

      // ---- roadside crowd ambience (two band-limited noise layers) ----
      this.crowdGain = ctx.createGain(); this.crowdGain.gain.value = 0.0001;
      this.crowdGain.connect(this.sfx);
      this.crowdFilterA = ctx.createBiquadFilter(); this.crowdFilterA.type = 'bandpass'; this.crowdFilterA.frequency.value = 520; this.crowdFilterA.Q.value = 0.55;
      this.crowdFilterB = ctx.createBiquadFilter(); this.crowdFilterB.type = 'bandpass'; this.crowdFilterB.frequency.value = 1250; this.crowdFilterB.Q.value = 0.7;
      const crowdSrcA = ctx.createBufferSource(); crowdSrcA.buffer = buf; crowdSrcA.loop = true; crowdSrcA.playbackRate.value = 0.84;
      const crowdSrcB = ctx.createBufferSource(); crowdSrcB.buffer = buf; crowdSrcB.loop = true; crowdSrcB.playbackRate.value = 1.31;
      const cgA = ctx.createGain(); cgA.gain.value = 0.58;
      const cgB = ctx.createGain(); cgB.gain.value = 0.42;
      crowdSrcA.connect(this.crowdFilterA); this.crowdFilterA.connect(cgA); cgA.connect(this.crowdGain);
      crowdSrcB.connect(this.crowdFilterB); this.crowdFilterB.connect(cgB); cgB.connect(this.crowdGain);
      crowdSrcA.start(); crowdSrcB.start();

      // ---- environmental wind bed (distinct from speed-dependent wind) ----
      const ambWind = ctx.createBufferSource(); ambWind.buffer = buf; ambWind.loop = true; ambWind.playbackRate.value = 0.52;
      this.ambWindFilter = ctx.createBiquadFilter(); this.ambWindFilter.type = 'bandpass'; this.ambWindFilter.frequency.value = 480; this.ambWindFilter.Q.value = 0.42;
      this.ambWindGain = ctx.createGain(); this.ambWindGain.gain.value = 0.0001;
      ambWind.connect(this.ambWindFilter); this.ambWindFilter.connect(this.ambWindGain); this.ambWindGain.connect(this.sfx); ambWind.start();

      // ---- light-rain hiss (forest rain, silent on dry/snow stages) ----
      const rain = ctx.createBufferSource(); rain.buffer = buf; rain.loop = true; rain.playbackRate.value = 1.35;
      this.rainFilter = ctx.createBiquadFilter(); this.rainFilter.type = 'bandpass'; this.rainFilter.frequency.value = 1750; this.rainFilter.Q.value = 0.42;
      this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0.0001;
      rain.connect(this.rainFilter); this.rainFilter.connect(this.rainGain); this.rainGain.connect(this.sfx); rain.start();

      // ---- turbo whistle ----
      this.turboOsc = ctx.createOscillator(); this.turboOsc.type = 'sine'; this.turboOsc.frequency.value = 2000;
      this.turboGain = ctx.createGain(); this.turboGain.gain.value = 0.0001;
      this.turboOsc.connect(this.turboGain); this.turboGain.connect(this.sfx); this.turboOsc.start();

      // ---- ambient music pad ----
      this.padFilter = ctx.createBiquadFilter(); this.padFilter.type = 'lowpass'; this.padFilter.frequency.value = 900; this.padFilter.Q.value = 0.8;
      this.padGain = ctx.createGain(); this.padGain.gain.value = 0.16;
      this.padFilter.connect(this.padGain); this.padGain.connect(this.music);
      for (let i = 0; i < 4; i++) {
        const o = ctx.createOscillator(); o.type = i === 0 ? 'sine' : 'triangle'; o.frequency.value = [110, 164.8, 220, 329.6][i];
        const g = ctx.createGain(); g.gain.value = [0.5, 0.25, 0.2, 0.12][i];
        if (i === 3) o.detune.value = 6;
        o.connect(g); g.connect(this.padFilter); o.start();
        this.padOscs.push(o);
      }
      this.nextChordAt = ctx.currentTime + 0.1;
      this.musicTimer = window.setInterval(() => this.tickMusic(), 500);
      this.ready = true;
    } catch (e) {
      console.warn('[rallye] Audio unavailable:', e);
    }
  }

  async resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* needs gesture */ }
    }
  }

  setVolumes(master: number, sfx: number, music: number) {
    this.volMaster = master; this.volSfx = sfx; this.volMusic = music;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : master, t, 0.04);
    this.sfx.gain.setTargetAtTime(sfx, t, 0.04);
    this.music.gain.setTargetAtTime(music, t, 0.05);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volMaster, this.ctx.currentTime, 0.03);
  }

  private tickMusic() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (t < this.nextChordAt) return;
    this.nextChordAt = t + 7.5;
    // Dm9 → Bbmaj7 → Fmaj7 → C(add9), low and unobtrusive.
    const chords = [
      [73.42, 110.0, 174.61, 261.63],
      [58.27, 87.31, 146.83, 220.0],
      [87.31, 130.81, 164.81, 246.94],
      [65.41, 98.0, 130.81, 196.0],
    ];
    const ch = chords[this.chordIndex % chords.length];
    this.chordIndex++;
    for (let i = 0; i < this.padOscs.length; i++) {
      this.padOscs[i].frequency.setTargetAtTime(ch[i], t, 0.8);
    }
    this.padFilter.frequency.setTargetAtTime(750 + (this.chordIndex % 2) * 260, t, 1.2);
  }

  update(s: AudioState) {
    if (!this.ctx || !this.ready) return;
    const t = this.ctx.currentTime;
    const st = 0.035;
    const set = (p: AudioParam, v: number, tc = st) => p.setTargetAtTime(Math.max(0.0001, v), t, tc);
    const rpm = Math.max(700, s.rpm);
    const firing = Math.max(24, Math.min(320, (rpm / 60) * 2.0));
    const speedN = Math.min(1.4, s.speed / 40);
    const load = Math.max(0, Math.min(1, s.throttle));

    // engine oscillators
    set(this.osc1.frequency, firing, 0.025);
    set(this.osc2.frequency, firing * 2.005, 0.025);
    set(this.osc3.frequency, firing * 0.5, 0.03);
    set(this.oscSub.frequency, firing * 0.5, 0.03);
    set(this.engFilter.frequency, 380 + load * 1900 + rpm * 0.34, 0.04);
    const idle = rpm < 1150 ? 1 : 0;
    const engVol = s.airborne ? (0.035 + load * 0.09) : (0.055 + load * 0.105 + rpm / 7400 * 0.045);
    set(this.engGain.gain, s.paused ? 0.02 : engVol * (idle ? 0.75 : 1), 0.05);
    // square layer carries the upper harmonics; reduce it with load for a warmer tone
    set(this.g2.gain, 0.22 - load * 0.1 + Math.min(0.12, rpm / 20000), 0.06);
    // exhaust/intake pulse noise
    set(this.intakeFilter.frequency, Math.min(1800, 130 + firing * 5.2), 0.04);
    set(this.intakeGain.gain, s.paused ? 0.005 : 0.02 + load * 0.085 + (rpm > 3000 ? 0.018 : 0), 0.05);

    // tyres / surface
    const rough = s.surface === 'tarmac' ? 0.8 : s.surface === 'gravel' ? 0.65 : 0.45;
    const offroad = s.zone > 0 ? 1.45 : 1.0;
    const slip = Math.min(2.2, Math.max(s.slipRear, s.slipFront * 0.85));
    const surfaceBaseHz = s.surface === 'tarmac' ? 1550 + speedN * 650 : s.surface === 'gravel' ? 620 + speedN * 280 : 340 + speedN * 140;
    set(this.surfFilter.frequency, surfaceBaseHz + (offroad > 1 ? 350 : 0), 0.08);
    set(this.surfFilter.Q, offroad > 1 ? 0.45 : 0.8, 0.1);
    if (!s.airborne) {
      const surfVol = Math.min(0.24, (speedN * 0.045 + (Math.min(1.6, s.speed / 18) * 0.035)) * rough * offroad + Math.min(0.22, Math.max(0, slip - 0.4) * 0.09) * (offroad > 1 ? 1.5 : 1));
      set(this.surfGain.gain, s.paused ? 0.002 : surfVol, 0.06);
    } else set(this.surfGain.gain, 0.0001, 0.08);

    // wind
    set(this.windFilter.frequency, 260 + speedN * 900, 0.1);
    set(this.windGain.gain, s.paused ? 0.004 : Math.pow(Math.min(1, speedN), 2.0) * 0.12, 0.08);

    // crowd ambience swells near barriers, start and finish
    const crowd = Math.max(0, Math.min(1, s.crowdLevel || 0));
    const crowdVol = s.paused ? 0.0001 : (crowd > 0.01 ? 0.035 + crowd * 0.135 : 0.0001);
    set(this.crowdGain.gain, crowdVol, 0.18);
    set(this.crowdFilterA.frequency, 500 + crowd * 360, 0.15);
    set(this.crowdFilterB.frequency, 1050 + crowd * 900, 0.15);

    // environmental ambience: stage/time palette drives a slow gusting wind bed;
    // bird/cricket calls and crowd yells are scheduled below while driving.
    this.ambStage = s.stage;
    this.ambNight = !!s.night;
    const prof = ambientProfile(s.stage, s.night);
    const wx = weatherProfile(s.stage, s.night);
    const gust = 0.64 + 0.22 * Math.sin(t * 0.43 + (s.stage === 'snow' ? 1.7 : s.stage === 'forest' ? 0.9 : 0.2)) + 0.13 * Math.sin(t * 1.27 + 2.1);
    set(this.ambWindFilter.frequency, (s.stage === 'snow' ? 430 : s.stage === 'alpine' ? 520 : 360) + gust * 170 + Math.min(1, speedN) * 190, 0.3);
    set(this.ambWindGain.gain, s.paused ? 0.0001 : prof.wind * gust + Math.min(1, speedN) * 0.018, 0.28);
    set(this.rainFilter.frequency, 1500 + Math.min(1, speedN) * 700 + wx.rain * 260, 0.2);
    set(this.rainGain.gain, s.paused ? 0.0001 : wx.rain * (0.040 + Math.min(1, speedN) * 0.022), 0.25);

    // turbo
    set(this.turboOsc.frequency, 1500 + s.boost * 2500 + rpm * 0.12, 0.05);
    set(this.turboGain.gain, s.paused ? 0.0001 : s.boost * load * 0.016, 0.06);

    if (!s.inRace) {
      set(this.engGain.gain, 0.0001, 0.2); set(this.intakeGain.gain, 0.0001, 0.2); set(this.surfGain.gain, 0.0001, 0.2);
      set(this.windGain.gain, 0.0001, 0.2); set(this.turboGain.gain, 0.0001, 0.2); set(this.crowdGain.gain, 0.0001, 0.2);
      set(this.ambWindGain.gain, 0.0001, 0.2); set(this.rainGain.gain, 0.0001, 0.2);
      this.nextBirdAt = 0; this.nextCricketAt = 0; this.nextYellAt = 0;
      set(this.music.gain, this.volMusic, 0.4);
      set(this.sfx.gain, this.volSfx, 0.08);
      return;
    }
    // music ducking while driving
    set(this.music.gain, this.volMusic * (s.inRace ? 0.55 : 1.0), 0.4);
    if (s.paused) set(this.sfx.gain, this.volSfx * 0.18, 0.12);
    else set(this.sfx.gain, this.volSfx, 0.08);
    if (!s.paused && this.ctx.state === 'running') this.scheduleAmbient(t, prof, crowd);
    this.lastShift = t;
  }

  private panTo(node: AudioNode, pan: number) {
    if (!this.ctx) return;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p); p.connect(this.sfx);
    } else node.connect(this.sfx);
  }

  /** One distant bird phrase: 2-4 short rising/falling sine/triangle notes. */
  private birdCall(t0: number, pan: number, bright: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const notes = 2 + Math.floor(Math.random() * 3);
    const base = 2300 + Math.random() * 1750;
    const falling = Math.random() < 0.45;
    const type: OscillatorType = Math.random() < 0.6 ? 'sine' : 'triangle';
    let at = t0;
    for (let n = 0; n < notes; n++) {
      const dur = 0.055 + Math.random() * 0.055;
      const f0 = base * (0.92 + Math.random() * 0.18);
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(f0 * (falling ? 0.84 : 1.22), at + dur * 0.55);
      o.frequency.exponentialRampToValueAtTime(f0 * (falling ? 0.72 : 0.94), at + dur);
      const g = ctx.createGain();
      const peak = (0.032 + 0.024 * bright) * (0.72 + 0.28 * Math.random());
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g); this.panTo(g, pan);
      o.start(at); o.stop(at + dur + 0.03);
      at += dur + 0.032 + Math.random() * 0.052;
    }
  }

  /** Sparse night cricket pulse (soft 3.9-4.6 kHz trill). */
  private cricketCall(t0: number, pan: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const f = 3900 + Math.random() * 700;
    const pulses = 3 + Math.floor(Math.random() * 2);
    for (let n = 0; n < pulses; n++) {
      const at = t0 + n * 0.09;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.014, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
      o.connect(g); this.panTo(g, pan);
      o.start(at); o.stop(at + 0.05);
    }
  }

  /** Distant spectator shout: saw pair through two formant band-passes with a short pitch arc. */
  private crowdYell(t0: number, pan: number, crowd: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const dur = 0.28 + Math.random() * 0.36;
    const base = 122 + Math.random() * 145;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    for (const [o, mul] of [[o1, 1], [o2, 1.007]] as [OscillatorNode, number][]) {
      o.frequency.setValueAtTime(base * 0.9 * mul, t0);
      o.frequency.linearRampToValueAtTime(base * 1.26 * mul, t0 + 0.085);
      o.frequency.linearRampToValueAtTime(base * 0.84 * mul, t0 + dur);
    }
    const mix = ctx.createGain(); mix.gain.value = 0.42;
    o1.connect(mix); const o2g = ctx.createGain(); o2g.gain.value = 0.3; o2.connect(o2g); o2g.connect(mix);
    const formant = (freq: number, q: number, gain: number) => {
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      mix.connect(f); f.connect(g); return g;
    };
    const env = ctx.createGain();
    const peak = 0.060 * (0.35 + Math.min(1, crowd));
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(peak, t0 + 0.055);
    env.gain.setValueAtTime(peak, t0 + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    formant(560 + Math.random() * 360, 3.0, 0.9).connect(env);
    formant(1240 + Math.random() * 720, 4.4, 0.6).connect(env);
    this.panTo(env, pan);
    o1.start(t0); o2.start(t0); o1.stop(t0 + dur + 0.04); o2.stop(t0 + dur + 0.04);
  }

  /** Schedule ambient calls against the audio clock (real time; silent while paused/suspended). */
  private scheduleAmbient(t: number, prof: AmbientProfile, crowd: number) {
    if (prof.birds > 0.01) {
      if (this.nextBirdAt < t - 2 || this.nextBirdAt === 0) this.nextBirdAt = t + 0.35 + Math.random() * 0.9;
      if (t >= this.nextBirdAt) {
        this.birdCall(t + 0.02, Math.random() * 1.6 - 0.8, 0.55 + 0.45 * Math.random());
        this.ambCounts.birds++;
        this.nextBirdAt = t + (0.85 + Math.random() * 2.3) / Math.max(0.12, prof.birds);
      }
    } else this.nextBirdAt = 0;
    if (prof.crickets > 0.01) {
      if (this.nextCricketAt < t - 2 || this.nextCricketAt === 0) this.nextCricketAt = t + 0.5 + Math.random() * 1.2;
      if (t >= this.nextCricketAt) {
        this.cricketCall(t + 0.02, Math.random() * 1.6 - 0.8);
        this.ambCounts.crickets++;
        this.nextCricketAt = t + (0.9 + Math.random() * 2.1) / prof.crickets;
      }
    } else this.nextCricketAt = 0;
    if (crowd > 0.10) {
      if (this.nextYellAt < t - 2 || this.nextYellAt === 0) this.nextYellAt = t + 0.2 + Math.random() * 0.45;
      if (t >= this.nextYellAt) {
        this.crowdYell(t + 0.02, Math.random() * 1.7 - 0.85, crowd);
        this.ambCounts.yells++;
        this.nextYellAt = t + (0.30 + Math.random() * 1.05) / Math.max(0.2, crowd * prof.voices);
      }
    } else if (crowd <= 0.07) this.nextYellAt = 0;
  }

  /** Debug/verification summary of the procedural ambience (no audio device needed to read counts). */
  ambienceDebug() {
    return {
      context: this.ctx?.state ?? 'none', ready: this.ready, stage: this.ambStage, night: this.ambNight,
      profile: ambientProfile(this.ambStage, this.ambNight), counts: { ...this.ambCounts },
    };
  }

  private burst(freq: number, q: number, dur: number, gain: number, sweepTo?: number) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain(); g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.sfx);
    src.start(t); src.stop(t + dur + 0.05);
  }

  private tone(freq: number, dur: number, gain = 0.18, type: OscillatorType = 'sine', delay = 0, freqEnd?: number) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain(); g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * this.volSfx), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.sfx);
    o.start(t); o.stop(t + dur + 0.05);
  }

  shift(dir = 1) { this.burst(dir > 0 ? 1600 : 700, 1.2, 0.16, 0.11, dir > 0 ? 900 : 1500); this.tone(130, 0.07, 0.12, 'triangle', 0, 70); }
  /** Quiet wiper motor hum + blade swish, fired once per completed out-and-back sweep. */
  wiperSweep() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.burst(720, 0.85, 0.58, 0.030, 1080);
    this.tone(88, 0.52, 0.020, 'triangle', 0, 102);
  }
  boostOff() { this.burst(2400, 1.6, 0.34, 0.07, 5200); }
  impact(strength: number) {
    const s = Math.min(1, strength);
    this.tone(72, 0.26, 0.32 * s, 'sine', 0, 38);
    this.burst(240, 0.7, 0.22, 0.28 * s, 90);
  }
  landing(strength: number) {
    const s = Math.min(1, strength * 0.5);
    this.tone(88, 0.16, 0.22 * s, 'sine', 0, 45);
    this.burst(420, 0.5, 0.14, 0.2 * s);
  }
  /** Procedural crowd cheer swell (filtered-noise roar with rising formants). */
  crowdCheer(strength = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = Math.max(0, Math.min(1.5, strength));
    const dur = 1.35 + s * 0.95;
    const bases = [420, 760, 1280];
    const peaks = [0.16, 0.135, 0.085];
    for (let layer = 0; layer < 3; layer++) {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer; src.loop = true;
      src.playbackRate.value = 0.68 + layer * 0.27;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.62 + layer * 0.14;
      const base = bases[layer];
      f.frequency.setValueAtTime(base * 0.72, t);
      f.frequency.linearRampToValueAtTime(base * 1.55, t + 0.22);
      f.frequency.exponentialRampToValueAtTime(Math.max(40, base * 0.85), t + dur);
      const g = ctx.createGain();
      const peak = Math.max(0.0002, peaks[layer] * s * this.volSfx);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.16 + layer * 0.03);
      g.gain.setValueAtTime(peak, t + dur * 0.36);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.sfx);
      src.start(t); src.stop(t + dur + 0.05);
    }
  }

  beep(freq = 660, dur = 0.14, gain = 0.14) { this.tone(freq, dur, gain, 'square'); this.tone(freq * 2, dur * 0.8, gain * 0.35, 'sine'); }
  finishChime() { this.tone(660, 0.45, 0.16, 'triangle'); this.tone(880, 0.55, 0.16, 'triangle', 0.13); this.tone(1320, 0.75, 0.12, 'triangle', 0.26); }
  click() { this.tone(1200, 0.035, 0.05, 'sine'); }
}
