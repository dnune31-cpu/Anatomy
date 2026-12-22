import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lerp, mod, rng, smoothstep } from '../core/math.ts';
import type { Track } from '../track/track.ts';
import { withIndex } from './geom.ts';
import { finish, labelTexture, SPONSORS } from './textures.ts';
import { groundMaterial } from './trackMesh.ts';
import type { Theme } from './themes.ts';

export interface StandSite {
  /** Middle of the stand along the lap. */
  s: number;
  side: 1 | -1;
  length: number;
  rows: number;
}

/** Trackside places picked from the corners, so they move with the circuit. */
export function standSites(track: Track): StandSite[] {
  const c = (name: string) => track.corners.find((k) => k.name === name) ?? track.corners[0];
  const sites: StandSite[] = [
    { s: 20, side: 1, length: 190, rows: 17 },
    { s: 260, side: 1, length: 150, rows: 13 },
    { s: track.corners[0].s - 130, side: 1, length: 110, rows: 14 },
  ];
  for (const [name, along, length, rows] of [
    [track.corners[0].name, 70, 80, 14], ['Onda Lunga', 0, 110, 12], ['Tornante', -110, 90, 12], ['Cava', 0, 70, 10], ['Faro', -110, 90, 12], ['Molo', 0, 90, 12],
  ] as const) {
    const k = c(name);
    sites.push({ s: k.s + along, side: k.left ? -1 : 1, length, rows });
  }
  return sites;
}

export interface SceneryOptions {
  crowd: number;
  trees: number;
}

export function buildScenery(track: Track, t: Theme, o: SceneryOptions): THREE.Group {
  const group = new THREE.Group();
  const random = rng(2024);
  const { cl, n } = track;

  const std = (color: string, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const steel = std('#9aa1a8', 0.5, 0.5);
  const dark = std('#25292e', 0.7);
  const pale = std('#d8d9d6', 0.85);
  const wallGrey = std('#6d747b', 0.85);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f4f7ff').multiplyScalar(t.floodlights ? 5 : 0.8) });
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (m: THREE.Material, g: THREE.BufferGeometry, matrix?: THREE.Matrix4) => {
    const c = withIndex(g.clone());
    if (matrix) c.applyMatrix4(matrix);
    const list = buckets.get(m) ?? [];
    list.push(c);
    buckets.set(m, list);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

  /** A frame whose local +z runs along the lap and +x points away from the track. */
  const frame = (s: number, side: 1 | -1, out: number): THREE.Matrix4 => {
    const i = track.indexAt(s);
    const d = side * ((side > 0 ? track.left : track.right).wall[i] + out);
    const p = track.position(s, 0);
    const m = new THREE.Matrix4();
    const h = p.heading;
    const X = new THREE.Vector3(Math.cos(h) * side, 0, -Math.sin(h) * side);
    const Y = new THREE.Vector3(0, 1, 0);
    const Z = new THREE.Vector3().crossVectors(X, Y);
    m.makeBasis(X, Y, Z);
    m.setPosition(p.x + Math.cos(h) * d, track.elevation[i], p.z - Math.sin(h) * d);
    return m;
  };

  // ------------------------------------------------------------ terrain
  group.add(buildTerrain(track, t));
  group.add(buildHills(t, random));

  // ------------------------------------------------------------ grandstands and crowd
  const seats: { m: THREE.Matrix4; x: number; y: number; z: number }[] = [];
  const blocked: { x: number; z: number; r: number }[] = [];
  for (const site of standSites(track)) {
    // Stands are straight, so sit them clear of the barrier over their full length.
    let push = 7;
    const mid = frame(site.s, site.side, 0);
    const inv = mid.clone().invert();
    for (let a = -site.length / 2; a <= site.length / 2; a += 5) {
      const i = track.indexAt(site.s + a);
      const w = (site.side > 0 ? track.left : track.right).wall[i] * site.side;
      const q = track.position(site.s + a, w);
      const l = new THREE.Vector3(q.x, 0, q.z).applyMatrix4(inv);
      push = Math.max(push, l.x + 7);
    }
    const m = frame(site.s, site.side, push);
    const L = site.length;
    const base = 1.6;
    for (let r = 0; r < site.rows; r++) {
      const y = base + r * 0.52;
      put(pale, box(0.86, 0.52, L, r * 0.86, y - 0.26, 0), m);
      for (let z = -L / 2 + 0.6; z < L / 2 - 0.4; z += 0.62) {
        if (Math.abs(mod(z + L / 2, 22) - 11) > 10.3) continue;
        seats.push({ m, x: r * 0.86 + 0.1, y, z });
      }
    }
    const depth = site.rows * 0.86;
    const top = base + site.rows * 0.52;
    put(dark, box(0.25, base, L, -0.5, base / 2, 0), m);
    put(dark, box(depth, 0.2, L, depth / 2, 0.8, 0), m);
    for (let z = -L / 2; z <= L / 2 + 0.1; z += L / Math.round(L / 18)) {
      put(steel, box(0.3, top + 5.2, 0.3, depth + 0.6, (top + 5.2) / 2, z), m);
      put(steel, new THREE.BoxGeometry(depth + 3.6, 0.28, 0.24).rotateZ(-0.09).translate(depth / 2 - 0.9, top + 4.9, z), m);
      put(wallGrey, box(depth, top, 0.16, depth / 2 + 0.3, top / 2 - 0.6, z), m);
    }
    const roof = std('#e6e7e6', 0.55);
    put(roof, new THREE.BoxGeometry(depth + 4.4, 0.14, L + 2).rotateZ(-0.09).translate(depth / 2 - 0.9, top + 5.1, 0), m);
    const sign = SPONSORS[Math.floor(random() * SPONSORS.length)];
    const fascia = new THREE.MeshStandardMaterial({
      map: labelTexture(`${sign[0]}     ${sign[0]}     ${sign[0]}`, 2048, 64, sign[1], sign[2], 50), roughness: 0.6,
    });
    put(fascia, new THREE.PlaneGeometry(L, 1.1).rotateY(-Math.PI / 2).translate(-0.64, 1.05, 0), m);
    const at = new THREE.Vector3(depth / 2, 0, 0).applyMatrix4(m);
    blocked.push({ x: at.x, z: at.z, r: L / 2 + 10 });
  }
  group.add(buildCrowd(seats, o.crowd, random));

  // ------------------------------------------------------------ pit building on the inside of the main straight
  const pit = frame(-10, -1, 13);
  const PL = 230;
  put(pale, box(11, 4.2, PL, 5.5, 2.1, 0), pit);
  put(dark, box(13, 0.3, PL + 3, 5.3, 4.35, 0), pit);
  const glass = new THREE.MeshPhysicalMaterial({ color: t.floodlights ? '#c9b98a' : '#33454f', roughness: 0.08, metalness: 0.6, emissive: t.floodlights ? '#8a713c' : '#000000' });
  put(glass, box(9, 3, PL - 4, 5.6, 6, 0), pit);
  put(pale, box(13.5, 0.35, PL + 3, 5, 7.7, 0), pit);
  put(steel, box(0.08, 1, PL, -1.2, 8.3, 0), pit);
  for (let z = -PL / 2 + 6; z < PL / 2; z += 11.4) {
    put(dark, box(0.1, 3.2, 7.4, -0.04, 1.65, z), pit);
    put(steel, box(0.4, 7.6, 0.4, -1.1, 3.8, z + 5.7), pit);
  }
  put(std(t.asphalt, 0.9), box(11.5, 0.06, PL + 60, -5.9, 0.03, 0), pit);
  const pc = new THREE.Vector3(5, 0, 0).applyMatrix4(pit);
  blocked.push({ x: pc.x, z: pc.z, r: PL / 2 + 25 });
  // Control tower.
  const tower = frame(-150, -1, 16);
  put(pale, box(9, 19, 9, 5, 9.5, 0), tower);
  put(glass, box(11, 3.4, 11, 5, 20.4, 0), tower);
  put(dark, box(12, 0.5, 12, 5, 22.3, 0), tower);

  // ------------------------------------------------------------ gantries
  const lamps: THREE.MeshBasicMaterial[] = [];
  const startLamps = new THREE.Group();
  startLamps.userData.lamps = lamps;
  startLamps.name = 'startLamps';
  group.add(startLamps);
  const gantry = (s: number, text: string, bg: string, ink: string, lights = false) => {
    const i = track.indexAt(s);
    const p = track.position(s, 0);
    const wl = track.left.wall[i];
    const wr = track.right.wall[i];
    const m = new THREE.Matrix4().makeRotationY(p.heading).setPosition(p.x, track.elevation[i], p.z);
    const span = wl + wr + 1.4;
    const mid = (wl - wr) / 2;
    for (const x of [wl + 0.7, -wr - 0.7]) put(steel, box(0.5, 7.6, 0.7, x, 3.8, 0), m);
    put(steel, box(span, 0.35, 0.8, mid, 7.5, 0), m);
    put(steel, box(span, 0.35, 0.8, mid, 5.9, 0), m);
    const mat = new THREE.MeshStandardMaterial({ map: labelTexture(text, 2048, 192, bg, ink, 150), roughness: 0.6 });
    put(mat, new THREE.PlaneGeometry(span - 1.6, 1.5).rotateY(Math.PI).translate(mid, 6.7, -0.46), m);
    put(mat, new THREE.PlaneGeometry(span - 1.6, 1.5).translate(mid, 6.7, 0.46), m);
    if (lights) {
      for (let k = 0; k < 5; k++) put(dark, box(0.55, 1.1, 0.25, (k - 2) * 0.95, 5.1, -0.4), m);
      // The start lamps are separate meshes, so race control can light them one by one.
      for (let k = 0; k < 5; k++) {
        const lens = new THREE.MeshBasicMaterial({ color: '#2a0d08' });
        lamps.push(lens);
        for (const y of [4.86, 5.32]) {
          const disc = new THREE.Mesh(new THREE.CircleGeometry(0.19, 20).rotateY(Math.PI).translate((2 - k) * 0.95, y, -0.54), lens);
          disc.applyMatrix4(m);
          startLamps.add(disc);
        }
      }
    }
  };
  gantry(3, track.def.name.toUpperCase(), '#14181d', '#ffffff', true);
  gantry(track.corners[2].s + 90, 'OSTRO TYRES      OSTRO TYRES', '#e8b530', '#17181a');
  gantry(track.corners[8].s + 200, 'CORDINO      VELAGO AIR      CORDINO', '#d2452c', '#ffffff');

  // ------------------------------------------------------------ marker boards: braking distances and DRS
  const post = (s: number, side: 1 | -1, text: string, bg: string, ink: string, w = 1.1, h = 1.1) => {
    const i = track.indexAt(s);
    const edge = side > 0 ? track.left : track.right;
    const d = side * Math.min(track.halfWidth[i] + 4.6, edge.wall[i] - 0.6);
    const p = track.position(s, d);
    const m = new THREE.Matrix4().makeRotationY(p.heading + Math.PI).setPosition(p.x, p.y, p.z);
    const mat = new THREE.MeshStandardMaterial({ map: labelTexture(text, 128, 128, bg, ink, text.length > 3 ? 52 : 74), roughness: 0.6 });
    put(mat, new THREE.PlaneGeometry(w, h).translate(0, 1.2, 0.05), m);
    put(dark, box(w + 0.06, h + 0.06, 0.06, 0, 1.2, 0), m);
    put(dark, box(0.08, 0.9, 0.08, 0, 0.4, -0.02), m);
  };
  for (const c of track.corners) {
    const i = track.indexAt(c.s);
    let v = 0;
    for (let k = 0; k < 120; k++) v = Math.max(v, track.line.speed[mod(i - k, n)]);
    if (v - track.line.speed[i] < 24) continue;
    const entry = c.s - c.radius * 0.7;
    const side: 1 | -1 = c.left ? -1 : 1;
    for (const m of v > 75 ? [200, 150, 100, 50] : [100, 50]) post(entry - m, side, String(m), '#ffffff', '#111111');
  }
  track.drsZones.forEach((z) => {
    post(z.detection, -1, 'DET', '#1e2a38', '#ffffff');
    post(z.start, -1, 'DRS', '#1f9d57', '#ffffff');
    post(z.start, 1, 'DRS', '#1f9d57', '#ffffff');
  });

  // ------------------------------------------------------------ floodlight masts
  const masts = t.floodlights ? 46 : 14;
  for (let k = 0; k < masts; k++) {
    const m = frame((k / masts) * track.length, k % 2 ? 1 : -1, 5);
    put(steel, new THREE.CylinderGeometry(0.16, 0.3, 18, 8).translate(0, 9, 0), m);
    put(dark, box(0.4, 1.5, 4.4, -0.2, 18, 0), m);
    for (let a = 0; a < 4; a++) put(lamp, box(0.12, 1.1, 0.9, -0.46, 18, -1.65 + a * 1.1), m);
  }

  for (const [m, list] of buckets) {
    for (const g of list) for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    const mesh = new THREE.Mesh(mergeGeometries(list, false)!, m);
    mesh.castShadow = m !== glass && m !== lamp;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }

  group.add(buildTrees(track, t, o.trees, blocked, random));
  void cl;
  void lerp;
  return group;
}

/** Nearest-track lookup on a coarse subset of samples. */
function nearest(track: Track, x: number, z: number): { dist: number; index: number } {
  let bd = Infinity;
  let bi = 0;
  for (let i = 0; i < track.n; i += 6) {
    const d = (track.cl.x[i] - x) ** 2 + (track.cl.z[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      bi = i;
    }
  }
  return { dist: Math.sqrt(bd), index: bi };
}

function wobble(x: number, z: number): number {
  return Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.013 - 0.4) * 0.6 + Math.sin(x * 0.027 + z * 0.019) * 0.4;
}

function terrainHeight(track: Track, x: number, z: number): number {
  const { dist, index } = nearest(track, x, z);
  const y = track.elevation[index];
  const wall = Math.max(track.left.wall[index], track.right.wall[index]);
  const away = smoothstep(wall + 4, wall + 170, dist);
  const under = 1 - smoothstep(wall + 1, wall + 9, dist);
  return y - 0.45 - under * 2.2 + away * (wobble(x, z) * 9 + 1) - smoothstep(500, 1100, dist) * 10;
}

function buildTerrain(track: Track, t: Theme): THREE.Mesh {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.cl.x[i]);
    maxX = Math.max(maxX, track.cl.x[i]);
    minZ = Math.min(minZ, track.cl.z[i]);
    maxZ = Math.max(maxZ, track.cl.z[i]);
  }
  const pad = 700;
  const step = 14;
  const nx = Math.ceil((maxX - minX + pad * 2) / step);
  const nz = Math.ceil((maxZ - minZ + pad * 2) / step);
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  const idx: number[] = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = minX - pad + i * step;
      const z = minZ - pad + j * step;
      const k = (j * (nx + 1) + i) * 3;
      pos[k] = x;
      pos[k + 1] = terrainHeight(track, x, z);
      pos[k + 2] = z;
      if (i < nx && j < nz) {
        const a = j * (nx + 1) + i;
        idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, groundMaterial(t.grass, t.grassDry, 0.11, 1, 3));
  mesh.receiveShadow = true;
  return mesh;
}

function buildHills(t: Theme, random: () => number): THREE.Mesh {
  const seg = 220;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const phase = [random() * 9, random() * 9, random() * 9];
  const base = new THREE.Color(t.hills);
  const far = new THREE.Color(t.fogColor);
  const layers = [[1750, 95, 0.32], [2500, 210, 0.58], [3400, 380, 0.78]] as const;
  layers.forEach(([radius, height, mist], L) => {
    const start = pos.length / 3;
    const c = base.clone().lerp(far, mist);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const h =
        height * (0.35 + 0.3 * Math.sin(a * 3 + phase[L]) + 0.18 * Math.sin(a * 7 + phase[L] * 2) + 0.11 * Math.sin(a * 17 + phase[L] * 3) + 0.05 * Math.sin(a * 41 + L));
      pos.push(Math.sin(a) * radius, -60, Math.cos(a) * radius + 450, Math.sin(a) * radius, Math.max(-20, h), Math.cos(a) * radius + 450);
      for (let k = 0; k < 2; k++) col.push(c.r, c.g, c.b);
      if (i < seg) {
        const b = start + i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
}

function buildCrowd(
  seats: { m: THREE.Matrix4; x: number; y: number; z: number }[], limit: number, random: () => number,
): THREE.InstancedMesh {
  const body = new THREE.BoxGeometry(0.42, 0.62, 0.3).translate(0, 0.31, 0);
  const head = new THREE.IcosahedronGeometry(0.13, 0).translate(0, 0.77, 0);
  const paint = (g: THREE.BufferGeometry, k: number[]) => {
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) c.set(k, i);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return withIndex(g);
  };
  // The head stays skin-toned because its vertex colour cancels most of the shirt tint.
  const g = mergeGeometries([paint(body, [1, 1, 1]), paint(head, [0.72, 0.55, 0.44])], false)!;
  const filled = seats.filter(() => random() < 0.86);
  const count = Math.min(limit, filled.length);
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), count);
  const shirts = ['#e4e2da', '#c9402f', '#1f4e8c', '#2a2d31', '#e6b53a', '#6fbcae', '#8b2f45', '#f3f3f3', '#4d7a43', '#d97b3a'].map((c) => new THREE.Color(c));
  const stride = filled.length / count;
  const local = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    const s = filled[Math.floor(i * stride)];
    const k = 0.92 + random() * 0.2;
    e.set(0, -Math.PI / 2 + (random() - 0.5) * 0.7, 0);
    local.compose(new THREE.Vector3(s.x, s.y, s.z + (random() - 0.5) * 0.12), q.setFromEuler(e), new THREE.Vector3(k, k * (random() < 0.2 ? 1.35 : 1), k));
    mesh.setMatrixAt(i, local.premultiply(s.m));
    mesh.setColorAt(i, shirts[Math.floor(random() * shirts.length)]);
  }
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  return mesh;
}

function buildTrees(
  track: Track, t: Theme, count: number, blocked: { x: number; z: number; r: number }[], random: () => number,
): THREE.Group {
  const group = new THREE.Group();
  const leaf = new THREE.Color(t.foliage);
  const bark = new THREE.Color('#5a4636');
  const shade = (g: THREE.BufferGeometry, c: THREE.Color, low: number, high: number) => {
    const p = g.attributes.position;
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < p.count; i++) {
      y0 = Math.min(y0, p.getY(i));
      y1 = Math.max(y1, p.getY(i));
    }
    const out = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = lerp(low, high, (p.getY(i) - y0) / (y1 - y0 || 1));
      out.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(out, 3));
    return withIndex(g);
  };
  const blob = (r: number, x: number, y: number, z: number, flat: number, seed: number) => {
    const g = new THREE.IcosahedronGeometry(r, 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const k = 1 + 0.16 * Math.sin(v.x * 5 / r + seed) * Math.cos(v.z * 5 / r + seed * 2) + 0.1 * Math.sin(v.y * 9 / r + seed);
      p.setXYZ(i, v.x * k, v.y * k * flat, v.z * k);
    }
    g.computeVertexNormals();
    return g.translate(x, y, z);
  };
  // Umbrella pine, cypress and a round broadleaf.
  const pine = mergeGeometries([
    shade(new THREE.CylinderGeometry(0.14, 0.26, 6, 6).translate(0, 3, 0), bark, 0.6, 1),
    shade(blob(2.5, 0, 6.9, 0, 0.42, 1), leaf, 0.5, 1.25),
    shade(blob(1.7, 1.5, 6.3, 0.7, 0.45, 4), leaf, 0.5, 1.15),
    shade(blob(1.6, -1.4, 6.4, -0.8, 0.45, 7), leaf, 0.5, 1.15),
  ])!;
  const cypress = mergeGeometries([shade(blob(1, 0, 0, 0, 1, 2).scale(0.85, 4.2, 0.85).translate(0, 4.4, 0), leaf.clone().multiplyScalar(0.72), 0.55, 1.2)])!;
  const round = mergeGeometries([
    shade(new THREE.CylinderGeometry(0.13, 0.22, 2.6, 6).translate(0, 1.3, 0), bark, 0.6, 1),
    shade(blob(2.1, 0, 4, 0, 0.92, 3), leaf, 0.45, 1.3),
    shade(blob(1.4, 1.1, 3.4, 0.9, 0.9, 5), leaf, 0.45, 1.15),
  ])!;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const placed: THREE.Matrix4[][] = [[], [], []];
  let tries = 0;
  while (placed[0].length + placed[1].length + placed[2].length < count && tries++ < count * 12) {
    const i = Math.floor(random() * track.n);
    const side = random() < 0.5 ? 1 : -1;
    const wall = (side > 0 ? track.left : track.right).wall[i];
    const d = side * (wall + 11 + random() ** 1.7 * 170);
    const h = track.cl.heading[i];
    // Clump them together.
    const x = track.cl.x[i] + Math.cos(h) * d;
    const z = track.cl.z[i] - Math.sin(h) * d;
    if (wobble(x * 2.7, z * 2.7) < -0.12) continue;
    const near = nearest(track, x, z);
    if (near.dist < Math.max(track.left.wall[near.index], track.right.wall[near.index]) + 9) continue;
    if (blocked.some((b) => (b.x - x) ** 2 + (b.z - z) ** 2 < b.r * b.r)) continue;
    const kind = random() < 0.45 ? 0 : random() < 0.45 ? 1 : 2;
    const k = 0.85 + random() * 0.75;
    placed[kind].push(new THREE.Matrix4().compose(
      new THREE.Vector3(x, terrainHeight(track, x, z) - 0.2, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), random() * 7),
      new THREE.Vector3(k, k * (0.9 + random() * 0.3), k),
    ));
  }
  [pine, cypress, round].forEach((g, k) => {
    if (!placed[k].length) return;
    const mesh = new THREE.InstancedMesh(g, material, placed[k].length);
    const tint = new THREE.Color();
    placed[k].forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, tint.setHSL(0.0, 0, 0.82 + random() * 0.3));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  });
  return group;
}

void finish;
