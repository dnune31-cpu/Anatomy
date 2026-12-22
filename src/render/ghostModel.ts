import * as THREE from 'three';
import type { CarPose } from '../physics/car.ts';
import type { CarModel } from './carModel.ts';

/** A see-through copy of a car. One pass fills depth, one pass draws, so parts do not stack up. */
export class GhostModel {
  readonly root = new THREE.Group();
  private readonly inner: CarModel;
  private readonly tint: THREE.MeshStandardMaterial;

  constructor(model: CarModel, color: string) {
    this.inner = model;
    const depth = new THREE.MeshBasicMaterial({ colorWrite: false });
    this.tint = new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 0.35, roughness: 0.5, transparent: true, opacity: 0.4, depthFunc: THREE.LessEqualDepth,
    });
    const meshes: THREE.Mesh[] = [];
    model.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      m.castShadow = m.receiveShadow = false;
      m.material = depth;
      m.renderOrder = 4;
      const c = new THREE.Mesh(m.geometry, this.tint);
      c.renderOrder = 5;
      m.add(c);
    }
    this.root.add(model.root);
    this.root.visible = false;
  }

  update(p: CarPose | null, eye: THREE.Vector3): void {
    this.root.visible = p !== null;
    if (!p) return;
    // Fade out when it is right on top of the camera, so it never hides the road.
    const d = Math.hypot(p.x - eye.x, p.z - eye.z);
    this.tint.opacity = 0.42 * THREE.MathUtils.smoothstep(d, 3.5, 11);
    this.root.visible = this.tint.opacity > 0.02;
    this.inner.place(p);
  }
}
