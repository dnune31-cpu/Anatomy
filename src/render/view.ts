import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** Draws the main picture, straight to the screen or through a bloom pass for the sun, lamps and sparks. */
export class View {
  private composer: EffectComposer | null = null;
  private pass: RenderPass | null = null;
  private readonly renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
  }

  setBloom(on: boolean): void {
    this.composer?.dispose();
    this.composer = null;
    if (!on) return;
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.pass = new RenderPass(new THREE.Scene(), new THREE.Camera());
    this.composer.addPass(this.pass);
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.14, 0.7, 1.5));
    this.composer.addPass(new OutputPass());
  }

  resize(width: number, height: number): void {
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(width, height);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.composer || !this.pass) {
      this.renderer.render(scene, camera);
      return;
    }
    this.pass.scene = scene;
    this.pass.camera = camera;
    this.composer.render();
  }
}
