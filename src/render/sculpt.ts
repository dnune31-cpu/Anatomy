import * as THREE from 'three';
import { clamp, lerp } from '../core/math.ts';
import type { V3 } from './geom.ts';

/** A rounded limb between two points, thicker at one end if wanted. */
export interface Limb {
  a: V3;
  b: V3;
  ra: number;
  rb: number;
  /** How far it melts into its neighbours, metres. */
  blend: number;
  /** Which material the skin takes where this limb is the nearest. */
  role: string;
  /** Squash along an axis, for palms and pads. */
  flat?: { axis: V3; by: number };
}

/** Distance from a point to a limb. Negative inside. */
function limbDistance(l: Limb, x: number, y: number, z: number): number {
  let [px, py, pz] = [x - l.a[0], y - l.a[1], z - l.a[2]];
  const [dx, dy, dz] = [l.b[0] - l.a[0], l.b[1] - l.a[1], l.b[2] - l.a[2]];
  const t = clamp((px * dx + py * dy + pz * dz) / Math.max(1e-9, dx * dx + dy * dy + dz * dz), 0, 1);
  px -= dx * t;
  py -= dy * t;
  pz -= dz * t;
  if (l.flat) {
    const [ax, ay, az] = l.flat.axis;
    const k = (px * ax + py * ay + pz * az) * (1 / l.flat.by - 1);
    px += ax * k;
    py += ay * k;
    pz += az * k;
  }
  return Math.hypot(px, py, pz) - lerp(l.ra, l.rb, t);
}

/**
 * Skin a set of limbs with one smooth surface (surface nets over a sampled distance field).
 * Returns one geometry per role, sharing normals across the seam.
 */
export function sculpt(limbs: Limb[], cell: number, dent?: (x: number, y: number, z: number) => number): Map<string, THREE.BufferGeometry> {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const l of limbs) {
    for (const [p, r] of [[l.a, l.ra], [l.b, l.rb]] as [V3, number][]) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k] - r - cell * 3);
        hi[k] = Math.max(hi[k], p[k] + r + cell * 3);
      }
    }
  }
  const field = (x: number, y: number, z: number): number => {
    let d = 1;
    for (const l of limbs) {
      const e = limbDistance(l, x, y, z);
      const h = Math.max(0, l.blend - Math.abs(d - e)) / l.blend;
      d = Math.min(d, e) - h * h * l.blend * 0.25;
    }
    return d + (dent ? dent(x, y, z) : 0);
  };
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1);
  const at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const f = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) {
    for (let j = 0; j < n[1]; j++) {
      for (let i = 0; i < n[0]; i++) f[at(i, j, k)] = field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
    }
  }

  // One vertex in every cell the surface passes through, at the mean of its edge crossings.
  const id = new Int32Array(f.length).fill(-1);
  const pos: number[] = [];
  const nor: number[] = [];
  const role: string[] = [];
  const corner = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2]);
  const edges = corner.flatMap((_, a) => [1, 2, 4].filter((bit) => !(a & bit)).map((bit) => [a, a | bit]));
  const e = cell * 0.5;
  for (let k = 0; k < n[2] - 1; k++) {
    for (let j = 0; j < n[1] - 1; j++) {
      for (let i = 0; i < n[0] - 1; i++) {
        const v = corner.map(([a, b, c]) => f[at(i + a, j + b, k + c)]);
        const inside = v.reduce((s, d) => s + (d < 0 ? 1 : 0), 0);
        if (inside === 0 || inside === 8) continue;
        const p = [0, 0, 0];
        let count = 0;
        for (const [a, b] of edges) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          for (let q = 0; q < 3; q++) p[q] += lerp(corner[a][q], corner[b][q], t);
          count++;
        }
        const [x, y, z] = [lo[0] + (i + p[0] / count) * cell, lo[1] + (j + p[1] / count) * cell, lo[2] + (k + p[2] / count) * cell];
        const g = new THREE.Vector3(
          field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e),
        ).normalize();
        let near = Infinity;
        let who = '';
        for (const l of limbs) {
          const d = limbDistance(l, x, y, z);
          if (d < near) {
            near = d;
            who = l.role;
          }
        }
        id[at(i, j, k)] = pos.length / 3;
        pos.push(x, y, z);
        nor.push(g.x, g.y, g.z);
        role.push(who);
      }
    }
  }

  const faces = new Map<string, number[]>();
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    const votes = [a, b, c, d].map((v) => role[v]);
    const r = votes.sort((p, q) => votes.filter((v) => v === q).length - votes.filter((v) => v === p).length)[0];
    const list = faces.get(r) ?? [];
    faces.set(r, list);
    if (flip) list.push(a, c, b, a, d, c);
    else list.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < n[2] - 1; k++) {
    for (let j = 1; j < n[1] - 1; j++) {
      for (let i = 1; i < n[0] - 1; i++) {
        const here = f[at(i, j, k)] < 0;
        if (here !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !here);
        if (here !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !here);
        if (here !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !here);
      }
    }
  }

  const out = new Map<string, THREE.BufferGeometry>();
  for (const [r, list] of faces) {
    const remap = new Map<number, number>();
    const p: number[] = [];
    const m: number[] = [];
    const uv: number[] = [];
    const index = list.map((v) => {
      let w = remap.get(v);
      if (w === undefined) {
        remap.set(v, (w = p.length / 3));
        p.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
        m.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
        uv.push(pos[v * 3 + 1] * 40, pos[v * 3 + 2] * 40);
      }
      return w;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(m, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    out.set(r, g);
  }
  return out;
}

/** The driver's left hand in the steering wheel's space, closed round the grip. */
export function leftHand(cell: number): Map<string, THREE.BufferGeometry> {
  const limbs: Limb[] = [];
  const chain = (points: V3[], radii: number[], blend: number, roles: string[]) => {
    for (let i = 0; i < points.length - 1; i++) {
      limbs.push({ a: points[i], b: points[i + 1], ra: radii[i], rb: radii[i + 1], blend, role: roles[i] });
    }
  };
  // Back of the hand: four long bones fanning out from the wrist, flattened together.
  const knuckles: V3[] = [[0.1815, 0.0365, -0.004], [0.1865, 0.0135, 0.0015], [0.1865, -0.0095, -0.0005], [0.182, -0.031, -0.007]];
  knuckles.forEach((k, i) => {
    limbs.push({ a: [0.192, 0.026 - i * 0.0085, -0.08], b: k, ra: 0.0165, rb: 0.0138 - i * 0.0006, blend: 0.016, role: 'glove' });
  });
  // The heel and the pad at the base of the thumb, resting on the grip.
  limbs.push({ a: [0.181, -0.014, -0.066], b: [0.1765, -0.026, -0.022], ra: 0.0155, rb: 0.012, blend: 0.014, role: 'palm' });
  limbs.push({ a: [0.181, 0.028, -0.066], b: [0.1655, 0.0375, -0.0385], ra: 0.0165, rb: 0.0145, blend: 0.014, role: 'glove' });
  // Fingers over the back of the grip. Each keeps its own crease against the next.
  knuckles.forEach(([x, y, z], i) => {
    const r = [0.0112, 0.0114, 0.0109, 0.0098][i];
    const reach = [0.96, 1.04, 1, 0.86][i];
    chain([
      [x, y, z], [0.1755, y + 0.001, z + 0.032 * reach], [0.1525, y + 0.0015, 0.0375 * reach + 0.001], [0.1335, y + 0.001, 0.029 * reach],
    ], [r * 1.12, r, r * 0.95, r * 0.88], 0.0055, ['glove', 'glove', 'glove']);
  });
  // Thumb along the face of the wheel, beside the buttons.
  chain([[0.1655, 0.0375, -0.0385], [0.1475, 0.0495, -0.0285], [0.1275, 0.0545, -0.0235]], [0.0142, 0.0121, 0.0104], 0.007, ['glove', 'glove']);
  // Cuff.
  limbs.push({ a: [0.1925, 0.0165, -0.079], b: [0.1965, 0.032, -0.121], ra: 0.027, rb: 0.0315, blend: 0.01, role: 'glove' });
  // Stitched ribs over the back of the hand and the finger joints.
  const ribs = (x: number, y: number, z: number) => {
    const back = clamp((x - 0.186) / 0.008, 0, 1) * clamp((z + 0.062) / 0.01, 0, 1) * clamp((0.0 - z) / 0.01, 0, 1);
    const rib = Math.abs(((y + 0.0025) / 0.023 + 100) % 1 - 0.5);
    const fold = clamp((z - 0.012) / 0.008, 0, 1) * clamp((0.03 - z) / 0.008, 0, 1) * clamp((x - 0.17) / 0.008, 0, 1);
    return back * 0.0016 * clamp((rib - 0.36) / 0.1, 0, 1) + fold * 0.0009 * Math.sin(z * 1500);
  };
  return sculpt(limbs, cell, ribs);
}

/** A forearm in race overalls, one unit long up the y axis, with the elbow at the bottom. */
export function sleeve(): THREE.BufferGeometry {
  const rows = 44;
  const ring = 28;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const r = lerp(0.053, 0.0335, Math.min(1, t * 1.05) ** 0.9);
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      // Cloth gathers into slanted folds that tighten towards the cuff.
      const w = t * 13 + t * t * 15 + Math.sin(a + 0.7 + t * 4) * 2.1 + Math.sin(2 * a + t * 11) * 0.9;
      const depth = clamp(0.5 + 0.5 * Math.sin(a * 2 + t * 7.3) + 0.4 * Math.sin(a - t * 17), 0.08, 1.1);
      const fold = (Math.sin(w) * 0.6 + Math.sin(w * 1.9 + a) * 0.3) * (0.0014 + 0.0012 * t) * depth;
      pos.push(Math.cos(a) * (r + fold), t - 0.5, Math.sin(a) * (r + fold));
      uv.push(j / ring, t);
      if (i < rows && j < ring) {
        const k = i * (ring + 1) + j;
        index.push(k, k + ring + 1, k + 1, k + 1, k + ring + 1, k + ring + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  // Shade it at its real length, or the folds would look stretched.
  g.scale(1, 0.4, 1);
  g.computeVertexNormals();
  const m = g.attributes.normal;
  for (let i = 0; i <= rows; i++) {
    const [p, q] = [i * (ring + 1), i * (ring + 1) + ring];
    const v = new THREE.Vector3(m.getX(p) + m.getX(q), m.getY(p) + m.getY(q), m.getZ(p) + m.getZ(q)).normalize();
    m.setXYZ(p, v.x, v.y, v.z);
    m.setXYZ(q, v.x, v.y, v.z);
  }
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) / 0.4);
  return g;
}

/** A strap round the left wrist, between two points on the forearm. */
export function strap(a: V3, b: V3, radius: number): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a);
  const d = new THREE.Vector3(...b).sub(A);
  const h = d.length();
  const g = new THREE.LatheGeometry([[radius - 0.004, 0], [radius, 0.0012], [radius + 0.0006, h / 2], [radius, h - 0.0012], [radius - 0.004, h]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate(A.x, A.y, A.z);
}
