import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, lerp, rng } from '../core/math.ts';
import type { Track } from '../track/track.ts';
import { withIndex } from './geom.ts';
import { DETAIL_LAYER } from './mirrors.ts';
import type { Theme } from './themes.ts';

/** Sprays of leaves on a clear background: broad leaves in the left half, needles in the right. */
function leafTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const random = rng(91);
  const leaf = (x: number, y: number, a: number, len: number, wide: number, k: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = `rgb(${k},${k},${k * 0.94})`;
    g.beginPath();
    g.ellipse(len / 2, 0, len / 2, wide, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  for (const [half, count] of [[0, 330], [1, 420]] as const) {
    g.save();
    g.beginPath();
    g.rect(half * 256 + 2, 2, 252, 252);
    g.clip();
    for (let i = 0; i < count; i++) {
      // Dark leaves first, bright ones on top.
      const u = i / count;
      const a = random() * Math.PI * 2;
      const r = 98 * Math.sqrt(random()) * (0.75 + 0.25 * Math.sin(a * 5 + half));
      const k = lerp(96, 246, u * 0.75 + random() * 0.25);
      const [x, y] = [half * 256 + 128 + Math.cos(a) * r, 128 + Math.sin(a) * r];
      if (half) for (let q = -2; q <= 2; q++) leaf(x, y, a + q * 0.32, 26, 1.5, k);
      else leaf(x, y, a + (random() - 0.5) * 1.6, 17 + random() * 9, 5 + random() * 2.5, k);
    }
    g.restore();
  }
  return cutout(c);
}

function bladeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  const random = rng(17);
  for (let i = 0; i < 64; i++) {
    const x = 5 + random() * 118;
    const top = 4 + random() ** 0.7 * 42;
    const lean = (random() - 0.5) * 22;
    const k = 130 + random() * 120;
    g.fillStyle = `rgb(${k},${k},${k * 0.9})`;
    g.beginPath();
    g.moveTo(x - 2, 64);
    g.quadraticCurveTo(x - 1 + lean * 0.3, 40, x + lean, top);
    g.quadraticCurveTo(x + 2 + lean * 0.3, 40, x + 2, 64);
    g.fill();
  }
  return cutout(c);
}

/** Give clear texels the colour of the drawing, so edges do not go dark in the distance. */
function cutout(c: HTMLCanvasElement): THREE.CanvasTexture {
  const g = c.getContext('2d')!;
  const d = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    if (d.data[i + 3] === 0) {
      d.data[i] = d.data[i + 1] = d.data[i + 2] = 150;
      d.data[i + 3] = 1;
    }
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Crown {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  cards: number;
  size: number;
}

/** Leaf cards scattered through a set of ellipsoids, shaded as if the crown were one soft shape. */
function foliage(crowns: Crown[], needles: boolean, color: THREE.Color, seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const lowest = Math.min(...crowns.map((c) => c.y - c.ry));
  const highest = Math.max(...crowns.map((c) => c.y + c.ry));
  const [dir, u, v, p, n] = [0, 0, 0, 0, 0].map(() => new THREE.Vector3());
  for (const c of crowns) {
    for (let i = 0; i < c.cards; i++) {
      const y = 1 - (2 * (i + 0.5)) / c.cards;
      const a = i * 2.399963 + random() * 0.6;
      const ring = Math.sqrt(1 - y * y);
      dir.set(Math.cos(a) * ring, y, Math.sin(a) * ring);
      const depth = 0.55 + 0.4 * random();
      p.set(c.x + dir.x * c.rx * depth, c.y + dir.y * c.ry * depth, c.z + dir.z * c.rx * depth);
      n.set(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(1.5).add(dir).normalize();
      u.set(random() - 0.5, random() - 0.5, random() - 0.5).cross(n).normalize();
      v.crossVectors(n, u);
      const size = c.size * (0.8 + random() * 0.45);
      const base = pos.length / 3;
      const light = lerp(0.42, 1.18, clamp((p.y - lowest) / (highest - lowest), 0, 1)) * lerp(0.72, 1.1, depth) * (0.88 + random() * 0.24);
      const flip = random() < 0.5;
      for (const [q, r] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(p.x + (u.x * q + v.x * r) * size, p.y + (u.y * q + v.y * r) * size, p.z + (u.z * q + v.z * r) * size);
        nor.push(dir.x * 0.85, dir.y * 0.85 + 0.35, dir.z * 0.85);
        uv.push((needles ? 0.5 : 0) + ((flip ? -q : q) * 0.5 + 0.5) * 0.5, r * 0.5 + 0.5);
        col.push(color.r * light, color.g * light, color.b * light);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function trunk(points: [number, number, number, number][], color: THREE.Color): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const g = new THREE.CylinderGeometry(b[3], a[3], d.length(), 7, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    parts.push(withIndex(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)));
  }
  const g = mergeGeometries(parts)!;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => color.toArray()).flat(), 3));
  return g;
}

export interface Spot {
  x: number;
  y: number;
  z: number;
  scale: number;
  /** Position along the lap, metres. */
  s: number;
}

/** Umbrella pines, cypresses and broad trees, grouped by where they stand so unseen ones are skipped. */
export function buildTrees(track: Track, t: Theme, spots: Spot[], random: () => number): THREE.Group {
  const group = new THREE.Group();
  const leaf = new THREE.Color(t.foliage).multiplyScalar(1.75);
  const bark = new THREE.Color('#6b5342');
  const kinds = [
    {
      wood: trunk([[0, 0, 0, 0.24], [0.15, 3.2, 0.1, 0.17], [0, 5.6, 0, 0.14]], bark),
      wood2: trunk([[0, 5, 0, 0.13], [1.5, 6.5, 0.5, 0.05]], bark),
      wood3: trunk([[0, 4.8, 0, 0.13], [-1.4, 6.5, -0.7, 0.05]], bark),
      green: foliage([
        { x: 0, y: 7.1, z: 0, rx: 2.6, ry: 0.95, cards: 54, size: 0.72 },
        { x: 1.7, y: 6.7, z: 0.6, rx: 1.6, ry: 0.7, cards: 28, size: 0.62 },
        { x: -1.5, y: 6.75, z: -0.8, rx: 1.6, ry: 0.7, cards: 28, size: 0.62 },
      ], true, leaf, 3),
    },
    {
      wood: trunk([[0, 0, 0, 0.16], [0, 1.6, 0, 0.12]], bark),
      green: foliage([
        { x: 0, y: 2.2, z: 0, rx: 0.85, ry: 1.7, cards: 40, size: 0.44 },
        { x: 0, y: 4.8, z: 0, rx: 0.8, ry: 2.2, cards: 44, size: 0.42 },
        { x: 0, y: 7.3, z: 0, rx: 0.42, ry: 1.7, cards: 24, size: 0.3 },
      ], true, leaf.clone().multiply(new THREE.Color(0.62, 0.72, 0.7)), 5),
    },
    {
      wood: trunk([[0, 0, 0, 0.24], [0.1, 1.8, 0, 0.17], [0, 3.2, 0, 0.1]], bark),
      green: foliage([
        { x: 0, y: 4.5, z: 0, rx: 2.1, ry: 1.9, cards: 66, size: 0.68 },
        { x: 1.3, y: 3.6, z: 0.9, rx: 1.4, ry: 1.2, cards: 28, size: 0.58 },
        { x: -1.2, y: 3.8, z: -0.8, rx: 1.4, ry: 1.2, cards: 28, size: 0.58 },
      ], false, leaf.clone().multiply(new THREE.Color(1.08, 1.02, 0.85)), 7),
    },
  ];
  const green = new THREE.MeshStandardMaterial({
    map: leafTexture(), vertexColors: true, roughness: 1, side: THREE.DoubleSide, alphaTest: 0.34, forceSinglePass: true,
  });
  // Cards are lit by the crown they belong to, whichever way they face.
  green.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  const wood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const SECTORS = 12;
  const sets: { m: THREE.Matrix4; tint: THREE.Color }[][] = Array.from({ length: SECTORS * 3 }, () => []);
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const p of spots) {
    const kind = random() < 0.45 ? 0 : random() < 0.45 ? 1 : 2;
    const sector = Math.min(SECTORS - 1, Math.floor((p.s / track.length) * SECTORS));
    const shade = 0.8 + random() * 0.4;
    sets[sector * 3 + kind].push({
      m: new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, p.y, p.z), turn.setFromAxisAngle(up, random() * 7),
        new THREE.Vector3(p.scale, p.scale * (0.9 + random() * 0.3), p.scale),
      ),
      tint: new THREE.Color(shade * (0.94 + random() * 0.14), shade, shade * 0.95),
    });
  }
  sets.forEach((set, k) => {
    if (!set.length) return;
    const kind = kinds[k % 3];
    const woods = [kind.wood, kind.wood2, kind.wood3].filter((g) => g !== undefined);
    for (const [g, m] of [[kind.green, green], [woods.length > 1 ? mergeGeometries(woods)! : woods[0], wood]] as const) {
      const mesh = new THREE.InstancedMesh(g, m, set.length);
      set.forEach((s, i) => {
        mesh.setMatrixAt(i, s.m);
        if (m === green) mesh.setColorAt(i, s.tint);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = m === wood;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  });
  return group;
}

/** Tufts along the verges. Only the patches near the camera are drawn. */
export class Tufts {
  readonly root = new THREE.Group();
  private readonly patches: { mesh: THREE.InstancedMesh; x: number; z: number }[] = [];

  constructor(track: Track, t: Theme, count: number) {
    if (count === 0) return;
    const random = rng(404);
    const quad = (turn: number) => {
      const g = new THREE.PlaneGeometry(0.7, 0.3).translate(0, 0.14, 0).rotateY(turn);
      const n = g.attributes.normal;
      for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
      return g;
    };
    const tuft = mergeGeometries([quad(0), quad(1.05), quad(2.1)])!;
    const material = new THREE.MeshStandardMaterial({ map: bladeTexture(), roughness: 1, side: THREE.DoubleSide, alphaTest: 0.4, forceSinglePass: true });
    material.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    const [green, dry] = [new THREE.Color(t.grass).multiplyScalar(1.05), new THREE.Color(t.grassDry).multiplyScalar(0.95)];
    const length = 60;
    const n = Math.round(track.length / length);
    const each = Math.round(count / n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const mesh = new THREE.InstancedMesh(tuft, material, each);
      let placed = 0;
      for (let tries = 0; placed < each && tries < each * 6; tries++) {
        const s = (k + random()) * length;
        const i = track.indexAt(s);
        const side = random() < 0.5 ? track.left : track.right;
        const near = track.halfWidth[i] + side.kerb[i] + 0.5;
        // Mown short beside the road, left to grow by the barrier.
        const u = random() ** 0.75;
        const d = lerp(near, side.wall[i] - 0.25, u);
        const ground = track.ground(s, side.sign * d);
        if (ground.kind !== 'grass') continue;
        const p = track.position(s, side.sign * d);
        const tall = (0.32 + 0.3 * random()) * (1 + 1.1 * Math.max(0, u - 0.8) * 5);
        const wide = 0.75 + random() * 0.6;
        mesh.setMatrixAt(placed, m.compose(new THREE.Vector3(p.x, ground.y - 0.01, p.z), q.setFromAxisAngle(up, random() * 7), new THREE.Vector3(wide, tall, wide)));
        mesh.setColorAt(placed, c.copy(green).lerp(dry, random() * 0.9).multiplyScalar(0.85 + random() * 0.3));
        placed++;
      }
      mesh.count = placed;
      mesh.layers.set(DETAIL_LAYER);
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      const mid = track.position((k + 0.5) * length, 0);
      this.patches.push({ mesh, x: mid.x, z: mid.z });
      this.root.add(mesh);
    }
  }

  update(eye: THREE.Vector3): void {
    for (const p of this.patches) p.mesh.visible = Math.hypot(p.x - eye.x, p.z - eye.z) < 130;
  }
}
