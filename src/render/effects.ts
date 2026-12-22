import * as THREE from 'three';
import { CONFIG } from '../config.ts';
import { clamp, saturate, smoothstep } from '../core/math.ts';
import type { Car } from '../physics/car.ts';
import type { Track } from '../track/track.ts';
import type { Theme } from './themes.ts';

interface Spawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  /** Size at birth and at the end, metres. */
  from: number;
  to: number;
  color: THREE.Color;
  alpha: number;
}

/**
 * A ring of sprites that move entirely on the graphics card. Each is written once at birth;
 * the shader works out where it is now from its age.
 */
class Sprites {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly size: number;
  private readonly start: THREE.InstancedBufferAttribute;
  private readonly speed: THREE.InstancedBufferAttribute;
  private readonly shape: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private next = 0;
  private from = Infinity;
  private to = -1;

  constructor(count: number, streak: boolean) {
    this.size = count;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(count * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.start = attr(4);
    this.speed = attr(4);
    this.shape = attr(4);
    this.tint = attr(3);
    (this.start.array as Float32Array).fill(-99);
    g.setAttribute('aStart', this.start);
    g.setAttribute('aSpeed', this.speed);
    g.setAttribute('aShape', this.shape);
    g.setAttribute('aTint', this.tint);
    g.instanceCount = count;
    this.uniforms = { now: { value: 0 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, light: { value: new THREE.Color(1, 1, 1) } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: streak ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        attribute vec4 aStart; attribute vec4 aSpeed; attribute vec4 aShape; attribute vec3 aTint;
        uniform float now;
        varying vec2 vUv; varying vec3 vTint; varying float vAlpha; varying float vFog; varying float vSeed; varying float vHigh;
        void main() {
          vHigh = 1.0;
          float age = now - aStart.w;
          float u = age / max(aSpeed.w, 0.001);
          vUv = position.xy; vTint = aTint; vSeed = fract(aStart.x * 7.13 + aStart.z * 3.77);
          if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAlpha = 0.0; return; }
          vec3 p = aStart.xyz;
          ${streak ? `
          p += aSpeed.xyz * age + vec3(0.0, -4.9 * age * age, 0.0);
          vec4 eye = viewMatrix * vec4(p, 1.0);
          vec3 dir = mat3(viewMatrix) * (aSpeed.xyz + vec3(0.0, -9.8 * age, 0.0)) * 0.016;
          vec3 side = normalize(cross(dir, eye.xyz) + 1e-5) * max(aShape.x, -eye.z * 0.0014);
          eye.xyz += dir * position.y + side * position.x;
          vAlpha = aShape.z * (1.0 - u) * (1.0 - u);` : `
          // Air stops a puff quickly, then it drifts and rises.
          p += aSpeed.xyz * (1.0 - exp(-age * 2.6)) / 2.6 + vec3(0.35, 0.28, 0.1) * age;
          vec4 eye = viewMatrix * vec4(p, 1.0);
          float s = mix(aShape.x, aShape.y, sqrt(u));
          float a = vSeed * 6.283 + age * (vSeed - 0.5) * 1.4;
          vec2 o = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * s;
          eye.xy += o;
          // Height above the road at this corner, so puffs fade into it instead of being cut.
          vHigh = p.y + viewMatrix[1][0] * o.x + viewMatrix[1][1] * o.y - aStart.y + 0.12;
          vAlpha = aShape.z * smoothstep(0.0, 0.08, u) * (1.0 - u) * smoothstep(0.6, 3.5, -eye.z);`}
          vFog = -eye.z;
          gl_Position = projectionMatrix * eye;
        }`,
      fragmentShader: `
        uniform vec3 fogColor; uniform float fogDensity; uniform vec3 light;
        varying vec2 vUv; varying vec3 vTint; varying float vAlpha; varying float vFog; varying float vSeed; varying float vHigh;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main() {
          float r = length(vUv);
          ${streak ? 'float a = vAlpha * (1.0 - vUv.x * vUv.x) * (1.0 - abs(vUv.y)); vec3 c = vTint;' : `
          vec2 q = vUv * 1.6 + vSeed * 40.0;
          float puff = n(q) * 0.6 + n(q * 2.3) * 0.3 + n(q * 5.1) * 0.1;
          float a = vAlpha * smoothstep(1.0, 0.15, r + (puff - 0.5) * 0.75) * smoothstep(-0.02, 0.4, vHigh);
          vec3 c = vTint * light * (0.78 + 0.35 * puff + 0.12 * vUv.y);`}
          if (a < 0.004) discard;
          float f = 1.0 - exp(-fogDensity * fogDensity * vFog * vFog);
          gl_FragColor = vec4(${streak ? 'c' : 'mix(c, fogColor, f)'}, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  add(p: Spawn, now: number): void {
    const i = this.next;
    this.next = (i + 1) % this.size;
    this.start.setXYZW(i, p.x, p.y, p.z, now);
    this.speed.setXYZW(i, p.vx, p.vy, p.vz, p.life);
    this.shape.setXYZW(i, p.from, p.to, p.alpha, 0);
    this.tint.setXYZ(i, p.color.r, p.color.g, p.color.b);
    this.from = Math.min(this.from, i);
    this.to = Math.max(this.to, i);
  }

  /** Send only the new sprites to the card. */
  flush(now: number): void {
    this.uniforms.now.value = now;
    if (this.to < 0) return;
    for (const a of [this.start, this.speed, this.shape, this.tint]) {
      a.addUpdateRange(this.from * a.itemSize, (this.to - this.from + 1) * a.itemSize);
      a.needsUpdate = true;
    }
    this.from = Infinity;
    this.to = -1;
  }
}

const SEGMENTS = 2400;
/** Shortest stretch of rubber laid down in one go, metres. */
const STEP = 0.45;

/** Dark strips left by sliding tyres, and trails through grass and gravel. */
class Marks {
  readonly mesh: THREE.Mesh;
  private readonly pos: THREE.BufferAttribute;
  private readonly tint: THREE.BufferAttribute;
  private next = 0;
  private readonly last = new Map<string, { x: number; z: number; l: [number, number, number]; r: [number, number, number]; a: number }>();
  private from = Infinity;
  private to = -1;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(SEGMENTS * 12), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.tint = new THREE.BufferAttribute(new Float32Array(SEGMENTS * 16), 4).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    const normal = new Float32Array(SEGMENTS * 12);
    for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
    const index = new Uint16Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) index.set([0, 1, 2, 1, 3, 2].map((k) => i * 4 + k), i * 6);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('color', this.tint);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
  }

  /** Extend one wheel's strip to a new point, or lift it when alpha is 0. */
  lay(key: string, x: number, y: number, z: number, sideX: number, sideZ: number, half: number, color: THREE.Color, alpha: number): void {
    const was = this.last.get(key);
    if (alpha <= 0.01) {
      if (was) this.last.delete(key);
      return;
    }
    if (was && Math.hypot(x - was.x, z - was.z) < STEP) return;
    const l: [number, number, number] = [x + sideX * half, y, z + sideZ * half];
    const r: [number, number, number] = [x - sideX * half, y, z - sideZ * half];
    if (was && Math.hypot(x - was.x, z - was.z) < 6) {
      const i = this.next;
      this.next = (i + 1) % SEGMENTS;
      [was.l, was.r, l, r].forEach((p, k) => {
        this.pos.setXYZ(i * 4 + k, ...p);
        this.tint.setXYZW(i * 4 + k, color.r, color.g, color.b, k < 2 ? was.a : alpha);
      });
      this.from = Math.min(this.from, i);
      this.to = Math.max(this.to, i);
    }
    this.last.set(key, { x, z, l, r, a: was ? alpha : 0 });
  }

  flush(): void {
    if (this.to < 0) return;
    for (const a of [this.pos, this.tint]) {
      a.addUpdateRange(this.from * 4 * a.itemSize, (this.to - this.from + 1) * 4 * a.itemSize);
      a.needsUpdate = true;
    }
    this.from = Infinity;
    this.to = -1;
  }

  clear(): void {
    (this.tint.array as Float32Array).fill(0);
    this.tint.clearUpdateRanges();
    this.tint.needsUpdate = true;
    this.last.clear();
  }
}

/** Everything thrown up by the cars. Driven by the physics, not by animation. */
export class Effects {
  readonly root = new THREE.Group();
  private readonly puffs: Sprites;
  private readonly sparks: Sprites;
  private readonly marks = new Marks();
  private readonly track: Track;
  private readonly share: number;
  private now = 0;
  private readonly smoke = new THREE.Color('#d9d4cc');
  private readonly rubber = new THREE.Color('#0b0a0a');
  private readonly dust: THREE.Color;
  private readonly grass: THREE.Color;
  private readonly soil: THREE.Color;
  private readonly hot = new THREE.Color(5.5, 1.7, 0.35);

  constructor(track: Track, t: Theme, count: number) {
    this.track = track;
    this.puffs = new Sprites(count, false);
    this.sparks = new Sprites(Math.round(count * 0.6), true);
    this.share = count / 700;
    this.dust = new THREE.Color(t.gravel);
    this.grass = new THREE.Color(t.grassDry).lerp(new THREE.Color('#8a7a5a'), 0.5);
    this.soil = new THREE.Color(t.gravel).multiplyScalar(0.45);
    const u = this.puffs.uniforms;
    u.fogColor.value.set(t.fogColor);
    u.fogDensity.value = t.fogDensity;
    u.light.value.set(t.sky.sunColor).lerp(new THREE.Color(1, 1, 1), 0.45).multiplyScalar(1.05);
    this.root.add(this.marks.mesh, this.puffs.mesh, this.sparks.mesh);
  }

  clear(): void {
    this.marks.clear();
  }

  /** Read one car and throw up what its wheels and floor would. Call once per frame. */
  car(key: string, c: Car, dt: number): void {
    if (dt <= 0) return;
    const sin = Math.sin(c.heading);
    const cos = Math.cos(c.heading);
    const chance = (perSecond: number) => Math.random() < perSecond * dt * this.share;
    const j = () => Math.random() - 0.5;
    c.wheels.forEach((w, i) => {
      const x = c.x + sin * w.x + cos * w.y;
      const z = c.z + cos * w.x - sin * w.y;
      const loose = w.surface === 'grass' || w.surface === 'gravel';
      const slide = loose ? 0 : smoothstep(1.12, 2.4, w.rho) * saturate(w.load / 2200) * saturate(c.speed / 6 + Math.abs(w.omega) / 60);
      const half = w.front ? 0.15 : 0.19;
      const y = w.ground + 0.012;
      const churn = loose && c.speed > 2 ? 0.75 : 0;
      this.marks.lay(`${key}${i}`, x, y, z, cos, -sin, half, churn ? this.soil : this.rubber, churn || slide * 0.8);
      if (slide > 0.12 && chance(46 * slide)) {
        this.puffs.add({
          x: x + j() * 0.2, y: y + 0.12, z: z + j() * 0.2, vx: c.velX * 0.35 + j() * 2, vy: 0.7 + Math.random(), vz: c.velZ * 0.35 + j() * 2,
          life: 0.8 + Math.random() * 1.1, from: 0.28, to: 1.7 + slide, color: this.smoke, alpha: 0.42 * slide,
        }, this.now);
      }
      if (loose && c.speed > 7 && chance(30 * saturate(c.speed / 30))) {
        const stone = w.surface === 'gravel';
        this.puffs.add({
          x: x + j() * 0.3, y: y + 0.1, z: z + j() * 0.3, vx: c.velX * 0.45 + j() * 4, vy: 1 + Math.random() * 2, vz: c.velZ * 0.45 + j() * 4,
          life: 0.9 + Math.random() * 1.3, from: 0.35, to: stone ? 3.2 : 2, color: stone ? this.dust : this.grass, alpha: stone ? 0.55 : 0.34,
        }, this.now);
      }
    });
    // The floor scrapes when downforce and bumps press it close to the road.
    const squat = c.wheels.reduce((s, w) => s + w.travel, 0) / 4;
    const scrape = smoothstep(0.0245, 0.03, squat) * saturate((c.speed - 55) / 20);
    if (scrape > 0 && !c.offTrack && chance(90 * scrape)) {
      const back = -CONFIG.chassis.cgToRear * (0.2 + Math.random() * 0.9);
      this.burst(c.x + sin * back + cos * j() * 0.7, c.y - CONFIG.chassis.cgHeight + 0.03, c.z + cos * back - sin * j() * 0.7, c.velX * 0.84, c.velZ * 0.84, 5, 1.6);
    }
  }

  /** A shower of sparks from a point, moving with whatever struck it. */
  burst(x: number, y: number, z: number, vx: number, vz: number, count: number, spread: number): void {
    const j = () => Math.random() - 0.5;
    for (let i = 0; i < count; i++) {
      this.sparks.add({
        x, y, z, vx: vx * (0.75 + Math.random() * 0.4) + j() * spread * 2, vy: Math.random() * spread * 1.4, vz: vz * (0.75 + Math.random() * 0.4) + j() * spread * 2,
        life: 0.18 + Math.random() * 0.45, from: 0.008 + Math.random() * 0.008, to: 0, color: this.hot, alpha: 1,
      }, this.now);
    }
  }

  /** Contact with a wall or another car. */
  impact(x: number, z: number, speed: number, vx: number, vz: number): void {
    const y = this.track.ground(this.track.locate(x, z).s, 0).y + 0.35;
    const n = Math.round(clamp(speed * 3, 4, 40) * this.share);
    this.burst(x, y, z, vx * 0.6, vz * 0.6, n, 4);
    for (let i = 0; i < Math.min(6, speed / 2); i++) {
      this.puffs.add({
        x, y, z, vx: vx * 0.3 + (Math.random() - 0.5) * 4, vy: 1.2, vz: vz * 0.3 + (Math.random() - 0.5) * 4, life: 0.7, from: 0.3, to: 1.6, color: this.smoke, alpha: 0.3,
      }, this.now);
    }
  }

  step(dt: number): void {
    this.now += dt;
    this.puffs.flush(this.now);
    this.sparks.flush(this.now);
    this.marks.flush();
  }
}
