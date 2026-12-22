import { mod, smoothClosed } from '../core/math.ts';
import type { CircuitDefinition } from './circuit.ts';

export interface Centreline {
  /** Number of samples and their spacing along the lap. */
  n: number;
  ds: number;
  length: number;
  x: Float64Array;
  z: Float64Array;
  /** Heading of travel. Forward is (sin h, cos h) in (x, z). */
  heading: Float64Array;
  /** Signed curvature, positive for left-hand corners. */
  curvature: Float64Array;
  /** Lap distance of each circuit point. */
  pointS: number[];
}

/** Fillet every corner of the control polygon, smooth it, then resample at even spacing. */
export function buildCentreline(def: CircuitDefinition, targetSpacing = 2): Centreline {
  const P = def.points;
  const n = P.length;
  const raw: { x: number; z: number }[] = [];
  const apexIndex: number[] = [];

  for (let i = 0; i < n; i++) {
    const a = P[mod(i - 1, n)];
    const b = P[i];
    const c = P[mod(i + 1, n)];
    const inLen = Math.hypot(b.x - a.x, b.z - a.z);
    const outLen = Math.hypot(c.x - b.x, c.z - b.z);
    const ux = (b.x - a.x) / inLen;
    const uz = (b.z - a.z) / inLen;
    const vx = (c.x - b.x) / outLen;
    const vz = (c.z - b.z) / outLen;
    const cross = ux * vz - uz * vx;
    const angle = Math.atan2(Math.abs(cross), ux * vx + uz * vz);
    let tangent = b.r * Math.tan(angle / 2);
    const room = Math.min(inLen, outLen) * 0.5;
    let radius = b.r;
    if (tangent > room) {
      radius *= room / tangent;
      tangent = room;
    }
    const side = Math.sign(cross) || 1;
    const sx = b.x - ux * tangent;
    const sz = b.z - uz * tangent;
    const cx = sx - uz * side * radius;
    const cz = sz + ux * side * radius;
    const steps = Math.max(2, Math.ceil((radius * angle) / 1));
    for (let k = 0; k <= steps; k++) {
      const t = (angle * k) / steps;
      const rx = sx - cx;
      const rz = sz - cz;
      const cs = Math.cos(t * side);
      const sn = Math.sin(t * side);
      raw.push({ x: cx + rx * cs - rz * sn, z: cz + rx * sn + rz * cs });
      if (k === Math.floor(steps / 2)) apexIndex.push(raw.length - 1);
    }
  }

  const fine = resample(raw.map((p) => p.x), raw.map((p) => p.z), 1);
  const smoothX = smoothClosed(fine.x, def.smoothing / fine.ds);
  const smoothZ = smoothClosed(fine.z, def.smoothing / fine.ds);
  const even = resample(Array.from(smoothX), Array.from(smoothZ), targetSpacing);

  // Put sample 0 on the start line.
  const last = P[n - 1];
  const first = P[0];
  const len = Math.hypot(first.x - last.x, first.z - last.z);
  const t = def.startLineAfterLastCorner / len;
  const startX = last.x + (first.x - last.x) * t;
  const startZ = last.z + (first.z - last.z) * t;
  const shift = nearestIndex(even.x, even.z, startX, startZ);
  const m = even.x.length;
  const x = new Float64Array(m);
  const z = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    x[i] = even.x[mod(i + shift, m)];
    z[i] = even.z[mod(i + shift, m)];
  }

  const { heading, curvature } = differentiate(x, z, even.ds);
  const pointS = apexIndex.map((k) => nearestIndex(x, z, raw[k].x, raw[k].z) * even.ds);
  return { n: m, ds: even.ds, length: m * even.ds, x, z, heading, curvature, pointS };
}

export function differentiate(x: ArrayLike<number>, z: ArrayLike<number>, ds: number) {
  const n = x.length;
  const heading = new Float64Array(n);
  const curvature = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = mod(i - 1, n);
    const b = mod(i + 1, n);
    heading[i] = Math.atan2(x[b] - x[a], z[b] - z[a]);
  }
  for (let i = 0; i < n; i++) {
    let dh = heading[mod(i + 1, n)] - heading[mod(i - 1, n)];
    if (dh > Math.PI) dh -= 2 * Math.PI;
    if (dh < -Math.PI) dh += 2 * Math.PI;
    curvature[i] = dh / (2 * ds);
  }
  return { heading, curvature };
}

function resample(px: number[], pz: number[], spacing: number) {
  const n = px.length;
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    cum.push(cum[i] + Math.hypot(px[j] - px[i], pz[j] - pz[i]));
  }
  const total = cum[n];
  const m = Math.round(total / spacing);
  const ds = total / m;
  const x = new Float64Array(m);
  const z = new Float64Array(m);
  let k = 0;
  for (let i = 0; i < m; i++) {
    const s = i * ds;
    while (cum[k + 1] < s) k++;
    const f = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
    const j = (k + 1) % n;
    x[i] = px[k] + (px[j] - px[k]) * f;
    z[i] = pz[k] + (pz[j] - pz[k]) * f;
  }
  return { x, z, ds };
}

function nearestIndex(x: ArrayLike<number>, z: ArrayLike<number>, px: number, pz: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < x.length; i++) {
    const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}
