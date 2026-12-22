import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.ts';
import { lerp } from '../core/math.ts';
import type { Car, CarPose } from '../physics/car.ts';
import { PIVOT, WHEELS, type CarKit, type PartName } from './carKit.ts';
import type { PartGeometry } from './geom.ts';
import { carbonTexture, paintLivery, tyreTexture } from './livery.ts';
import type { LiverySpec } from './themes.ts';

const FRONT = CONFIG.chassis.cgToFront;
const REAR = -CONFIG.chassis.cgToRear;
const R = CONFIG.chassis.wheelRadius;

/** Plain colours by role. Paint, carbon and rubber have textures and are handled apart. */
function roleColor(role: string, l: LiverySpec): string {
  if (role.startsWith('button:')) return role.slice(7);
  switch (role) {
    case 'base': return l.base;
    case 'second': return l.second;
    case 'accent': return l.accent;
    case 'halo': return l.halo;
    case 'rim': return l.dark;
    case 'shell': return l.helmet;
    case 'cloth': return l.sleeve;
    case 'glove': return l.glove;
    case 'palm': return '#1a1a1c';
    case 'metal': return '#8d9298';
    case 'visor': return '#15171b';
    case 'carbon': return '#1c1d1f';
    case 'glass': return '#c8d4dc';
    case 'rain': return '#ff2a1a';
    default: return '#0d0e0f';
  }
}

let sharedCarbon: THREE.Texture | null = null;
const carbonMap = () => (sharedCarbon ??= carbonTexture());
const paints = new Map<string, THREE.Texture>();
const tyres = new Map<string, THREE.Texture>();
const cached = <T>(m: Map<string, T>, k: string, make: () => T): T => {
  let v = m.get(k);
  if (!v) m.set(k, (v = make()));
  return v;
};
const paintMap = (l: LiverySpec) => cached(paints, `${l.team}${l.number}${l.base}`, () => paintLivery(l));
const tyreMap = (l: LiverySpec) => cached(tyres, l.tyreBand, () => tyreTexture(l.tyreBand));

/** Every part carries baked shading as vertex colours, which multiplies its material. */
function materialFor(role: string, l: LiverySpec): THREE.Material {
  const m = surfaceFor(role, l) as THREE.MeshStandardMaterial;
  m.vertexColors = role !== 'glass';
  return m;
}

function surfaceFor(role: string, l: LiverySpec): THREE.Material {
  const color = roleColor(role, l);
  const flat = (roughness = 0.42) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: l.gloss * 0.8, clearcoatRoughness: 0.15 });
  if (role.startsWith('button:')) return new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
  switch (role) {
    case 'paint':
      return new THREE.MeshPhysicalMaterial({
        map: paintMap(l), roughness: lerp(0.62, 0.32, l.gloss), metalness: 0.05, clearcoat: l.gloss, clearcoatRoughness: 0.12,
      });
    case 'carbon': return new THREE.MeshPhysicalMaterial({ map: carbonMap(), roughness: 0.42, metalness: 0.2, clearcoat: 0.5 });
    case 'rubber': return new THREE.MeshStandardMaterial({ map: tyreMap(l), roughness: 0.9 });
    case 'metal': return new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.9 });
    case 'glass': return new THREE.MeshStandardMaterial({ color, roughness: 0.04, metalness: 1 });
    case 'visor': return new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, metalness: 0.4, clearcoat: 1 });
    case 'rain': return new THREE.MeshStandardMaterial({ color: '#330000', emissive: '#ff1a1a', emissiveIntensity: 1.6 });
    case 'cloth': case 'glove': case 'palm': return new THREE.MeshStandardMaterial({ color, roughness: 0.88 });
    case 'black': return new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    case 'halo': return flat(0.5);
    default: return flat();
  }
}

/** A part whose plain colours were packed into one mesh, with the vertex range of each role. */
interface Packed {
  textured: PartGeometry[];
  plain: THREE.BufferGeometry | null;
  ranges: { role: string; start: number; count: number }[];
}

function pack(parts: PartGeometry[]): Packed {
  const textured = parts.filter((p) => p.role === 'paint' || p.role === 'rubber');
  const rest = parts.filter((p) => !textured.includes(p));
  const ranges: Packed['ranges'] = [];
  let start = 0;
  for (const p of rest) {
    const count = p.geometry.attributes.position.count;
    ranges.push({ role: p.role, start, count });
    start += count;
  }
  return { textured, plain: rest.length ? mergeGeometries(rest.map((p) => p.geometry), false) : null, ranges };
}

const packs = new WeakMap<CarKit, Record<string, Packed>>();
/** Rivals need far fewer draw calls than the car you sit in, so fold the parts together. */
function packedKit(kit: CarKit): Record<string, Packed> {
  const known = packs.get(kit);
  if (known) return known;
  const moved = (name: PartName, m: THREE.Matrix4) => kit[name].map((p) => ({ role: p.role, geometry: p.geometry.clone().applyMatrix4(m) }));
  const wheel = new THREE.Matrix4().makeRotationX(PIVOT.steeringTilt).setPosition(...PIVOT.steering);
  const body = [
    ...kit.chassis, ...kit.driver,
    ...moved('helmet', new THREE.Matrix4().makeTranslation(...PIVOT.helmet)),
    ...moved('steering', wheel), ...moved('handFarL', wheel), ...moved('handFarR', wheel),
  ];
  const byRole = new Map<string, THREE.BufferGeometry[]>();
  for (const p of body) byRole.set(p.role, [...(byRole.get(p.role) ?? []), p.geometry]);
  const out: Record<string, Packed> = {
    body: pack([...byRole].map(([role, g]) => ({ role, geometry: g.length > 1 ? mergeGeometries(g, false)! : g[0] }))),
    frontWing: pack(kit.frontWing),
    drs: pack(kit.drs),
  };
  for (const w of WHEELS) out[w] = pack(kit[w]);
  packs.set(kit, out);
  return out;
}

const plainMaterials = new Map<string, THREE.Material>();
const plains = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
/** Same vertices, coloured for one livery. */
function tinted(p: Packed, l: LiverySpec): THREE.BufferGeometry {
  const sets = plains.get(p.plain!) ?? new Map<string, THREE.BufferGeometry>();
  plains.set(p.plain!, sets);
  return cached(sets, l.team, () => {
    const src = p.plain!;
    const g = new THREE.BufferGeometry();
    g.setIndex(src.index);
    g.setAttribute('position', src.attributes.position);
    g.setAttribute('normal', src.attributes.normal);
    const col = new Float32Array(src.attributes.position.count * 3);
    const shade = src.attributes.color;
    const c = new THREE.Color();
    for (const r of p.ranges) {
      c.set(roleColor(r.role, l));
      for (let i = r.start; i < r.start + r.count; i++) {
        const v = shade.getX(i);
        col[i * 3] = c.r * v;
        col[i * 3 + 1] = c.g * v;
        col[i * 3 + 2] = c.b * v;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
}

/** One car on screen, assembled from a shared kit and painted in a livery. */
export class CarModel {
  readonly root = new THREE.Group();
  /** Everything that rides on the suspension. */
  readonly body = new THREE.Group();
  readonly helmet = new THREE.Group();
  /** Left then right mirror face. The mirror pass swaps in its own material. */
  readonly mirrorGlass: THREE.Mesh[] = [];
  readonly livery: LiverySpec;
  private readonly hubs: THREE.Group[] = [];
  private readonly wheels: THREE.Group[] = [];
  private readonly drsFlap = new THREE.Group();
  private readonly frontWing = new THREE.Group();
  private readonly arms: { mesh: THREE.Object3D; shoulder: THREE.Vector3; hand: THREE.Object3D }[] = [];
  private readonly steering = new THREE.Group();
  /** Simple stand-in, shown instead of this model beyond a few car lengths. */
  distant: CarModel | null = null;
  private spin: THREE.Group | null = null;
  private display: WheelDisplay | null = null;

  /** `full` has a working cockpit. `rival` packs the same shape into a few draw calls. */
  constructor(kit: CarKit, l: LiverySpec, detail: 'full' | 'rival' = 'full', far?: CarKit) {
    this.livery = l;
    const cg = CONFIG.chassis.cgHeight;
    const materials = new Map<string, THREE.Material>();
    const make = (parent: THREE.Object3D, parts: PartGeometry[]) => {
      for (const p of parts) {
        const m = new THREE.Mesh(p.geometry, cached(materials, p.role, () => materialFor(p.role, l)));
        m.castShadow = m.receiveShadow = true;
        m.name = p.role;
        parent.add(m);
      }
    };
    const packed = detail === 'rival' ? packedKit(kit) : null;
    const put = (parent: THREE.Object3D, name: PartName | 'body') => {
      if (!packed) return make(parent, kit[name as PartName]);
      const p = packed[name];
      make(parent, p.textured);
      if (!p.plain) return;
      const material = cached(plainMaterials, `${l.gloss}`, () =>
        new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.05, clearcoat: l.gloss * 0.7, clearcoatRoughness: 0.2 }));
      const m = new THREE.Mesh(tinted(p, l), material);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
    };

    // The body turns about the centre of gravity, but its parts are modelled from the ground.
    this.root.add(this.body);
    const shell = new THREE.Group();
    shell.position.y = -cg;
    this.body.add(shell);
    this.drsFlap.position.set(...PIVOT.drs);
    put(this.drsFlap, 'drs');
    put(this.frontWing, 'frontWing');
    shell.add(this.drsFlap, this.frontWing);

    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const side = i % 2 === 0 ? 1 : -1;
      const hub = new THREE.Group();
      hub.position.set(side * ((front ? CONFIG.chassis.trackFront : CONFIG.chassis.trackRear) / 2), R, front ? FRONT : REAR);
      const spinner = new THREE.Group();
      put(spinner, WHEELS[i]);
      hub.add(spinner);
      if (front) make(hub, kit[side > 0 ? 'ductL' : 'ductR']);
      this.hubs.push(hub);
      this.wheels.push(spinner);
      this.root.add(hub);
    }

    if (detail === 'rival') {
      put(shell, 'body');
      if (far) {
        this.distant = new CarModel(far, l, 'rival');
        this.distant.root.visible = false;
      }
      return;
    }

    make(shell, kit.chassis);
    make(shell, kit.driver);
    make(this.helmet, kit.helmet);
    this.helmet.position.set(...PIVOT.helmet);
    shell.add(this.helmet);
    for (const name of ['glassL', 'glassR'] as const) {
      const glass = new THREE.Mesh(kit[name][0].geometry, materialFor('glass', l));
      glass.position.set((name === 'glassL' ? 1 : -1) * PIVOT.mirror[0], PIVOT.mirror[1], PIVOT.mirror[2] - 0.0395);
      glass.rotation.y = Math.PI;
      this.mirrorGlass.push(glass);
      shell.add(glass);
    }

    this.spin = new THREE.Group();
    make(this.spin, kit.steering);
    this.display = new WheelDisplay(l);
    this.spin.add(this.display.mesh);
    this.steering.position.set(...PIVOT.steering);
    this.steering.rotation.x = PIVOT.steeringTilt;
    this.steering.add(this.spin);
    shell.add(this.steering);
    for (const s of [1, -1]) {
      make(this.spin, kit[s > 0 ? 'handL' : 'handR']);
      const wrist = new THREE.Object3D();
      wrist.position.set(s * PIVOT.wrist[0], PIVOT.wrist[1], PIVOT.wrist[2]);
      this.spin.add(wrist);
      const arm = new THREE.Group();
      make(arm, kit.arm);
      shell.add(arm);
      this.arms.push({ mesh: arm, shoulder: new THREE.Vector3(s * PIVOT.shoulder[0], PIVOT.shoulder[1], PIVOT.shoulder[2]), hand: wrist });
    }
    this.updateArms(0);
  }

  /** Put the whole car at a pose. */
  place(p: CarPose): void {
    const cg = CONFIG.chassis.cgHeight;
    this.root.position.set(p.x, p.y - cg, p.z);
    this.root.rotation.set(0, p.heading, 0);
    // Pitch is nose-up positive, roll is left-up positive.
    this.body.position.set(0, cg, 0);
    this.body.rotation.set(-p.pitch, 0, p.roll, 'YXZ');
    for (let i = 0; i < 4; i++) {
      const hub = this.hubs[i];
      const front = i < 2;
      const along = front ? FRONT : REAR;
      hub.position.y = R + along * p.pitch + hub.position.x * p.roll + p.travel[i];
      hub.rotation.y = front ? p.steer : 0;
      this.wheels[i].rotation.x = p.spin[i];
    }
    if (this.spin) this.updateArms(-p.steer * CONFIG.steering.wheelRatio);
  }

  /** Place every moving part from the interpolated physics pose. */
  update(p: CarPose, car: Car, dt: number): void {
    this.place(p);
    this.drsFlap.rotation.x = lerp(0, 0.62, car.drsFlap);
    const wing = car.frontWing;
    this.frontWing.visible = wing > 0.05;
    this.frontWing.rotation.z = (1 - wing) * 0.05;
    this.display?.update(car, dt);
  }

  /** Swap to the simple model when far from the camera. */
  chooseDetail(eye: THREE.Vector3): void {
    if (!this.distant) return;
    const { x, z } = this.shown().root.position;
    const d = Math.hypot(x - eye.x, z - eye.z);
    // A little slack, so a car at the limit does not flicker between the two.
    const far = d > (this.root.visible ? 34 : 30);
    this.root.visible = !far;
    this.distant.root.visible = far;
  }

  /** Everything to add to the scene. */
  roots(): THREE.Object3D[] {
    return this.distant ? [this.root, this.distant.root] : [this.root];
  }

  /** Whichever model is on screen. */
  shown(): CarModel {
    return this.distant?.root.visible ? this.distant : this;
  }

  dispose(): void {
    this.display?.dispose();
    this.distant?.dispose();
    this.root.removeFromParent();
  }

  private readonly v = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  /** Turn the wheel, then aim each forearm from the shoulder to the wrist. All in body space. */
  private updateArms(turn: number): void {
    // Positive steer is left, which turns the wheel anticlockwise as the driver sees it.
    this.spin!.rotation.z = turn;
    this.spin!.updateMatrix();
    this.steering.updateMatrix();
    for (const a of this.arms) {
      const hand = this.v.copy(a.hand.position).applyMatrix4(this.spin!.matrix).applyMatrix4(this.steering.matrix);
      const dir = hand.sub(a.shoulder);
      const length = dir.length();
      a.mesh.scale.set(1, length, 1);
      a.mesh.position.copy(a.shoulder).addScaledVector(dir, 0.5);
      a.mesh.quaternion.setFromUnitVectors(this.up, dir.divideScalar(length));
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

  dispose(): void {
    this.tex.dispose();
  }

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
