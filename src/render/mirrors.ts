import * as THREE from 'three';
import type { CarPose } from '../physics/car.ts';
import type { CarModel } from './carModel.ts';

/** Objects on this layer are drawn for the driver but skipped in the mirrors. */
export const DETAIL_LAYER = 1;

/**
 * Real rear view for both door mirrors. One wide, low-resolution picture is drawn looking
 * back from the cockpit. Each glass shows its own half, flipped the way a mirror flips it.
 */
export class Mirrors {
  /** Draw every Nth frame. 0 turns the mirrors off. */
  every = 1;
  private frame = 0;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(model: CarModel, width: number) {
    this.target = new THREE.WebGLRenderTarget(width, Math.round(width / 5), { samples: 0, type: THREE.HalfFloatType });
    this.camera = new THREE.PerspectiveCamera(15, 5, 0.5, 900);
    this.camera.rotation.order = 'YXZ';
    this.material = new THREE.MeshBasicMaterial({ map: this.target.texture, color: '#dfe6ea' });
    for (const g of model.mirrorGlass) g.material = this.material;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, p: CarPose, model: CarModel): void {
    if (this.every === 0 || this.frame++ % this.every !== 0) return;
    const back = 0.6;
    this.camera.position.set(p.x - Math.sin(p.heading) * back, p.y + 0.62, p.z - Math.cos(p.heading) * back);
    this.camera.rotation.set(-0.025 + p.pitch, p.heading, -p.roll);
    const shadows = renderer.shadowMap.autoUpdate;
    const seen = model.root.visible;
    renderer.shadowMap.autoUpdate = false;
    model.root.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(null);
    model.root.visible = seen;
    renderer.shadowMap.autoUpdate = shadows;
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }
}
