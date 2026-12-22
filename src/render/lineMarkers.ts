import * as THREE from 'three';
import { CONFIG } from '../config.ts';
import { clamp, mod, smoothstep } from '../core/math.ts';
import type { Car } from '../physics/car.ts';
import { maxBraking } from '../physics/envelope.ts';
import type { Track } from '../track/track.ts';

const MAX = 90;

/**
 * Chevrons hovering over the racing line. Colour shows the braking needed right now to
 * arrive at each marker at its planned speed: green none, yellow some, red full.
 */
export class LineMarkers {
  readonly mesh: THREE.InstancedMesh;
  private readonly track: Track;
  private readonly m = new THREE.Matrix4();
  private readonly c = new THREE.Color();
  private readonly green = new THREE.Color('#19e06f');
  private readonly yellow = new THREE.Color('#ffd21f');
  private readonly red = new THREE.Color('#ff2b2b');

  constructor(track: Track) {
    this.track = track;
    const s = new THREE.Shape();
    s.moveTo(0, 0.95);
    s.lineTo(0.5, 0.18);
    s.lineTo(0.5, -0.36);
    s.lineTo(0, 0.38);
    s.lineTo(-0.5, -0.36);
    s.lineTo(-0.5, 0.18);
    s.closePath();
    const g = new THREE.ShapeGeometry(s);
    // Lie almost flat, tipped a little towards the driver.
    g.rotateX(Math.PI / 2 - 0.44);
    g.computeVertexNormals();
    const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.82, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(g, material, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.setColorAt(0, this.green);
  }

  update(car: Car, visible: boolean): void {
    this.mesh.visible = visible;
    if (!visible) return;
    const cfg = CONFIG.racingLine;
    const { track } = this;
    const { line, cl } = track;
    const v = Math.max(car.forwardSpeed, 1);
    const limit = maxBraking(CONFIG, v) * cfg.brakingUse;
    const first = Math.ceil((car.pose.s + 5) / cfg.markerSpacing);
    const count = Math.min(MAX, Math.floor(cfg.markerDistance / cfg.markerSpacing));
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < count; k++) {
      const s = mod((first + k) * cfg.markerSpacing, track.length);
      const i = track.indexAt(s);
      const dist = Math.max(1, mod(s - car.pose.s, track.length));
      const plan = line.ceiling[i];
      const need = Math.max(0, (v * v - plan * plan) / (2 * Math.max(dist, 12))) / limit;
      if (need < cfg.yellowAt) this.c.copy(this.green).lerp(this.yellow, smoothstep(cfg.yellowAt * 0.4, cfg.yellowAt, need));
      else this.c.copy(this.yellow).lerp(this.red, smoothstep(cfg.yellowAt, cfg.redAt, need));
      const fade = clamp((count - k) / 8, 0, 1) * smoothstep(3, 9, dist);
      const size = 0.72 * fade;
      const y = track.ground(i * cl.ds, line.offset[i]).y + 0.24;
      q.setFromAxisAngle(up, line.heading[i]);
      this.m.compose(new THREE.Vector3(line.x[i], y, line.z[i]), q, new THREE.Vector3(size, size, size * 1.5));
      this.mesh.setMatrixAt(k, this.m);
      this.mesh.setColorAt(k, this.c);
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
