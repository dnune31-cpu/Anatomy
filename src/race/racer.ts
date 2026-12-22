import { CONFIG, type Config } from '../config.ts';
import { approach, clamp, lerp, mod, rng } from '../core/math.ts';
import type { Car } from '../physics/car.ts';
import { LineDriver } from '../physics/driver.ts';
import { maxBraking } from '../physics/envelope.ts';
import { gapAlong } from '../physics/traffic.ts';
import { buildLine, planFor, type RacingLine } from '../track/racingLine.ts';
import type { Track } from '../track/track.ts';

export type Level = 'easy' | 'medium' | 'hard';
export const LEVELS: Level[] = ['easy', 'medium', 'hard'];

const LANES = [-5, -2.5, 0, 2.5, 5];

/**
 * Speed plans for one difficulty: the racing line and two lanes either side of it. Built from
 * the same grip model as the player's braking markers, with a share of the grip left unused.
 * Straights are always flat out, so a slower rival is slower in corners, never on the throttle.
 */
export class PaceBook {
  readonly track: Track;
  readonly lanes: RacingLine[];

  constructor(track: Track, level: Level, cfg: Config = CONFIG) {
    this.track = track;
    const a = cfg.ai[level];
    const r = cfg.racingLine;
    const scaled: Config = {
      ...cfg,
      racingLine: { ...r, lateralUse: r.lateralUse * a.lateral, brakingUse: r.brakingUse * a.braking, tractionUse: r.tractionUse * a.traction },
    };
    this.lanes = LANES.map((dev) => {
      const offset = track.line.offset.map((o, i) => {
        const room = track.halfWidth[i] - 1.2;
        return clamp(o + dev, -room, room);
      });
      return buildLine(track.cl, offset, track.grade, scaled);
    });
  }

  /** Plan at a sample for a car running this far to the left of the racing line. */
  at(i: number, dev: number, v: number): { speed: number; accel: number } {
    const u = clamp((dev - LANES[0]) / (LANES[1] - LANES[0]), 0, LANES.length - 1.001);
    const k = Math.floor(u);
    const f = u - k;
    const a = planFor(this.lanes[k], i, this.track.cl.ds, v);
    const b = planFor(this.lanes[k + 1], i, this.track.cl.ds, v);
    return { speed: lerp(a.speed, b.speed, f), accel: lerp(a.accel, b.accel, f) };
  }
}

/** Put a car back on the road where nobody is, at or just behind where it stopped. */
export function resetClear(car: Car, others: readonly Car[]): boolean {
  const { track } = car;
  for (let back = 0; back <= 90; back += 6) {
    const s = car.pose.s - back;
    const free = others.every((o) => {
      const ds = mod(s - o.pose.s + track.length / 2, track.length) - track.length / 2;
      // Leave room for cars arriving at speed from behind.
      return ds < 0 ? ds < -9 : ds > 9 + o.speed * 1.1;
    });
    if (!free) continue;
    car.placeOnTrack(s, track.line.offset[track.indexAt(s)], 0);
    return true;
  }
  return false;
}

export interface RacerOptions {
  level: Level;
  /** Small per-driver factor on corner speed, close to 1. */
  skill: number;
  attack: number;
  seed: number;
}

/**
 * Races a car using the same controls and physics as the player. Follows the line, looks for a
 * way past, covers the inside when under pressure and leaves room for a car alongside.
 */
export class Racer extends LineDriver {
  readonly book: PaceBook;
  readonly o: RacerOptions;
  /** What the driver is doing, for debugging and tests. */
  mood: 'line' | 'follow' | 'pass' | 'defend' | 'start' | 'recover' = 'line';
  private target: Car | null = null;
  private side: 1 | -1 = 1;
  private commit = 0;
  private cooldown = 0;
  private cover = 0;
  private covered = false;
  private wantDev = 0;
  private lo = -99;
  private hi = 99;
  private think = 0;
  private form = 1;
  private stuck = 0;
  /** Seconds since the lights went out. The start is driven in lane, not on the line. */
  private sinceGo = 99;
  private readonly random: () => number;

  constructor(track: Track, book: PaceBook, o: RacerOptions, cfg: Config = CONFIG) {
    super(track, cfg);
    this.book = book;
    this.o = o;
    this.random = rng(o.seed);
    this.think = this.random() * 0.05;
  }

  launch(): void {
    this.sinceGo = 0;
  }

  override planAt(i: number, car: Car): { speed: number; accel: number } {
    const { line } = this.track;
    // The slower of where the car is and where it is heading.
    const now = car.pose.d - line.offset[car.pose.index];
    const a = this.book.at(i, now, car.forwardSpeed);
    const b = this.book.at(i, this.offset, car.forwardSpeed);
    const p = a.speed < b.speed ? a : b;
    // Skill and form only count where grip is the limit.
    const bend = Math.abs(line.curvature[i]) > 0.0012 || p.accel < -1.5;
    const hurt = 1 - 0.14 * (1 - car.frontWing);
    return { speed: p.speed * (bend ? this.o.skill * this.form : 1) * hurt, accel: p.accel };
  }

  override targetOffset(i: number): number {
    const room = this.track.halfWidth[i] - 1.05;
    const d = clamp(this.track.line.offset[i] + this.offset, -room, room);
    return clamp(d, Math.min(this.lo, room), Math.max(this.hi, -room));
  }

  /** Decide, then drive. `others` is every other car on the track. */
  race(car: Car, others: readonly Car[], dt: number): void {
    this.sinceGo += dt;
    this.think -= dt;
    this.commit = Math.max(0, this.commit - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.think <= 0) {
      this.think += 0.05;
      this.decide(car, others);
    }
    this.offset = approach(this.offset, this.wantDev, this.cfg.ai.laneRate * dt * clamp(car.speed / 25, 0.15, 1));
    this.drive(car);
    if (this.mood === 'recover') car.inputs.ers = false;

    // Beached or facing a wall: get put back like the player can.
    this.stuck = car.speed < 2.5 && this.sinceGo > 5 ? this.stuck + dt : 0;
    if (this.stuck > 3 && resetClear(car, others)) {
      this.stuck = 0;
      this.offset = this.wantDev = 0;
    }
  }

  private decide(car: Car, others: readonly Car[]): void {
    const { track, cfg } = this;
    const ai = cfg.ai;
    const level = ai[this.o.level];
    const v = Math.max(car.forwardSpeed, 0);
    const d = car.pose.d;
    const box = cfg.contact.halfLength * 2;

    // Form drifts a little, and now and then a driver overdoes a braking point.
    this.form += (1 - this.form) * 0.02 + (this.random() - 0.5) * 0.004 * (0.4 + level.mistakes);
    if (this.random() < 0.00035 * level.mistakes) this.form = 1.035;
    this.form = clamp(this.form, 0.97, 1.04);

    const room = (i: number) => track.halfWidth[i] - 1.05;
    const lineAt = (s: number) => track.line.offset[track.indexAt(s)];

    // --- Look around.
    this.cap = Infinity;
    this.lo = -99;
    this.hi = 99;
    let ahead: Car | null = null;
    let aheadGap = Infinity;
    let behind: Car | null = null;
    let behindGap = Infinity;
    const beside: Car[] = [];
    for (const o of others) {
      const ds = gapAlong(car, o);
      const closing = v - o.forwardSpeed;
      // Cars overlapping now, or about to in the next half second.
      const across = Math.abs(o.pose.d - d);
      const soon = ds > 0 ? ds < box + 0.7 + Math.max(0, closing) * 0.35 && across > 1.7 : -ds < box + 1 + Math.max(0, -closing) * 0.8 && across > 1.3;
      if (Math.abs(ds) < box + 0.7 || soon) beside.push(o);
      if (ds > 0 && ds < 130 && ds < aheadGap && ds > box * 0.6) {
        // Only cars that sit in the path matter.
        const path = this.targetOffset(track.indexAt(car.pose.s + ds));
        const mine = Math.abs(o.pose.d - d) < 2.15 || Math.abs(o.pose.d - path) < 2.15;
        if (mine) {
          ahead = o;
          aheadGap = ds;
        }
      }
      if (ds < 0 && -ds < behindGap) {
        behind = o;
        behindGap = -ds;
      }
    }

    // --- The next proper corner, and which side is inside.
    let corner = 0;
    let inside: 1 | -1 = 1;
    for (let m = 0; m < 320; m += 8) {
      const i = track.indexAt(car.pose.s + m);
      if (Math.abs(track.line.curvature[i]) > 0.0055) {
        corner = m;
        inside = track.line.curvature[i] > 0 ? 1 : -1;
        break;
      }
      corner = m + 8;
    }
    const cornering = corner < 12 + v * 0.35;

    // --- Off the road: gather it up first.
    if (car.offTrack) {
      this.mood = 'recover';
      this.target = null;
      this.wantDev = clamp(d - lineAt(car.pose.s), -3, 3) * 0.5;
      return;
    }

    let mood: Racer['mood'] = 'line';
    let dev = 0;

    // --- The start: hold the lane until the pack has strung out.
    if (this.sinceGo < 6) {
      mood = 'start';
      const keep = clamp(1 - (this.sinceGo - 2.5) / 3.5, 0, 1);
      dev = (d - lineAt(car.pose.s)) * keep;
    }

    // --- Passing.
    if (this.target) {
      const ds = gapAlong(car, this.target);
      const past = ds < -(box + 1.2);
      const lost = ds > 34 || (ds > 14 && this.commit <= 0);
      // Not alongside by the turn-in: tuck back in.
      const crawling = this.target.speed < 0.6 * v || this.target.speed < 8;
      const late = cornering && ds > box * 0.45 && Math.abs(this.target.pose.d - d) < 1.9;
      // The gap has closed: the car in front now fills that side of the road.
      const shut = ds > box * 0.7 && Math.abs(this.passLine(this.target, track.indexAt(this.target.pose.s))) > room(this.target.pose.index) + 0.35;
      if (past || lost || ((late || shut) && !crawling)) {
        this.cooldown = past ? 0.4 : 1.4;
        this.target = null;
      }
    }
    const wreck = ahead !== null && ahead.speed < 9 && aheadGap < 20 + v * 1.8;
    if (!this.target && ahead && ((this.cooldown <= 0 && !cornering && this.sinceGo > 1.2) || (wreck && this.sinceGo > 5))) {
      const closing = v - ahead.forwardSpeed;
      const potential = this.planAt(track.indexAt(car.pose.s + 25), car).speed - ahead.forwardSpeed;
      const bumper = aheadGap - box;
      const reach = closing > 0.4 ? bumper / closing : Infinity;
      const keen = reach < ai.passWindow || (bumper < 9 && (potential > 1.2 || car.drsOpen || car.tow < 0.85));
      if (wreck || (keen && this.random() < 0.08 + this.o.attack * 0.35)) {
        const side = this.pickSide(car, ahead, others, inside, corner);
        if (side) {
          this.target = ahead;
          this.side = side;
          this.commit = 3.2;
        }
      }
    }
    if (this.target) {
      mood = 'pass';
      const i = this.target.pose.index;
      dev = this.passLine(this.target, i) - track.line.offset[i];
    } else if (behind && behindGap < 6 + v * 0.55 && behindGap > box * 0.8 && !cornering && corner > 30 && corner < 300 && this.sinceGo > 8) {
      // --- Defending: one move to the inside on the way to a corner, then stay there.
      const closing = behind.forwardSpeed - v;
      const threat = closing > 0.6 || behind.drsOpen || behindGap < 11;
      if (threat && !this.covered && this.random() < level.defend * 0.12) this.cover = inside;
      if (threat && !this.covered) this.covered = this.cover !== 0;
      if (this.cover) {
        mood = 'defend';
        const i = track.indexAt(car.pose.s + corner);
        dev = this.cover * room(i) * 0.5 - lineAt(car.pose.s + 20);
      }
    }
    if (cornering || !behind || behindGap > 40) {
      this.cover = 0;
      this.covered = false;
    }

    // --- Following: match the car in front if it is in the way.
    if (ahead) {
      const bumper = aheadGap - box;
      const across = Math.abs(ahead.pose.d - d);
      const heading = Math.abs(ahead.pose.d - this.targetOffset(track.indexAt(car.pose.s + aheadGap)));
      const blocked = across < 2.05 || heading < 2.05;
      if (blocked) {
        const want = ai.followBase + v * ai.followTime * (cornering ? 1.35 : 1);
        const vo = Math.max(ahead.forwardSpeed, 0);
        const slack = bumper - want;
        // Fastest speed from which braking still leaves the gap, if the car ahead slows for its
        // next corner at the same rate. Taking its corner speed into account lets the pack stay close.
        const stop = 0.7 * maxBraking(cfg, (v + vo) / 2) * level.braking;
        let low = vo;
        for (let m = 0; m <= 130; m += 10) low = Math.min(low, 0.93 * this.book.lanes[2].speed[track.indexAt(ahead.pose.s + m)]);
        const safe = low + Math.sqrt((vo - low) ** 2 + 2 * stop * Math.max(slack, 0));
        this.cap = Math.min(this.cap, slack > 0 ? Math.min(safe, vo + slack * 2.2 + 0.5) : vo + slack * 1.4);
        // Never wait behind a stopped car: creep round it.
        if (vo < 4 && v < 9) this.cap = Math.max(this.cap, heading < 2.05 ? 2 : 6);
        if (mood === 'line') mood = 'follow';
      }
    }

    // --- Leave room for anyone alongside.
    for (const o of beside) {
      const drift = clamp(o.lateralSpeed * Math.cos(o.heading - o.pose.heading) + o.forwardSpeed * Math.sin(o.heading - o.pose.heading), -4, 4) * 0.25;
      const od = o.pose.d + drift;
      if (o.pose.d > d) this.hi = Math.min(this.hi, od - ai.sideGap);
      else this.lo = Math.max(this.lo, od + ai.sideGap);
    }
    if (this.lo > this.hi) {
      // Squeezed from both sides: back out of it.
      const mid = (this.lo + this.hi) / 2;
      this.lo = this.hi = mid;
      this.cap = Math.min(this.cap, ...beside.map((o) => Math.max(o.forwardSpeed - 2.5, 7)));
    } else {
      const edge = room(car.pose.index);
      const noRoom = this.lo > edge - 0.2 || this.hi < -edge + 0.2;
      if (noRoom) {
        const blockers = beside.filter((o) => gapAlong(car, o) > -1);
        if (blockers.length) this.cap = Math.min(this.cap, ...blockers.map((o) => Math.max(o.forwardSpeed - 2, 7)));
      }
    }
    this.mood = mood;
    this.wantDev = clamp(dev, -11, 11);
  }

  /** Where to run to go past a car: the line it is on, moved over by a car's width. */
  private passLine(o: Car, i: number): number {
    const line = this.track.line.offset;
    return line[i] + (o.pose.d - line[o.pose.index]) + this.side * (this.cfg.ai.sideGap + 0.25);
  }

  /** Which side has a car's width free next to the car in front. 0 when neither does. */
  private pickSide(car: Car, ahead: Car, others: readonly Car[], inside: 1 | -1, corner: number): 1 | -1 | 0 {
    const { track, cfg } = this;
    const need = cfg.ai.sideGap + 0.1;
    const at = track.indexAt(ahead.pose.s + 15);
    const room = track.halfWidth[at] - 1.05;
    let best: 1 | -1 | 0 = 0;
    let score = -Infinity;
    for (const s of [1, -1] as const) {
      const goal = ahead.pose.d + s * need;
      if (Math.abs(goal) > room) continue;
      const taken = others.some((o) => {
        if (o === ahead) return false;
        const ds = gapAlong(car, o);
        return ds > -7 && ds < gapAlong(car, ahead) + 9 && Math.abs(o.pose.d - goal) < 2.2;
      });
      if (taken) continue;
      const value = -Math.abs(goal - car.pose.d) + (corner < 280 && s === inside ? 3.2 : 0) + mod(s * 7, 3) * 0.01;
      if (value > score) {
        score = value;
        best = s;
      }
    }
    return best;
  }
}
