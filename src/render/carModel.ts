import * as THREE from 'three';
import { CONFIG } from '../config.ts';
import { KMH, lerp } from '../core/math.ts';
import type { Car, CarPose } from '../physics/car.ts';
import {
  loft, panel, PartBuilder, roundedBox, strut, tube, wing, type Section, type V3,
} from './geom.ts';
import { carbonTexture, paintLivery, tyreTexture } from './livery.ts';
import type { LiverySpec } from './themes.ts';

const TAIL = -2.45;
const NOSE = 2.98;
const U: [number, number] = [TAIL, NOSE];
const FRONT = CONFIG.chassis.cgToFront;
const REAR = -CONFIG.chassis.cgToRear;
const R = CONFIG.chassis.wheelRadius;

/** Where the steering wheel sits, and how far it leans back. */
const WHEEL_POS = new THREE.Vector3(0, 0.665, 0.34);
const WHEEL_TILT = -0.42;

const MIRROR_POS = [0.64, 0.85, 0.62] as const;

/** Rounded glass whose texture covers one half of the rear view, already flipped. */
function mirrorGlass(side: 1 | -1): THREE.BufferGeometry {
  const w = 0.196;
  const h = 0.068;
  const r = 0.024;
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2).absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, h / 2 - r).absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2, false);
  s.lineTo(-w / 2 + r, h / 2).absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, -h / 2 + r).absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ShapeGeometry(s, 6);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  // Turned to face the driver, so local -x is on the car's left. The picture has the car's
  // left at u = 1, because its camera looks backwards.
  for (let i = 0; i < p.count; i++) {
    const left = 0.5 - p.getX(i) / w;
    uv.setXY(i, side > 0 ? 0.52 + left * 0.48 : left * 0.48, 0.04 + (p.getY(i) / h + 0.5) * 0.92);
  }
  return g;
}

/**
 * The car, built entirely in code. Origin is on the ground below the centre of gravity,
 * +z is forward and +x is the car's left.
 */
export class CarModel {
  readonly root = new THREE.Group();
  /** Everything that rides on the suspension. */
  readonly body = new THREE.Group();
  readonly steeringWheel = new THREE.Group();
  readonly helmet = new THREE.Group();
  private readonly hubs: THREE.Group[] = [];
  private readonly wheels: THREE.Group[] = [];
  private readonly drsFlap = new THREE.Group();
  private readonly frontWing: THREE.Group;
  private readonly arms: { mesh: THREE.Mesh; shoulder: THREE.Vector3; hand: THREE.Object3D }[] = [];
  private readonly display: WheelDisplay;
  readonly rainLight: THREE.Mesh;
  /** Left then right mirror face. The mirror pass swaps in its own material. */
  readonly mirrorGlass: THREE.Mesh[] = [];

  constructor(l: LiverySpec) {
    const paint = new THREE.MeshPhysicalMaterial({
      map: paintLivery(l),
      roughness: lerp(0.62, 0.32, l.gloss),
      metalness: 0.05,
      clearcoat: l.gloss,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1,
    });
    const flat = (color: string, roughness = 0.42) =>
      new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: l.gloss * 0.8, clearcoatRoughness: 0.15 });
    const carbon = new THREE.MeshPhysicalMaterial({ map: carbonTexture(), roughness: 0.42, metalness: 0.2, clearcoat: 0.5 });
    const base = flat(l.base);
    const second = flat(l.second);
    const accent = flat(l.accent);
    const halo = flat(l.halo, 0.5);
    const black = new THREE.MeshStandardMaterial({ color: '#0d0e0f', roughness: 0.85 });
    const metal = new THREE.MeshStandardMaterial({ color: '#8d9298', roughness: 0.35, metalness: 0.9 });
    const cloth = new THREE.MeshStandardMaterial({ color: l.sleeve, roughness: 0.92 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: l.glove, roughness: 0.8 });
    const palmMat = new THREE.MeshStandardMaterial({ color: '#1a1a1c', roughness: 0.9 });

    this.root.add(this.body);

    // ------------------------------------------------------------ chassis
    const b = new PartBuilder();
    const nose: Section[] = [
      { z: 2.94, y: 0.265, w: 0.075, up: 0.035, down: 0.035, n: 2.6 },
      { z: 2.7, y: 0.31, w: 0.105, up: 0.055, down: 0.055, n: 2.8 },
      { z: 2.2, y: 0.4, w: 0.14, up: 0.085, down: 0.09, n: 3 },
      { z: 1.7, y: 0.475, w: 0.185, up: 0.115, down: 0.13, n: 3.2 },
      { z: 1.2, y: 0.51, w: 0.245, up: 0.145, down: 0.18, n: 3.2 },
      { z: 0.72, y: 0.5, w: 0.325, up: 0.185, down: 0.24, n: 3 },
    ];
    b.add(paint, loft(nose, { uRange: U, capStart: true, radial: 36, smooth: 6 }));
    // Cockpit tub: open at the top so the wheel, hands and seat are real holes in the body.
    const tub: Section[] = [
      { z: 0.72, y: 0.5, w: 0.325, up: 0.185, down: 0.24, n: 3 },
      { z: 0.5, y: 0.49, w: 0.36, up: 0.215, down: 0.26, n: 3.2 },
      { z: 0.1, y: 0.49, w: 0.385, up: 0.245, down: 0.28, n: 3.4 },
      { z: -0.35, y: 0.5, w: 0.39, up: 0.27, down: 0.3, n: 3.2 },
      { z: -0.62, y: 0.52, w: 0.36, up: 0.3, down: 0.32, n: 3 },
    ];
    const open = 0.105;
    for (const [from, to] of [[0, 0.5 - open], [0.5 + open, 1]] as const) {
      b.add(paint, loft(tub, { uRange: U, from, to, radial: 18 }));
      const inner = tub.map((s) => ({ ...s, w: s.w - 0.055, up: s.up - 0.012, down: s.down - 0.05 }));
      b.add(black, loft(inner, { from, to, radial: 18, flip: true }));
    }
    // Padded rim round the opening.
    const rim: V3[] = [];
    for (const s of tub) rim.push([s.w * 0.86, s.y + s.up * 0.93, s.z]);
    const rimAll: V3[] = [[0, 0.68, 0.75], ...rim, ...rim.slice().reverse().map(([x, y, z]) => [-x, y, z] as V3)];
    b.add(black, tube(rimAll, 0.026, 90, 8, true));
    // Dash hood in front of the wheel.
    b.add(carbon, loft([
      { z: 0.86, y: 0.64, w: 0.1, up: 0.03, down: 0.03, n: 2.5 },
      { z: 0.72, y: 0.66, w: 0.23, up: 0.045, down: 0.06, n: 2.6 },
      { z: 0.56, y: 0.665, w: 0.27, up: 0.055, down: 0.08, n: 2.8 },
    ], { radial: 20, capStart: true, capEnd: true }));

    // Engine cover, airbox and spine.
    const cover: Section[] = [
      { z: -0.52, y: 0.62, w: 0.24, up: 0.37, down: 0.38, n: 2.5 },
      { z: -0.85, y: 0.6, w: 0.27, up: 0.37, down: 0.36, n: 2.2 },
      { z: -1.3, y: 0.52, w: 0.24, up: 0.33, down: 0.28, n: 1.8 },
      { z: -1.8, y: 0.44, w: 0.15, up: 0.24, down: 0.2, n: 1.8 },
      { z: -2.2, y: 0.38, w: 0.075, up: 0.12, down: 0.12, n: 2 },
    ];
    b.add(paint, loft(cover, { uRange: U, radial: 36, smooth: 6, capEnd: true }));
    b.add(black, loft([
      { z: -0.51, y: 0.9, w: 0.115, up: 0.085, down: 0.075, n: 2.4 },
      { z: -0.56, y: 0.9, w: 0.11, up: 0.08, down: 0.07, n: 2.4 },
    ], { capStart: true, radial: 20 }));
    b.add(accent, tube([[-0.13, 0.86, -0.5], [-0.1, 0.99, -0.52], [0, 1.0, -0.52], [0.1, 0.99, -0.52], [0.13, 0.86, -0.5]], 0.016, 24, 8));
    // Shark fin and camera pod.
    b.add(paint, panel([[-1.05, 0.86], [-1.5, 0.8], [-2.05, 0.74], [-2.12, 0.5], [-1.2, 0.72]], 0, 0.012));
    b.add(black, roundedBox(0.2, 0.05, 0.12, 0.02).translate(0, 1.045, -0.62));

    // Sidepods with a deep undercut.
    const pod: Section[] = [
      { z: 0.36, x: 0.5, y: 0.52, w: 0.2, up: 0.13, down: 0.12, n: 3 },
      { z: 0.1, x: 0.53, y: 0.5, w: 0.23, up: 0.155, down: 0.19, n: 3 },
      { z: -0.4, x: 0.52, y: 0.46, w: 0.24, up: 0.16, down: 0.27, n: 2.8 },
      { z: -1.0, x: 0.42, y: 0.36, w: 0.22, up: 0.17, down: 0.25, n: 2.4 },
      { z: -1.6, x: 0.27, y: 0.26, w: 0.17, up: 0.14, down: 0.17, n: 2.2 },
      { z: -2.0, x: 0.18, y: 0.22, w: 0.1, up: 0.08, down: 0.1, n: 2 },
    ];
    b.add(paint, loft(pod, { uRange: U, radial: 30, smooth: 6, capEnd: true }));
    b.add(paint, loft(pod.map((s) => ({ ...s, x: -(s.x ?? 0) })), { uRange: U, radial: 30, smooth: 6, capEnd: true }));
    b.pair(black, loft([
      { z: 0.365, x: 0.5, y: 0.52, w: 0.18, up: 0.11, down: 0.1, n: 3 },
      { z: 0.36, x: 0.5, y: 0.52, w: 0.18, up: 0.11, down: 0.1, n: 3 },
    ], { capStart: true, radial: 24, smooth: 1 }));

    // Floor, plank and diffuser.
    const floor = new THREE.Shape();
    floor.moveTo(0, 1.35);
    floor.bezierCurveTo(0.3, 1.3, 0.62, 1.05, 0.72, 0.6);
    floor.lineTo(0.76, -0.7);
    floor.lineTo(0.55, -1.2);
    floor.lineTo(0.5, -2.05);
    floor.lineTo(0, -2.05);
    const half = new THREE.ExtrudeGeometry(floor, { depth: 0.03, bevelEnabled: false });
    half.rotateX(Math.PI / 2);
    // The extrusion's y becomes z.
    half.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, 1));
    half.translate(0, 0.085, 0);
    b.pair(carbon, half);
    b.pair(carbon, panel([[1.0, 0.08], [0.6, 0.24], [0.2, 0.22], [0.3, 0.08]], 0.72, 0.012));
    b.pair(carbon, panel([[-1.95, 0.06], [-2.4, 0.2], [-2.4, 0.36], [-1.9, 0.12]], 0.48, 0.012));
    b.add(carbon, wing([
      { x: -0.48, y: 0.2, z: -1.75, chord: 0.72, pitch: -0.32 },
      { x: 0.48, y: 0.2, z: -1.75, chord: 0.72, pitch: -0.32 },
    ], 0.04));

    // Mirrors.
    const [mx, my, mz] = MIRROR_POS;
    b.pair(accent, roundedBox(0.225, 0.092, 0.075, 0.034).translate(mx, my, mz));
    b.pair(carbon, strut([0.37, 0.67, 0.58], [mx - 0.07, my - 0.03, mz], 0.009, 2.4), strut([0.5, 0.63, 0.36], [mx, my - 0.03, mz - 0.01], 0.008, 2.2));
    const silver = new THREE.MeshStandardMaterial({ color: '#c8d4dc', roughness: 0.04, metalness: 1 });
    for (const s of [1, -1]) {
      const glass = new THREE.Mesh(mirrorGlass(s as 1 | -1), silver);
      glass.position.set(s * mx, my, mz - 0.0395);
      glass.rotation.y = Math.PI;
      this.mirrorGlass.push(glass);
      this.body.add(glass);
    }

    // Antenna and small aero details on the nose.
    b.pair(carbon, panel([[1.42, 0.62], [1.2, 0.7], [1.12, 0.69], [1.16, 0.6]], 0.12, 0.006));
    b.add(black, strut([0, 0.63, 1.02], [0, 0.78, 0.99], 0.006, 2));

    // ------------------------------------------------------------ halo
    const ring: V3[] = [
      [0.4, 0.8, -0.5], [0.39, 0.9, -0.2], [0.355, 0.95, 0.1], [0.27, 0.955, 0.36], [0.13, 0.945, 0.5], [0, 0.94, 0.54],
      [-0.13, 0.945, 0.5], [-0.27, 0.955, 0.36], [-0.355, 0.95, 0.1], [-0.39, 0.9, -0.2], [-0.4, 0.8, -0.5],
    ];
    b.add(halo, tube(ring, 0.027, 96, 14));
    b.add(halo, loft([
      { z: 0.98, y: 0.645, w: 0.018, up: 0.012, down: 0.01, n: 2 },
      { z: 0.86, y: 0.705, w: 0.02, up: 0.03, down: 0.045, n: 2 },
      { z: 0.68, y: 0.845, w: 0.021, up: 0.04, down: 0.06, n: 2 },
      { z: 0.53, y: 0.93, w: 0.03, up: 0.032, down: 0.05, n: 2 },
    ], { radial: 16 }));

    // ------------------------------------------------------------ front suspension
    for (const side of [1, -1]) {
      const s = side as 1 | -1;
      const p = (x: number, y: number, z: number): V3 => [x * s, y, z];
      b.add(carbon,
        strut(p(0.17, 0.52, 2.22), p(0.66, 0.46, FRONT + 0.02), 0.013, 2.6),
        strut(p(0.2, 0.56, 1.5), p(0.66, 0.46, FRONT - 0.02), 0.013, 2.6),
        strut(p(0.15, 0.31, 2.2), p(0.66, 0.24, FRONT + 0.03), 0.014, 2.6),
        strut(p(0.2, 0.31, 1.45), p(0.66, 0.24, FRONT - 0.03), 0.014, 2.6),
        strut(p(0.19, 0.6, 1.72), p(0.64, 0.27, FRONT), 0.011, 1.6),
        strut(p(0.17, 0.42, 2.12), p(0.64, 0.35, FRONT + 0.12), 0.01, 1.6),
        strut(p(0.2, 0.5, -1.35), p(0.62, 0.46, REAR), 0.014, 2.6),
        strut(p(0.14, 0.45, -2.0), p(0.62, 0.46, REAR), 0.014, 2.6),
        strut(p(0.24, 0.24, -1.2), p(0.62, 0.22, REAR), 0.015, 2.6),
        strut(p(0.14, 0.22, -2.05), p(0.62, 0.22, REAR), 0.015, 2.6),
        strut(p(0.12, 0.34, REAR), p(0.62, 0.34, REAR), 0.024, 1),
      );
    }

    // ------------------------------------------------------------ rear wing
    const plane = (y: number, z: number, chord: number, pitch: number, hw = 0.52, sag = 0) =>
      wing([
        { x: -hw, y, z, chord, pitch },
        { x: -hw * 0.5, y: y - sag, z, chord, pitch },
        { x: hw * 0.5, y: y - sag, z, chord, pitch },
        { x: hw, y, z, chord, pitch },
      ], 0.11);
    b.add(carbon, plane(0.79, -2.05, 0.36, -0.16, 0.52, 0.035));
    b.add(carbon, plane(0.4, -2.0, 0.2, -0.3, 0.42), plane(0.46, -2.14, 0.16, -0.55, 0.42));
    b.pair(second, panel([[-1.92, 0.44], [-2.45, 0.3], [-2.52, 0.62], [-2.5, 0.95], [-2.05, 0.96], [-1.98, 0.75]], 0.53, 0.014));
    b.pair(accent, panel([[-2.02, 0.9], [-2.505, 0.88], [-2.5, 0.95], [-2.05, 0.96]], 0.539, 0.006));
    b.add(carbon, strut([0.07, 0.35, -2.1], [0.07, 0.8, -2.15], 0.012, 4), strut([-0.07, 0.35, -2.1], [-0.07, 0.8, -2.15], 0.012, 4));
    const flap = new PartBuilder().add(second, plane(0, 0, 0.2, -0.62, 0.52)).build('drs');
    this.drsFlap.position.set(0, 0.86, -2.3);
    this.drsFlap.add(flap);
    this.body.add(this.drsFlap);
    this.rainLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.12, 0.02),
      new THREE.MeshStandardMaterial({ color: '#330000', emissive: '#ff1a1a', emissiveIntensity: 1.6 }),
    );
    this.rainLight.position.set(0, 0.32, -2.42);
    this.body.add(this.rainLight);

    this.body.add(b.build('chassis'));

    // ------------------------------------------------------------ front wing
    const fw = new PartBuilder();
    const layer = (y0: number, z0: number, chord: number, pitch: number, rise: number, m: THREE.Material) => {
      const st = [];
      for (let i = 0; i <= 16; i++) {
        const t = (i / 16) * 2 - 1;
        const a = Math.abs(t);
        st.push({
          x: t * 0.94,
          y: y0 + rise * Math.sin(Math.min(1, a / 0.62) * Math.PI * 0.5) * (1 - a * 0.55),
          z: z0 - 0.3 * a * a,
          chord: chord * (1 - 0.18 * a),
          pitch: pitch * (0.55 + 0.45 * Math.sin(Math.min(1, a / 0.5) * Math.PI * 0.5)),
        });
      }
      fw.add(m, wing(st, 0.09));
    };
    layer(0.105, 3.02, 0.24, -0.08, 0.0, carbon);
    layer(0.15, 2.86, 0.2, -0.24, 0.035, second);
    layer(0.2, 2.73, 0.17, -0.38, 0.06, base);
    layer(0.255, 2.61, 0.13, -0.5, 0.075, accent);
    fw.pair(second, panel([[2.82, 0.05], [2.25, 0.05], [2.2, 0.3], [2.38, 0.36], [2.66, 0.2]], 0.95, 0.012));
    fw.pair(carbon, strut([0.065, 0.12, 2.86], [0.065, 0.28, 2.76], 0.01, 5));
    this.frontWing = fw.build('frontWing');
    this.body.add(this.frontWing);

    // ------------------------------------------------------------ wheels
    const rubber = new THREE.MeshStandardMaterial({ map: tyreTexture(l.tyreBand), roughness: 0.9 });
    const tyre = (width: number) => {
      const h = width / 2;
      const pts = [
        [0.232, -h * 0.86], [0.25, -h * 0.98], [0.3, -h * 1.0], [0.335, -h * 0.94], [0.352, -h * 0.8], [R, -h * 0.55],
        [R, h * 0.55], [0.352, h * 0.8], [0.335, h * 0.94], [0.3, h * 1.0], [0.25, h * 0.98], [0.232, h * 0.86],
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const g = new THREE.LatheGeometry(pts, 48);
      g.rotateZ(Math.PI / 2);
      return g;
    };
    const cover2 = flat(l.dark, 0.35);
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const side = i % 2 === 0 ? 1 : -1;
      const width = front ? 0.3 : 0.4;
      const hub = new THREE.Group();
      hub.position.set(
        side * ((front ? CONFIG.chassis.trackFront : CONFIG.chassis.trackRear) / 2),
        R,
        front ? FRONT : REAR,
      );
      const spinner = new THREE.Group();
      const w = new PartBuilder();
      w.add(rubber, tyre(width));
      const disc = new THREE.CylinderGeometry(0.236, 0.236, 0.02, 40).rotateZ(Math.PI / 2);
      w.add(cover2, disc.clone().translate(side * width * 0.36, 0, 0));
      w.add(black, new THREE.CylinderGeometry(0.236, 0.236, width * 0.66, 32, 1, true).rotateZ(Math.PI / 2));
      w.add(black, disc.clone().translate(-side * width * 0.3, 0, 0));
      w.add(second, new THREE.TorusGeometry(0.228, 0.006, 6, 48).rotateY(Math.PI / 2).translate(side * width * 0.415, 0, 0));
      w.add(metal, new THREE.CylinderGeometry(0.035, 0.045, 0.05, 6).rotateZ(Math.PI / 2).translate(side * width * 0.42, 0, 0));
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        w.add(metal, new THREE.BoxGeometry(0.012, 0.13, 0.03).translate(0, 0.13, 0).rotateX(a).translate(side * width * 0.392, 0, 0));
      }
      spinner.add(w.build('wheel'));
      hub.add(spinner);
      if (front) {
        // Brake duct and the small winglet that sits over the tyre.
        const h = new PartBuilder();
        h.add(carbon, roundedBox(0.07, 0.36, 0.34, 0.03).translate(-side * 0.19, 0, 0));
        h.add(carbon, wing([
          { x: -side * 0.2, y: 0.39, z: 0.2, chord: 0.42, pitch: 0.02 },
          { x: -side * 0.02, y: 0.425, z: 0.16, chord: 0.36, pitch: 0.02 },
        ].sort((p, q) => p.x - q.x), 0.03));
        h.add(carbon, strut([-side * 0.2, 0.15, 0], [-side * 0.2, 0.4, 0], 0.01, 6));
        hub.add(h.build('duct'));
      }
      this.hubs.push(hub);
      this.wheels.push(spinner);
      this.root.add(hub);
    }

    // ------------------------------------------------------------ steering wheel and hands
    const sw = new PartBuilder();
    sw.add(carbon, roundedBox(0.265, 0.115, 0.026, 0.028));
    sw.add(carbon, roundedBox(0.19, 0.04, 0.024, 0.014).translate(0, 0.068, 0));
    sw.add(carbon, roundedBox(0.16, 0.045, 0.024, 0.016).translate(0, -0.068, 0));
    for (const s of [1, -1]) {
      sw.add(palmMat, tube([
        [s * 0.105, 0.082, 0], [s * 0.135, 0.075, -0.004], [s * 0.147, 0.03, -0.006], [s * 0.145, -0.02, -0.004],
        [s * 0.135, -0.062, 0], [s * 0.1, -0.08, 0],
      ], 0.0165, 26, 10));
      // Shift paddles behind, seen past the grips.
      sw.add(metal, roundedBox(0.055, 0.03, 0.004, 0.01).translate(s * 0.115, 0.036, 0.03));
    }
    const dial = (x: number, y: number, r: number, color: string) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
      sw.add(m, new THREE.CylinderGeometry(r, r * 1.06, 0.012, 16).rotateX(Math.PI / 2).translate(x, y, -0.018));
    };
    dial(0.108, 0.043, 0.0075, '#d23b2f');
    dial(-0.108, 0.043, 0.0075, '#2f9e58');
    dial(0.108, 0.018, 0.0065, '#e8b530');
    dial(-0.108, 0.018, 0.0065, '#3d7fd1');
    dial(0.108, -0.008, 0.0065, '#e9e9e6');
    dial(-0.108, -0.008, 0.0065, '#e9e9e6');
    dial(0.055, -0.052, 0.0125, '#c9ccd0');
    dial(0, -0.055, 0.0125, '#e8b530');
    dial(-0.055, -0.052, 0.0125, '#c9ccd0');
    this.steeringWheel.add(sw.build('wheel'));
    this.display = new WheelDisplay(l);
    this.steeringWheel.add(this.display.mesh);
    this.steeringWheel.position.copy(WHEEL_POS);
    this.steeringWheel.rotation.x = WHEEL_TILT;
    this.steeringWheel.rotation.order = 'XYZ';
    // The driver sees the -z face, so the wheel group keeps +z pointing down the road.
    const spin = new THREE.Group();
    spin.name = 'spin';
    while (this.steeringWheel.children.length) spin.add(this.steeringWheel.children[0]);
    this.steeringWheel.add(spin);
    this.body.add(this.steeringWheel);
    this.body.add(new PartBuilder().add(carbon, strut([0, 0.655, 0.36], [0, 0.56, 0.7], 0.026)).build('column'));

    for (const s of [1, -1]) {
      const hand = new THREE.Group();
      const hb = new PartBuilder();
      // Fingers curl round the grip, away from the driver, with the thumb on the face.
      for (let k = 0; k < 4; k++) {
        const y = 0.034 - k * 0.0225;
        const r = 0.0112 - k * 0.0006;
        hb.add(gloveMat, tube([
          [s * 0.166, y, -0.022], [s * 0.174, y + 0.001, 0.004], [s * 0.158, y + 0.002, 0.026], [s * 0.132, y + 0.002, 0.024],
        ], r, 12, 8));
        hb.add(gloveMat, new THREE.SphereGeometry(r, 8, 6).translate(s * 0.132, y + 0.002, 0.024));
        hb.add(gloveMat, new THREE.SphereGeometry(r * 1.16, 8, 6).translate(s * 0.171, y, -0.012));
      }
      hb.add(gloveMat, roundedBox(0.05, 0.092, 0.036, 0.017).rotateY(s * 0.45).translate(s * 0.17, -0.002, -0.036));
      hb.add(gloveMat, tube([[s * 0.168, -0.008, -0.05], [s * 0.15, 0.022, -0.042], [s * 0.126, 0.043, -0.026]], 0.0125, 10, 8));
      hb.add(gloveMat, new THREE.SphereGeometry(0.0125, 8, 6).translate(s * 0.126, 0.043, -0.026));
      hb.add(palmMat, roundedBox(0.03, 0.05, 0.006, 0.003).rotateY(s * 0.45).translate(s * 0.179, -0.004, -0.054));
      // Cuff.
      hb.add(palmMat, new THREE.CylinderGeometry(0.031, 0.034, 0.03, 14).rotateX(Math.PI / 2 - 0.5).rotateY(s * 0.35).translate(s * 0.19, -0.036, -0.076));
      hand.add(hb.build('glove'));
      const wrist = new THREE.Object3D();
      wrist.position.set(s * 0.193, -0.042, -0.084);
      hand.add(wrist);
      spin.add(hand);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.052, 1, 14), cloth);
      arm.castShadow = arm.receiveShadow = true;
      this.body.add(arm);
      this.arms.push({ mesh: arm, shoulder: new THREE.Vector3(s * 0.225, 0.545, -0.12), hand: wrist });
    }
    // Torso, belts and headrest.
    const torso = new PartBuilder();
    torso.add(cloth, loft([
      { z: 0.1, y: 0.4, w: 0.2, up: 0.1, down: 0.1, n: 2.4 },
      { z: -0.2, y: 0.48, w: 0.24, up: 0.14, down: 0.14, n: 2.4 },
      { z: -0.42, y: 0.52, w: 0.25, up: 0.14, down: 0.14, n: 2.4 },
    ], { capStart: true, capEnd: true }));
    torso.pair(black, loft([
      { z: -0.1, x: 0.29, y: 0.71, w: 0.045, up: 0.045, down: 0.05, n: 3 },
      { z: -0.5, x: 0.24, y: 0.76, w: 0.08, up: 0.05, down: 0.08, n: 3 },
    ], { capStart: true, capEnd: true, radial: 12 }));
    this.body.add(torso.build('driver'));

    const hm = new PartBuilder();
    const shell = flat(l.helmet, 0.3);
    hm.add(shell, new THREE.SphereGeometry(0.15, 32, 24).scale(0.9, 1, 1.08));
    hm.add(second, new THREE.TorusGeometry(0.141, 0.012, 8, 40).rotateX(Math.PI / 2).scale(0.93, 1, 1.1).translate(0, 0.062, 0));
    hm.add(new THREE.MeshPhysicalMaterial({ color: '#15171b', roughness: 0.08, metalness: 0.4, clearcoat: 1 }),
      new THREE.SphereGeometry(0.153, 32, 12, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.37, Math.PI * 0.18).scale(0.9, 1, 1.08));
    hm.add(shell, roundedBox(0.15, 0.09, 0.09, 0.035).translate(0, -0.075, 0.1));
    this.helmet.add(hm.build('helmet'));
    this.helmet.position.set(0, 0.76, -0.24);
    this.body.add(this.helmet);
    this.updateArms();
  }

  /** Place every moving part from the interpolated physics pose. */
  update(p: CarPose, car: Car, dt: number): void {
    const cg = CONFIG.chassis.cgHeight;
    this.root.position.set(p.x, p.y - cg, p.z);
    this.root.rotation.set(0, p.heading, 0);
    // Pitch is nose-up positive, roll is left-up positive.
    this.body.position.set(0, cg, 0);
    this.body.rotation.set(-p.pitch, 0, p.roll, 'YXZ');
    for (const c of this.body.children) c.updateMatrix();
    this.setBodyPivot(cg);
    for (let i = 0; i < 4; i++) {
      const hub = this.hubs[i];
      const w = car.wheels[i];
      const bodyAt = w.x * p.pitch + w.y * p.roll;
      hub.position.y = R + bodyAt + p.travel[i];
      hub.rotation.set(0, i < 2 ? p.steer : 0, 0);
      this.wheels[i].rotation.x = p.spin[i];
    }
    const wheel = this.steeringWheel.children[0];
    // Positive steer is left, which turns the wheel anticlockwise as the driver sees it.
    wheel.rotation.z = -p.steer * CONFIG.steering.wheelRatio;
    this.updateArms();
    this.drsFlap.rotation.x = lerp(0, 0.62, car.drsFlap);
    const wing = car.frontWing;
    this.frontWing.visible = wing > 0.05;
    this.frontWing.rotation.z = (1 - wing) * 0.05;
    this.display.update(car, dt);
  }

  private pivoted = false;
  /** Body parts are modelled from the ground up, so shift them once to rotate about the CG. */
  private setBodyPivot(cg: number): void {
    if (this.pivoted) return;
    this.pivoted = true;
    for (const c of this.body.children) c.position.y -= cg;
    for (const a of this.arms) a.shoulder.y -= cg;
  }

  private readonly tmp = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private updateArms(): void {
    this.steeringWheel.updateWorldMatrix(true, true);
    for (const a of this.arms) {
      const hand = this.body.worldToLocal(a.hand.getWorldPosition(this.tmp));
      const dir = hand.clone().sub(a.shoulder);
      a.mesh.scale.set(1, dir.length(), 1);
      a.mesh.position.copy(a.shoulder).addScaledVector(dir, 0.5);
      a.mesh.quaternion.setFromUnitVectors(this.up, dir.normalize());
    }
  }
}

/** Live screen on the steering wheel: gear, speed, revs, battery and DRS. */
class WheelDisplay {
  readonly mesh: THREE.Group = new THREE.Group();
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly tex: THREE.CanvasTexture;
  private readonly spec: LiverySpec;
  private clock = 1;

  constructor(l: LiverySpec) {
    this.spec = l;
    this.canvas.width = 512;
    this.canvas.height = 360;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.142, 0.1),
      new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false }),
    );
    screen.position.set(0, 0.022, -0.0148);
    screen.rotation.y = Math.PI;
    this.mesh.add(screen);
  }

  update(car: Car, dt: number): void {
    this.clock += dt;
    if (this.clock < 1 / 30) return;
    this.clock = 0;
    const g = this.g;
    const W = 512;
    const H = 360;
    g.fillStyle = '#05070a';
    g.fillRect(0, 0, W, H);
    const rev = car.rpm / CONFIG.engine.maxRpm;
    for (let i = 0; i < 15; i++) {
      const on = rev > 0.62 + (i / 15) * 0.36;
      const col = i < 5 ? '#29d17a' : i < 10 ? '#ff3b3b' : '#4a7dff';
      g.fillStyle = on ? col : '#1a1e24';
      g.beginPath();
      g.arc(31 + i * 32, 22, 11, 0, Math.PI * 2);
      g.fill();
    }
    const font = '"Saira Extra Condensed", "Arial Narrow", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.font = `800 236px ${font}`;
    g.fillText(car.gear < 0 ? 'R' : String(car.gear), W / 2, 178);
    g.font = `700 92px ${font}`;
    g.fillText(String(Math.round(car.kmh)), 92, 118);
    g.fillStyle = '#8b96a5';
    g.font = `600 34px ${font}`;
    g.fillText('km/h', 92, 172);
    g.fillText('rpm', 420, 172);
    g.fillStyle = '#ffffff';
    g.font = `700 72px ${font}`;
    g.fillText((Math.round(car.rpm / 100) / 10).toFixed(1), 420, 118);
    g.fillStyle = car.drsOpen ? '#29d17a' : car.drsZone >= 0 ? '#3a4a40' : '#14181d';
    g.fillRect(22, 208, 140, 62);
    g.fillStyle = car.drsOpen ? '#04130a' : '#8b96a5';
    g.font = `800 48px ${font}`;
    g.fillText('DRS', 92, 241);
    g.fillStyle = car.ersDeploying ? '#ffb52e' : '#14181d';
    g.fillRect(350, 208, 140, 62);
    g.fillStyle = car.ersDeploying ? '#201200' : '#8b96a5';
    g.fillText('ERS', 420, 241);
    const charge = car.ersCharge / CONFIG.ers.capacity;
    g.fillStyle = '#1a1e24';
    g.fillRect(22, 300, 468, 38);
    g.fillStyle = this.spec.second;
    g.fillRect(22, 300, 468 * charge, 38);
    this.tex.needsUpdate = true;
  }
}

export const kmh = (v: number): number => v * KMH;
