import * as THREE from 'three';
import { CONFIG } from '../config.ts';
import {
  atDetail, loft, panel, PartBuilder, roundedBox, seg, strut, tube, wing, type PartGeometry, type Section, type V3,
} from './geom.ts';
import { bakeOcclusion, type Placed } from './occlusion.ts';
import { leftHand, sleeve, strap } from './sculpt.ts';

const TAIL = -2.45;
const NOSE = 2.98;
const U: [number, number] = [TAIL, NOSE];
const FRONT = CONFIG.chassis.cgToFront;
const REAR = -CONFIG.chassis.cgToRear;
const R = CONFIG.chassis.wheelRadius;

export const WHEELS = ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'] as const;

/**
 * Every part of a car as shared geometry. Body parts are modelled from the ground up with
 * +z forward and +x on the car's left. Wheels, the DRS flap, steering wheel, hands and
 * helmet sit at their own pivots.
 */
export type PartName =
  | 'chassis' | 'driver' | 'helmet' | 'frontWing' | 'drs' | (typeof WHEELS)[number] | 'ductL' | 'ductR'
  | 'steering' | 'handL' | 'handR' | 'handFarL' | 'handFarR' | 'arm' | 'glassL' | 'glassR';
export type CarKit = Record<PartName, PartGeometry[]>;

/** Where the moving parts hang, metres. */
export const PIVOT = {
  steering: [0, 0.665, 0.34] as V3,
  steeringTilt: -0.42,
  drs: [0, 0.86, -2.3] as V3,
  helmet: [0, 0.76, -0.24] as V3,
  mirror: [0.64, 0.85, 0.62] as V3,
  shoulder: [0.225, 0.545, -0.12] as V3,
  wrist: [0.196, 0.029, -0.113] as V3,
};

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

/** Bake soft shading into every part, with each one where it sits on the finished car. */
function shade(kit: CarKit): void {
  const at = (...p: V3) => new THREE.Matrix4().makeTranslation(...p);
  const wheel = new THREE.Matrix4().makeRotationX(PIVOT.steeringTilt).setPosition(...PIVOT.steering);
  const put = (name: PartName, matrix = new THREE.Matrix4()): Placed[] => kit[name].map((p) => ({ geometry: p.geometry, matrix }));
  const arm = (s: number) => {
    const from = new THREE.Vector3(s * PIVOT.shoulder[0], PIVOT.shoulder[1], PIVOT.shoulder[2]);
    const to = new THREE.Vector3(s * PIVOT.wrist[0], PIVOT.wrist[1], PIVOT.wrist[2]).applyMatrix4(wheel).sub(from);
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().normalize());
    return new THREE.Matrix4().compose(from.addScaledVector(to, 0.5), turn, new THREE.Vector3(1, to.length(), 1));
  };
  // Close work first: finger against finger, hand against wheel.
  bakeOcclusion([...put('steering'), ...put('handL'), ...put('handR')], 0.0042, 0.055);
  bakeOcclusion([
    ...put('chassis'), ...put('driver'), ...put('frontWing'), ...put('drs', at(...PIVOT.drs)), ...put('helmet', at(...PIVOT.helmet)),
    ...put('steering', wheel), ...put('handL', wheel), ...put('handR', wheel), ...put('arm', arm(1)),
    ...put('ductL', at(CONFIG.chassis.trackFront / 2, R, FRONT)), ...put('ductR', at(-CONFIG.chassis.trackFront / 2, R, FRONT)),
  ]);
  for (const name of [...WHEELS, 'handFarL', 'handFarR'] as const) bakeOcclusion(put(name), 0.02, 0.2);
}

/** The car built in code from sections, wings and struts. */
export function proceduralKit(share = 1): CarKit {
  return atDetail(share, () => buildKit(share < 1));
}

function buildKit(coarse: boolean): CarKit {
  const kit: Partial<CarKit> = {};
  const [paint, base, second, accent, halo, black, carbon, metal, cloth, palmMat, rubber, cover2, shell] = [
    'paint', 'base', 'second', 'accent', 'halo', 'black', 'carbon', 'metal', 'cloth', 'palm', 'rubber', 'rim', 'shell',
  ];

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
  const [mx, my, mz] = PIVOT.mirror;
  b.pair(accent, roundedBox(0.225, 0.092, 0.075, 0.034).translate(mx, my, mz));
  b.pair(carbon, strut([0.37, 0.67, 0.58], [mx - 0.07, my - 0.03, mz], 0.009, 2.4), strut([0.5, 0.63, 0.36], [mx, my - 0.03, mz - 0.01], 0.008, 2.2));
  kit.glassL = [{ role: 'glass', geometry: mirrorGlass(1) }];
  kit.glassR = [{ role: 'glass', geometry: mirrorGlass(-1) }];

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
  kit.drs = new PartBuilder().add(second, plane(0, 0, 0.2, -0.62, 0.52)).build();
  b.add('rain', new THREE.BoxGeometry(0.05, 0.12, 0.02).translate(0, 0.32, -2.42));
  b.add(carbon, strut([0, 0.655, 0.36], [0, 0.56, 0.7], 0.026));
  kit.chassis = b.build();

  // ------------------------------------------------------------ front wing
  const fw = new PartBuilder();
  const layer = (y0: number, z0: number, chord: number, pitch: number, rise: number, m: string) => {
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
  kit.frontWing = fw.build();

  // ------------------------------------------------------------ wheels
  const tyre = (width: number) => {
    const h = width / 2;
    const pts = [
      [0.232, -h * 0.86], [0.25, -h * 0.98], [0.3, -h * 1.0], [0.335, -h * 0.94], [0.352, -h * 0.8], [R, -h * 0.55],
      [R, h * 0.55], [0.352, h * 0.8], [0.335, h * 0.94], [0.3, h * 1.0], [0.25, h * 0.98], [0.232, h * 0.86],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, seg(48, 18));
    g.rotateZ(Math.PI / 2);
    return g;
  };
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const side = i % 2 === 0 ? 1 : -1;
    const width = front ? 0.3 : 0.4;
    const w = new PartBuilder();
    w.add(rubber, tyre(width));
    const disc = new THREE.CylinderGeometry(0.236, 0.236, 0.02, seg(40, 14)).rotateZ(Math.PI / 2);
    w.add(cover2, disc.clone().translate(side * width * 0.36, 0, 0));
    w.add(black, new THREE.CylinderGeometry(0.236, 0.236, width * 0.66, seg(32, 14), 1, true).rotateZ(Math.PI / 2));
    w.add(black, disc.clone().translate(-side * width * 0.3, 0, 0));
    w.add(second, new THREE.TorusGeometry(0.228, 0.006, seg(6), seg(48, 14)).rotateY(Math.PI / 2).translate(side * width * 0.415, 0, 0));
    w.add(metal, new THREE.CylinderGeometry(0.035, 0.045, 0.05, 6).rotateZ(Math.PI / 2).translate(side * width * 0.42, 0, 0));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      w.add(metal, new THREE.BoxGeometry(0.012, 0.13, 0.03).translate(0, 0.13, 0).rotateX(a).translate(side * width * 0.392, 0, 0));
    }
    kit[WHEELS[i]] = w.build();
    if (front) {
      // Brake duct and the small winglet that sits over the tyre.
      const h = new PartBuilder();
      h.add(carbon, roundedBox(0.07, 0.36, 0.34, 0.03).translate(-side * 0.19, 0, 0));
      h.add(carbon, wing([
        { x: -side * 0.2, y: 0.39, z: 0.2, chord: 0.42, pitch: 0.02 },
        { x: -side * 0.02, y: 0.425, z: 0.16, chord: 0.36, pitch: 0.02 },
      ].sort((p, q) => p.x - q.x), 0.03));
      h.add(carbon, strut([-side * 0.2, 0.15, 0], [-side * 0.2, 0.4, 0], 0.01, 6));
      kit[side > 0 ? 'ductL' : 'ductR'] = h.build();
    }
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
    sw.add(`button:${color}`, new THREE.CylinderGeometry(r, r * 1.06, 0.012, 16).rotateX(Math.PI / 2).translate(x, y, -0.018));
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
  kit.steering = sw.build();

  for (const [name, cell] of [['hand', coarse ? 0.012 : 0.0031], ['handFar', coarse ? 0.012 : 0.0062]] as const) {
    const hand = new PartBuilder().add(palmMat, strap([0.1938, 0.0215, -0.0935], [0.1952, 0.0272, -0.1085], 0.0312));
    for (const [role, geometry] of leftHand(cell)) hand.add(role, geometry);
    const left = hand.build();
    kit[`${name}L`] = left;
    kit[`${name}R`] = left.map(({ role, geometry }) => {
      const g = geometry.clone().scale(-1, 1, 1);
      const index = g.index!;
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        index.setX(i, index.getX(i + 1));
        index.setX(i + 1, a);
      }
      return { role, geometry: g };
    });
  }
  // Torso, belts and headrest.
  const torso = new PartBuilder();
  torso.add(cloth, loft([
    { z: 0.1, y: 0.4, w: 0.2, up: 0.1, down: 0.1, n: 2.4 },
    { z: -0.2, y: 0.48, w: 0.24, up: 0.14, down: 0.14, n: 2.4 },
    { z: -0.42, y: 0.52, w: 0.25, up: 0.14, down: 0.14, n: 2.4 },
  ], { capStart: true, capEnd: true }));
  // Thighs, disappearing under the dash.
  torso.pair(cloth, loft([
    { z: 0.95, x: 0.1, y: 0.4, w: 0.062, up: 0.062, down: 0.06, n: 2.2 },
    { z: 0.6, x: 0.115, y: 0.42, w: 0.075, up: 0.075, down: 0.07, n: 2.2 },
    { z: 0.2, x: 0.115, y: 0.37, w: 0.088, up: 0.085, down: 0.08, n: 2.2 },
    { z: -0.1, x: 0.1, y: 0.34, w: 0.09, up: 0.09, down: 0.08, n: 2.2 },
  ], { radial: 18 }));
  torso.pair(black, loft([
    { z: -0.1, x: 0.29, y: 0.71, w: 0.045, up: 0.045, down: 0.05, n: 3 },
    { z: -0.5, x: 0.24, y: 0.76, w: 0.08, up: 0.05, down: 0.08, n: 3 },
  ], { capStart: true, capEnd: true, radial: 12 }));
  kit.driver = torso.build();

  const hm = new PartBuilder();
  hm.add(shell, new THREE.SphereGeometry(0.15, seg(32, 10), seg(24, 8)).scale(0.9, 1, 1.08));
  hm.add(second, new THREE.TorusGeometry(0.141, 0.012, seg(8), seg(40, 12)).rotateX(Math.PI / 2).scale(0.93, 1, 1.1).translate(0, 0.062, 0));
  hm.add('visor',
    new THREE.SphereGeometry(0.153, seg(32, 10), seg(12, 3), Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.37, Math.PI * 0.18).scale(0.9, 1, 1.08));
  hm.add(shell, roundedBox(0.15, 0.09, 0.09, 0.035).translate(0, -0.075, 0.1));
  kit.helmet = hm.build();
  kit.arm = new PartBuilder().add(cloth, sleeve()).build();
  shade(kit as CarKit);
  return kit as CarKit;
  }
