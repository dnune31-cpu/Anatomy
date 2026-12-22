import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { withIndex } from './geom.ts';

export interface Seat {
  x: number;
  y: number;
  z: number;
}

/** Vertex colour channels tell the shader what each point is: shirt, skin, or an arm that may be raised. */
const SHIRT = [0, 0, 0];
const SKIN = [1, 0, 0];
const HAIR = [0, 1, 0];
const ARM = [0.65, 0, 1];

/** Beyond this a block of seats switches to the simple figures, metres. */
const NEAR = 55;

function person(near: boolean): THREE.BufferGeometry {
  const mark = (g: THREE.BufferGeometry, k: number[]) => {
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) c.set(k, i);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return withIndex(g);
  };
  if (!near) {
    return mergeGeometries([
      mark(new THREE.CylinderGeometry(0.24, 0.2, 0.58, 4, 1, true).scale(1, 1, 0.66).translate(0, 0.32, 0), SHIRT),
      mark(new THREE.OctahedronGeometry(0.145, 0).translate(0, 0.76, 0), SKIN),
    ], false)!;
  }
  return mergeGeometries([
    mark(new THREE.CylinderGeometry(0.2, 0.16, 0.56, 7, 1).scale(1, 1, 0.66).translate(0, 0.32, 0), SHIRT),
    mark(new THREE.IcosahedronGeometry(0.125, 0).scale(0.92, 1.12, 1).translate(0, 0.76, 0), SKIN),
    mark(new THREE.SphereGeometry(0.128, 6, 2, 0, Math.PI * 2, 0, 1.45).scale(0.95, 1.1, 1.04).translate(0, 0.775, -0.012), HAIR),
    ...[1, -1].map((s) => mark(new THREE.CylinderGeometry(0.035, 0.048, 0.42, 5, 1, true).rotateZ(s * 0.3).translate(s * 0.27, 0.36, 0.03), ARM)),
  ], false)!;
}

/** Spectators, one batch per block of seats. They fidget, and some keep their arms up. */
export class Crowd {
  readonly root = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly stands: { near: THREE.InstancedMesh; far: THREE.InstancedMesh; reach: number }[] = [];

  constructor(stands: { m: THREE.Matrix4; seats: Seat[] }[], limit: number, random: () => number) {
    const [close, distant] = [person(true), person(false)];
    const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    material.defines = { USE_COLOR: '' };
    material.onBeforeCompile = (s) => {
      s.uniforms.time = this.time;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float time;')
        .replace('#include <color_vertex>', `
          float who = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
          float who2 = fract(who * 91.7);
          vec3 skin = mix(vec3(0.62, 0.38, 0.25), vec3(0.16, 0.08, 0.05), who2 * who2);
          vec3 hair = who < 0.35 ? instanceColor * 0.8 + 0.1 : mix(vec3(0.02), vec3(0.24, 0.13, 0.05), who2);
          vColor.rgb = mix(mix(instanceColor, skin, color.r), hair, color.g);
          vColor.a = 1.0;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float up = step(0.72, who2);
          if (color.b > 0.5 && up > 0.5) { transformed.y = 1.12 - transformed.y; transformed.y += sin(time * 6.0 + who * 40.0) * 0.05; }
          float hop = max(0.0, sin(time * (3.0 + who * 2.5) + who * 60.0)) * (0.015 + 0.06 * up);
          transformed.y += hop;
          transformed.x += sin(time * (0.6 + who) + who * 30.0) * 0.03 * position.y;`);
    };
    const shirts = ['#e9e5da', '#c4492d', '#1f4e8c', '#2a2d31', '#e0a93a', '#5da89a', '#8b2f45', '#f3efe6', '#4d7a43', '#d97b3a', '#c4492d', '#e9e5da'].map((c) => new THREE.Color(c));
    const total = stands.reduce((s, k) => s + k.seats.length, 0);
    const share = Math.min(0.88, limit / total);
    const [local, q, e] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler()];
    // Split long stands into blocks, so each can be skipped or simplified on its own.
    const blocks = stands.flatMap((stand) => {
      const split = new Map<number, Seat[]>();
      for (const p of stand.seats) {
        const k = Math.floor(p.z / 24);
        const list = split.get(k);
        if (list) list.push(p);
        else split.set(k, [p]);
      }
      return [...split.values()].map((seats) => ({ m: stand.m, seats }));
    });
    for (const stand of blocks) {
      const people = stand.seats.filter(() => random() < share);
      if (!people.length) continue;
      const mesh = new THREE.InstancedMesh(close, material, people.length);
      people.forEach((p, i) => {
        const k = 0.9 + random() * 0.2;
        const standing = random() < 0.25 ? 1.22 : 1;
        // Turned to face the road.
        e.set(0, -Math.PI / 2 + (random() - 0.5) * 0.9, 0);
        local.compose(new THREE.Vector3(p.x, p.y, p.z + (random() - 0.5) * 0.14), q.setFromEuler(e), new THREE.Vector3(k, k * standing, k));
        mesh.setMatrixAt(i, local.premultiply(stand.m));
        mesh.setColorAt(i, shirts[Math.floor(random() * shirts.length)]);
      });
      mesh.computeBoundingSphere();
      const far = new THREE.InstancedMesh(distant, material, people.length);
      far.instanceMatrix = mesh.instanceMatrix;
      far.instanceColor = mesh.instanceColor;
      far.boundingSphere = mesh.boundingSphere;
      this.stands.push({ near: mesh, far, reach: NEAR + mesh.boundingSphere!.radius });
      this.root.add(mesh, far);
    }
  }

  update(eye: THREE.Vector3, time: number): void {
    this.time.value = time;
    for (const s of this.stands) {
      s.near.visible = s.near.boundingSphere!.center.distanceTo(eye) < s.reach;
      s.far.visible = !s.near.visible;
    }
  }
}
