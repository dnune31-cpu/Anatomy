import type { Config } from '../config.ts';
import { clamp, mod, saturate } from '../core/math.ts';
import type { Car } from './car.ts';

export interface Contact {
  a: Car;
  b: Car;
  /** Closing speed at the point of contact, m/s. */
  speed: number;
  x: number;
  z: number;
}

/** Signed distance along the lap from one car to another, positive when `b` is ahead. */
export function gapAlong(a: Car, b: Car): number {
  const L = a.track.length;
  return mod(b.pose.s - a.pose.s + L / 2, L) - L / 2;
}

/** Slipstream and dirty air. Every car gets the same treatment, the player included. */
export function updateWake(cars: readonly Car[], cfg: Config): void {
  const a = cfg.aero;
  for (const c of cars) {
    let tow = 0;
    let dirty = 0;
    if (c.speed > 25) {
      for (const o of cars) {
        if (o === c || o.speed < 25) continue;
        const ds = gapAlong(c, o);
        if (ds < 3 || ds > a.slipstreamReach) continue;
        const across = saturate(1 - Math.abs(o.pose.d - c.pose.d) / 2.6);
        tow = Math.max(tow, across * (1 - (ds - 3) / a.slipstreamReach));
        dirty = Math.max(dirty, across * saturate(1 - (ds - 5) / 28));
      }
    }
    c.tow = 1 - a.slipstream * tow;
    c.wakeFrontGrip = 1 - a.dirtyAir * dirty;
  }
}

type P = [number, number];

/** Push overlapping cars apart and trade momentum. Boxes are tested on their own axes. */
export function resolveContacts(cars: readonly Car[], cfg: Config, onHit?: (c: Contact) => void): void {
  const k = cfg.contact;
  const reach = (2 * Math.hypot(k.halfLength, k.halfWidth)) ** 2;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const ax = a.x + Math.sin(a.heading) * k.centre;
      const az = a.z + Math.cos(a.heading) * k.centre;
      const bx = b.x + Math.sin(b.heading) * k.centre;
      const bz = b.z + Math.cos(b.heading) * k.centre;
      const dx = bx - ax;
      const dz = bz - az;
      if (dx * dx + dz * dz > reach) continue;
      const fa: P = [Math.sin(a.heading), Math.cos(a.heading)];
      const la: P = [fa[1], -fa[0]];
      const fb: P = [Math.sin(b.heading), Math.cos(b.heading)];
      const lb: P = [fb[1], -fb[0]];
      const span = (n: P, f: P, l: P) => Math.abs(n[0] * f[0] + n[1] * f[1]) * k.halfLength + Math.abs(n[0] * l[0] + n[1] * l[1]) * k.halfWidth;
      let depth = Infinity;
      let nx = 0;
      let nz = 0;
      let apart = false;
      for (const n of [fa, la, fb, lb]) {
        const dist = dx * n[0] + dz * n[1];
        const over = span(n, fa, la) + span(n, fb, lb) - Math.abs(dist);
        if (over <= 0) {
          apart = true;
          break;
        }
        if (over < depth) {
          depth = over;
          const s = dist >= 0 ? 1 : -1;
          nx = n[0] * s;
          nz = n[1] * s;
        }
      }
      if (apart) continue;

      // Contact point: the average of the corners that ended up inside the other box.
      const corners = (cx: number, cz: number, f: P, l: P): P[] =>
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => [
          cx + f[0] * u * k.halfLength + l[0] * v * k.halfWidth, cz + f[1] * u * k.halfLength + l[1] * v * k.halfWidth,
        ]);
      const inside = (p: P, cx: number, cz: number, f: P, l: P) => {
        const x = p[0] - cx;
        const z = p[1] - cz;
        return Math.abs(x * f[0] + z * f[1]) <= k.halfLength + 0.02 && Math.abs(x * l[0] + z * l[1]) <= k.halfWidth + 0.02;
      };
      const hits = [
        ...corners(ax, az, fa, la).filter((p) => inside(p, bx, bz, fb, lb)),
        ...corners(bx, bz, fb, lb).filter((p) => inside(p, ax, az, fa, la)),
      ];
      const px = hits.length ? hits.reduce((s, p) => s + p[0], 0) / hits.length : (ax + bx) / 2;
      const pz = hits.length ? hits.reduce((s, p) => s + p[1], 0) / hits.length : (az + bz) / 2;

      const rax = px - a.x;
      const raz = pz - a.z;
      const rbx = px - b.x;
      const rbz = pz - b.z;
      const rvx = b.velX + b.yawRate * rbz - (a.velX + a.yawRate * raz);
      const rvz = b.velZ - b.yawRate * rbx - (a.velZ - a.yawRate * rax);
      const vn = rvx * nx + rvz * nz;
      const m = cfg.chassis.mass;
      const I = cfg.chassis.yawInertia;
      const push = depth * 0.5;
      let jx = 0;
      let jz = 0;
      if (vn < 0) {
        const armA = (raz * nx - rax * nz) * k.spin;
        const armB = (rbz * nx - rbx * nz) * k.spin;
        const jn = (-(1 + k.restitution) * vn) / (2 / m + (armA * armA + armB * armB) / I);
        const tx = nz;
        const tz = -nx;
        const vt = rvx * tx + rvz * tz;
        const jt = clamp((-vt * m) / 2, -k.friction * jn, k.friction * jn);
        jx = nx * jn + tx * jt;
        jz = nz * jn + tz * jt;
      }
      a.nudge(-nx * push, -nz * push, -jx / m, -jz / m, (-(raz * jx - rax * jz) / I) * k.spin);
      b.nudge(nx * push, nz * push, jx / m, jz / m, ((rbz * jx - rbx * jz) / I) * k.spin);
      if (vn > -0.3) continue;
      const hit = -vn;
      for (const [c, f, x, z] of [[a, fa, rax, raz], [b, fb, rbx, rbz]] as [Car, P, number, number][]) {
        // Only a knock on the nose touches the front wing.
        if (x * f[0] + z * f[1] < 2.05 || hit < k.wingDamageSpeed) continue;
        c.frontWing = Math.max(0, c.frontWing - (hit - k.wingDamageSpeed) / (k.wingBreakSpeed - k.wingDamageSpeed));
      }
      onHit?.({ a, b, speed: hit, x: px, z: pz });
    }
  }
}
