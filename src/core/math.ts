export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const saturate = (v: number): number => clamp(v, 0, 1);
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = saturate((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Move towards a target at a fixed rate. */
export const approach = (v: number, target: number, step: number): number =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);
/** Frame-rate independent exponential smoothing factor. */
export const damp = (dt: number, time: number): number => (time <= 0 ? 1 : 1 - Math.exp(-dt / time));
export const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % (2 * Math.PI);
  return a < 0 ? a + Math.PI : a - Math.PI;
};
export const mod = (v: number, n: number): number => ((v % n) + n) % n;
export const KMH = 3.6;

/** Small deterministic random generator, so scenery and AI repeat exactly. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Closed-loop Gaussian smoothing of a sampled signal. Sigma is in samples. */
export function smoothClosed(src: ArrayLike<number>, sigma: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (sigma <= 0) {
    for (let i = 0; i < n; i++) out[i] = src[i];
    return out;
  }
  const r = Math.ceil(sigma * 3);
  const w: number[] = [];
  let sum = 0;
  for (let k = -r; k <= r; k++) {
    const g = Math.exp((-0.5 * k * k) / (sigma * sigma));
    w.push(g);
    sum += g;
  }
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[mod(i + k, n)] * w[k + r];
    out[i] = acc / sum;
  }
  return out;
}
