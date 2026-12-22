import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lerp } from '../core/math.ts';

/** One cross-section of a lofted body, looking along the car's length. */
export interface Section {
  z: number;
  /** Centre height, half width, and half heights above and below the centre. */
  y: number;
  w: number;
  up: number;
  down: number;
  /** 2 = ellipse, higher = boxier. */
  n?: number;
  x?: number;
}

export interface LoftOptions {
  radial?: number;
  /** Extra slices between each pair of sections. */
  smooth?: number;
  /** Portion of the ring to build, 0 at the bottom, 0.5 at the top, going up the left side. */
  from?: number;
  to?: number;
  capStart?: boolean;
  capEnd?: boolean;
  /** Length range that maps to U 0..1, so a livery lines up across separate parts. */
  uRange?: [number, number];
  flip?: boolean;
}

/** Fraction of the usual curve detail, for cars seen from a distance. */
let detail = 1;
/** Run a builder with coarser curves everywhere. */
export function atDetail<T>(share: number, build: () => T): T {
  const before = detail;
  detail = share;
  try {
    return build();
  } finally {
    detail = before;
  }
}
/** A segment count at the current detail. */
export const seg = (n: number, least = 3): number => Math.max(Math.min(n, least), Math.round(n * detail));

/** Skin a list of cross-sections. U runs along the car, V runs round it. */
export function loft(sections: Section[], o: LoftOptions = {}): THREE.BufferGeometry {
  const radial = seg(o.radial ?? 28, 8);
  const smooth = seg(o.smooth ?? 5, 1);
  const from = o.from ?? 0;
  const to = o.to ?? 1;
  const [u0, u1] = o.uRange ?? [sections[sections.length - 1].z, sections[0].z];
  const rows: Section[] = [];
  const cr = (a: number, b: number, c: number, d: number, t: number) =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < sections.length - 1; i++) {
    const A = sections[Math.max(0, i - 1)];
    const B = sections[i];
    const C = sections[i + 1];
    const D = sections[Math.min(sections.length - 1, i + 2)];
    for (let k = 0; k < smooth; k++) {
      const t = k / smooth;
      const f = (key: 'y' | 'w' | 'up' | 'down') => cr(A[key], B[key], C[key], D[key], t);
      rows.push({
        z: lerp(B.z, C.z, t),
        y: f('y'),
        w: Math.max(0.001, f('w')),
        up: Math.max(0.001, f('up')),
        down: Math.max(0.001, f('down')),
        n: lerp(B.n ?? 2.4, C.n ?? 2.4, t),
        x: cr(A.x ?? 0, B.x ?? 0, C.x ?? 0, D.x ?? 0, t),
      });
    }
  }
  rows.push(sections[sections.length - 1]);

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const s of rows) {
    const e = 2 / (s.n ?? 2.4);
    for (let j = 0; j <= radial; j++) {
      const v = lerp(from, to, j / radial);
      const a = v * Math.PI * 2;
      const sx = Math.sin(a);
      const cy = -Math.cos(a);
      const px = Math.sign(sx) * Math.abs(sx) ** e * s.w;
      const py = Math.sign(cy) * Math.abs(cy) ** e * (cy > 0 ? s.up : s.down);
      pos.push((s.x ?? 0) + px, s.y + py, s.z);
      uv.push((s.z - u0) / (u1 - u0), v);
    }
  }
  const ring = radial + 1;
  const forward = sections[0].z > sections[sections.length - 1].z;
  const quad = (a: number, b: number, c: number, d: number) => {
    if (forward !== !!o.flip) idx.push(a, c, b, b, c, d);
    else idx.push(a, b, c, b, d, c);
  };
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * ring + j;
      quad(a, a + 1, a + ring, a + ring + 1);
    }
  }
  const cap = (row: number, facingStart: boolean) => {
    const s = rows[row];
    const c = pos.length / 3;
    pos.push(s.x ?? 0, s.y, s.z);
    uv.push((s.z - u0) / (u1 - u0), 0.5);
    for (let j = 0; j < radial; j++) {
      const a = row * ring + j;
      if ((forward === facingStart) !== !!o.flip) idx.push(c, a, a + 1);
      else idx.push(c, a + 1, a);
    }
  };
  if (o.capStart) cap(0, true);
  if (o.capEnd) cap(rows.length - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A wing element described at stations across the span. Leading edge faces +z. */
export function wing(
  stations: { x: number; y: number; z: number; chord: number; pitch: number }[],
  thickness = 0.1,
): THREE.BufferGeometry {
  const profile: [number, number][] = [];
  const m = seg(9, 3);
  for (let i = 0; i <= m; i++) {
    const t = i / m;
    profile.push([t, 1.3 * thickness * (Math.sqrt(t) * 0.9 - t * 0.9) - 0.05 * Math.sin(t * Math.PI)]);
  }
  for (let i = m - 1; i > 0; i--) {
    const t = i / m;
    profile.push([t, -0.35 * thickness * (Math.sqrt(t) - t) - 0.08 * Math.sin(t * Math.PI)]);
  }
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const k = profile.length;
  stations.forEach((s, i) => {
    const c = Math.cos(s.pitch);
    const n = Math.sin(s.pitch);
    profile.forEach(([a, b], j) => {
      const l = -a * s.chord;
      const h = b * s.chord;
      pos.push(s.x, s.y + h * c - l * n, s.z + l * c + h * n);
      uv.push(i / (stations.length - 1), j / k);
    });
  });
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < k; j++) {
      const a = i * k + j;
      const b = i * k + ((j + 1) % k);
      idx.push(a, a + k, b, b, a + k, b + k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export type V3 = [number, number, number];

/** A strut between two points, optionally flattened into an aerofoil blade. */
export function strut(a: V3, b: V3, radius: number, flat = 1, segments = 8): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(radius, radius, dir.length(), seg(segments), 1);
  g.scale(1, 1, flat);
  // Keep the long side of the blade pointing down the car.
  const y = dir.clone().normalize();
  const z = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}

export function tube(points: V3[], radius: number, segments = 40, radial = 10, closed = false): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, 'centripetal');
  return new THREE.TubeGeometry(curve, seg(segments, 6), radius, seg(radial, 4), closed);
}

/** A thin upright panel from a side-view outline of [z, y] points. */
export function panel(outline: [number, number][], x: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  // Extrusion runs along z with the outline in x/y. Turn it so the outline lies in z/y.
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, x - thickness / 2, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  return flipWinding(g);
}

export function flipWinding(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const src = g.index ? g : withIndex(g);
  const i = src.index!;
  for (let k = 0; k < i.count; k += 3) {
    const a = i.getX(k);
    i.setX(k, i.getX(k + 1));
    i.setX(k + 1, a);
  }
  src.computeVertexNormals();
  return src;
}

export function mirrorX(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const m = g.clone();
  m.scale(-1, 1, 1);
  return flipWinding(m);
}

export function withIndex(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
  return g;
}

export function roundedBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const x = w / 2 - r;
  const y = h / 2 - r;
  s.moveTo(-x, -h / 2);
  s.lineTo(x, -h / 2);
  s.absarc(x, -y, r, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, y);
  s.absarc(x, y, r, 0, Math.PI / 2, false);
  s.lineTo(-x, h / 2);
  s.absarc(-x, y, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, -y);
  s.absarc(-x, -y, r, Math.PI, 1.5 * Math.PI, false);
  const bevel = Math.min(r * 0.6, d * 0.3);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d - bevel * 2,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: seg(2, 1),
    curveSegments: seg(5, 1),
  });
  g.translate(0, 0, -d / 2 + bevel);
  return g;
}

export interface PartGeometry {
  /** Which material this belongs to. The livery decides what each role looks like. */
  role: string;
  geometry: THREE.BufferGeometry;
}

/** Collects geometry by material role, then merges each set into one piece. */
export class PartBuilder {
  private readonly sets = new Map<string, THREE.BufferGeometry[]>();

  add(role: string, ...geometries: THREE.BufferGeometry[]): this {
    const list = this.sets.get(role) ?? [];
    for (const g of geometries) {
      const c = withIndex(g.clone());
      for (const name of Object.keys(c.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') c.deleteAttribute(name);
      }
      if (!c.attributes.uv) {
        c.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2));
      }
      if (!c.attributes.normal) c.computeVertexNormals();
      list.push(c);
    }
    this.sets.set(role, list);
    return this;
  }

  /** Add a part and its mirror image on the other side of the car. */
  pair(role: string, ...geometries: THREE.BufferGeometry[]): this {
    for (const g of geometries) this.add(role, g, mirrorX(g));
    return this;
  }

  build(): PartGeometry[] {
    return [...this.sets].map(([role, list]) => {
      const geometry = mergeGeometries(list, false)!;
      if (role === 'carbon') weave(geometry);
      return { role, geometry };
    });
  }
}

/** Lay carbon cloth over a part at its true size, whatever shape it is. */
function weave(g: THREE.BufferGeometry): void {
  const { position: p, normal: n, uv } = g.attributes;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    if (y >= x && y >= z) uv.setXY(i, p.getX(i), p.getZ(i));
    else if (x >= z) uv.setXY(i, p.getZ(i), p.getY(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
}
