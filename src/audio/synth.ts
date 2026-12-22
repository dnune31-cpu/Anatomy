import { rng } from '../core/math.ts';

/**
 * Every sound in the game is computed here, sample by sample, into short buffers. Loops are
 * written in a circle, so they repeat without a click.
 */
export const ENGINE_RPMS = [4500, 6200, 8200, 10200, 12200] as const;

type Resonance = [hz: number, decay: number, gain: number];

/** Exhaust and airbox resonances. Fixed in frequency, whatever the engine speed. */
const ON: Resonance[] = [[190, 150, 0.9], [430, 260, 1], [880, 420, 0.85], [1650, 700, 0.6], [2900, 1200, 0.4], [4700, 1900, 0.22]];
const OFF: Resonance[] = [[150, 120, 0.9], [360, 220, 0.8], [760, 420, 0.35], [1500, 800, 0.14]];

/** Centre on zero and scale to a peak level. */
function normalise(a: Float32Array, peak: number): Float32Array<ArrayBuffer> {
  let mean = 0;
  for (let i = 0; i < a.length; i++) mean += a[i];
  mean /= a.length;
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - mean));
  const out = new Float32Array(a.length);
  const k = m > 0 ? peak / m : 0;
  for (let i = 0; i < a.length; i++) out[i] = (a[i] - mean) * k;
  return out;
}

/**
 * A turbocharged V6 held at one engine speed. Each firing excites the exhaust like a struck
 * pipe. Cylinders differ slightly, which puts the growl under the main note.
 */
export function engineLoop(rate: number, rpm: number, load: boolean): Float32Array<ArrayBuffer> {
  const random = rng(Math.round(rpm) + (load ? 1 : 0));
  const cycle = 120 / rpm;
  const cycles = Math.round(1.1 / cycle);
  const n = Math.round(cycles * cycle * rate);
  const out = new Float32Array(n);
  const cylinders = [1, 0.82, 0.94, 0.78, 1.04, 0.86];
  // An uneven bank angle: firings are not quite evenly spaced.
  const offsets = [0, 0.012, -0.004, 0.014, 0.003, 0.01];
  const set = load ? ON : OFF;
  const reach = Math.min(n, Math.round(rate * 0.035));
  // One firing, then stamped out for every cylinder.
  const pulse = new Float32Array(reach + 1);
  for (const [hz, decay, gain] of set) {
    for (let i = 0; i <= reach; i++) pulse[i] += gain * Math.exp((-i / rate) * decay) * Math.sin((6.28318 * hz * i) / rate + 0.12);
  }
  const burn = Math.round(rate * 0.006);
  for (let c = 0; c < cycles; c++) {
    for (let k = 0; k < 6; k++) {
      const at = (c + (k + offsets[k] * 6) / 6 + (random() - 0.5) * 0.006) * cycle * rate;
      const amp = cylinders[k] * (0.93 + random() * 0.14) * (load ? 1 : 0.8 + random() * 0.4);
      const start = Math.ceil(at);
      const part = start - at;
      // Now and then unburnt fuel lights in the pipe when the throttle is shut.
      const pop = !load && random() < 0.035 ? 2.6 : 0;
      for (let i = 0; i < reach; i++) {
        let v = pulse[i] + (pulse[i + 1] - pulse[i]) * part;
        if (load && i < burn) v += (random() - 0.5) * 0.5 * (1 - i / burn) ** 3;
        if (pop) v += (random() - 0.5) * pop * Math.exp((-i / rate) * 260);
        out[(start + i + n) % n] += v * amp;
      }
    }
  }
  // Gentle saturation, as a loud pipe has.
  const a = normalise(out, load ? 2.2 : 1.2);
  for (let i = 0; i < n; i++) a[i] = Math.tanh(a[i]);
  return normalise(a, load ? 0.8 : 0.5);
}

/** White noise passed twice through a one-pole filter pair, looped by crossfading its ends. */
export function noiseLoop(rate: number, seconds: number, low: number, high: number, seed: number): Float32Array<ArrayBuffer> {
  const random = rng(seed);
  const n = Math.round(rate * seconds);
  const fade = Math.round(rate * 0.12);
  const raw = new Float32Array(n + fade);
  const a = 1 - Math.exp((-6.28318 * high) / rate);
  const b = 1 - Math.exp((-6.28318 * low) / rate);
  let l1 = 0;
  let l2 = 0;
  let h1 = 0;
  for (let i = 0; i < raw.length; i++) {
    l1 += (random() * 2 - 1 - l1) * a;
    l2 += (l1 - l2) * a;
    h1 += (l2 - h1) * b;
    raw[i] = l2 - h1;
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i < fade ? i / fade : 1;
    out[i] = raw[i] * Math.sqrt(k) + (i < fade ? raw[n + i] * Math.sqrt(1 - k) : 0);
  }
  return normalise(out, 0.8);
}

/** A sliding tyre: a rough note that wanders, with noise around it. */
export function squealLoop(rate: number): Float32Array<ArrayBuffer> {
  const random = rng(77);
  const n = Math.round(rate * 1.6);
  const out = new Float32Array(n);
  const hiss = noiseLoop(rate, 1.6, 900, 4200, 78);
  // Whole numbers of beats keep the wander seamless.
  const w = 6.28318 / n;
  const turns = Math.round(830 * 1.6);
  for (let i = 0; i < n; i++) {
    const wander = 9 * Math.sin(w * 3 * i) + 5 * Math.sin(w * 7 * i + 1) + 2.2 * Math.sin(w * 31 * i);
    const p = w * turns * i + wander;
    const rough = 0.72 + 0.28 * Math.sin(w * 53 * i + 2 * Math.sin(w * 5 * i));
    out[i] = (Math.sin(p) + 0.45 * Math.sin(2 * p + 0.4) + 0.28 * Math.sin(3 * p) + 0.12 * Math.sin(5 * p)) * rough + hiss[i] * 0.55 + (random() - 0.5) * 0.05;
  }
  return normalise(out, 0.7);
}

/** Ten kerb teeth in a row. Played faster as the car goes faster. */
export function kerbLoop(rate: number): Float32Array<ArrayBuffer> {
  const random = rng(5);
  const teeth = 10;
  const gap = Math.round(rate / 24);
  const n = gap * teeth;
  const out = new Float32Array(n);
  for (let k = 0; k < teeth; k++) {
    const amp = 0.8 + random() * 0.35;
    for (let i = 0; i < gap * 1.4; i++) {
      const t = i / rate;
      out[(k * gap + i) % n] += amp * (Math.sin(6.28318 * 68 * t) * Math.exp(-t * 52) + 0.5 * Math.sin(6.28318 * 171 * t) * Math.exp(-t * 90) + (random() - 0.5) * 0.4 * Math.exp(-t * 160));
    }
  }
  return normalise(out, 0.85);
}

/** Loose stones on the floor of the car. */
export function gravelLoop(rate: number): Float32Array<ArrayBuffer> {
  const random = rng(9);
  const out = noiseLoop(rate, 1.5, 60, 700, 10);
  const n = out.length;
  for (let k = 0; k < 190; k++) {
    const at = Math.floor(random() * n);
    const hz = 700 + random() * 2600;
    const amp = 0.25 + random() ** 2 * 0.9;
    for (let i = 0; i < rate * 0.02; i++) {
      const t = i / rate;
      out[(at + i) % n] += amp * Math.sin(6.28318 * hz * t) * Math.exp(-t * 420);
    }
  }
  return normalise(out, 0.8);
}

/** A full stand: a broad murmur, voices rising out of it, clapping and the odd air horn. */
export function crowdLoop(rate: number): Float32Array<ArrayBuffer> {
  const random = rng(21);
  const seconds = 7;
  const out = noiseLoop(rate, seconds, 260, 1500, 22);
  const n = out.length;
  const w = 6.28318 / n;
  for (let i = 0; i < n; i++) out[i] *= 0.5 + 0.13 * Math.sin(w * 2 * i) + 0.1 * Math.sin(w * 5 * i + 2);
  for (let k = 0; k < 90; k++) {
    // One voice: a buzz through two vowel resonances, sliding up then down.
    const at = Math.floor(random() * n);
    const len = 0.25 + random() * 0.8;
    const f0 = 130 + random() * 260;
    const vowel = 550 + random() * 650;
    const amp = 0.03 + random() * 0.05;
    let phase = 0;
    let f = f0;
    let swell = 0;
    const partial = new Float32Array(7);
    for (let i = 0; i < len * rate; i++) {
      if (i % 128 === 0) {
        swell = Math.sin((3.14159 * i) / (len * rate));
        f = f0 * (1 + 0.28 * swell);
        for (let h = 1; h < 7; h++) partial[h] = Math.exp(-(((f * h - vowel) / 260) ** 2)) + 0.5 * Math.exp(-(((f * h - vowel * 2.3) / 420) ** 2));
      }
      phase += (6.28318 * f) / rate;
      let v = 0;
      for (let h = 1; h < 7; h++) if (partial[h] > 0.03) v += partial[h] * Math.sin(phase * h);
      out[(at + i) % n] += v * amp * swell;
    }
  }
  for (let k = 0; k < 170; k++) {
    const at = Math.floor(random() * n);
    const amp = 0.05 + random() * 0.13;
    for (let i = 0; i < rate * 0.012; i++) out[(at + i) % n] += (random() - 0.5) * amp * Math.exp((-i / rate) * 380);
  }
  for (const [at, hz] of [[1.2, 466], [4.4, 392]]) {
    for (let i = 0; i < rate * 0.7; i++) {
      const u = i / (rate * 0.7);
      const t = i / rate;
      const env = Math.min(1, u * 20) * Math.min(1, (1 - u) * 14) * 0.045;
      out[(Math.floor(at * rate) + i) % n] += env * Math.sign(Math.sin(6.28318 * hz * t)) * (0.8 + 0.2 * Math.sin(6.28318 * 31 * t));
    }
  }
  return normalise(out, 0.8);
}

/** Bodywork meeting something solid. */
export function impactHit(rate: number, seed: number): Float32Array<ArrayBuffer> {
  const random = rng(seed);
  const n = Math.round(rate * 0.7);
  const out = new Float32Array(n);
  let low = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    low += (random() * 2 - 1 - low) * 0.22;
    out[i] = Math.sin(6.28318 * (74 - 40 * t) * t) * Math.exp(-t * 15) * 1.1 + low * Math.exp(-t * 24) * 1.6 + (random() - 0.5) * 0.5 * Math.exp(-t * 60);
  }
  // Carbon splinters.
  for (let k = 0; k < 26; k++) {
    const at = Math.floor((0.02 + random() ** 2 * 0.5) * rate);
    const hz = 1500 + random() * 4500;
    const amp = 0.05 + random() * 0.2;
    for (let i = 0; i < rate * 0.03 && at + i < n; i++) out[at + i] += amp * Math.sin((6.28318 * hz * i) / rate) * Math.exp((-i / rate) * 190);
  }
  return normalise(out, 0.95);
}

/** Exhaust crack on a gear change. */
export function shiftCrack(rate: number, up: boolean): Float32Array<ArrayBuffer> {
  const random = rng(up ? 31 : 32);
  const n = Math.round(rate * (up ? 0.11 : 0.2));
  const out = new Float32Array(n);
  const bursts = up ? [0] : [0, 0.05, 0.095];
  let low = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    low += (random() * 2 - 1 - low) * 0.5;
    for (const b of bursts) {
      if (t < b) continue;
      const u = t - b;
      out[i] += (Math.sin(6.28318 * 210 * u) * 0.8 + low * 1.3) * Math.exp(-u * (up ? 60 : 85));
    }
  }
  return normalise(out, 0.9);
}

export function beep(rate: number, hz: number, seconds: number): Float32Array<ArrayBuffer> {
  const n = Math.round(rate * seconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = Math.min(1, t * 200) * Math.min(1, (seconds - t) * 60);
    out[i] = env * (Math.sin(6.28318 * hz * t) + 0.25 * Math.sin(6.28318 * hz * 2 * t));
  }
  return normalise(out, 0.5);
}

export type SoundName =
  | `on${number}` | `off${number}` | 'squeal' | 'air' | 'road' | 'kerb' | 'gravel' | 'crowd' | 'hitA' | 'hitB' | 'up' | 'down' | 'light' | 'go';
export type SoundBank = Map<SoundName, Float32Array<ArrayBuffer>>;

/** Sample rate the bank is written at. The browser resamples if its own rate differs. */
export const BANK_RATE = 44100;

/** The jobs that fill a bank, so they can be spread over idle moments. */
export function bankJobs(bank: SoundBank): (() => void)[] {
  const r = BANK_RATE;
  const makers: [SoundName, () => Float32Array<ArrayBuffer>][] = [
    ['light', () => beep(r, 440, 0.16)], ['go', () => beep(r, 880, 0.5)],
    ...ENGINE_RPMS.flatMap((rpm, i) => [
      [`on${i}`, () => engineLoop(r, rpm, true)], [`off${i}`, () => engineLoop(r, rpm, false)],
    ] as [SoundName, () => Float32Array<ArrayBuffer>][]),
    ['squeal', () => squealLoop(r)], ['air', () => noiseLoop(r, 4, 90, 3200, 3)], ['road', () => noiseLoop(r, 2.3, 30, 230, 4)],
    ['kerb', () => kerbLoop(r)], ['gravel', () => gravelLoop(r)], ['crowd', () => crowdLoop(r)],
    ['hitA', () => impactHit(r, 41)], ['hitB', () => impactHit(r, 43)], ['up', () => shiftCrack(r, true)], ['down', () => shiftCrack(r, false)],
  ];
  return makers.map(([name, make]) => () => bank.set(name, make()));
}
