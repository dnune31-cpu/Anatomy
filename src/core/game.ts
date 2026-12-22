import * as THREE from 'three';
import { Sound } from '../audio/sound.ts';
import { CONFIG } from '../config.ts';
import { Car, type CarPose } from '../physics/car.ts';
import { LineDriver } from '../physics/driver.ts';
import { RaceSession, type RaceSetup } from '../race/raceSession.ts';
import type { RaceEvent } from '../race/race.ts';
import { Records } from '../race/records.ts';
import type { Session, ToastKind } from '../race/session.ts';
import { liveryFor, TEAMS } from '../race/teams.ts';
import { Trial } from '../race/trial.ts';
import { CameraRig, type CameraMode } from '../render/cameras.ts';
import { proceduralKit, type CarKit } from '../render/carKit.ts';
import { CarModel } from '../render/carModel.ts';
import { Effects } from '../render/effects.ts';
import { View } from '../render/view.ts';
import { Environment } from '../render/environment.ts';
import { GhostModel } from '../render/ghostModel.ts';
import { LineMarkers } from '../render/lineMarkers.ts';
import { Mirrors } from '../render/mirrors.ts';
import { buildScenery, type Scenery } from '../render/scenery.ts';
import { THEME } from '../render/themes.ts';
import { buildTrackMesh } from '../render/trackMesh.ts';
import { Track } from '../track/track.ts';
import { createDebugPanel, loadTuning } from '../ui/debugPanel.ts';
import { Hud } from '../ui/hud.ts';
import { Menu, type EntryForm, type Mode } from '../ui/menu.ts';
import { PlayerInput } from './input.ts';
import type { LapTimer } from './lapTimer.ts';
import { Pacer } from './pacer.ts';
import { applySettings, loadSettings, saveSettings, type Preset, type Settings } from './settings.ts';

const PRESETS: Record<Preset, { shadow: number; sky: number; crowd: number; trees: number; ratio: number; mirror: number; mirrorEvery: number; sprites: number; tufts: number; bloom: boolean }> = {
  low: { shadow: 0, sky: 512, crowd: 2500, trees: 260, ratio: 0.8, mirror: 320, mirrorEvery: 3, sprites: 260, tufts: 0, bloom: false },
  medium: { shadow: 1536, sky: 1024, crowd: 7000, trees: 620, ratio: 1, mirror: 480, mirrorEvery: 2, sprites: 700, tufts: 14000, bloom: false },
  high: { shadow: 3072, sky: 1536, crowd: 12000, trees: 1100, ratio: 1.5, mirror: 640, mirrorEvery: 1, sprites: 1200, tufts: 34000, bloom: true },
};

const SLOT = { front: 0, middle: 5, back: 9 };

interface Rival {
  car: Car;
  model: CarModel;
  pose: CarPose;
}

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  readonly track: Track;
  readonly player: Car;
  readonly settings: Settings;
  readonly records: Records;
  readonly rig: CameraRig;
  readonly input = new PlayerInput();
  readonly hud: Hud;
  readonly menu: Menu;
  readonly driver: LineDriver;
  readonly sound: Sound;
  model: CarModel;
  session: Session | null = null;
  autopilot = false;
  paused = true;
  /** Tests set this to stop drawing and own the clock. */
  frozen = false;

  private readonly kit: CarKit;
  private rivals: Rival[] = [];
  private ghost: GhostModel | null = null;
  private env!: Environment;
  private markers!: LineMarkers;
  private effects!: Effects;
  /** The same car with far fewer triangles, for rivals in the distance. */
  private readonly farKit: CarKit;
  private scenery!: Scenery;
  private readonly picture: View;
  private readonly pacer = new Pacer();
  private mirrors?: Mirrors;
  private lamps: THREE.MeshBasicMaterial[] = [];
  private lit = -1;
  private readonly panel;
  private again: (() => void) | null = null;
  private accumulator = 0;
  private last = 0;
  private menuTime = 0;
  private hitSeen = 0;
  /** Showroom camera: bearing from the nose, distance, height. */
  readonly showroomView = { bearing: -0.74, distance: 6.6, height: 1.25 };
  private pose: CarPose;
  /** Camera to return to after the showroom. */
  private view: CameraMode = 'helmet';
  /** Frames and seconds drawn since the last pause. */
  private readonly run = { frames: 0, seconds: 0 };
  readonly stats = { fps: 0, frameMs: 0, worstMs: 0, frames: 0, physicsMs: 0 };

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement, presetOverride: Preset | null) {
    loadTuning();
    this.settings = loadSettings();
    if (presetOverride) this.settings.preset = presetOverride;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.settings.preset !== 'low', powerPreference: 'high-performance' });
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.picture = new View(this.renderer);
    // Counted over a whole frame: shadows, main picture and mirrors.
    this.renderer.info.autoReset = false;
    this.track = new Track();
    this.records = new Records(this.track);
    this.player = new Car(this.track);
    applySettings(this.settings, this.player.assists);
    this.driver = new LineDriver(this.track);
    this.sound = new Sound(this.track);
    this.sound.setVolume(this.settings.volume);
    for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, () => this.paused || this.sound.unlock(), { passive: true });
    this.kit = proceduralKit();
    this.farKit = proceduralKit(0.4);
    this.rig = new CameraRig(1);
    this.hud = new Hud(ui);
    this.menu = new Menu(ui, {
      track: this.track,
      records: this.records,
      settings: this.settings,
      onSettings: (presetChanged) => {
        applySettings(this.settings, this.player.assists);
        this.sound.setVolume(this.settings.volume);
        saveSettings(this.settings);
        this.pacer.reset();
        if (presetChanged) this.rebuild();
        else this.resize();
      },
      onPreview: (f) => this.setTeam(f.team, f.driver),
      onStart: (mode, f) => this.play(mode, f),
      onResume: () => this.resume(),
      onRestart: () => this.again?.(),
      onQuit: () => this.toMenu(),
      onTuning: () => {
        this.resume();
        this.panel.show();
      },
      results: () => {
        const s = this.session;
        return s instanceof RaceSession ? { rows: s.results(), laps: s.control.laps, done: s.control.over } : { rows: [], laps: 0, done: true };
      },
    });
    const { team, driver } = this.menu.form;
    this.model = new CarModel(this.kit, liveryFor(TEAMS[team], TEAMS[team].drivers[driver]));
    this.buildWorld();
    this.panel = createDebugPanel(() => this.track.replan());
    this.input.onAction = (a) => this.action(a);
    this.pose = this.player.interpolate(1);
    this.toMenu();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.session && !this.menu.open) this.pause();
    });
  }

  /** Lap timer of the player in the current session. */
  get timer(): LapTimer | null {
    const s = this.session;
    if (s instanceof RaceSession) return s.me.timer;
    return s instanceof Trial ? s.timer : null;
  }

  private action(a: Parameters<PlayerInput['onAction']>[0]): void {
    if (a === 'pause') {
      if (this.menu.escape()) return;
      if (this.session) this.pause();
      return;
    }
    if (this.menu.open || !this.session) return;
    if (a === 'camera') this.toast(`${this.rig.next()[0].toUpperCase()}${this.rig.mode.slice(1)} camera`);
    if (a === 'reset') this.reset();
    if (a === 'debug') this.panel.show(this.panel._hidden);
    if (a === 'line') {
      this.settings.racingLine = CONFIG.assists.racingLine = !CONFIG.assists.racingLine;
      saveSettings(this.settings);
    }
    if (a === 'autopilot') {
      this.setAutopilot(!this.autopilot);
      this.toast(this.autopilot ? 'Autopilot on' : 'Autopilot off');
    }
  }

  toast(text: string, kind: ToastKind = 'info'): void {
    this.hud.toast(text, kind);
  }

  setAutopilot(on: boolean): void {
    this.autopilot = on;
    if (!on) this.player.inputs.steerAngle = undefined;
    if (this.session instanceof RaceSession) this.session.autopilot = on;
  }

  // ------------------------------------------------------------ world

  private buildWorld(): void {
    const p = PRESETS[this.settings.preset];
    this.scene = new THREE.Scene();
    this.renderer.shadowMap.enabled = p.shadow > 0;
    this.env = new Environment(this.scene, this.renderer, THEME, p.shadow, p.sky);
    this.scene.add(buildTrackMesh(this.track, THEME));
    this.scenery = buildScenery(this.track, THEME, { crowd: p.crowd, trees: p.trees, tufts: p.tufts });
    this.scene.add(this.scenery.root);
    this.picture.setBloom(p.bloom);
    this.lamps = (this.scenery.root.getObjectByName('startLamps')?.userData.lamps as THREE.MeshBasicMaterial[]) ?? [];
    this.lit = -1;
    this.markers = new LineMarkers(this.track);
    this.effects = new Effects(this.track, THEME, p.sprites);
    this.scene.add(this.markers.mesh, this.model.root, this.effects.root);
    for (const r of this.rivals) this.scene.add(...r.model.roots());
    if (this.ghost) this.scene.add(this.ghost.root);
    this.buildMirrors();
  }

  private buildMirrors(): void {
    const p = PRESETS[this.settings.preset];
    this.mirrors?.dispose();
    this.mirrors = new Mirrors(this.model, p.mirror);
    this.mirrors.every = p.mirrorEvery;
  }

  /** Remake the scenery at the chosen graphics level. */
  private rebuild(): void {
    const keep = [this.model.root, ...this.rivals.flatMap((r) => r.model.roots()), ...(this.ghost ? [this.ghost.root] : [])];
    for (const k of keep) k.removeFromParent();
    this.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.buildWorld();
    this.resize();
  }

  private setTeam(team: number, driver: number): void {
    const l = liveryFor(TEAMS[team], TEAMS[team].drivers[driver]);
    if (this.model.livery.team === l.team && this.model.livery.number === l.number) return;
    this.model.dispose();
    this.model = new CarModel(this.kit, l);
    this.scene.add(this.model.root);
    this.buildMirrors();
  }

  private clearCars(): void {
    for (const r of this.rivals) r.model.dispose();
    this.rivals = [];
    this.ghost?.root.removeFromParent();
    this.ghost = null;
  }

  // ------------------------------------------------------------ flow

  /** Park the car on the straight and open the front sheet. */
  toMenu(): void {
    this.clearCars();
    this.session = null;
    this.again = null;
    this.setAutopilot(false);
    // The results sheet has already put the player's camera aside.
    if (this.rig.mode !== 'free' && this.menu.screen !== 'results') this.view = this.rig.mode;
    this.rig.mode = 'free';
    this.model.helmet.visible = true;
    this.player.placeOnTrack(this.track.length - 60, 2.5, 0);
    this.player.frontWing = 1;
    this.player.hold = true;
    this.player.inputs.steerAngle = 0;
    for (let i = 0; i < 60; i++) this.player.step(1 / CONFIG.sim.hz);
    this.setPaused(true);
    this.hud.root.hidden = true;
    this.menu.show('home');
  }

  play(mode: Mode, f: EntryForm): void {
    if (mode === 'trial') this.startTrial(f.team, f.driver);
    else this.startRace({ team: f.team, driver: f.driver, level: f.level, slot: SLOT[f.start] });
  }

  startTrial(team: number, driver: number): void {
    this.begin(team, driver, () => this.startTrial(team, driver));
    const trial = new Trial(this, this.records);
    this.session = trial;
    const l = this.model.livery;
    this.ghost = new GhostModel(new CarModel(this.kit, l, 'rival'), '#9fd8d2');
    this.scene.add(this.ghost.root);
    this.go();
  }

  startRace(setup: RaceSetup): void {
    this.begin(setup.team, setup.driver, () => this.startRace(setup));
    const race = new RaceSession(this, this.records, setup);
    race.showResults = () => {
      this.hud.root.hidden = true;
      this.view = this.rig.mode;
      this.setCamera('chase');
      this.menu.show('results');
    };
    race.autopilot = this.autopilot;
    race.onEvent = (e) => this.heard(e);
    this.session = race;
    for (const e of race.control.entries) {
      if (e.player) continue;
      const model = new CarModel(this.kit, liveryFor(e.team, e.driver), 'rival', this.farKit);
      this.rivals.push({ car: e.car, model, pose: e.car.interpolate(1) });
      this.scene.add(...model.roots());
    }
    this.go();
  }

  private begin(team: number, driver: number, again: () => void): void {
    if (this.rig.mode !== 'free' && this.menu.screen !== 'results') this.view = this.rig.mode;
    this.menu.screen = 'home';
    this.clearCars();
    this.effects.clear();
    this.setTeam(team, driver);
    this.again = again;
    this.player.inputs.steerAngle = undefined;
    this.player.inputs.throttle = this.player.inputs.brake = 0;
    this.player.hold = false;
  }

  private go(): void {
    this.menu.hide();
    this.menu.frameRate = '';
    this.hud.root.hidden = false;
    this.input.clear();
    this.rig.mode = this.view;
    this.rig.camera.clearViewOffset();
    this.rig.snap();
    this.setPaused(false);
    this.sound.unlock();
  }

  private heard(e: RaceEvent): void {
    if (e.type === 'light') this.sound.light();
    if (e.type === 'go') this.sound.light(true);
    if (e.type === 'contact' && e.contact.speed > 0.6) {
      const { a, b, speed, x, z } = e.contact;
      const p = this.player;
      if (speed > 1.5) this.effects.impact(x, z, speed, a.velX, a.velZ);
      if (a !== p && b !== p) return;
      this.sound.impact(speed, -((x - p.x) * Math.cos(p.heading) - (z - p.z) * Math.sin(p.heading)));
    }
  }

  reset(): void {
    if (!this.session) return;
    this.session.playerReset();
    this.input.keyboard.reset();
    this.rig.snap();
    this.toast('Reset to track');
  }

  pause(): void {
    this.setPaused(true);
    this.menu.show('pause');
  }

  resume(): void {
    this.menu.hide();
    this.setPaused(false);
  }

  setPaused(on: boolean): void {
    if (on && this.run.seconds > 3) {
      const { width, height } = this.renderer.domElement;
      this.menu.frameRate = `${Math.round(this.run.frames / this.run.seconds)} fps on average at ${width} × ${height} since you last paused.`;
    }
    this.run.frames = this.run.seconds = 0;
    this.paused = on;
    this.sound.hush(on);
    this.input.keys.clear();
    this.last = 0;
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const { preset } = this.settings;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, PRESETS[preset].ratio) * (preset === 'low' ? 0.85 : 1) * this.pacer.share);
    this.renderer.setSize(w, h, false);
    this.picture.resize(w, h);
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ loop

  /** One fixed physics step for every car. */
  step(dt: number): void {
    const { player, session } = this;
    if (!session) return;
    // In a race the AI has the player's car on autopilot and after the flag.
    const handed = this.autopilot || (session instanceof RaceSession && session.me.finish !== null);
    if (!handed) this.input.apply(player, dt);
    else if (session.kind === 'trial') this.driver.drive(player);
    session.before(dt);
    const wing = player.frontWing;
    player.step(dt);
    for (const r of this.rivals) r.car.step(dt);
    session.after(dt);
    if (player.frontWing < wing - 0.02) this.toast(player.frontWing < 0.05 ? 'Front wing lost' : 'Front wing damaged', 'bad');
  }

  start(): void {
    const frame = (now: number) => {
      requestAnimationFrame(frame);
      if (this.frozen) return;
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
        if (this.settings.adaptive && this.session && !this.paused && this.pacer.frame(ms)) this.resize();
      }
    };
    requestAnimationFrame(frame);
  }

  tick(dt: number): void {
    const h = 1 / CONFIG.sim.hz;
    this.input.menuPad = this.menu.open
      ? (k) => (k === 'up' ? this.menu.move(-1) : k === 'down' ? this.menu.move(1) : k === 'ok' ? this.menu.press() : this.menu.escape())
      : null;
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
    this.menuTime += dt;
    this.render(this.paused ? 1 : this.accumulator / h, this.paused ? 0 : dt);
    this.menu.tick();
  }

  render(alpha: number, dt: number): void {
    const car = this.player;
    const { session } = this;
    this.pose = car.interpolate(alpha, this.pose);
    this.model.update(this.pose, car, dt);
    for (const r of this.rivals) {
      r.pose = r.car.interpolate(alpha, r.pose);
      r.model.chooseDetail(this.rig.camera.position);
      r.model.shown().update(r.pose, r.car, dt);
    }
    if (session) this.rig.update(this.pose, car, this.model, dt);
    else this.showroom();
    if (this.ghost) this.ghost.update(session instanceof Trial ? session.ghostPose((alpha - 1) / CONFIG.sim.hz) : null, this.rig.camera.position);
    this.markers.update(car, session !== null && CONFIG.assists.racingLine);
    this.env.follow(this.pose.x, this.pose.y, this.pose.z, this.pose.heading);
    this.lights(session instanceof RaceSession && !session.control.started ? session.control.lit : 0);
    if (session) this.hud.update(car, session.hud());
    if (dt > 0) this.throwUp(dt);
    if (session && !this.paused) this.sound.update(car, this.rivals.map((r) => r.car), this.rig.camera, this.rig.mode === 'chase');
    this.scenery.update(this.rig.camera.position, this.menuTime);
    this.renderer.info.reset();
    this.picture.render(this.scene, this.rig.camera);
    if (this.rig.mode === 'helmet' || this.rig.mode === 'cockpit') this.mirrors?.render(this.renderer, this.scene, this.pose, this.model);
  }

  /** Smoke, dust, marks and sparks for the player and any rival close enough to see. */
  private throwUp(dt: number): void {
    const { player, effects } = this;
    const eye = this.rig.camera.position;
    effects.car('p', player, dt);
    this.rivals.forEach((r, i) => {
      if (Math.hypot(r.car.x - eye.x, r.car.z - eye.z) < 220) effects.car(`r${i}`, r.car, dt);
    });
    const hit = player.lastHit;
    if (hit && hit.time > this.hitSeen && hit.speed > 1.5) {
      const side = hit.side * CONFIG.chassis.trackFront * 0.5;
      const ahead = hit.front ? 2 : 0;
      effects.impact(
        player.x + Math.sin(player.heading) * ahead + Math.cos(player.heading) * side,
        player.z + Math.cos(player.heading) * ahead - Math.sin(player.heading) * side, hit.speed, player.velX, player.velZ,
      );
    }
    if (hit) this.hitSeen = hit.time;
    effects.step(dt);
  }

  private lights(n: number): void {
    if (n === this.lit) return;
    this.lit = n;
    this.lamps.forEach((m, i) => (i < n ? m.color.setRGB(9, 0.55, 0.25) : m.color.set('#2a0d08')));
  }

  /** The parked car behind the menus, seen from a slow arc. */
  private showroom(): void {
    const cam = this.rig.camera;
    const v = this.showroomView;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sway = still ? 0 : Math.sin(this.menuTime * 0.13) * 0.32;
    const a = this.pose.heading + v.bearing + sway;
    const ground = this.pose.y - CONFIG.chassis.cgHeight;
    const r = v.distance;
    cam.position.set(this.pose.x + Math.sin(a) * r, ground + v.height, this.pose.z + Math.cos(a) * r);
    cam.lookAt(this.pose.x, ground + 0.55, this.pose.z);
    // Centre the car in the part of the window the sheet leaves free.
    const w = window.innerWidth;
    const h = window.innerHeight;
    const sheet = w > 800 ? 470 : 0;
    cam.setViewOffset(w, h, -sheet / 2, 0, w, h);
    if (cam.fov !== 42) {
      cam.fov = 42;
      cam.updateProjectionMatrix();
    }
  }

  setCamera(mode: CameraMode): void {
    this.rig.mode = mode;
    this.rig.snap();
  }
}
