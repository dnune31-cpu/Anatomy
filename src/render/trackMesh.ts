import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mod } from '../core/math.ts';
import { KERB_WIDTH, type Side, type Track } from '../track/track.ts';
import { boardStrip, fenceTexture, grain, kerbTexture, tyreWallTexture } from './textures.ts';
import type { Theme } from './themes.ts';

/** Stretches of the lap that are drawn or skipped together. */
const CHUNKS = 28;

interface Column {
  /** Lateral position from the centreline, positive left. */
  d: number;
  y: number;
  u?: number;
  v?: number;
}

/**
 * Road, kerbs, run-off, barriers and fences, extruded from the track's own cross-section
 * function. What you see is the same surface the wheels feel.
 */
export function buildTrackMesh(track: Track, t: Theme): THREE.Group {
  const group = new THREE.Group();
  const { cl, n } = track;
  const per = Math.ceil(n / CHUNKS);

  const at = (i: number, d: number, y: number, out: number[]) => {
    const k = mod(i, n);
    const h = cl.heading[k];
    out.push(cl.x[k] + Math.cos(h) * d, y, cl.z[k] - Math.sin(h) * d);
  };

  /** Extrude a row of columns along part of the lap. Skips samples where `row` returns null. */
  const strip = (
    first: number, last: number, row: (i: number) => Column[] | null, extra?: (i: number, d: number) => number[],
  ): THREE.BufferGeometry | null => {
    const pos: number[] = [];
    const uv: number[] = [];
    const ex: number[] = [];
    const idx: number[] = [];
    let prev = -1;
    let width = 0;
    for (let i = first; i <= last; i++) {
      const cols = row(mod(i, n));
      if (!cols) {
        prev = -1;
        continue;
      }
      const start = pos.length / 3;
      for (const c of cols) {
        at(i, c.d, c.y, pos);
        uv.push(c.u ?? c.d, c.v ?? i * cl.ds);
        if (extra) ex.push(...extra(mod(i, n), c.d));
      }
      width = cols.length;
      if (prev >= 0) {
        const flip = cols[0].d < cols[width - 1].d || (cols[0].d === cols[width - 1].d && cols[0].y < cols[width - 1].y && cols[0].d > 0)
          || (cols[0].d === cols[width - 1].d && cols[0].y > cols[width - 1].y && cols[0].d < 0);
        for (let k = 0; k < width - 1; k++) {
          const a = prev + k;
          const b = start + k;
          if (flip) idx.push(a, b, a + 1, a + 1, b, b + 1);
          else idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
      prev = start;
    }
    if (!idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (extra) g.setAttribute('aRoad', new THREE.Float32BufferAttribute(ex, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const pending = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const casts = new Set<THREE.Material>();
  const add = (g: THREE.BufferGeometry | null, m: THREE.Material, shadow = false) => {
    if (!g) return;
    pending.set(m, [...(pending.get(m) ?? []), g]);
    if (shadow) casts.add(m);
  };
  /** Fold everything added so far into one mesh per material. */
  const flush = () => {
    for (const [m, list] of pending) {
      const mesh = new THREE.Mesh(list.length > 1 ? mergeGeometries(list, false)! : list[0], m);
      mesh.receiveShadow = true;
      mesh.castShadow = casts.has(m);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    pending.clear();
  };

  const road = roadMaterial(t);
  const kerb = new THREE.MeshStandardMaterial({ map: kerbTexture(t.kerbA, t.kerbB), roughness: 0.62 });
  const grass = groundMaterial(t.grass, t.grassDry, 0.23, 1, 3);
  const gravel = groundMaterial(t.gravel, t.gravel, 0.5, 0.95, 9);
  const runoff = groundMaterial(t.runoff, t.runoff, 0.35, 0.9, 5);
  const boards = new THREE.MeshStandardMaterial({ map: boardStrip(), roughness: 0.55, side: THREE.DoubleSide });
  const concrete = new THREE.MeshStandardMaterial({ color: '#b9bab8', roughness: 0.9, side: THREE.DoubleSide });
  const tyres = new THREE.MeshStandardMaterial({ map: tyreWallTexture(t.kerbA, t.kerbB), roughness: 0.8, side: THREE.DoubleSide });
  const fence = new THREE.MeshStandardMaterial({
    map: fenceTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.3,
  });
  const line = new THREE.MeshStandardMaterial({ color: '#f3f3ef', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });

  const ground = (i: number, d: number) => track.ground(i * cl.ds, d).y;

  for (let c = 0; c < CHUNKS; c++) {
    const first = c * per;
    const last = Math.min(n, (c + 1) * per);
    if (first >= n) break;

    add(strip(first, last, (i) => {
      const w = track.halfWidth[i];
      return [-w, -w * 0.66, -w * 0.33, 0, w * 0.33, w * 0.66, w].map((d) => ({ d, y: ground(i, d * 0.9999) }));
    }, (i, d) => [d, track.halfWidth[i], d - track.line.offset[i]]), road);

    for (const side of [track.left, track.right]) {
      const s = side.sign;
      add(strip(first, last, (i) => {
        const near = side.kerb[i] > 0.02 || side.kerb[mod(i + 1, n)] > 0.02 || side.kerb[mod(i - 1, n)] > 0.02;
        if (!near) return null;
        const w = track.halfWidth[i];
        const k = Math.max(side.kerb[i], 0.02);
        const v = (i * cl.ds) / 3.2;
        const cols: Column[] = [0, 0.3, 0.62, 0.92].map((f) => ({
          d: s * (w + f * k + 0.001), y: ground(i, s * (w + f * k + 0.002)) + 0.004, u: v, v: f,
        }));
        cols.push({ d: s * (w + k + 0.12), y: ground(i, s * (w + k + 0.2)) - 0.04, u: v, v: 1 });
        return cols;
      }), kerb);

      // Verge: grass from the road to beyond the barrier, then a skirt so no gap shows.
      add(strip(first, last, (i) => {
        const w = track.halfWidth[i];
        const wall = side.wall[i];
        const k = side.kerb[i];
        const ds = [w - 0.05, w + k + 0.1, w + k + 1.7, w + (wall - w) * 0.5, wall, wall + 2.2, wall + 5];
        for (let q = 1; q < ds.length; q++) ds[q] = Math.max(ds[q], ds[q - 1] + 0.01);
        return ds.map((d, q) => ({
          d: s * d,
          y: ground(i, s * (d + 0.001)) - (q === 0 ? 0.05 : q === 1 ? 0.012 : q === 6 ? 2.4 : 0),
        }));
      }), grass);

      add(strip(first, last, (i) => bandRow(track, side, i, 'gravel', 0.012)), gravel);
      add(strip(first, last, (i) => bandRow(track, side, i, 'asphalt', 0.014)), runoff);

      // Barriers: sponsor boards on the straights, tyre walls behind the run-off areas.
      const soft = (i: number) => side.runoffKind[i] !== 'grass';
      const face = (h0: number, h1: number, scale: number, inset: number) => (i: number): Column[] => {
        const w = side.wall[i] + inset;
        const y = ground(i, s * w);
        return [
          { d: s * w, y: y + h0, u: s * i * cl.ds * scale, v: 0 },
          { d: s * w, y: y + h1, u: s * i * cl.ds * scale, v: 1 },
        ];
      };
      const only = (want: boolean, f: (i: number) => Column[]) => (i: number) =>
        soft(i) === want || soft(mod(i + 1, n)) === want ? f(i) : null;
      add(strip(first, last, only(false, face(0, 1.02, 1 / 64, 0))), boards, true);
      add(strip(first, last, only(true, face(0, 1.12, 1 / 5, -0.02))), tyres, true);
      add(strip(first, last, (i) => {
        const w = side.wall[i];
        const y = ground(i, s * w);
        const top = soft(i) ? 1.12 : 1.02;
        return [{ d: s * w, y: y + top }, { d: s * (w + 0.45), y: y + top }];
      }), concrete);
      add(strip(first, last, face(1.0, 4.1, 1 / 3, 0.4)), fence);
    }
    flush();
  }

  // Start line and grid slots.
  const checker = checkerMaterial();
  const w0 = track.halfWidth[0];
  const startLine = strip(0, 1, (i) => [-w0, w0].map((d) => ({ d, y: ground(i, d * 0.99) + 0.006, u: d / 1.2, v: i * 0.75 })));
  if (startLine) add(startLine, checker);
  const slots: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 10; k++) {
    const { s, d } = track.gridSlot(k);
    for (const [dx, dz, lx, lz] of [[0, 0, 2.3, 0.14], [1.08, -0.7, 0.14, 1.4], [-1.08, -0.7, 0.14, 1.4]] as const) {
      const p = track.position(s + dz, d + dx);
      const g = new THREE.PlaneGeometry(lx, lz).rotateX(-Math.PI / 2).rotateY(p.heading).translate(p.x, p.y + 0.007, p.z);
      slots.push(g);
    }
  }
  for (const g of slots) add(g, line);
  flush();
  return group;
}

function bandRow(track: Track, side: Side, i: number, kind: 'gravel' | 'asphalt', lift: number): Column[] | null {
  if (side.runoffKind[i] !== kind) return null;
  const s = side.sign;
  const start = side.runoffStart[i] + (kind === 'asphalt' ? Math.max(0, side.kerb[i] - 0.02) : 0);
  const end = side.runoffEnd[i];
  if (end - start < 0.4) return null;
  return [0, 0.25, 0.6, 1].map((f) => {
    const d = s * (start + (end - start) * f);
    const y = track.ground(i * track.cl.ds, d).y;
    return { d, y: y + (kind === 'gravel' ? 0.05 : 0.03) + lift };
  });
}

/** Asphalt with painted edge lines and a rubbered-in racing line, drawn in the shader. */
function roadMaterial(t: Theme): THREE.MeshStandardMaterial {
  const map = grain(512, 74, 2600, 11);
  map.repeat.set(1, 1);
  const m = new THREE.MeshStandardMaterial({ color: t.asphalt, map, roughness: 0.88, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aRoad;\nvarying vec3 vRoad;\nvarying float vAlong;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad; vAlong = uv.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRoad; varying float vAlong;
        float rh(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1))) * 43758.5453); }
        float rn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(rh(i),rh(i+vec2(1,0)),f.x), mix(rh(i+vec2(0,1)),rh(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <map_fragment>', `
        vec2 q = vec2(vRoad.x, vAlong);
        float g1 = texture2D(map, q / 3.1).r;
        float g2 = texture2D(map, q / 17.0 + 0.37).r;
        float tone = mix(g1, g2, 0.45) / 0.74;
        diffuseColor.rgb *= tone * (0.9 + 0.2 * rn(vec2(vRoad.x * 0.35, vAlong * 0.03)));
        // Paving seams.
        float seam = smoothstep(0.05, 0.0, abs(abs(vRoad.x) - vRoad.y * 0.36));
        diffuseColor.rgb *= 1.0 - seam * 0.16;
        // Rubber laid down along the racing line.
        float track1 = exp(-pow((abs(vRoad.z) - 0.78) / 0.42, 2.0));
        float body = exp(-pow(vRoad.z / 1.9, 2.0));
        float streak = 0.75 + 0.25 * rn(vec2(vRoad.z * 9.0, vAlong * 0.12));
        float rubber = clamp((track1 * 0.42 + body * 0.3) * streak, 0.0, 0.6);
        diffuseColor.rgb *= 1.0 - rubber;
        // Painted edges.
        float e = vRoad.y - 0.24 - abs(vRoad.x);
        float aa = fwidth(vRoad.x) + 0.004;
        float paint = smoothstep(-aa, aa, e + 0.075) * smoothstep(-aa, aa, 0.075 - e);
        paint *= 0.92 - 0.25 * rn(q * vec2(20.0, 1.3));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.83), paint);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.62, rubber) - (g1 - 0.74) * 0.35;');
  };
  return m;
}

/** Grass, gravel or run-off tarmac with large-scale colour variation so it never looks tiled. */
export function groundMaterial(a: string, b: string, scale: number, roughness: number, seed: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', map: grain(256, 110, 900, seed), roughness });
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  m.onBeforeCompile = (s) => {
    s.uniforms.colA = { value: ca };
    s.uniforms.colB = { value: cb };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorld; uniform vec3 colA, colB;
        float gh(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1))) * 43758.5453); }
        float gn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(gh(i),gh(i+vec2(1,0)),f.x), mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <map_fragment>', `
        float m1 = gn(vWorld.xz * 0.045) * 0.6 + gn(vWorld.xz * 0.17) * 0.4;
        float t1 = texture2D(map, vWorld.xz * ${scale.toFixed(3)}).r;
        float t2 = texture2D(map, vWorld.xz * ${(scale * 0.13).toFixed(4)} + 0.31).r;
        diffuseColor.rgb = mix(colA, colB, smoothstep(0.35, 0.75, m1)) * mix(t1, t2, 0.4) / 0.74;`);
  };
  m.customProgramCacheKey = () => `ground-${scale}`;
  return m;
}

function checkerMaterial(): THREE.Material {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f5f5f2';
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = '#151618';
  g.fillRect(0, 0, 16, 16);
  g.fillRect(16, 16, 16, 16);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
}

export const kerbWidth = KERB_WIDTH;
