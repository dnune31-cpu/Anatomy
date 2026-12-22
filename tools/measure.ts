/**
 * Headless handling tests. Runs the real physics without a browser and prints results
 * against the targets in PLAN.md. Usage: npm run measure
 */
import { CONFIG } from '../src/config.ts';
import { KeyboardSmoother, type KeyState } from '../src/core/controls.ts';
import { clamp, mod } from '../src/core/math.ts';
import { Car, type CarAssists } from '../src/physics/car.ts';
import { maxLateral } from '../src/physics/envelope.ts';
import { LineDriver } from '../src/physics/driver.ts';
import { CIRCUIT, type CircuitDefinition } from '../src/track/circuit.ts';
import { Track } from '../src/track/track.ts';

const DT = 1 / CONFIG.sim.hz;
const row = (name: string, value: string, note = '') => console.log(`${name.padEnd(46)} ${value.padEnd(20)} ${note}`);

/** A flat oval with 6 km straights, wide enough to test on. */
const PAD: CircuitDefinition = {
  name: 'Test pad',
  width: 400,
  startLineAfterLastCorner: 400,
  smoothing: 5,
  points: [
    { x: 6000, z: 0, y: 0, r: 300, runoff: 'grass' },
    { x: 6000, z: 1200, y: 0, r: 300, runoff: 'grass' },
    { x: 0, z: 1200, y: 0, r: 300, runoff: 'grass' },
    { x: 0, z: 0, y: 0, r: 300, runoff: 'grass' },
  ],
};
const pad = new Track(PAD);
const track = new Track(CIRCUIT);

function straightLine(assists: Partial<CarAssists> = {}) {
  const car = new Car(pad, CONFIG, assists);
  car.placeOnTrack(0);
  car.drsEligible = false;
  car.inputs.throttle = 1;
  const at: Record<number, number> = {};
  for (let t = 0; t < 40; t += DT) {
    car.step(DT);
    for (const k of [100, 200, 300]) if (!at[k] && car.kmh >= k) at[k] = t + DT;
  }
  return { at, top: car.kmh };
}

function topSpeed(drs: boolean, ers: boolean) {
  const car = new Car(pad, CONFIG);
  car.placeOnTrack(0, 0, 80);
  car.inputs.throttle = 1;
  car.inputs.ers = ers;
  let top = 0;
  for (let t = 0; t < 45; t += DT) {
    car.ersCharge = CONFIG.ers.capacity;
    car.drsFlap = drs ? 1 : 0;
    car.drsOpen = drs;
    car.drsEligible = drs;
    car.step(DT);
    top = Math.max(top, car.kmh);
  }
  return top;
}

function braking(from: number, abs = true) {
  const car = new Car(pad, CONFIG, { abs });
  car.placeOnTrack(0, 0, from / 3.6);
  for (let i = 0; i < 60; i++) {
    car.inputs.throttle = 0.6;
    car.step(DT);
  }
  car.placeOnTrack(500, 0, from / 3.6);
  car.inputs.throttle = 0;
  let peak = 0;
  const x0 = car.x;
  let dist100 = 0;
  let t = 0;
  while (car.speed > 0.5 && t < 12) {
    car.inputs.brake = Math.min(1, t / CONFIG.pedals.brakeRise);
    car.step(DT);
    if (t > 0.15) peak = Math.max(peak, -car.gLong);
    if (car.kmh > 100) dist100 = Math.abs(car.x - x0);
    t += DT;
  }
  return { peak, stop: Math.abs(car.x - x0), dist100, time: t };
}

/** Steady cornering: ramp the wheel at constant speed and record the best lateral g. */
function skidpad(kmh: number) {
  const car = new Car(pad, CONFIG, { steering: false });
  car.placeOnTrack(500, 0, kmh / 3.6);
  let best = 0;
  let slipF = 0;
  let slipR = 0;
  for (let t = 0; t < 6; t += DT) {
    car.inputs.steerAngle = (t / 6) * car.steerLock() * 1.25;
    const err = kmh / 3.6 - car.speed;
    car.inputs.throttle = clamp(0.35 + err * 0.6, 0, 1);
    car.step(DT);
    if (Math.abs(car.pose.d) > 190) break;
    if (car.gLat > best && Math.abs(car.lateralSpeed) < car.speed * 0.2) {
      best = car.gLat;
      slipF = car.wheels[1].slipAngle;
      slipR = car.wheels[3].slipAngle;
    }
  }
  return { best, slipF, slipR };
}

/** Hold a key at speed: how fast does the car respond, and does it stay pointed forwards? */
function keyHold(kmh: number, keys: Partial<KeyState>, assists: Partial<CarAssists>, seconds = 2.5) {
  const car = new Car(pad, CONFIG, assists);
  car.placeOnTrack(500, -120, kmh / 3.6);
  const ks = new KeyboardSmoother();
  const k: KeyState = { left: false, right: false, up: true, down: false };
  for (let t = 0; t < 0.4; t += DT) {
    ks.update(DT, k, car.speed, CONFIG, car.assists.steering);
    Object.assign(car.inputs, { throttle: ks.throttle, brake: ks.brake, steer: ks.steer });
    car.step(DT);
  }
  Object.assign(k, keys);
  let peak = 0;
  let maxSlide = 0;
  const lat: number[] = [];
  for (let t = 0; t < seconds; t += DT) {
    ks.update(DT, k, car.speed, CONFIG, car.assists.steering);
    Object.assign(car.inputs, { throttle: ks.throttle, brake: ks.brake, steer: ks.steer });
    car.step(DT);
    lat.push(Math.abs(car.gLat));
    peak = Math.max(peak, Math.abs(car.gLat));
    if (car.speed > 8) maxSlide = Math.max(maxSlide, Math.abs(Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed))));
  }
  const settle = lat[Math.min(lat.length - 1, Math.round(1.0 / DT))];
  const rise = lat.findIndex((g) => g > settle * 0.9) * DT;
  return { peak, settle, rise, slide: (maxSlide * 180) / Math.PI };
}

function lap(name: string, prepare: (car: Car, step: () => void) => void, laps = 2) {
  const car = new Car(track, CONFIG);
  car.placeOnTrack(track.length - 180);
  const times: number[] = [];
  let last = -1;
  let crossed = 0;
  let maxG = 0;
  let maxBrake = 0;
  let top = 0;
  let off = 0;
  let hits = 0;
  let seen = car.lastHit;
  const minAt: Record<string, number> = {};
  let traced = -1;
  let done = false;
  const step = () => {
    const before = car.pose.s;
    car.step(DT);
    if (before > track.length * 0.75 && car.pose.s < track.length * 0.25) {
      crossed++;
      if (last >= 0) times.push(car.time - last);
      last = car.time;
      if (crossed > laps) done = true;
    }
    if (Math.abs(car.gLat) > maxG) maxG = Math.abs(car.gLat);
    if (-car.gLong > maxBrake) maxBrake = -car.gLong;
    top = Math.max(top, car.kmh);
    if (car.offTrack) off += DT;
    if (process.env.TRACE && car.time - traced > 0.25 && (Math.max(...car.wheels.map((w) => w.rho)) > 2.5 || car.offTrack)) {
      traced = car.time;
      const near = track.corners.reduce((b, c) => (Math.abs(c.s - car.pose.s) < Math.abs(b.s - car.pose.s) ? c : b));
      console.log(`   ${car.time.toFixed(1)}s ${near.name}${(car.pose.s - near.s).toFixed(0)} ${car.kmh.toFixed(0)}km/h d${car.pose.d.toFixed(1)} half${track.halfWidth[car.pose.index].toFixed(1)} thr${car.inputs.throttle.toFixed(1)} brk${car.inputs.brake.toFixed(1)} st${car.inputs.steer.toFixed(1)} slide${((Math.atan2(car.lateralSpeed, car.forwardSpeed) * 180) / Math.PI).toFixed(0)} rho ${car.wheels.map((w) => w.rho.toFixed(1)).join('/')} ${car.wheels.map((w) => w.surface[0] + w.surface[1]).join('')}`);
    }
    if (car.lastHit !== seen) {
      seen = car.lastHit;
      hits++;
    }
    for (const c of track.corners) {
      const d = mod(car.pose.s - c.s + 30, track.length);
      if (d < 60 && crossed > 0) minAt[c.name] = Math.min(minAt[c.name] ?? 999, car.kmh);
    }
  };
  while (!done && car.time < 130 * (laps + 1)) prepare(car, step);
  row(name, times.map((t) => t.toFixed(2)).join(' / ') || 'did not finish', `top ${top.toFixed(0)} km/h, ${maxG.toFixed(1)} g lateral, ${maxBrake.toFixed(1)} g braking, off ${off.toFixed(1)} s, wall hits ${hits}`);
  return { times, minAt, off, hits };
}

console.log('\n--- Targets');
const acc = straightLine();
row('0 to 100 km/h, traction control on', `${acc.at[100]?.toFixed(2)} s`, 'target 2.6 s');
row('0 to 200 / 300 km/h', `${acc.at[200]?.toFixed(2)} / ${acc.at[300]?.toFixed(2)} s`);
row('0 to 100 km/h, traction control off, floored', `${straightLine({ tractionControl: false }).at[100]?.toFixed(2)} s`);
row('Top speed, DRS shut, no ERS', `${topSpeed(false, false).toFixed(0)} km/h`);
row('Top speed, ERS', `${topSpeed(false, true).toFixed(0)} km/h`);
row('Top speed, DRS', `${topSpeed(true, false).toFixed(0)} km/h`);
row('Top speed, DRS and ERS', `${topSpeed(true, true).toFixed(0)} km/h`, 'target about 330 km/h');
for (const v of [320, 200, 100]) {
  const b = braking(v);
  row(`Braking from ${v} km/h`, `${b.peak.toFixed(2)} g peak`, `${b.stop.toFixed(0)} m to stop in ${b.time.toFixed(2)} s, ${b.dist100.toFixed(0)} m to 100 km/h${v === 320 ? ', target near 5 g' : ''}`);
}
row('Braking from 320 km/h, ABS off, pedal flat', `${braking(320, false).peak.toFixed(2)} g peak`, `${braking(320, false).stop.toFixed(0)} m to stop`);

console.log('\n--- Cornering grip');
for (const v of [70, 110, 160, 220, 280]) {
  const r = skidpad(v);
  row(`Steady cornering at ${v} km/h`, `${r.best.toFixed(2)} g`, `radius ${((v / 3.6) ** 2 / (r.best * 9.81)).toFixed(0)} m, slip front ${((r.slipF * 180) / Math.PI).toFixed(1)} rear ${((r.slipR * 180) / Math.PI).toFixed(1)} deg, planner expects ${(maxLateral(CONFIG, v / 3.6) / 9.81).toFixed(2)} g`);
}

console.log('\n--- Keyboard: key held at speed');
for (const [label, a] of [
  ['assists on', {}],
  ['steering assist off', { steering: false }],
  ['all assists off', { steering: false, tractionControl: false, abs: false }],
] as const) {
  for (const v of [80, 150, 250, 310]) {
    const t = keyHold(v, { left: true }, a);
    const l = keyHold(v, { left: true, up: false }, a);
    const b = keyHold(v, { left: true, up: false, down: true }, a);
    row(`${label}, ${v} km/h`, `${t.settle.toFixed(2)} g in ${t.rise.toFixed(2)} s`, `max slide: on throttle ${t.slide.toFixed(0)}, lifting ${l.slide.toFixed(0)}, braking ${b.slide.toFixed(0)} deg`);
  }
}

console.log('\n--- Keyboard: flick left, right, left (0.45 s each)');
for (const [label, a] of [['assists on', {}], ['steering assist off', { steering: false }]] as const) {
  for (const v of [90, 160, 240, 300]) {
    const car = new Car(pad, CONFIG, a);
    car.placeOnTrack(500, 0, v / 3.6);
    const ks = new KeyboardSmoother();
    let slide = 0;
    for (let t = 0; t < 3.5; t += DT) {
      const phase = Math.floor(t / 0.45);
      const k: KeyState = { left: phase === 0 || phase === 2, right: phase === 1, up: true, down: false };
      ks.update(DT, k, car.speed, CONFIG, car.assists.steering);
      Object.assign(car.inputs, { throttle: ks.throttle, brake: ks.brake, steer: ks.steer });
      car.step(DT);
      slide = Math.max(slide, Math.abs(Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed))));
    }
    row(`${label}, ${v} km/h`, `${((slide * 180) / Math.PI).toFixed(0)} deg max slide`, `still turning ${((car.yawRate * 180) / Math.PI).toFixed(1)} deg/s one second later`);
  }
}

console.log('\n--- Laps');
const auto = new LineDriver(track);
const a = lap('Autopilot', (car, step) => {
  auto.drive(car);
  step();
});

/** A stand-in for a person on a keyboard: only on/off keys, decisions 20 times a second. */
function keyboardBot(assists: Partial<CarAssists>, pace: number) {
  const ks = new KeyboardSmoother();
  const k: KeyState = { left: false, right: false, up: false, down: false };
  let tick = 0;
  return (car: Car, step: () => void) => {
    Object.assign(car.assists, assists);
    const v = car.forwardSpeed;
    if (tick++ % 6 === 0) {
      const look = 7 + v * 0.3;
      const i = track.indexAt(car.pose.s + look);
      const tx = track.line.x[i] - car.x;
      const tz = track.line.z[i] - car.z;
      const dir = v > 4 ? Math.atan2(car.velX, car.velZ) : car.heading;
      const left = tx * Math.cos(dir) - tz * Math.sin(dir);
      const need = clamp(((2 * left) / (tx * tx + tz * tz)) * v * v / maxLateral(CONFIG, v), -1.2, 1.2);
      const now = ks.steer;
      k.left = need - now > 0.1 && need > -0.05;
      k.right = need - now < -0.1 && need < 0.05;
      const target = track.line.speed[track.indexAt(car.pose.s + v * 0.12)] * pace;
      k.up = v < target + 0.3;
      k.down = v > target + 1.4;
      // Without traction control a person hears the wheels spin and lifts.
      if (!car.assists.tractionControl && Math.max(car.wheels[2].rho, car.wheels[3].rho) > 1.25) k.up = false;
      if (!car.assists.abs && Math.min(...car.wheels.map((w) => w.slipRatio)) < -0.3) k.down = false;
    }
    ks.update(DT, k, v, CONFIG, car.assists.steering);
    Object.assign(car.inputs, { throttle: ks.throttle, brake: ks.brake, steer: ks.steer, ers: k.up && v > 45 });
    if (car.drsZone >= 0 && !car.drsOpen && k.up) car.inputs.toggleDrs = true;
    step();
  };
}
lap('Keyboard bot, assists on, 96% pace', keyboardBot({}, 0.96));
lap('Keyboard bot, assists on, 90% pace', keyboardBot({}, 0.9));
lap('Keyboard bot, steering assist off, 92% pace', keyboardBot({ steering: false }, 0.92));
lap('Keyboard bot, ABS off, 90% pace', keyboardBot({ abs: false }, 0.9));
lap('Keyboard bot, traction control off, 90% pace', keyboardBot({ tractionControl: false }, 0.9));
lap('Keyboard bot, all assists off, 86% pace', keyboardBot({ steering: false, tractionControl: false, abs: false }, 0.86));
{
  // Start from both sides of the road all round the lap, at 85% of the planned speed.
  let starts = 0;
  let off = 0;
  let spins = 0;
  const car = new Car(track, CONFIG);
  const driver = new LineDriver(track);
  for (let s = 0; s < track.length; s += 80) {
    for (const d of [-5, 0, 5]) {
      car.placeOnTrack(s, d, track.line.speed[track.indexAt(s)] * 0.85);
      let left = false;
      let spun = false;
      for (let t = 0; t < 5; t += DT) {
        driver.drive(car);
        car.step(DT);
        left ||= car.offTrack;
        spun ||= car.speed > 8 && Math.abs(car.lateralSpeed) > car.speed * 0.35;
      }
      starts++;
      off += Number(left);
      spins += Number(spun);
    }
  }
  row('Autopilot joining the line from anywhere', `${starts} starts`, `${off} left the road, ${spins} spun`);
}

console.log('\nAutopilot minimum corner speeds:', Object.entries(a.minAt).map(([n, v]) => `${n} ${v.toFixed(0)}`).join(', '));
