import * as THREE from 'three';
import type { Theme } from './themes.ts';

export function sunDirection(t: Theme): THREE.Vector3 {
  const a = (t.sky.azimuth * Math.PI) / 180;
  const h = (t.sky.height * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h));
}

/** Sky, image-based lighting, sun with a shadow box that follows the car, and fog. */
export class Environment {
  readonly sun: THREE.DirectionalLight;
  private readonly dir: THREE.Vector3;
  private cube: THREE.WebGLCubeRenderTarget | null = null;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, t: Theme, shadowSize: number, skySize: number) {
    this.dir = sunDirection(t);
    this.bakeSky(scene, renderer, t, skySize);
    scene.fog = new THREE.FogExp2(new THREE.Color(t.fogColor).getHex(), t.fogDensity);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = t.exposure;

    this.sun = new THREE.DirectionalLight(t.sky.sunColor, t.sky.sunIntensity);
    this.sun.castShadow = shadowSize > 0;
    if (shadowSize > 0) {
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -46;
      c.right = c.top = 46;
      c.near = 1;
      c.far = 260;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.075;
      this.sun.shadow.radius = t.sky.sunIntensity < 2 ? 6 : 2;
    }
    scene.add(this.sun, this.sun.target);
    scene.add(new THREE.HemisphereLight(t.hemiSky, t.hemiGround, t.hemiIntensity));
  }

  /** Keep the shadow box ahead of the camera, snapped to texels so edges do not crawl. */
  follow(x: number, y: number, z: number, heading: number): void {
    const reach = 26;
    const fx = x + Math.sin(heading) * reach;
    const fz = z + Math.cos(heading) * reach;
    const step = 92 / Math.max(1, this.sun.shadow.mapSize.x);
    const tx = Math.round(fx / step) * step;
    const tz = Math.round(fz / step) * step;
    this.sun.target.position.set(tx, y, tz);
    this.sun.position.set(tx + this.dir.x * 130, y + this.dir.y * 130, tz + this.dir.z * 130);
    this.sun.target.updateMatrixWorld();
  }

  private bakeSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer, t: Theme, size: number): void {
    const col = (c: string) => new THREE.Color(c);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        zenith: { value: col(t.sky.zenith) },
        horizon: { value: col(t.sky.horizon) },
        ground: { value: col(t.sky.ground) },
        haze: { value: col(t.sky.haze) },
        cloudColor: { value: col(t.sky.cloudColor) },
        sunColor: { value: col(t.sky.sunColor) },
        sun: { value: this.dir },
        clouds: { value: t.sky.clouds },
        glow: { value: t.sky.sunGlow },
        stars: { value: t.sky.stars },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 zenith, horizon, ground, haze, cloudColor, sunColor, sun;
        uniform float clouds, glow, stars;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a=0.5, s=0.0; mat2 m=mat2(1.6,1.2,-1.2,1.6);
          for(int i=0;i<7;i++){ s+=a*noise(p); p=m*p; a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 c = mix(horizon, zenith, pow(smoothstep(0.0, 0.62, h), 0.62));
          float sd = max(dot(d, sun), 0.0);
          c = mix(c, haze, exp(-h * 11.0) * 0.55);
          c += sunColor * glow * (pow(sd, 6.0) * 0.16 + pow(sd, 48.0) * 0.45 + pow(sd, 420.0) * 1.1 + pow(sd, 3500.0) * 3.0);
          if (d.y > 0.005) {
            vec2 p = d.xz / (d.y + 0.12) * 1.15;
            float warp = fbm(p * 0.7 + 3.1);
            float n = fbm(p + warp * 0.9);
            float cover = mix(0.72, 0.26, clouds);
            float dens = smoothstep(cover, cover + 0.26, n);
            float lit = smoothstep(cover, cover + 0.5, fbm(p + sun.xz * 0.12 + warp * 0.9));
            vec3 cl = mix(cloudColor * 1.12, mix(zenith, cloudColor, 0.52), lit);
            cl += sunColor * glow * pow(sd, 8.0) * 0.4 * (1.0 - lit);
            c = mix(c, cl, dens * smoothstep(0.0, 0.13, d.y) * 0.94);
          }
          if (stars > 0.0) {
            vec2 g = vec2(atan(d.x, d.z) * 90.0, d.y * 150.0);
            float s = step(0.9965, hash(floor(g))) * smoothstep(0.1, 0.4, d.y);
            c += vec3(0.7, 0.78, 1.0) * s * hash(floor(g) + 7.0) * 0.8;
          }
          c += sunColor * smoothstep(0.99972, 0.99996, sd) * 24.0 * min(glow * 2.0, 1.0);
          if (d.y < 0.0) c = mix(mix(horizon, haze, 0.55), ground, smoothstep(0.0, -0.12, d.y));
          gl_FragColor = vec4(c, 1.0);
        }`,
      toneMapped: false,
    });
    const box = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), material);
    const sky = new THREE.Scene();
    sky.add(box);
    this.cube = new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    const cam = new THREE.CubeCamera(0.1, 100, this.cube);
    cam.update(renderer, sky);
    scene.background = this.cube.texture;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromCubemap(this.cube.texture).texture;
    scene.environmentIntensity = t.ambient;
    pmrem.dispose();
    box.geometry.dispose();
    material.dispose();
  }
}
