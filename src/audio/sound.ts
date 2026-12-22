import type * as THREE from 'three';
import { saturate, smoothstep } from '../core/math.ts';
import type { Car } from '../physics/car.ts';
import { standSites } from '../track/stands.ts';
import type { Track } from '../track/track.ts';
import { Mixer, type SoundState } from './mixer.ts';
import { bankJobs, type SoundBank } from './synth.ts';

/** Reads the cars and drives the mixer. Silent until the first click or key press allows sound. */
export class Sound {
  private mixer: Mixer | null = null;
  private ctx: AudioContext | null = null;
  private volume = 0.7;
  private gear = 1;
  private hitTime = -1;
  private readonly bank: SoundBank = new Map();
  private readonly jobs = bankJobs(this.bank);
  private readonly stands: { x: number; z: number; half: number }[];

  constructor(track: Track) {
    this.stands = standSites(track).map((s) => {
      const p = track.position(s.s, s.side * 24);
      return { x: p.x, z: p.z, half: s.length / 2 };
    });
    // Write the sounds a piece at a time while the menu is up.
    const work = () => {
      this.jobs.shift()?.();
      if (this.jobs.length) setTimeout(work, 12);
    };
    setTimeout(work, 400);
  }

  /** Browsers only allow sound after a gesture, so this is called from one. */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
        while (this.jobs.length) this.jobs.shift()!();
        this.mixer = new Mixer(this.ctx, this.bank);
        this.mixer.setVolume(this.volume);
      } catch {
        this.ctx = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** Pausing the game stops the clock of every sound. */
  hush(on: boolean): void {
    if (!this.ctx) return;
    if (on) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  setVolume(v: number): void {
    this.volume = v;
    this.mixer?.setVolume(v);
  }

  /** For checks: whether sound is running, and how loud the mix is before the volume setting. */
  meter(): { state: string; level: number } {
    return { state: this.ctx?.state ?? 'none', level: this.mixer?.level() ?? 0 };
  }

  light(go = false): void {
    this.mixer?.light(go);
  }

  impact(speed: number, pan = 0): void {
    this.mixer?.impact(speed, pan);
  }

  update(car: Car, others: readonly Car[], camera: THREE.Camera, outside: boolean): void {
    const m = this.mixer;
    if (!m) return;
    const hit = car.lastHit;
    if (hit && hit.time !== this.hitTime) {
      if (hit.time > this.hitTime && car.time - hit.time < 0.2) m.impact(hit.speed, -hit.side * 0.6);
      this.hitTime = hit.time;
    }
    m.update(this.read(car, others, camera, outside));
  }

  private read(car: Car, others: readonly Car[], camera: THREE.Camera, outside: boolean): SoundState {
    const shift = car.gear > this.gear ? 'up' : car.gear < this.gear ? 'down' : null;
    this.gear = car.gear;
    let slide = 0;
    let kerb = 0;
    let loose = 0;
    for (const w of car.wheels) {
      if (w.surface === 'grass' || w.surface === 'gravel') loose += 0.25;
      else {
        if (w.surface === 'kerb') kerb += 0.25;
        slide = Math.max(slide, smoothstep(0.92, 1.9, w.rho) * saturate(w.load / 2600));
      }
    }
    const e = camera.matrixWorld.elements;
    const at = camera.position;
    const beside = (x: number, z: number) => {
      const d = Math.hypot(x, z) || 1;
      return (x * e[0] + z * e[2]) / d;
    };
    let crowd = 0;
    let crowdSide = 0;
    for (const s of this.stands) {
      const x = s.x - at.x;
      const z = s.z - at.z;
      const near = saturate(1 - Math.max(0, Math.hypot(x, z) - s.half * 0.7) / 120);
      if (near > crowd) {
        crowd = near;
        crowdSide = beside(x, z) * 0.8;
      }
    }
    return {
      rpm: car.rpm, throttle: car.hold ? 0 : car.inputs.throttle, speed: car.speed, slide, kerb, loose, shift, deploying: car.ersDeploying, outside, crowd, crowdSide,
      rivals: others.map((o) => {
        const x = o.x - at.x;
        const z = o.z - at.z;
        const d = Math.hypot(x, z) || 1;
        return {
          rpm: o.rpm, throttle: o.hold ? 0.2 : o.inputs.throttle, distance: d, pan: beside(x, z),
          closing: -((o.velX - car.velX) * x + (o.velZ - car.velZ) * z) / d,
        };
      }).filter((r) => r.distance < 160),
    };
  }
}
