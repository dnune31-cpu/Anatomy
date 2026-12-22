import * as THREE from 'three';
import { CONFIG } from '../config.ts';
import { Car, type CarPose } from '../physics/car.ts';
import { LineDriver } from '../physics/driver.ts';
import { CameraRig, type CameraMode } from '../render/cameras.ts';
import { CarModel } from '../render/carModel.ts';
import { Environment } from '../render/environment.ts';
import { Mirrors } from '../render/mirrors.ts';
import { LineMarkers } from '../render/lineMarkers.ts';
import { buildScenery } from '../render/scenery.ts';
import type { Theme } from '../render/themes.ts';
import { buildTrackMesh } from '../render/trackMesh.ts';
import { Track } from '../track/track.ts';
import { createDebugPanel, loadTuning } from '../ui/debugPanel.ts';
import { Hud, type HudData } from '../ui/hud.ts';
import { Shell, type Preset } from '../ui/shell.ts';
import { PlayerInput } from './input.ts';
import { LapTimer } from './lapTimer.ts';

const PRESETS: Record<Preset, { shadow: number; sky: number; crowd: number; trees: number; ratio: number; mirror: number; mirrorEvery: number }> = {
  low: { shadow: 0, sky: 512, crowd: 1400, trees: 260, ratio: 0.8, mirror: 320, mirrorEvery: 3 },
  medium: { shadow: 1536, sky: 1024, crowd: 4200, trees: 620, ratio: 1, mirror: 480, mirrorEvery: 2 },
  high: { shadow: 3072, sky: 1536, crowd: 9000, trees: 1100, ratio: 1.5, mirror: 640, mirrorEvery: 1 },
};

export class Game {
  readonly theme: Theme;
  readonly renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  readonly track: Track;
  readonly player: Car;
  readonly model: CarModel;
  readonly rig: CameraRig;
  readonly input = new PlayerInput();
  readonly timer = new LapTimer();
  readonly hud: Hud;
  readonly shell: Shell;
  readonly driver: LineDriver;
  autopilot = false;
  paused = true;
  /** Extra cars shown for scale, used by the art direction boards. */
  readonly extras: { car: Car; model: CarModel; driver: LineDriver }[] = [];
  /** Lets a caller supply richer HUD data than free practice has. */
  hudData: ((g: Game) => HudData) | null = null;
  preset: Preset;

  private env!: Environment;
  private markers!: LineMarkers;
  private mirrors?: Mirrors;
  private readonly panel;
  private accumulator = 0;
  private last = 0;
  private pose: CarPose;
  /** Frames and seconds drawn since the last pause. */
  private readonly run = { frames: 0, seconds: 0 };
  readonly stats = { fps: 0, frameMs: 0, worstMs: 0, frames: 0, physicsMs: 0 };

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement, theme: Theme, preset: Preset) {
    this.theme = theme;
    this.preset = preset;
    loadTuning();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: preset !== 'low', powerPreference: 'high-performance' });
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.track = new Track();
    this.player = new Car(this.track);
    this.driver = new LineDriver(this.track);
    this.model = new CarModel(theme.livery);
    this.rig = new CameraRig(1);
    this.buildWorld();
    this.hud = new Hud(ui, theme.hud);
    this.hud.setColors({ base: theme.livery.base, second: theme.livery.second, accent: theme.livery.accent });
    this.panel = createDebugPanel(() => this.track.replan());
    this.shell = new Shell(ui, {
      assists: this.player.assists,
      preset,
      onStart: () => this.setPaused(false),
      onResume: () => this.setPaused(false),
      onRestart: () => {
        this.restart();
        this.setPaused(false);
      },
      onPreset: (p) => this.setPreset(p),
      onTuning: () => {
        this.panel.show();
        this.setPaused(false);
      },
    });
    this.input.onAction = (a) => {
      if (a === 'pause') this.togglePause();
      if (this.shell.open) return;
      if (a === 'camera') this.hud.toast(`${this.rig.next()[0].toUpperCase()}${this.rig.mode.slice(1)} camera`);
      if (a === 'reset') this.reset();
      if (a === 'debug') this.panel.show(this.panel._hidden);
      if (a === 'line') CONFIG.assists.racingLine = !CONFIG.assists.racingLine;
      if (a === 'autopilot') {
        this.autopilot = !this.autopilot;
        this.player.inputs.steerAngle = undefined;
        this.hud.toast(this.autopilot ? 'Autopilot on' : 'Autopilot off');
      }
    };
    this.restart();
    this.pose = this.player.interpolate(1);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.shell.open) this.togglePause();
    });
  }

  private buildWorld(): void {
    const p = PRESETS[this.preset];
    this.scene = new THREE.Scene();
    this.renderer.shadowMap.enabled = p.shadow > 0;
    this.env = new Environment(this.scene, this.renderer, this.theme, p.shadow, p.sky);
    this.scene.add(buildTrackMesh(this.track, this.theme));
    this.scene.add(buildScenery(this.track, this.theme, { crowd: p.crowd, trees: p.trees }));
    this.markers = new LineMarkers(this.track);
    this.scene.add(this.markers.mesh, this.model.root);
    for (const e of this.extras) this.scene.add(e.model.root);
    this.mirrors?.dispose();
    this.mirrors = new Mirrors(this.model, p.mirror);
    this.mirrors.every = p.mirrorEvery;
  }

  setPreset(p: Preset): void {
    this.preset = p;
    try {
      localStorage.setItem('openwheel.preset', p);
    } catch {
      // Setting lasts for this session only.
    }
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !this.model.root.getObjectById(m.id)) m.geometry.dispose();
    });
    this.buildWorld();
    this.resize();
  }

  restart(): void {
    this.player.placeOnTrack(this.track.length - 170, 0);
    this.player.frontWing = 1;
    this.player.ersCharge = CONFIG.ers.capacity * CONFIG.ers.startCharge;
    this.input.keyboard.reset();
    this.timer.reset();
    this.rig.snap();
  }

  reset(): void {
    this.player.resetToTrack();
    this.input.keyboard.reset();
    this.timer.relocate();
    this.rig.snap();
    this.hud.toast('Reset to track');
  }

  setPaused(on: boolean): void {
    if (on && this.run.seconds > 3) {
      const { width, height } = this.renderer.domElement;
      this.shell.frameRate = `${Math.round(this.run.frames / this.run.seconds)} fps on average at ${width} × ${height} since you last paused.`;
    }
    this.run.frames = this.run.seconds = 0;
    this.paused = on;
    this.input.keys.clear();
    this.last = 0;
  }

  togglePause(): void {
    const open = !this.shell.open;
    if (!open && this.timer.current === 0 && this.player.time === 0) return;
    this.setPaused(open);
    this.shell.show(open);
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, PRESETS[this.preset].ratio) * (this.preset === 'low' ? 0.85 : 1));
    this.renderer.setSize(w, h, false);
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
  }

  /** One fixed physics step for every car. */
  step(dt: number): void {
    const car = this.player;
    if (this.autopilot) this.driver.drive(car);
    else this.input.apply(car, dt);
    const wing = car.frontWing;
    car.step(dt);
    if (car.frontWing < wing - 0.02) this.hud.toast(car.frontWing < 0.05 ? 'Front wing lost' : 'Front wing damaged');
    this.timer.step(car, dt);
    for (const e of this.extras) {
      e.driver.drive(e.car);
      e.car.step(dt);
    }
  }

  start(): void {
    const frame = (now: number) => {
      requestAnimationFrame(frame);
      const ms = this.last ? now - this.last : 0;
      this.last = now;
      this.tick(Math.min(ms / 1000, CONFIG.sim.maxFrameTime));
      if (ms > 0 && !this.paused) {
        this.run.frames++;
        this.run.seconds += ms / 1000;
      }
      if (ms > 0) {
        this.stats.frames++;
        this.stats.frameMs += (ms - this.stats.frameMs) * 0.05;
        this.stats.fps = 1000 / this.stats.frameMs;
        this.stats.worstMs = Math.max(this.stats.worstMs * 0.995, ms);
      }
    };
    requestAnimationFrame(frame);
  }

  tick(dt: number): void {
    const h = 1 / CONFIG.sim.hz;
    this.input.pollPad();
    if (!this.paused) {
      this.accumulator += dt;
      const t0 = performance.now();
      while (this.accumulator >= h) {
        this.step(h);
        this.accumulator -= h;
      }
      this.stats.physicsMs += (performance.now() - t0 - this.stats.physicsMs) * 0.05;
    }
    this.render(this.paused ? 1 : this.accumulator / h, this.paused ? 0 : dt);
  }

  render(alpha: number, dt: number): void {
    const car = this.player;
    this.pose = car.interpolate(alpha, this.pose);
    this.model.update(this.pose, car, dt);
    for (const e of this.extras) e.model.update(e.car.interpolate(alpha), e.car, dt);
    this.rig.update(this.pose, car, this.model, dt);
    this.markers.update(car, CONFIG.assists.racingLine);
    this.env.follow(this.pose.x, this.pose.y, this.pose.z, this.pose.heading);
    this.hud.update(car, this.hudData ? this.hudData(this) : {
      lapLabel: String(this.timer.lap),
      board: null,
      current: this.timer.current,
      best: this.timer.best,
      last: this.timer.last,
      valid: this.timer.lap === 0 || this.timer.valid,
      sectors: null,
      delta: null,
    });
    this.renderer.render(this.scene, this.rig.camera);
    if (this.rig.mode === 'helmet' || this.rig.mode === 'cockpit') this.mirrors?.render(this.renderer, this.scene, this.pose, this.model);
  }

  setCamera(mode: CameraMode): void {
    this.rig.mode = mode;
    this.rig.snap();
  }
}
