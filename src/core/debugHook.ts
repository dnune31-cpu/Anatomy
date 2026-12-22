import * as THREE from 'three';
import { CONFIG } from '../config.ts';
import type { CameraMode } from '../render/cameras.ts';
import { RaceSession, type RaceSetup } from '../race/raceSession.ts';
import type { Game } from './game.ts';

const errors: string[] = [];
window.addEventListener('error', (e) => errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

/** `window.__game`: read state, move the camera, run the autopilot and fast-forward time. */
export function installDebugHook(game: Game) {
  const hook = {
    game,
    config: CONFIG,
    track: game.track,
    car: game.player,
    errors,
    state() {
      const c = game.player;
      return {
        time: c.time, x: c.x, y: c.y, z: c.z, s: c.pose.s, d: c.pose.d, kmh: c.kmh, gear: c.gear, rpm: c.rpm,
        gLong: c.gLong, gLat: c.gLat, steer: c.steerAngle, throttle: c.inputs.throttle, brake: c.inputs.brake,
        surfaces: c.wheels.map((w) => w.surface), loads: c.wheels.map((w) => w.load), slip: c.wheels.map((w) => w.rho),
        offTrack: c.offTrack, drsOpen: c.drsOpen, drsZone: c.drsZone, ers: c.ersCharge / CONFIG.ers.capacity,
        frontWing: c.frontWing, lap: game.timer?.lap ?? 0, lastLap: game.timer?.last?.time ?? null, bestLap: game.timer?.best?.time ?? null,
        lapValid: game.timer?.valid ?? true, mode: game.session?.kind ?? 'menu', progress: c.progress,
        height: c.y - game.track.ground(c.pose.s, c.pose.d).y,
      };
    },
    setCamera(mode: CameraMode) {
      game.setCamera(mode);
    },
    /** Place a free camera in the world, looking at a point. */
    freeCamera(position: [number, number, number], target: [number, number, number], fov = 50) {
      game.rig.mode = 'free';
      const cam = game.rig.camera;
      cam.fov = fov;
      cam.position.set(...position);
      cam.lookAt(new THREE.Vector3(...target));
      cam.updateProjectionMatrix();
      game.model.helmet.visible = true;
    },
    autopilot(on = true, pace = 1) {
      game.setAutopilot(on);
      game.driver.pace = pace;
    },
    teleport(s: number, kmh = 0, d = 0) {
      game.player.placeOnTrack(s, d, kmh / 3.6);
      game.timer?.relocate();
      game.rig.snap();
    },
    /** Run physics without drawing. Much faster than real time. */
    fastForward(seconds: number) {
      const h = 1 / CONFIG.sim.hz;
      for (let i = 0; i < Math.round(seconds * CONFIG.sim.hz); i++) game.step(h);
      return hook.state();
    },
    /** Skip the menus. Trial by default, or a race with the given setup. */
    begin() {
      game.startTrial(game.menu.form.team, game.menu.form.driver);
    },
    race(setup: Partial<RaceSetup> = {}) {
      game.startRace({ team: 0, driver: 0, level: 'medium', slot: 5, ...setup });
    },
    /** The running race: order, gaps and flags for each car. */
    standings() {
      const s = game.session;
      if (!(s instanceof RaceSession)) return null;
      const c = s.control;
      return {
        time: c.time, started: c.started, lit: c.lit, over: c.over, overtakes: c.overtakes, contacts: c.contacts,
        order: c.order.map((e) => ({
          place: e.position, code: e.driver.code, player: e.player, lap: e.timer.lap, distance: e.distance, interval: c.interval(e),
          kmh: e.car.kmh, offTrack: e.car.offTrack, wing: e.car.frontWing, mood: e.racer.mood, penalty: e.penalty, finish: e.finish,
        })),
        results: s.results(),
      };
    },
    pause(on = true) {
      game.setPaused(on);
    },
    /** Stop the frame loop, so a test can step time itself without waiting for drawing. */
    freeze(on = true) {
      game.frozen = on;
      game.setPaused(on);
    },
    draw() {
      game.render(1, 1 / 60);
    },
    stats() {
      const i = game.renderer.info;
      return { ...game.stats, calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
    },
  };
  (window as unknown as { __game: typeof hook }).__game = hook;
  return hook;
}
