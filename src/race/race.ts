import { CONFIG, type Config } from '../config.ts';
import { LapTimer, type LapResult } from '../core/lapTimer.ts';
import { mod, rng } from '../core/math.ts';
import { Car } from '../physics/car.ts';
import { gapAlong, resolveContacts, updateWake, type Contact } from '../physics/traffic.ts';
import type { Track } from '../track/track.ts';
import { PaceBook, Racer, type Level } from './racer.ts';
import type { Driver, Team } from './teams.ts';

/** Spacing of the passing-time log used for gaps, metres. */
const LOG = 20;

export interface Finish {
  /** Order across the line. */
  order: number;
  laps: number;
  /** Race time without penalties. */
  time: number;
}

/** One car in the race and everything race control knows about it. */
export class Entry {
  readonly car: Car;
  readonly timer: LapTimer;
  readonly team: Team;
  readonly driver: Driver;
  readonly racer: Racer;
  readonly player: boolean;
  grid = 0;
  /** Distance raced from the start line. Negative on the grid. */
  distance = 0;
  position = 0;
  penalty = 0;
  jumped = false;
  finish: Finish | null = null;
  best: LapResult | null = null;
  /** DRS zone this car has earned, or -1. */
  drsZone = -1;
  reaction = 0.25;
  readonly passed: Float32Array;
  private prevS = 0;
  private logged = 0;

  constructor(car: Car, team: Team, driver: Driver, racer: Racer, player: boolean, laps: number) {
    this.car = car;
    this.team = team;
    this.driver = driver;
    this.racer = racer;
    this.player = player;
    this.timer = new LapTimer(car.track);
    this.passed = new Float32Array(Math.ceil(((laps + 1) * car.track.length) / LOG) + 2);
  }

  line(grid: number): void {
    const { track } = this.car;
    const slot = track.gridSlot(grid);
    this.grid = grid;
    this.position = grid + 1;
    this.car.placeOnTrack(slot.s - CONFIG.chassis.noseLength - 0.35, slot.d, 0);
    this.distance = this.car.pose.s - track.length;
    this.prevS = this.car.pose.s;
    this.logged = 0;
    this.passed.fill(0);
  }

  track(now: number): void {
    const { length } = this.car.track;
    const s = this.car.pose.s;
    this.distance += mod(s - this.prevS + length / 2, length) - length / 2;
    this.prevS = s;
    const k = Math.floor(this.distance / LOG);
    while (this.logged < k && this.logged < this.passed.length - 1) this.passed[++this.logged] = now;
  }

  /** When this car passed a race distance, or null if it has not yet. */
  timeAt(distance: number): number | null {
    const u = distance / LOG;
    const i = Math.floor(u);
    if (i < 0) return 0;
    if (i + 1 > this.logged) return null;
    return this.passed[i] + (this.passed[i + 1] - this.passed[i]) * (u - i);
  }

  /** Race time plus penalties. */
  get total(): number {
    return (this.finish?.time ?? 0) + this.penalty;
  }
}

export interface RaceOptions {
  level: Level;
  /** Index into `field` of the player, or -1 for a race between AI cars only. */
  player: number;
  /** Grid slot of the player, 0 for pole. */
  slot: number;
  laps: number;
  seed: number;
}

export type RaceEvent =
  | { type: 'light'; lit: number }
  | { type: 'go' }
  | { type: 'jump'; entry: Entry }
  | { type: 'lap'; entry: Entry; result: LapResult }
  | { type: 'invalid'; entry: Entry; reason: 'limits' | 'reset' }
  | { type: 'finish'; entry: Entry }
  | { type: 'contact'; contact: Contact }
  | { type: 'over' };

/** Race control: grid, start lights, order, gaps, DRS, penalties and the result. No rendering. */
export class RaceControl {
  readonly track: Track;
  readonly entries: Entry[];
  readonly laps: number;
  readonly o: RaceOptions;
  readonly cars: Car[];
  onEvent: (e: RaceEvent) => void = () => {};
  /** Seconds since the race began, 0 until the lights go out. */
  time = 0;
  lit = 0;
  started = false;
  over = false;
  order: Entry[];
  fastest: { entry: Entry; lap: LapResult } | null = null;
  overtakes = 0;
  contacts = 0;
  private clock = 0;
  private hold: number;
  private leaderDone = false;
  private finished = 0;
  private readonly cfg: Config;
  private readonly orderBefore = new Map<Entry, number>();

  constructor(track: Track, field: { team: Team; driver: Driver }[], o: RaceOptions, playerCar?: Car, cfg: Config = CONFIG) {
    this.track = track;
    this.o = o;
    this.laps = o.laps;
    this.cfg = cfg;
    const random = rng(o.seed);
    const book = new PaceBook(track, o.level, cfg);
    this.entries = field.map((f, i) => {
      const mine = i === o.player;
      const car = mine && playerCar ? playerCar : new Car(track, cfg, { tractionControl: true, abs: true, steering: true, automaticGears: true });
      const racer = new Racer(track, book, { level: o.level, skill: f.driver.skill, attack: f.driver.attack, seed: o.seed * 31 + i * 97 + 5 }, cfg);
      const e = new Entry(car, f.team, f.driver, racer, mine, o.laps);
      e.reaction = cfg.ai[o.level].reaction * (0.8 + random() * 0.45);
      e.timer.onLap = (r) => this.lapDone(e, r);
      e.timer.onInvalid = (reason) => this.onEvent({ type: 'invalid', entry: e, reason });
      return e;
    });
    // Rivals line up roughly by skill, with the player slotted in where they asked to be.
    const rivals = this.entries.filter((e) => !e.player);
    // Qualifying never quite matches race pace, so quick cars can start out of place.
    const form = new Map(rivals.map((e) => [e, e.driver.skill + (random() - 0.5) * 0.026]));
    rivals.sort((a, b) => form.get(b)! - form.get(a)!);
    const player = this.entries.find((e) => e.player);
    const grid = [...rivals];
    if (player) grid.splice(Math.min(o.slot, rivals.length), 0, player);
    grid.forEach((e, i) => {
      e.line(i);
      e.car.frontWing = 1;
      e.car.ersCharge = cfg.ers.capacity * cfg.ers.startCharge;
      e.car.drsEligible = false;
    });
    this.order = grid;
    grid.forEach((e, i) => this.orderBefore.set(e, i));
    this.cars = this.entries.map((e) => e.car);
    this.hold = cfg.race.holdMin + random() * (cfg.race.holdMax - cfg.race.holdMin);
  }

  get player(): Entry | null {
    return this.entries.find((e) => e.player) ?? null;
  }

  /** Give every car without a human its inputs. `auto` hands the player's car over too. */
  before(dt: number, auto = false): void {
    this.lights(dt);
    updateWake(this.cars, this.cfg);
    for (const e of this.entries) {
      const i = e.car.inputs;
      if (e.player && !auto && !e.finish) {
        // On the clutch until the driver asks to go, lights or no lights.
        e.car.hold = !this.started && i.throttle < 0.05;
        continue;
      }
      e.car.hold = !this.started || this.time < e.reaction;
      if (e.car.hold) {
        i.steerAngle = 0;
        i.throttle = i.brake = 0;
        i.ers = false;
        continue;
      }
      if (this.time - dt < e.reaction) e.racer.launch();
      e.racer.race(e.car, this.cars.filter((c) => c !== e.car), dt);
      // The slowing-down lap.
      if (e.finish) {
        e.racer.cap = Math.min(e.racer.cap, 48);
        i.ers = false;
      }
    }
  }

  /** Contact, order and timing, once every car has moved. */
  after(dt: number): void {
    resolveContacts(this.cars, this.cfg, (contact) => {
      if (contact.speed > 0.8) this.contacts++;
      this.onEvent({ type: 'contact', contact });
    });
    if (this.started) this.time += dt;
    for (const e of this.entries) {
      e.track(this.time);
      if (!this.started && !e.jumped && e.distance > this.gridDistance(e) + this.cfg.race.jumpDistance) {
        e.jumped = true;
        e.penalty += this.cfg.race.jumpPenalty;
        this.onEvent({ type: 'jump', entry: e });
      }
      e.timer.step(e.car, dt);
      this.drs(e);
    }
    this.sort();
  }

  private gridDistance(e: Entry): number {
    return this.track.gridSlot(e.grid).s - this.track.length - this.cfg.chassis.noseLength - 0.35;
  }

  private lights(dt: number): void {
    if (this.started) return;
    this.clock += dt;
    const lit = Math.min(5, Math.floor((this.clock - 1.2) / this.cfg.race.lightInterval) + 1);
    if (lit > this.lit) {
      this.lit = lit;
      this.onEvent({ type: 'light', lit });
    }
    if (this.clock > 1.2 + 4 * this.cfg.race.lightInterval + this.hold) {
      this.lit = 0;
      this.started = true;
      this.onEvent({ type: 'go' });
    }
  }

  private lapDone(e: Entry, r: LapResult): void {
    if (r.valid && (!e.best || r.time < e.best.time)) e.best = r;
    if (r.valid && (!this.fastest || r.time < this.fastest.lap.time)) this.fastest = { entry: e, lap: r };
    this.onEvent({ type: 'lap', entry: e, result: r });
    // The first car to do the full distance ends the race for everyone the next time they cross.
    if (e.finish || !(r.lap >= this.laps || this.leaderDone)) return;
    this.leaderDone = true;
    e.finish = { order: this.finished++, laps: r.lap, time: this.time };
    this.onEvent({ type: 'finish', entry: e });
    if (this.finished === this.entries.length) {
      this.over = true;
      this.sort();
      this.onEvent({ type: 'over' });
    }
  }

  /** Within a second of any car at the detection point earns the next zone. */
  private drs(e: Entry): void {
    const { track, cfg } = this;
    const s = e.car.pose.s;
    track.drsZones.forEach((z, i) => {
      const since = mod(s - z.detection, track.length);
      if (since < 25 && e.drsZone !== i) {
        const lap = Math.floor(this.order[0].distance / track.length) + 1;
        const gap = this.gapToNext(e);
        if (lap >= cfg.race.drsFromLap && gap !== null && gap < cfg.drs.detectionGap && !e.finish) e.drsZone = i;
      }
      if (e.drsZone === i && since > mod(z.end - z.detection, track.length)) e.drsZone = -1;
    });
    e.car.drsEligible = e.drsZone >= 0 && (e.car.drsZone < 0 || e.car.drsZone === e.drsZone);
  }

  /** Seconds to the next car on the road, whatever lap it is on. */
  private gapToNext(e: Entry): number | null {
    let best: Entry | null = null;
    let ds = Infinity;
    for (const o of this.entries) {
      if (o === e) continue;
      const g = gapAlong(e.car, o.car);
      if (g > 0 && g < ds) {
        ds = g;
        best = o;
      }
    }
    if (!best || ds > 300) return null;
    const at = best.timeAt(best.distance - ds);
    return at === null ? ds / Math.max(e.car.speed, 1) : this.time - at;
  }

  private sort(): void {
    this.order = [...this.entries].sort((a, b) => {
      if (a.finish && b.finish) {
        return this.over || (a.finish && b.finish)
          ? b.finish.laps - a.finish.laps || a.total - b.total || a.finish.order - b.finish.order
          : a.finish.order - b.finish.order;
      }
      if (a.finish || b.finish) return a.finish ? -1 : 1;
      return b.distance - a.distance;
    });
    this.order.forEach((e, i) => {
      const was = this.orderBefore.get(e)!;
      if (i < was && !e.finish && this.time > 12) this.overtakes += was - i;
      this.orderBefore.set(e, i);
      e.position = i + 1;
    });
  }

  /** Seconds from this car to the one in front of it in the order. Null when laps apart. */
  interval(e: Entry): number | null {
    const i = this.order.indexOf(e);
    if (i <= 0) return null;
    return this.gap(this.order[i - 1], e);
  }

  gap(front: Entry, e: Entry): number | null {
    if (front.finish && e.finish) return front.finish.laps === e.finish.laps ? e.total - front.total : null;
    if (front.distance - e.distance > this.track.length) return null;
    const at = front.timeAt(e.distance);
    // Off the grid the car in front has never been where this one is now, so judge by speed.
    return at === null ? Math.max(0, front.distance - e.distance) / Math.max(e.car.speed, 12) : this.time - at;
  }
}
