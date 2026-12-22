import { CONFIG } from '../config.ts';
import { clamp, lerp, saturate, smoothstep } from '../core/math.ts';
import { BANK_RATE, ENGINE_RPMS, type SoundBank, type SoundName } from './synth.ts';

/** What the player's car and its surroundings are doing this frame. */
export interface SoundState {
  rpm: number;
  throttle: number;
  /** Speed over the ground, m/s. */
  speed: number;
  /** 0 to 1: how hard the tyres are sliding on tarmac. */
  slide: number;
  /** 0 to 1: share of the car on kerbs, and on loose ground. */
  kerb: number;
  loose: number;
  shift: 'up' | 'down' | null;
  deploying: boolean;
  /** Outside cameras hear more exhaust and less wind. */
  outside: boolean;
  /** 0 to 1 nearness of the closest stand, and its side: -1 left to 1 right. */
  crowd: number;
  crowdSide: number;
  rivals: RivalSound[];
}

export interface RivalSound {
  rpm: number;
  throttle: number;
  distance: number;
  /** -1 left to 1 right of the listener. */
  pan: number;
  /** Closing speed towards the listener, m/s. */
  closing: number;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

type Shot = 'hitA' | 'hitB' | 'up' | 'down' | 'light' | 'go';

const RIVAL_VOICES = 4;

/** The sound graph. Works on a live context, and on an offline one for tests. */
export class Mixer {
  readonly ctx: BaseAudioContext;
  readonly out: GainNode;
  private readonly on: Voice[] = [];
  private readonly off: Voice[] = [];
  private readonly engineTone: BiquadFilterNode;
  private readonly engineBus: GainNode;
  private readonly whine: { osc: OscillatorNode; gain: GainNode };
  private readonly electric: { osc: OscillatorNode; gain: GainNode };
  private readonly squeal: Voice;
  private readonly wind: Voice;
  private readonly windTone: BiquadFilterNode;
  private readonly road: Voice;
  private readonly kerb: Voice;
  private readonly gravel: Voice;
  private readonly crowd: Voice;
  private readonly crowdPan: StereoPannerNode;
  private readonly rivals: (Voice & { pan: StereoPannerNode; tone: BiquadFilterNode })[] = [];
  private readonly shots: Record<Shot, AudioBuffer>;
  private seen = 0;

  constructor(ctx: BaseAudioContext, bank: SoundBank) {
    this.ctx = ctx;
    const buffer = (name: SoundName) => {
      const d = bank.get(name)!;
      const b = ctx.createBuffer(1, d.length, BANK_RATE);
      b.copyToChannel(d, 0);
      return b;
    };
    const squash = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 5, attack: 0.004, release: 0.16, knee: 10 });
    this.out = new GainNode(ctx, { gain: 0 });
    squash.connect(this.out).connect(ctx.destination);
    const loop = (data: AudioBuffer, to: AudioNode): Voice => {
      const source = new AudioBufferSourceNode(ctx, { buffer: data, loop: true });
      const gain = new GainNode(ctx, { gain: 0 });
      source.connect(gain).connect(to);
      source.start(0, Math.random() * data.duration);
      return { source, gain };
    };

    this.engineBus = new GainNode(ctx, { gain: 1 });
    this.engineTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 6000, Q: 0.4 });
    this.engineTone.connect(this.engineBus).connect(squash);
    const layers = ENGINE_RPMS.map((_, i) => ({ on: buffer(`on${i}`), off: buffer(`off${i}`) }));
    for (const l of layers) {
      this.on.push(loop(l.on, this.engineTone));
      this.off.push(loop(l.off, this.engineTone));
    }
    const tone = (type: OscillatorType, to: AudioNode) => {
      const osc = new OscillatorNode(ctx, { type, frequency: 100 });
      const gain = new GainNode(ctx, { gain: 0 });
      osc.connect(gain).connect(to);
      osc.start();
      return { osc, gain };
    };
    this.whine = tone('sine', this.engineBus);
    this.electric = tone('triangle', this.engineBus);

    this.squeal = loop(buffer('squeal'), squash);
    this.windTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 400, Q: 0.3 });
    this.windTone.connect(squash);
    const air = buffer('air');
    this.wind = loop(air, this.windTone);
    this.road = loop(buffer('road'), squash);
    this.kerb = loop(buffer('kerb'), squash);
    this.gravel = loop(buffer('gravel'), squash);
    this.crowdPan = new StereoPannerNode(ctx);
    this.crowdPan.connect(squash);
    this.crowd = loop(buffer('crowd'), this.crowdPan);
    for (let i = 0; i < RIVAL_VOICES; i++) {
      const pan = new StereoPannerNode(ctx);
      const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 5000, Q: 0.3 });
      filter.connect(pan).connect(squash);
      this.rivals.push({ ...loop(layers[3].on, filter), pan, tone: filter });
    }
    this.shots = { hitA: buffer('hitA'), hitB: buffer('hitB'), up: buffer('up'), down: buffer('down'), light: buffer('light'), go: buffer('go') };
    this.bus = squash;
    this.meter = new AnalyserNode(ctx, { fftSize: 2048 });
    squash.connect(this.meter);
  }

  private readonly meter: AnalyserNode;
  /** How loud the last few hundredths of a second were, 0 to 1. */
  level(): number {
    const d = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(d);
    return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length);
  }

  private readonly bus: AudioNode;

  /** Glide a parameter, so nothing clicks. */
  private to(p: AudioParam, v: number, time = 0.035): void {
    p.setTargetAtTime(Number.isFinite(v) ? v : 0, this.ctx.currentTime, time);
  }

  shot(name: Shot, gain: number, rate = 1, pan = 0): void {
    if (gain < 0.01) return;
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.shots[name], playbackRate: rate });
    const g = new GainNode(this.ctx, { gain });
    const p = new StereoPannerNode(this.ctx, { pan: clamp(pan, -1, 1) });
    source.connect(g).connect(p).connect(this.bus);
    source.start();
  }

  /** A knock at a closing speed in m/s. */
  impact(speed: number, pan = 0): void {
    const k = CONFIG.audio.impacts * saturate(speed / 14) ** 0.6;
    this.shot(this.seen++ % 2 ? 'hitA' : 'hitB', k, 1.25 - 0.35 * saturate(speed / 18), pan * 0.7);
  }

  light(go = false): void {
    this.shot(go ? 'go' : 'light', go ? 0.35 : 0.3);
  }

  setVolume(v: number): void {
    // Ears are logarithmic.
    this.to(this.out.gain, v * v, 0.05);
  }

  update(s: SoundState): void {
    const mix = CONFIG.audio;
    const { maxRpm } = CONFIG.engine;
    const rev = saturate(s.rpm / maxRpm);
    const load = smoothstep(0.02, 0.5, s.throttle);

    // --- Engine: two neighbouring layers, bent to the exact speed.
    const n = ENGINE_RPMS.length;
    let k = 0;
    while (k < n - 2 && s.rpm > ENGINE_RPMS[k + 1]) k++;
    const u = saturate((s.rpm - ENGINE_RPMS[k]) / (ENGINE_RPMS[k + 1] - ENGINE_RPMS[k]));
    const level = mix.engine * lerp(0.42, 1, rev ** 1.4) * (s.outside ? 1.1 : 1);
    for (let i = 0; i < n; i++) {
      const w = i === k ? Math.cos((u * Math.PI) / 2) : i === k + 1 ? Math.sin((u * Math.PI) / 2) : 0;
      const bend = clamp(s.rpm / ENGINE_RPMS[i], 0.4, 1.9);
      this.to(this.on[i].source.playbackRate, bend, 0.012);
      this.to(this.off[i].source.playbackRate, bend, 0.012);
      this.to(this.on[i].gain.gain, w * level * Math.sqrt(load), 0.03);
      this.to(this.off[i].gain.gain, w * level * 0.75 * Math.sqrt(1 - load), 0.03);
    }
    this.to(this.engineTone.frequency, lerp(1500, 9500, load * 0.65 + rev * 0.35) * (s.outside ? 0.8 : 1), 0.05);
    this.to(this.whine.osc.frequency, 1500 + rev * 5200, 0.09);
    this.to(this.whine.gain.gain, mix.engine * 0.022 * rev * (0.35 + 0.65 * load), 0.12);
    this.to(this.electric.osc.frequency, 520 + s.speed * 21, 0.05);
    this.to(this.electric.gain.gain, s.deploying ? mix.engine * 0.05 : 0, 0.08);
    if (s.shift) {
      const t = this.ctx.currentTime;
      const g = this.engineBus.gain;
      g.cancelScheduledValues(t);
      if (s.shift === 'up') {
        g.setTargetAtTime(0.25, t, 0.005);
        g.setTargetAtTime(1, t + 0.045, 0.012);
      }
      this.shot(s.shift, mix.engine * (s.shift === 'up' ? 0.5 : 0.42) * lerp(0.6, 1, rev), 0.95 + Math.random() * 0.1);
    }

    // --- Tyres and surfaces.
    const moving = saturate(s.speed / 9);
    this.to(this.squeal.gain.gain, mix.tyres * s.slide * moving, 0.05);
    this.to(this.squeal.source.playbackRate, 0.84 + 0.22 * s.slide + saturate(s.speed / 90) * 0.18, 0.08);
    this.to(this.road.gain.gain, mix.wind * 0.55 * saturate(s.speed / 70), 0.1);
    this.to(this.kerb.gain.gain, mix.kerb * s.kerb ** 0.6 * saturate(s.speed / 22), 0.02);
    // The teeth are about 0.9 m apart, and the loop holds 24 of them a second.
    this.to(this.kerb.source.playbackRate, clamp(s.speed / 0.9 / 24, 0.3, 3.4), 0.03);
    this.to(this.gravel.gain.gain, mix.kerb * 0.9 * s.loose * saturate(s.speed / 14), 0.04);
    this.to(this.gravel.source.playbackRate, 0.7 + saturate(s.speed / 60) * 0.6, 0.06);

    // --- Air.
    const air = saturate(s.speed / 92) ** 2;
    this.to(this.wind.gain.gain, mix.wind * air * (s.outside ? 0.6 : 1), 0.1);
    this.to(this.windTone.frequency, 260 + 3400 * air, 0.1);

    // --- Stands.
    this.to(this.crowd.gain.gain, mix.crowd * s.crowd ** 1.5, 0.15);
    this.to(this.crowdPan.pan, clamp(s.crowdSide, -0.85, 0.85), 0.1);

    // --- The nearest other cars, with a rough Doppler shift.
    const near = [...s.rivals].sort((a, b) => a.distance - b.distance);
    this.rivals.forEach((v, i) => {
      const r = near[i];
      const g = r ? (mix.rivals * mix.engine * lerp(0.45, 1, r.throttle)) / (1 + (r.distance / mix.rivalRange) ** 1.7) : 0;
      this.to(v.gain.gain, g < 0.004 ? 0 : g, 0.06);
      if (!r) return;
      this.to(v.source.playbackRate, (r.rpm / ENGINE_RPMS[3]) * clamp(343 / (343 - clamp(r.closing, -110, 110)), 0.72, 1.45), 0.05);
      this.to(v.pan.pan, clamp(r.pan, -0.9, 0.9), 0.05);
      this.to(v.tone.frequency, 900 + 5200 / (1 + r.distance / 28), 0.08);
    });
  }
}
