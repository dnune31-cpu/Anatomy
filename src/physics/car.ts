import { CONFIG, type Config } from '../config.ts';
import { approach, clamp, damp, KMH, lerp, saturate, smoothstep, wrapAngle } from '../core/math.ts';
import type { GroundSample, SurfaceKind, Track, TrackPose } from '../track/track.ts';
import { downforce, maxLateral, mu } from './envelope.ts';
import { slipCurve } from './tire.ts';

export interface CarInputs {
  throttle: number;
  brake: number;
  /** -1 right to +1 left. */
  steer: number;
  /** Direct road-wheel angle in radians. Used by AI drivers in place of `steer`. */
  steerAngle?: number;
  ers: boolean;
  /** One-shot requests, cleared once handled. */
  toggleDrs: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
}

export interface CarAssists {
  tractionControl: boolean;
  abs: boolean;
  steering: boolean;
  automaticGears: boolean;
}

export interface Wheel {
  /** Position from the centre of gravity: forward, left. */
  readonly x: number;
  readonly y: number;
  readonly front: boolean;
  omega: number;
  /** Rolled angle, for rendering. */
  spin: number;
  load: number;
  slipRatio: number;
  slipAngle: number;
  /** Combined slip in units of peak slip. Above 1 the tyre is sliding. */
  rho: number;
  ground: number;
  groundRate: number;
  surface: SurfaceKind;
  /** Suspension compression in metres, for rendering. */
  travel: number;
}

export interface CarPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  steer: number;
  spin: [number, number, number, number];
  travel: [number, number, number, number];
}

export interface WallHit {
  /** Speed into the wall, m/s. */
  speed: number;
  front: boolean;
  side: 1 | -1;
  /** Simulation time of the hit. */
  time: number;
}

export const newInputs = (): CarInputs => ({
  throttle: 0,
  brake: 0,
  steer: 0,
  ers: false,
  toggleDrs: false,
  shiftUp: false,
  shiftDown: false,
});

const RL = 2;
const RR = 3;

/**
 * One car. The body moves over the track surface with three planar degrees of freedom plus
 * sprung heave, pitch and roll, and four spinning wheels. Weight transfer is not scripted:
 * it comes out of the suspension loads.
 */
export class Car {
  readonly track: Track;
  readonly cfg: Config;
  readonly assists: CarAssists;
  readonly inputs: CarInputs = newInputs();
  /** Held on the grid: brakes locked on, clutch open, first gear selected. */
  hold = false;

  // Planar motion in world space.
  x = 0;
  z = 0;
  heading = 0;
  velX = 0;
  velZ = 0;
  yawRate = 0;
  // Sprung motion.
  y = 0;
  velY = 0;
  pitch = 0;
  pitchRate = 0;
  roll = 0;
  rollRate = 0;

  readonly wheels: Wheel[];
  steerAngle = 0;

  gear = 1;
  rpm = 4000;
  private shiftTimer = 0;
  private sinceShift = 1;
  private reverseHold = 0;

  ersCharge: number;
  ersDeploying = false;
  ersHarvesting = false;

  /** Set by race control: may this car use DRS in the current zone? */
  drsEligible = true;
  drsOpen = false;
  /** 0 closed to 1 open. */
  drsFlap = 0;
  drsZone = -1;
  private drsPress = 0;

  /** 1 intact to 0 missing. */
  frontWing = 1;
  /** Drag and front grip multipliers from cars ahead. */
  tow = 1;
  wakeFrontGrip = 1;

  pose: TrackPose;
  time = 0;
  /** Distance covered since the last reset, signed along the track. */
  progress = 0;
  lastHit: WallHit | null = null;

  // Telemetry.
  gLong = 0;
  gLat = 0;
  tcActive = false;
  absActive = false;

  private readonly comp = [0, 0, 0, 0];
  private prev: CarPose;
  private cur: CarPose;
  private readonly g: GroundSample = { y: 0, kind: 'asphalt' };

  constructor(track: Track, cfg: Config = CONFIG, assists?: Partial<CarAssists>) {
    this.track = track;
    this.cfg = cfg;
    this.assists = {
      tractionControl: cfg.assists.tractionControl,
      abs: cfg.assists.abs,
      steering: cfg.assists.steering,
      automaticGears: cfg.assists.automaticGears,
      ...assists,
    };
    const c = cfg.chassis;
    const wheel = (x: number, y: number): Wheel => ({
      x,
      y,
      front: x > 0,
      omega: 0,
      spin: 0,
      load: 0,
      slipRatio: 0,
      slipAngle: 0,
      rho: 0,
      ground: 0,
      groundRate: 0,
      surface: 'asphalt',
      travel: 0,
    });
    this.wheels = [
      wheel(c.cgToFront, c.trackFront / 2),
      wheel(c.cgToFront, -c.trackFront / 2),
      wheel(-c.cgToRear, c.trackRear / 2),
      wheel(-c.cgToRear, -c.trackRear / 2),
    ];
    this.ersCharge = cfg.ers.capacity * cfg.ers.startCharge;
    this.pose = track.locate(track.cl.x[0], track.cl.z[0], 0);
    this.cur = this.capture();
    this.prev = this.cur;
    this.placeOnTrack(0);
  }

  // ---------------------------------------------------------------- state access

  /** Forward and leftward speed in the car's own frame, m/s. */
  get forwardSpeed(): number {
    return this.velX * Math.sin(this.heading) + this.velZ * Math.cos(this.heading);
  }
  get lateralSpeed(): number {
    return this.velX * Math.cos(this.heading) - this.velZ * Math.sin(this.heading);
  }
  get speed(): number {
    return Math.hypot(this.velX, this.velZ);
  }
  get kmh(): number {
    return this.speed * KMH;
  }
  get offTrack(): boolean {
    return this.wheels.every((w) => w.surface !== 'asphalt' && w.surface !== 'kerb');
  }

  /** All four wheels past the white line. Kerbs are outside the line. */
  get beyondLimits(): boolean {
    return this.wheels.every((w) => w.surface !== 'asphalt');
  }

  /** Put the car on the track, pointing along it, at a given speed. */
  placeOnTrack(s: number, d = 0, speed = 0): void {
    const p = this.track.position(s, d);
    this.x = p.x;
    this.z = p.z;
    this.heading = p.heading;
    this.velX = Math.sin(p.heading) * speed;
    this.velZ = Math.cos(p.heading) * speed;
    this.yawRate = 0;
    this.steerAngle = 0;
    this.pose = this.track.locate(this.x, this.z);
    this.pitchRate = this.rollRate = this.velY = 0;
    this.velY = this.pose.grade * speed;
    this.pitch = Math.atan(this.pose.grade);
    this.roll = Math.atan(this.pose.bank);
    for (const w of this.wheels) {
      const g = this.wheelGround(w);
      w.ground = g;
      w.groundRate = this.pose.grade * speed;
      w.omega = speed / this.cfg.chassis.wheelRadius;
      w.load = (this.cfg.chassis.mass * this.cfg.sim.gravity) / 4;
      w.slipAngle = w.slipRatio = w.rho = 0;
    }
    this.y = p.y + this.cfg.chassis.cgHeight - (downforce(this.cfg, speed) / 730_000);
    this.gear = 1;
    const top = this.cfg.gearbox.topSpeeds;
    while (this.gear < top.length && speed * KMH > top[this.gear - 1] * 0.9) this.gear++;
    this.shiftTimer = 0;
    this.drsOpen = false;
    this.drsFlap = 0;
    this.drsPress = 0;
    this.cur = this.capture();
    this.prev = this.cur;
  }

  /** Return to the road where the car left it, facing the right way. */
  resetToTrack(repair = true): void {
    const i = this.pose.index;
    const room = this.track.halfWidth[i] - 1.5;
    this.placeOnTrack(this.pose.s, clamp(this.track.line.offset[i], -room, room), 0);
    if (repair) this.frontWing = 1;
  }

  /** Largest useful road-wheel angle at this speed. Shared by keyboard, pad and assist. */
  steerLock(v = Math.abs(this.forwardSpeed)): number {
    const c = this.cfg.chassis;
    const s = this.cfg.steering;
    if (v < 4) return s.maxAngle;
    const curve = Math.atan(((c.cgToFront + c.cgToRear) * maxLateral(this.cfg, v)) / (v * v));
    return Math.min(s.maxAngle, curve + this.cfg.tire.peakSlipAngleFront * s.slipMargin);
  }

  /** Rear slip angle in units of its peak. Above 1 the rear is sliding. */
  rearSlide(): number {
    const [, , l, r] = this.wheels;
    return Math.min(Math.abs(l.slipAngle), Math.abs(r.slipAngle)) / this.cfg.tire.peakSlipAngleRear;
  }

  /** Direction the front axle is travelling, relative to the nose. */
  frontTravelAngle(): number {
    const vx = Math.abs(this.forwardSpeed);
    if (vx < 2) return 0;
    return Math.atan2(this.lateralSpeed + this.cfg.chassis.cgToFront * this.yawRate, vx);
  }

  // ---------------------------------------------------------------- stepping

  step(dt: number): void {
    this.prev = this.cur;
    this.time += dt;
    const cfg = this.cfg;

    const before = this.pose;
    this.pose = this.track.locate(this.x, this.z, before.index);
    let ds = this.pose.s - before.s;
    if (ds > this.track.length / 2) ds -= this.track.length;
    if (ds < -this.track.length / 2) ds += this.track.length;
    this.progress += ds;

    this.updateSteering(dt);
    this.updateGearbox(dt);
    this.updateDrs(dt);

    const k = damp(dt, cfg.suspension.groundFilterTime);
    for (const w of this.wheels) {
      const target = this.wheelGround(w);
      const next = lerp(w.ground, target, k);
      w.groundRate = (next - w.ground) / dt;
      w.ground = next;
    }

    const sub = cfg.sim.subSteps;
    const h = dt / sub;
    const v0x = this.velX;
    const v0z = this.velZ;
    this.tcActive = this.absActive = false;
    this.ersDeploying = this.ersHarvesting = false;
    for (let i = 0; i < sub; i++) this.integrate(h);

    const ax = (this.velX - v0x) / dt;
    const az = (this.velZ - v0z) / dt;
    const sn = Math.sin(this.heading);
    const cs = Math.cos(this.heading);
    const m = damp(dt, 0.03);
    this.gLong = lerp(this.gLong, (ax * sn + az * cs) / 9.81, m);
    this.gLat = lerp(this.gLat, (ax * cs - az * sn) / 9.81, m);

    this.collideWalls();
    this.inputs.shiftUp = this.inputs.shiftDown = this.inputs.toggleDrs = false;
    this.cur = this.capture();
  }

  /** Pose for rendering, `alpha` of the way from the previous step to the current one. */
  interpolate(alpha: number, out?: CarPose): CarPose {
    const a = this.prev;
    const b = this.cur;
    const o = out ?? { ...b, spin: [...b.spin], travel: [...b.travel] };
    o.x = lerp(a.x, b.x, alpha);
    o.y = lerp(a.y, b.y, alpha);
    o.z = lerp(a.z, b.z, alpha);
    o.heading = a.heading + wrapAngle(b.heading - a.heading) * alpha;
    o.pitch = lerp(a.pitch, b.pitch, alpha);
    o.roll = lerp(a.roll, b.roll, alpha);
    o.steer = lerp(a.steer, b.steer, alpha);
    for (let i = 0; i < 4; i++) {
      o.spin[i] = lerp(a.spin[i], b.spin[i], alpha);
      o.travel[i] = lerp(a.travel[i], b.travel[i], alpha);
    }
    return o;
  }

  private capture(): CarPose {
    const w = this.wheels;
    return {
      x: this.x,
      y: this.y,
      z: this.z,
      heading: this.heading,
      pitch: this.pitch,
      roll: this.roll,
      steer: this.steerAngle,
      spin: [w[0].spin, w[1].spin, w[2].spin, w[3].spin],
      travel: [w[0].travel, w[1].travel, w[2].travel, w[3].travel],
    };
  }

  /** Shift the car after its step, for contact with another car. */
  nudge(dx: number, dz: number, dvx: number, dvz: number, dYaw: number): void {
    this.x += dx;
    this.z += dz;
    this.velX += dvx;
    this.velZ += dvz;
    this.yawRate += dYaw;
    this.cur = this.capture();
  }

  private wheelGround(w: Wheel): number {
    const sn = Math.sin(this.heading);
    const cs = Math.cos(this.heading);
    const wx = this.x + sn * w.x + cs * w.y;
    const wz = this.z + cs * w.x - sn * w.y;
    const p = this.track.locate(wx, wz, this.pose.index);
    const g = this.track.ground(p.s, p.d, this.g);
    w.surface = g.kind;
    const rough = this.cfg.surface[g.kind].rough;
    if (rough === 0) return g.y;
    // Ridges and bumps tied to distance, so they repeat lap after lap.
    const bump = Math.sin(p.s * 5.9 + w.y * 1.7) * 0.6 + Math.sin(p.s * 2.3 + p.d * 3.1) * 0.4;
    return g.y + rough * bump * saturate(this.speed / 8);
  }

  private updateSteering(dt: number): void {
    const { cfg, inputs } = this;
    const v = this.forwardSpeed;
    let target: number;
    if (inputs.steerAngle !== undefined) {
      target = inputs.steerAngle;
    } else {
      const s = clamp(inputs.steer, -1, 1);
      const travel = this.frontTravelAngle();
      // Steering into a slide always gets the extra angle needed to catch it.
      target = s * (this.steerLock() + Math.max(0, Math.sign(s) * travel));
      if (this.assists.steering && v > 4) {
        // Point the fronts where the car is going, then add the slip the driver asked for.
        // The help grows from its set strength to full as the rear lets go.
        const follow = travel + s * cfg.tire.peakSlipAngleFront;
        const slide = smoothstep(0.9, 1.6, this.rearSlide());
        const strength = lerp(cfg.assists.steeringStrength, 1, slide) * smoothstep(5, 14, v);
        target = lerp(target, follow, strength);
      }
    }
    const max = cfg.steering.maxAngle;
    this.steerAngle = approach(this.steerAngle, clamp(target, -max, max), cfg.steering.rackRate * dt);
  }

  // ---------------------------------------------------------------- drivetrain

  private ratio(gear: number): number {
    const { gearbox, engine, chassis } = this.cfg;
    if (gear === 0) return 0;
    const top = gear < 0 ? gearbox.reverseTopSpeed : gearbox.topSpeeds[gear - 1];
    const wheelSpeed = top / KMH / chassis.wheelRadius;
    return ((engine.maxRpm * Math.PI) / 30 / wheelSpeed) * Math.sign(gear);
  }

  private rpmFor(gear: number, speed: number): number {
    return Math.abs((speed / this.cfg.chassis.wheelRadius) * this.ratio(gear) * 30) / Math.PI;
  }

  private powerShare(rpm: number): number {
    const c = this.cfg.engine.powerCurve;
    if (rpm <= c[0][0]) return (c[0][1] * rpm) / c[0][0];
    for (let i = 1; i < c.length; i++) {
      if (rpm <= c[i][0]) {
        const t = (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
        return lerp(c[i - 1][1], c[i][1], t);
      }
    }
    return c[c.length - 1][1];
  }

  private updateGearbox(dt: number): void {
    const { gearbox: gb, engine } = this.cfg;
    const { inputs } = this;
    const v = this.forwardSpeed;
    const top = gb.topSpeeds.length;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.sinceShift += dt;

    if (this.hold) {
      this.gear = 1;
      this.reverseHold = 0;
      return;
    }
    // Hold the brake at a standstill to select reverse.
    if (this.gear > 0 && Math.abs(v) < 0.8 && inputs.brake > 0.5 && inputs.throttle < 0.05) {
      this.reverseHold += dt;
      if (this.reverseHold > 0.45) this.gear = -1;
    } else if (this.gear > 0) {
      this.reverseHold = 0;
    }
    if (this.gear === -1) {
      if (inputs.throttle > 0.1 && v > -1.5) {
        this.gear = 1;
        this.reverseHold = 0;
      }
    } else if (this.shiftTimer === 0) {
      let want = 0;
      if (this.assists.automaticGears) {
        const braking = inputs.brake > 0.05 || inputs.throttle < 0.05;
        if (this.sinceShift > gb.minShiftInterval) {
          if (this.gear < top && this.rpmFor(this.gear, v) > gb.autoUpshiftRpm) want = 1;
          else if (
            this.gear > 1 &&
            this.rpmFor(this.gear - 1, v) < (braking ? gb.autoDownshiftRpm : gb.autoKickdownRpm)
          )
            want = -1;
        }
      }
      if (inputs.shiftUp) want = 1;
      if (inputs.shiftDown) want = -1;
      // Refuse a downshift that would over-rev the engine.
      if (want < 0 && (this.gear <= 1 || this.rpmFor(this.gear - 1, v) > engine.maxRpm * 1.02)) want = 0;
      if (want > 0 && this.gear >= top) want = 0;
      if (want !== 0) {
        this.gear += want;
        this.shiftTimer = want > 0 ? gb.upshiftTime : gb.downshiftTime;
        this.sinceShift = 0;
      }
    }

    const wheelV = ((this.wheels[RL].omega + this.wheels[RR].omega) / 2) * this.cfg.chassis.wheelRadius;
    const locked = this.rpmFor(this.gear, wheelV);
    const slipping = lerp(engine.idleRpm, engine.launchRpm, inputs.throttle);
    const target = clamp(Math.max(locked, this.gear <= 1 ? slipping : engine.idleRpm), engine.idleRpm, engine.maxRpm);
    this.rpm = lerp(this.rpm, target, damp(dt, 0.02));
  }

  private updateDrs(dt: number): void {
    const { inputs } = this;
    this.drsZone = this.track.drsZoneAt(this.pose.s);
    const allowed = this.drsEligible && this.drsZone >= 0 && inputs.brake <= this.cfg.drs.closeBrake;
    this.drsPress = Math.max(0, this.drsPress - dt);
    if (inputs.toggleDrs) this.drsPress = this.cfg.drs.pressBuffer + dt;
    if (!allowed) this.drsOpen = false;
    else if (this.drsPress > 0) {
      this.drsOpen = !this.drsOpen;
      this.drsPress = 0;
    }
    this.drsFlap = approach(this.drsFlap, this.drsOpen ? 1 : 0, dt / this.cfg.drs.openTime);
  }

  // ---------------------------------------------------------------- forces

  private integrate(dt: number): void {
    const { cfg, inputs, wheels } = this;
    const c = cfg.chassis;
    const sus = cfg.suspension;
    const tire = cfg.tire;
    const R = c.wheelRadius;
    const m = c.mass;
    const grav = cfg.sim.gravity;
    const sn = Math.sin(this.heading);
    const cs = Math.cos(this.heading);
    const vx = this.velX * sn + this.velZ * cs;
    const vy = this.velX * cs - this.velZ * sn;
    const speed = Math.hypot(vx, vy);

    // --- Aerodynamics
    const wing = this.frontWing;
    const drs = this.drsFlap;
    const base = downforce(cfg, speed);
    const dfFront = base * cfg.aero.frontBalance * lerp(cfg.aero.brokenWingFrontFactor, 1, wing) * this.wakeFrontGrip;
    const dfRear = base * (1 - cfg.aero.frontBalance) * lerp(1, cfg.aero.drsRearDownforceFactor, drs);
    const dragForce =
      0.5 * cfg.aero.airDensity * cfg.aero.dragArea * speed *
      lerp(1, cfg.aero.drsDragFactor, drs) * lerp(cfg.aero.brokenWingDragFactor, 1, wing) * this.tow;
    let fx = -dragForce * vx;
    let fy = -dragForce * vy;

    // --- Suspension: loads come from how far each corner is pressed into the road
    const wheelbase = c.cgToFront + c.cgToRear;
    const staticF = (m * grav * c.cgToRear) / wheelbase / 2;
    const staticR = (m * grav * c.cgToFront) / wheelbase / 2;
    let up = 0;
    let pitchMoment = 0;
    let rollMoment = 0;
    const comp = this.comp;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const k = w.front ? sus.springFront : sus.springRear;
      const rest = c.cgHeight + (w.front ? staticF : staticR) / k;
      comp[i] = w.ground + rest - (this.y + w.x * this.pitch + w.y * this.roll);
    }
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const k = w.front ? sus.springFront : sus.springRear;
      const d = w.front ? sus.damperFront : sus.damperRear;
      const arb = w.front ? sus.antiRollFront : sus.antiRollRear;
      const other = i ^ 1;
      const rate = w.groundRate - (this.velY + w.x * this.pitchRate + w.y * this.rollRate);
      const f = k * comp[i] + d * rate + (arb * (comp[i] - comp[other])) / 2;
      w.load = clamp(f, 0, 26_000);
      w.travel = comp[i] - (w.front ? staticF : staticR) / k;
      up += w.load;
      pitchMoment += w.x * w.load;
      rollMoment += w.y * w.load;
    }

    // --- Drive, engine braking and hybrid power
    const reverse = this.gear < 0;
    const pedalGo = this.hold ? 0 : reverse ? inputs.brake : inputs.throttle;
    const pedalStop = this.hold ? 1 : reverse ? inputs.throttle : inputs.brake;
    const ratio = this.ratio(this.gear);
    const rearOmega = (wheels[RL].omega + wheels[RR].omega) / 2;
    const engineOmega = Math.max((this.rpm * Math.PI) / 30, 100);
    let drive = 0;
    let retard = 0;
    if (this.shiftTimer === 0) {
      const limiter = this.rpmFor(this.gear, rearOmega * R) > cfg.engine.maxRpm ? 0 : 1;
      drive = ((cfg.engine.power * this.powerShare(this.rpm)) / engineOmega) * ratio * pedalGo * limiter;
      if (!reverse) drive *= cfg.engine.gearTorque[this.gear - 1];
      if (reverse) drive *= 0.35;
      retard = cfg.engine.engineBraking * (this.rpm / cfg.engine.maxRpm) * Math.abs(ratio) * (1 - pedalGo) * saturate(speed / 6);
      const wantErs = inputs.ers && pedalGo > 0.5 && speed > cfg.ers.minDeploySpeed && !reverse;
      if (wantErs && this.ersCharge > 0 && limiter) {
        drive += cfg.ers.deployPower / Math.max(rearOmega, 20);
        this.ersCharge = Math.max(0, this.ersCharge - cfg.ers.deployPower * dt);
        this.ersDeploying = true;
      }
    }

    // --- Tyres
    const muBase = [tire.muFront, tire.muFront, tire.muRear, tire.muRear];
    const brakeTotal = cfg.brakes.maxTorque * pedalStop;
    let yawMoment = 0;
    let roadFx = 0;
    let roadFy = 0;
    const lock = cfg.engine.diffLock * (wheels[RL].omega - wheels[RR].omega);
    let brakePower = 0;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const surf = cfg.surface[w.surface];
      const steer = w.front ? this.steerAngle : 0;
      const cd = Math.cos(steer);
      const sd = Math.sin(steer);
      const px = vx - this.yawRate * w.y;
      const py = vy + this.yawRate * w.x;
      const vl = px * cd + py * sd;
      const vs = -px * sd + py * cd;
      const V = Math.max(Math.abs(vl), tire.slipSpeedFloor);
      const peakA = w.front ? tire.peakSlipAngleFront : tire.peakSlipAngleRear;
      const peakK = tire.peakSlipRatio;
      const grip = mu(cfg, muBase[i], w.load) * w.load * surf.grip;
      const gripX = grip * tire.longitudinalFactor;
      const sy = -vs / V / peakA;

      // Torques at the wheel, trimmed by the assists.
      let torque = 0;
      if (!w.front) {
        torque = drive / 2 + (i === RL ? -lock : lock);
        if (this.assists.tractionControl && drive > 0 && !reverse) {
          const room = Math.sqrt(Math.max(cfg.assists.tcSlipTarget ** 2 - sy * sy, cfg.assists.tcMinSlip ** 2));
          const rho = Math.hypot(room, sy);
          const cap = ((R * gripX * slipCurve(rho, tire.shape)) / rho) * room;
          if (torque > cap) {
            torque = cap;
            this.tcActive = true;
          }
        }
      }
      let stop = (brakeTotal * (w.front ? cfg.brakes.frontBias : 1 - cfg.brakes.frontBias)) / 2;
      if (!w.front) stop += retard / 2;
      if (this.assists.abs && stop > 0 && speed > 2) {
        const room = Math.sqrt(Math.max(cfg.assists.absSlipTarget ** 2 - sy * sy, cfg.assists.absMinSlip ** 2));
        const rho = Math.hypot(room, sy);
        const cap = ((R * gripX * slipCurve(rho, tire.shape)) / rho) * room;
        if (stop > cap) {
          stop = cap;
          this.absActive = pedalStop > 0.05 || this.absActive;
        }
      }
      stop += (tire.rollingResistance + surf.drag * 0.15) * w.load * R;

      // Solve wheel speed implicitly with the tyre's secant stiffness. Stable at any speed.
      const inertia = w.front ? tire.wheelInertiaFront : tire.wheelInertiaRear;
      let sx = (w.omega * R - vl) / V / peakK;
      const stiffness = (rho: number) => (rho < 1e-4 ? slipCurve(1e-3, tire.shape) / 1e-3 : slipCurve(rho, tire.shape) / rho);
      let G = gripX * stiffness(Math.hypot(sx, sy));
      const lin = (R * G) / (V * peakK);
      let omega = ((inertia * w.omega) / dt + torque + lin * vl) / (inertia / dt + lin * R);
      const brakeDelta = stop / (inertia / dt + lin * R);
      // Brakes can stop a wheel but never spin it backwards.
      omega = Math.abs(omega) <= brakeDelta ? 0 : omega - Math.sign(omega) * brakeDelta;
      w.omega = omega;
      sx = (omega * R - vl) / V / peakK;
      const rho = Math.hypot(sx, sy);
      const shape = stiffness(rho);
      G = gripX * shape;
      let long = G * sx;
      let lat = grip * shape * sy;
      // Soft ground drags on the tyre whatever it is doing.
      const drag = surf.drag * w.load * saturate(speed / 2);
      if (drag > 0 && speed > 0.1) {
        long -= (drag * vl) / speed;
        lat -= (drag * vs) / speed;
      }
      w.slipRatio = sx * peakK;
      w.slipAngle = Math.atan(sy * peakA);
      w.rho = rho;
      w.spin += omega * dt;
      if (!w.front && stop > 0) brakePower += Math.min(stop, Math.abs(G * sx) * R) * Math.abs(omega);

      const bx = long * cd - lat * sd;
      const by = long * sd + lat * cd;
      roadFx += bx;
      roadFy += by;
      yawMoment += w.x * by - w.y * bx;
    }

    // --- Battery recovery
    if (!this.ersDeploying && speed > 6) {
      const limit = pedalStop > 0.05 ? cfg.ers.harvestPower : pedalGo < 0.05 ? cfg.ers.coastHarvestPower : 0;
      const gain = Math.min(brakePower, limit) * dt;
      if (gain > 0) {
        this.ersCharge = Math.min(cfg.ers.capacity, this.ersCharge + gain);
        this.ersHarvesting = true;
      }
    }

    // --- Stability help from the steering assist, only as the rear nears its limit.
    // It resists the car rotating faster than its path bends, never the corner itself.
    if (this.assists.steering && speed > 8) {
      const near = clamp((this.rearSlide() - 0.7) / 0.5, 0, 1);
      const pathRate = roadFy / m / speed;
      yawMoment -= cfg.assists.yawDamping * near * (this.yawRate - pathRate);
    }

    fx += roadFx;
    fy += roadFy;

    // --- Slope
    const { grade, bank } = this.pose;
    const cosT = Math.cos(this.heading - this.pose.heading);
    const sinT = Math.sin(this.heading - this.pose.heading);
    const slopeX = grade * cosT + bank * sinT;
    const slopeY = bank * cosT - grade * sinT;
    fx -= m * grav * slopeX;
    fy -= m * grav * slopeY;

    // --- Integrate
    const ax = fx / m;
    const ay = fy / m;
    this.velX += (ax * sn + ay * cs) * dt;
    this.velZ += (ax * cs - ay * sn) * dt;
    this.yawRate += (yawMoment / c.yawInertia) * dt;

    // Parking hold, so a stopped car does not creep down a slope.
    if (speed < 0.6 && pedalGo < 0.02) {
      const hold = Math.exp(-dt * 12);
      this.velX *= hold;
      this.velZ *= hold;
      this.yawRate *= hold;
    }

    this.x += this.velX * dt;
    this.z += this.velZ * dt;
    this.heading = wrapAngle(this.heading + this.yawRate * dt);

    const df = dfFront + dfRear;
    this.velY += ((up - df) / m - grav) * dt;
    pitchMoment += -dfFront * c.cgToFront + dfRear * c.cgToRear + roadFx * c.cgHeight;
    rollMoment += roadFy * c.cgHeight;
    this.pitchRate += (pitchMoment / c.pitchInertia) * dt;
    this.rollRate += (rollMoment / c.rollInertia) * dt;
    this.y += this.velY * dt;
    this.pitch += this.pitchRate * dt;
    this.roll += this.rollRate * dt;
  }

  // ---------------------------------------------------------------- walls

  private collideWalls(): void {
    const { track, cfg } = this;
    const c = cfg.chassis;
    // Skip the detailed check when the whole car is clearly inside.
    const i0 = this.pose.index;
    const nearest = Math.min(track.left.wall[i0] - this.pose.d, track.right.wall[i0] + this.pose.d);
    if (nearest > 5) return;

    const sn = Math.sin(this.heading);
    const cs = Math.cos(this.heading);
    const corners: [number, number][] = [
      [c.noseLength, c.halfWidth],
      [c.noseLength, -c.halfWidth],
      [-c.tailLength, c.halfWidth],
      [-c.tailLength, -c.halfWidth],
    ];
    for (const [cx, cy] of corners) {
      const rx = sn * cx + cs * cy;
      const rz = cs * cx - sn * cy;
      const p = track.locate(this.x + rx, this.z + rz, this.pose.index);
      const sign: 1 | -1 = p.d >= 0 ? 1 : -1;
      const side = sign > 0 ? track.left : track.right;
      const j = (p.index + 1) % track.n;
      const limit = side.wall[p.index];
      const depth = Math.abs(p.d) - limit;
      if (depth <= 0) continue;

      // Inward normal, turned to match the barrier where it is not parallel to the road.
      const slope = (side.wall[j] - side.wall[p.index]) / track.cl.ds;
      const h = p.heading + sign * Math.atan(slope);
      const nx = -sign * Math.cos(h);
      const nz = sign * Math.sin(h);
      this.x += nx * depth;
      this.z += nz * depth;

      // Velocity of the contact point. Yaw is positive towards the left.
      const vcx = this.velX + this.yawRate * rz;
      const vcz = this.velZ - this.yawRate * rx;
      const vn = vcx * nx + vcz * nz;
      if (vn >= 0) continue;
      const tx = nz;
      const tz = -nx;
      const vt = vcx * tx + vcz * tz;
      const armN = rz * nx - rx * nz;
      const armT = rz * tx - rx * tz;
      const jn = (-(1 + cfg.walls.restitution) * vn) / (1 / c.mass + (armN * armN) / c.yawInertia);
      const jtMax = cfg.walls.friction * jn;
      const jt = clamp(-vt / (1 / c.mass + (armT * armT) / c.yawInertia), -jtMax, jtMax);
      this.velX += (nx * jn + tx * jt) / c.mass;
      this.velZ += (nz * jn + tz * jt) / c.mass;
      this.yawRate += (armN * jn + armT * jt) / c.yawInertia;

      const front = cx > 0;
      const hit = -vn;
      if (front && hit > cfg.walls.wingDamageSpeed) {
        const loss = (hit - cfg.walls.wingDamageSpeed) / (cfg.walls.wingBreakSpeed - cfg.walls.wingDamageSpeed);
        this.frontWing = clamp(this.frontWing - loss, 0, 1);
      }
      if (hit > 0.8) this.lastHit = { speed: hit, front, side: sign, time: this.time };
    }
  }
}
