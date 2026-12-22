import { CONFIG, type Config } from '../config.ts';
import { clamp, lerp, mod, smoothClosed, smoothstep } from '../core/math.ts';
import { cornerSpeed } from '../physics/envelope.ts';
import { CIRCUIT, type CircuitDefinition, type RunoffKind } from './circuit.ts';
import { buildRacingLine, planSpeed, type RacingLine } from './racingLine.ts';
import { buildCentreline, type Centreline } from './spline.ts';

export type SurfaceKind = 'asphalt' | 'kerb' | 'runoff' | 'grass' | 'gravel';

/** Everything on one side of the road, per centreline sample. Distances are from the centreline. */
export interface Side {
  /** +1 left, -1 right. */
  sign: 1 | -1;
  /** Kerb width, 0 where there is none. */
  kerb: Float64Array;
  /** Run-off band and its material. */
  runoffKind: RunoffKind[];
  runoffStart: Float64Array;
  runoffEnd: Float64Array;
  wall: Float64Array;
}

export interface TrackPose {
  /** Lap distance and lateral offset (positive left). */
  s: number;
  d: number;
  /** Nearest sample, reuse as the hint for the next lookup. */
  index: number;
  heading: number;
  curvature: number;
  /** Track slope along the lap and across it. */
  grade: number;
  bank: number;
}

export interface GroundSample {
  y: number;
  kind: SurfaceKind;
}

export interface CornerInfo {
  name: string;
  s: number;
  radius: number;
  left: boolean;
}

export interface DrsZone {
  detection: number;
  start: number;
  end: number;
}

export const KERB_WIDTH = 1.35;
const KERB_HEIGHT = 0.045;

export class Track {
  readonly def: CircuitDefinition;
  readonly cl: Centreline;
  readonly length: number;
  readonly n: number;
  readonly halfWidth: Float64Array;
  readonly elevation: Float64Array;
  readonly grade: Float64Array;
  readonly bank: Float64Array;
  readonly left: Side;
  readonly right: Side;
  readonly line: RacingLine;
  readonly corners: CornerInfo[];
  readonly drsZones: DrsZone[];
  /** Lap distance where sectors 1, 2 and 3 end. */
  readonly sectors: [number, number, number];

  constructor(def: CircuitDefinition = CIRCUIT, cfg: Config = CONFIG) {
    this.def = def;
    this.cl = buildCentreline(def);
    this.n = this.cl.n;
    this.length = this.cl.length;
    const cl = this.cl;

    this.halfWidth = this.fromPoints((p) => (p.width ?? def.width) / 2, 14);
    this.elevation = this.fromPoints((p) => p.y, 26);
    this.grade = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.grade[i] = (this.elevation[mod(i + 1, this.n)] - this.elevation[mod(i - 1, this.n)]) / (2 * cl.ds);
    }
    // Roads lean into the corner: up to about 3.5 degrees. Positive raises the left edge.
    const lean = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) lean[i] = clamp(-cl.curvature[i] * 3.2, -0.06, 0.06);
    this.bank = smoothClosed(lean, 12);

    this.line = buildRacingLine(cl, this.halfWidth, this.grade, cfg);
    this.corners = def.points.flatMap((p, i) =>
      p.name
        ? [{ name: p.name, s: cl.pointS[i], radius: p.r, left: cl.curvature[Math.round(cl.pointS[i] / cl.ds) % this.n] > 0 }]
        : [],
    );

    this.left = this.buildSide(1);
    this.right = this.buildSide(-1);
    this.drsZones = this.findDrsZones();
    this.sectors = [this.length * 0.31, this.length * 0.66, this.length];
  }

  /** Recompute planned speeds after a tuning change. */
  replan(cfg: Config = CONFIG): void {
    planSpeed(this.line, this.cl.ds, this.grade, cfg);
  }

  // ---------------------------------------------------------------- lookups

  /** Locate a world position on the track. Pass the last index to keep the search local. */
  locate(x: number, z: number, hint = -1): TrackPose {
    const { cl, n } = this;
    let i = hint;
    if (i < 0) {
      let bd = Infinity;
      for (let k = 0; k < n; k++) {
        const d = (cl.x[k] - x) ** 2 + (cl.z[k] - z) ** 2;
        if (d < bd) {
          bd = d;
          i = k;
        }
      }
    }
    let along = 0;
    for (let it = 0; it < 40; it++) {
      const h = cl.heading[i];
      along = (x - cl.x[i]) * Math.sin(h) + (z - cl.z[i]) * Math.cos(h);
      if (along > cl.ds * 0.5) i = i + 1 === n ? 0 : i + 1;
      else if (along < -cl.ds * 0.5) i = i === 0 ? n - 1 : i - 1;
      else break;
    }
    const h0 = cl.heading[i];
    const d = (x - cl.x[i]) * Math.cos(h0) - (z - cl.z[i]) * Math.sin(h0);
    const k = cl.curvature[i];
    const stretch = Math.max(0.2, 1 - k * d);
    const u = clamp(along / stretch, -cl.ds, cl.ds);
    return {
      s: mod(i * cl.ds + u, this.length),
      d,
      index: i,
      heading: h0 + k * u,
      curvature: k,
      grade: this.grade[i],
      bank: this.bank[i],
    };
  }

  /** Height and material of the ground at a track position. */
  ground(s: number, d: number, out: GroundSample = { y: 0, kind: 'asphalt' }): GroundSample {
    const u = s / this.cl.ds;
    const i = mod(Math.floor(u), this.n);
    const j = i + 1 === this.n ? 0 : i + 1;
    const f = u - Math.floor(u);
    const hw = lerp(this.halfWidth[i], this.halfWidth[j], f);
    const side = d >= 0 ? this.left : this.right;
    const a = Math.abs(d);
    const bank = lerp(this.bank[i], this.bank[j], f);
    let y = lerp(this.elevation[i], this.elevation[j], f) + bank * clamp(d, -hw - 2, hw + 2);
    if (a <= hw) {
      out.y = y;
      out.kind = 'asphalt';
      return out;
    }
    const kerb = lerp(side.kerb[i], side.kerb[j], f);
    const past = a - hw;
    if (past < kerb) {
      const t = past / KERB_WIDTH;
      y += KERB_HEIGHT * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.62) * Math.min(1, kerb / KERB_WIDTH);
      out.kind = 'kerb';
    } else if (a > side.runoffStart[i] && a < side.runoffEnd[i]) {
      const kind = side.runoffKind[i];
      out.kind = kind === 'asphalt' ? 'runoff' : kind;
      if (kind === 'gravel') y -= 0.05;
    } else {
      out.kind = 'grass';
      y -= 0.03 * smoothstep(0, 1.5, past - kerb);
    }
    out.y = y;
    return out;
  }

  /** World position of a track coordinate. */
  position(s: number, d = 0): { x: number; y: number; z: number; heading: number } {
    const u = mod(s, this.length) / this.cl.ds;
    const i = Math.floor(u) % this.n;
    const j = (i + 1) % this.n;
    const f = u - Math.floor(u);
    const heading = this.cl.heading[i] + this.cl.curvature[i] * f * this.cl.ds;
    const x = lerp(this.cl.x[i], this.cl.x[j], f) + Math.cos(heading) * d;
    const z = lerp(this.cl.z[i], this.cl.z[j], f) - Math.sin(heading) * d;
    return { x, y: this.ground(mod(s, this.length), d).y, z, heading };
  }

  indexAt(s: number): number {
    return Math.floor(mod(s, this.length) / this.cl.ds) % this.n;
  }

  /** Front line of a grid box, counted from pole at 0. */
  gridSlot(k: number): { s: number; d: number } {
    return { s: this.length - 8 - k * 8, d: k % 2 === 0 ? 3 : -3 };
  }

  drsZoneAt(s: number): number {
    return this.drsZones.findIndex((z) => mod(s - z.start, this.length) < mod(z.end - z.start, this.length));
  }

  // ---------------------------------------------------------------- construction

  /** Spread a per-corner value around the lap, blending smoothly between corners. */
  private fromPoints(pick: (p: CircuitDefinition['points'][number]) => number, sigmaMetres: number): Float64Array {
    const { pointS, ds, n, length } = this.cl;
    const order = pointS.map((s, i) => ({ s, v: pick(this.def.points[i]) })).sort((a, b) => a.s - b.s);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * ds;
      let k = order.findIndex((o) => o.s > s);
      if (k < 0) k = 0;
      const b = order[k];
      const a = order[mod(k - 1, order.length)];
      const span = mod(b.s - a.s, length) || length;
      const t = mod(s - a.s, length) / span;
      out[i] = lerp(a.v, b.v, t * t * (3 - 2 * t));
    }
    return smoothClosed(out, sigmaMetres / ds);
  }

  private buildSide(sign: 1 | -1): Side {
    const { cl, n, halfWidth, line } = this;
    const ds = cl.ds;
    const kerbOn = new Float64Array(n);
    const wall = new Float64Array(n);
    const runoffKind: RunoffKind[] = new Array(n).fill('grass');
    const reach = new Float64Array(n);

    // Kerbs go where the racing line runs near this edge in or around a corner.
    for (let i = 0; i < n; i++) {
      const toEdge = halfWidth[i] - sign * line.offset[i];
      let bend = 0;
      for (let k = -12; k <= 12; k++) bend = Math.max(bend, Math.abs(line.curvature[mod(i + k, n)]));
      if (toEdge < 2.9 && bend > 0.0024) {
        for (let k = -4; k <= 5; k++) kerbOn[mod(i + k, n)] = 1;
      }
    }
    const kerb = smoothClosed(kerbOn, 2);
    for (let i = 0; i < n; i++) kerb[i] = kerb[i] < 0.03 ? 0 : kerb[i] * KERB_WIDTH;

    // Run-off grows on the outside of each corner with the speed carried into it.
    this.def.points.forEach((p, ci) => {
      const apex = Math.round(cl.pointS[ci] / ds) % n;
      const leftHand = cl.curvature[apex] > 0;
      const outside = leftHand ? -1 : 1;
      if (outside !== sign) return;
      const kind = p.runoff ?? 'gravel';
      const vIn = Math.min(98, cornerSpeed(CONFIG, 1 / p.r, 0.95));
      let vMax = 0;
      for (let k = 0; k < 90; k++) vMax = Math.max(vMax, line.speed[mod(apex - k, n)]);
      const depth = clamp(9 + (vMax - vIn) * 0.42 + vIn * 0.16, 9, 34);
      const before = 34 + p.r * 0.45;
      const after = 60 + p.r * 0.8;
      for (let m = -before; m <= after; m += ds) {
        const i = mod(apex + Math.round(m / ds), n);
        const w = smoothstep(-before, -before * 0.25, m) * (1 - smoothstep(after * 0.45, after, m));
        if (depth * w > reach[i]) {
          reach[i] = depth * w;
          if (w > 0.12) runoffKind[i] = kind;
        }
      }
    });

    const smoothReach = smoothClosed(reach, 5);
    const limit = this.freeSpace(sign);
    for (let i = 0; i < n; i++) wall[i] = Math.min(halfWidth[i] + 7.5 + smoothReach[i], limit[i]);
    // Smooth, but never past the free space.
    const eased = smoothClosed(wall, 5);
    for (let i = 0; i < n; i++) wall[i] = Math.min(eased[i], limit[i]);

    const runoffStart = new Float64Array(n);
    const runoffEnd = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const edge = halfWidth[i];
      if (runoffKind[i] === 'grass') continue;
      runoffStart[i] = runoffKind[i] === 'gravel' ? edge + 3.4 : edge;
      runoffEnd[i] = wall[i] - 1.6;
      if (runoffEnd[i] - runoffStart[i] < 1.5) runoffKind[i] = 'grass';
    }
    return { sign, kerb, runoffKind, runoffStart, runoffEnd, wall };
  }

  /** How far a barrier can sit from the centreline before it meets the track again or folds over. */
  private freeSpace(sign: 1 | -1): Float64Array {
    const { cl, n } = this;
    const out = new Float64Array(n).fill(60);
    const skip = Math.round(40 / cl.ds);
    for (let i = 0; i < n; i++) {
      const k = cl.curvature[i] * sign;
      if (k > 1e-4) out[i] = Math.min(out[i], 0.72 / k);
      const nx = Math.cos(cl.heading[i]) * sign;
      const nz = -Math.sin(cl.heading[i]) * sign;
      for (let j = 0; j < n; j += 2) {
        const gap = Math.min(mod(j - i, n), mod(i - j, n));
        if (gap < skip) continue;
        const dx = cl.x[j] - cl.x[i];
        const dz = cl.z[j] - cl.z[i];
        const lateral = dx * nx + dz * nz;
        if (lateral <= 0) continue;
        const along = Math.abs(dx * nz - dz * nx);
        if (along < 10) out[i] = Math.min(out[i], lateral / 2 - 2.5);
      }
    }
    // Take the tightest value nearby, then ease it.
    const r = 5;
    const tight = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let m = Infinity;
      for (let k = -r; k <= r; k++) m = Math.min(m, out[mod(i + k, n)]);
      tight[i] = Math.max(m, this.halfWidth[i] + 1.6);
    }
    const eased = smoothClosed(tight, 3);
    for (let i = 0; i < n; i++) eased[i] = Math.max(Math.min(eased[i], out[i]), this.halfWidth[i] + 1.6);
    return eased;
  }

  /** The two longest flat-out stretches become DRS zones. */
  private findDrsZones(): DrsZone[] {
    const { line, n, cl } = this;
    const isStraight = (i: number) => Math.abs(line.curvature[i]) < 0.0011 && line.accel[i] > -8;
    const runs: { start: number; len: number }[] = [];
    let first = 0;
    while (first < n && isStraight(first)) first++;
    for (let k = 0; k < n; ) {
      const i = mod(first + k, n);
      if (!isStraight(i)) {
        k++;
        continue;
      }
      let len = 0;
      while (len < n && isStraight(mod(i + len, n))) len++;
      runs.push({ start: i, len });
      k += len;
    }
    return runs
      .sort((a, b) => b.len - a.len)
      .slice(0, 2)
      .filter((r) => r.len * cl.ds > 260)
      .map((r) => {
        const total = r.len * cl.ds;
        const start = mod((r.start * cl.ds) + Math.min(110, total * 0.22), this.length);
        return {
          start,
          end: mod(r.start * cl.ds + total, this.length),
          detection: mod(r.start * cl.ds - 90, this.length),
        };
      })
      .sort((a, b) => a.start - b.start);
  }
}
