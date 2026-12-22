import * as THREE from 'three';
import { clamp } from '../core/math.ts';

/** A piece of the car, in the place it occupies when assembled. */
export interface Placed {
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
}

/**
 * Darken the places light has trouble reaching, and store the result as vertex colours.
 * Baking again multiplies the two, so a fine pass can follow a coarse one.
 * The car is filled into a coarse grid once, then a fan of short rays from every vertex
 * counts how much of the sky is blocked.
 */
export function bakeOcclusion(pieces: Placed[], cell = 0.022, reach = 0.42): void {
  const box = new THREE.Box3();
  const world = pieces.map((p) => {
    const src = p.geometry.attributes.position;
    const out = new Float32Array(src.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < src.count; i++) {
      v.fromBufferAttribute(src, i).applyMatrix4(p.matrix);
      box.expandByPoint(v);
      v.toArray(out, i * 3);
    }
    return out;
  });
  box.expandByScalar(cell * 2);
  const size = box.getSize(new THREE.Vector3());
  const nx = Math.ceil(size.x / cell);
  const ny = Math.ceil(size.y / cell);
  const nz = Math.ceil(size.z / cell);
  const grid = new Uint8Array(nx * ny * nz);
  const fill = (x: number, y: number, z: number) => {
    grid[Math.floor((x - box.min.x) / cell) + nx * (Math.floor((y - box.min.y) / cell) + ny * Math.floor((z - box.min.z) / cell))] = 1;
  };
  pieces.forEach((p, k) => {
    const w = world[k];
    const index = p.geometry.index!;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [index.getX(i) * 3, index.getX(i + 1) * 3, index.getX(i + 2) * 3];
      const side = (p0: number, p1: number) => Math.hypot(w[p1] - w[p0], w[p1 + 1] - w[p0 + 1], w[p1 + 2] - w[p0 + 2]);
      const n = Math.max(1, Math.ceil(Math.max(side(a, b), side(b, c), side(c, a)) / (cell * 0.8)));
      for (let u = 0; u <= n; u++) {
        for (let v = 0; v <= n - u; v++) {
          const [s, t] = [u / n, v / n];
          const r = 1 - s - t;
          fill(w[a] * r + w[b] * s + w[c] * t, w[a + 1] * r + w[b + 1] * s + w[c + 1] * t, w[a + 2] * r + w[b + 2] * s + w[c + 2] * t);
        }
      }
    }
  });

  // Evenly spread directions over the whole sphere. Each vertex uses the half it faces.
  const count = 40;
  const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.399963;
    dirs.push(new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)));
  }
  const steps = Math.round(reach / cell);
  const normal = new THREE.Vector3();
  pieces.forEach((p, k) => {
    const w = world[k];
    const turn = new THREE.Matrix3().getNormalMatrix(p.matrix);
    const m = p.geometry.attributes.normal;
    const before = p.geometry.attributes.color as THREE.BufferAttribute | undefined;
    const color = new Float32Array(m.count * 3);
    for (let i = 0; i < m.count; i++) {
      normal.fromBufferAttribute(m, i).applyMatrix3(turn).normalize();
      const ox = (w[i * 3] - box.min.x) / cell + normal.x * 1.7;
      const oy = (w[i * 3 + 1] - box.min.y) / cell + normal.y * 1.7;
      const oz = (w[i * 3 + 2] - box.min.z) / cell + normal.z * 1.7;
      let open = 0;
      let total = 0;
      for (const d of dirs) {
        const c = d.dot(normal);
        if (c < 0.08) continue;
        // Light mostly comes from above, so what blocks the sky matters more.
        const weight = c * (0.75 + 0.45 * d.y);
        total += weight;
        let clear = 1;
        for (let s = 0; s < steps; s++) {
          const x = Math.floor(ox + d.x * s);
          const y = Math.floor(oy + d.y * s);
          const z = Math.floor(oz + d.z * s);
          if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) break;
          if (grid[x + nx * (y + ny * z)]) {
            clear = (s / steps) ** 1.5;
            break;
          }
        }
        open += weight * clear;
      }
      const v = clamp(total ? 0.16 + 0.94 * (open / total) : 1, 0, 1);
      color.fill(v * (before ? before.getX(i) : 1), i * 3, i * 3 + 3);
    }
    p.geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  });
}
