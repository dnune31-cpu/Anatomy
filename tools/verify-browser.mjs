/**
 * Runs the game in a real browser and checks it through real key events and `window.__game`.
 * Needs Playwright with Chromium on the machine. Usage: npm run verify [-- --shots <dir>]
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright was not found. Install it with: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });

const server = await createServer({ server: { port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name.padEnd(48)} ${detail}`);
};
const f = (n, d = 1) => Number(n).toFixed(d);

async function open(query, viewport = { width: 960, height: 540 }) {
  const page = await browser.newPage({ viewport });
  page.problems = [];
  page.on('console', (m) => {
    // Software rendering logs a read-back warning that says nothing about the game.
    if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver Message/.test(m.text())) page.problems.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => page.problems.push(e.message));
  await page.goto(base + query);
  await page.waitForFunction(() => window.__game, null, { timeout: 60000 });
  return page;
}
const g = (page, fn, arg) => page.evaluate(fn, arg);

/** Keys, pedals, gears, systems, cameras and menus. */
async function controls() {
  const page = await open('?preset=low');
  const ff = (s) => g(page, (t) => __game.fastForward(t), s);
  const state = () => g(page, () => __game.state());
  const before = await state();
  await page.waitForTimeout(400);
  check('Waits behind the menu', (await state()).time === before.time && (await page.isVisible('.menu')) && !(await page.isVisible('.hud')));
  if (shots) await page.screenshot({ path: `${shots}/menu.png`, timeout: 60000 });
  await page.click('[data-act="mode:trial"]');
  await page.click('[data-act="team:3"]');
  await page.click('[data-act="driver:1"]');
  await page.click('[data-act="go"]');
  const picked = await g(page, () => __game.game.model.livery);
  check('Team select puts you in that car', picked.team === 'Brisa' && picked.number === '5' && (await page.isVisible('.hud')) && !(await page.isVisible('.menu')), `${picked.team} ${picked.number}`);
  // From here the test owns the clock. Key events still arrive through the real listeners.
  await g(page, () => __game.freeze());

  await g(page, () => __game.teleport(0, 0));
  await page.keyboard.down('KeyW');
  const go = await ff(4);
  check('W drives and the gearbox shifts up', go.kmh > 120 && go.gear >= 3, `${f(go.kmh, 0)} km/h in gear ${go.gear} after 4 s`);
  const h0 = await g(page, () => __game.car.heading);
  await page.keyboard.down('KeyA');
  await ff(0.5);
  const hl = await g(page, () => __game.car.heading);
  await page.keyboard.up('KeyA');
  await page.keyboard.down('ArrowRight');
  await ff(1);
  const hr = await g(page, () => __game.car.heading);
  await page.keyboard.up('ArrowRight');
  check('A steers left and right arrow steers right', hl > h0 + 0.02 && hr < hl - 0.02, `${f(((hl - h0) * 180) / Math.PI)}°, then ${f(((hr - hl) * 180) / Math.PI)}°`);
  // Freezing pauses the game, and pausing silences it, so listen while it runs.
  await g(page, () => __game.freeze(false));
  await page.waitForTimeout(900);
  const loud = await g(page, () => __game.game.sound.meter());
  await g(page, () => __game.freeze());
  check('The engine can be heard after a key press', loud.state === 'running' && loud.level > 0.02 && loud.level < 0.7, `sound ${loud.state}, level ${f(loud.level, 2)}`);
  await page.keyboard.up('KeyW');

  await g(page, () => __game.teleport(4200, 250));
  await page.keyboard.down('KeyS');
  const slow = await ff(1);
  check('S brakes', slow.kmh < 150, `250 to ${f(slow.kmh, 0)} km/h in 1 s`);
  await page.keyboard.up('KeyS');

  const zones = await g(page, () => __game.track.drsZones.map((z) => [z.start, z.end]));
  await g(page, (s) => __game.teleport(s, 220), zones[0][0] + 20);
  await page.keyboard.down('KeyW');
  await page.keyboard.press('Space');
  const open1 = await ff(0.3);
  await page.keyboard.down('KeyS');
  const shut = await ff(0.3);
  await page.keyboard.up('KeyS');
  await g(page, (s) => __game.teleport(s, 220), zones[0][0] - 300);
  await page.keyboard.press('Space');
  const outside = await ff(0.2);
  check('DRS opens in a zone, shuts on braking, else locked', open1.drsOpen && !shut.drsOpen && !outside.drsOpen, `open ${open1.drsOpen}, braking ${shut.drsOpen}, outside ${outside.drsOpen}`);

  await g(page, () => { __game.teleport(0, 200); __game.car.ersCharge = __game.config.ers.capacity * 0.6; });
  await page.keyboard.down('ShiftLeft');
  const drained = await ff(3);
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  const charged = await ff(1.5);
  await page.keyboard.up('KeyS');
  check('ERS drains on Shift and recharges on brakes', drained.ers < 0.55 && charged.ers > drained.ers, `60% to ${f(drained.ers * 100)}% to ${f(charged.ers * 100)}%`);

  await g(page, () => { __game.teleport(0, 150); __game.car.assists.automaticGears = false; });
  const g0 = await ff(0.1);
  await page.keyboard.press('KeyE');
  const g1 = await ff(0.3);
  await page.keyboard.press('KeyQ');
  const g2 = await ff(0.3);
  await g(page, () => (__game.car.assists.automaticGears = true));
  check('E and Q shift in manual mode', g1.gear === g0.gear + 1 && g2.gear === g0.gear, `${g0.gear}, ${g1.gear}, ${g2.gear}`);

  // A standard-mapped pad with half trigger and left stick.
  const pad = await g(page, () => {
    __game.teleport(0, 100);
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[7] = { pressed: true, value: 0.5 };
    navigator.getGamepads = () => [{ connected: true, mapping: 'standard', axes: [-0.6, 0, 0, 0], buttons }];
    const a = __game.fastForward(0.5);
    navigator.getGamepads = () => [];
    return a;
  });
  check('Gamepad: analog trigger and stick', Math.abs(pad.throttle - 0.5) < 0.02 && pad.steer > 0.005, `throttle ${f(pad.throttle, 2)}, steer ${f((pad.steer * 180) / Math.PI)}°`);

  await g(page, () => { __game.begin(); __game.freeze(false); });
  const modes = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('KeyC');
    modes.push(await g(page, () => __game.game.rig.mode));
    await g(page, () => __game.draw());
    if (shots) await page.screenshot({ path: `${shots}/camera-${modes[i]}.png`, timeout: 60000 });
  }
  check('C cycles the four cameras', modes.join() === 'cockpit,nose,chase,helmet', modes.join(', '));

  await g(page, () => { __game.teleport(1500, 80, 11); });
  await page.keyboard.press('KeyR');
  const r = await state();
  check('R puts the car back on the road', !r.offTrack && Math.abs(r.kmh) < 3 && Math.abs(r.d) < 6.5, `d ${f(r.d)} m`);

  await page.keyboard.press('Escape');
  const p0 = (await state()).time;
  await page.waitForTimeout(400);
  const p1 = (await state()).time;
  const menu = await page.isVisible('[data-act=resume]');
  const quiet = await g(page, () => __game.game.sound.meter().state);
  if (shots) await page.screenshot({ path: `${shots}/pause.png`, timeout: 60000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  const p2 = (await state()).time;
  check('Esc pauses the race and its sound, then resumes', p0 === p1 && menu && quiet === 'suspended' && p2 > p1, `sound ${quiet} while paused`);
  await page.keyboard.press('F2');
  check('F2 opens the tuning panel', await page.isVisible('.lil-gui'));
  check('No page or console errors (controls)', page.problems.length === 0, page.problems[0] ?? '');
  await page.close();
}

/** Surfaces, kerbs, walls, front wing damage and a random abuse test. */
async function world() {
  const page = await open('?preset=low');
  await g(page, () => { __game.begin(); __game.freeze(); });
  const r = await g(page, () => {
    const { track, car, config } = __game;
    const dt = 1 / config.sim.hz;
    const drive = (inp, seconds, each) => {
      for (let t = 0; t < seconds; t += dt) {
        Object.assign(car.inputs, { throttle: 0, brake: 0, steer: 0, ers: false }, typeof inp === 'function' ? inp(t) : inp);
        car.step(dt);
        each?.(car, t);
      }
    };
    const find = (kind) => {
      for (let i = 0; i < track.cl.n; i += 4) for (const d of [10, 12, 14, 17, 20, -10, -12, -14, -17, -20]) {
        const s = i * track.cl.ds;
        const side = d > 0 ? track.left : track.right;
        if (Math.abs(track.cl.curvature?.[i] ?? 0) > 0.002) continue;
        if (Math.abs(d) + 3 > side.wall[i]) continue;
        if ([-1.6, 0, 1.6].every((o) => [-3, 5, 15, 25].every((a) => track.ground(s + a, d + o).kind === kind))) return [s, d];
      }
      return null;
    };
    const out = { surfaces: {} };
    for (const kind of ['asphalt', 'grass', 'gravel']) {
      const at = kind === 'asphalt' ? [0, 0] : find(kind);
      if (!at) { out.surfaces[kind] = null; continue; }
      // Steer back towards the road and record cornering grip only while every wheel is on the surface.
      car.placeOnTrack(at[0], at[1], 25);
      // Averaged, because bumps make the instant value jump.
      let sum = 0, n = 0;
      drive({ throttle: 0.5, steer: at[1] > 0 ? -1 : 1 }, 1, (c, t) => {
        if (t > 0.3 && c.wheels.every((w) => w.surface === kind)) { sum += Math.abs(c.gLat); n++; }
      });
      out.surfaces[kind] = n > 12 ? sum / n : 0;
    }
    // Ride a kerb in a corner and record how much the body moves.
    let kerb = null;
    for (let i = 0; i < track.cl.n && !kerb; i++) if (track.left.kerb[i] > 1) kerb = i;
    const body = (d) => {
      car.placeOnTrack(kerb * track.cl.ds, d, 22);
      let lo = 9, hi = -9, on = 0;
      drive({ throttle: 0.2 }, 0.35, (c) => {
        lo = Math.min(lo, c.roll); hi = Math.max(hi, c.roll);
        on = Math.max(on, c.wheels.filter((w) => w.surface === 'kerb').length);
      });
      return { move: hi - lo, on };
    };
    out.kerb = { on: body(track.halfWidth[kerb] - 0.2), off: body(0) };
    // Glancing and head-on wall hits.
    const hit = (angle, kmh) => {
      car.placeOnTrack(4500, 0, kmh / 3.6);
      car.frontWing = 1;
      car.heading += angle;
      const v = kmh / 3.6;
      car.velX = Math.sin(car.heading) * v;
      car.velZ = Math.cos(car.heading) * v;
      let over = -Infinity;
      let after = kmh;
      drive({}, 1.6, (c) => {
        const side = c.pose.d > 0 ? track.left : track.right;
        over = Math.max(over, Math.abs(c.pose.d) - side.wall[c.pose.index]);
        after = Math.min(after, c.kmh);
      });
      return { after: car.kmh, wing: car.frontWing, over };
    };
    out.glance = hit(0.12, 200);
    out.headOn = hit(1.2, 120);
    // Throw the car around at random and make sure it always stays in the world.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let worstOver = -Infinity, worstHeight = 0, bad = 0;
    for (let k = 0; k < 120; k++) {
      car.placeOnTrack(rnd() * track.length, (rnd() - 0.5) * 12, rnd() * 85);
      car.heading += (rnd() - 0.5) * 3;
      const st = (rnd() - 0.5) * 2, th = rnd(), br = rnd() < 0.3 ? rnd() : 0;
      drive({ throttle: th, brake: br, steer: st }, 3, (c) => {
        const side = c.pose.d > 0 ? track.left : track.right;
        worstOver = Math.max(worstOver, Math.abs(c.pose.d) - side.wall[c.pose.index]);
        worstHeight = Math.max(worstHeight, Math.abs(c.y - track.ground(c.pose.s, c.pose.d).y - config.chassis.cgHeight));
        if (![c.x, c.y, c.z, c.heading, c.velX, c.velZ].every(Number.isFinite)) bad++;
      });
    }
    out.fuzz = { worstOver, worstHeight, bad };
    return out;
  });
  const s = r.surfaces;
  check('Grass and gravel cut grip', s.grass > 0 && s.grass < s.asphalt * 0.7 && s.gravel > 0 && s.gravel < s.asphalt * 0.7, `cornering at 90 km/h: asphalt ${f(s.asphalt, 2)} g, grass ${f(s.grass, 2)} g, gravel ${s.gravel === null ? 'not found' : `${f(s.gravel, 2)} g`}`);
  check('Kerbs shake the car', r.kerb.on.on > 0 && r.kerb.on.move > r.kerb.off.move * 1.5, `body roll range ${f((r.kerb.on.move * 180) / Math.PI, 2)}° on kerb, ${f((r.kerb.off.move * 180) / Math.PI, 2)}° off`);
  check('Glancing wall hit costs speed', r.glance.after < 185, `200 to ${f(r.glance.after, 0)} km/h, wing ${f(r.glance.wing * 100, 0)}%`);
  check('Head-on wall hit breaks the front wing', r.headOn.after < 50 && r.headOn.wing < 0.5, `120 to ${f(r.headOn.after, 0)} km/h, wing ${f(r.headOn.wing * 100, 0)}%`);
  check('120 random crashes stay in the world', r.fuzz.bad === 0 && r.fuzz.worstOver < 0 && r.fuzz.worstHeight < 0.35, `centre never closer than ${f(-r.fuzz.worstOver, 2)} m to a wall, height error ${f(r.fuzz.worstHeight, 2)} m`);
  check('No page or console errors (world)', page.problems.length === 0, page.problems[0] ?? '');
  await page.close();
}

/** Autopilot laps on the page's own physics, then a rendered stretch. */
async function laps() {
  const page = await open('?preset=low', { width: 1920, height: 1080 });
  await g(page, () => { __game.begin(); __game.freeze(); __game.autopilot(true, 1); });
  const r = await g(page, () => {
    const seen = [];
    let lap = __game.state().lap, stuck = 0, worstStuck = 0, height = 0, off = 0, counted = 0;
    const { length } = __game.track;
    const from = __game.state().s;
    let distance = 0, prev = from;
    for (let t = 0; t < 262; t += 0.05) {
      const s = __game.fastForward(0.05);
      let ds = s.s - prev;
      if (ds < -length / 2) ds += length;
      if (ds > length / 2) ds -= length;
      distance += ds;
      prev = s.s;
      height = Math.max(height, Math.abs(s.height - __game.config.chassis.cgHeight));
      if (s.kmh < 20 && t > 4) { stuck += 0.05; worstStuck = Math.max(worstStuck, stuck); } else stuck = 0;
      if (s.offTrack) off += 0.05;
      if (s.lap !== lap) { lap = s.lap; counted++; if (s.lastLap) seen.push(s.lastLap); }
    }
    return { seen, height, worstStuck, off, counted, distance: distance / length, expected: Math.floor((from + distance) / length), wing: __game.car.frontWing };
  });
  check('Autopilot laps in the browser', r.seen.length >= 2 && r.worstStuck === 0 && r.off < 0.5 && r.wing === 1, r.seen.map((x) => f(x, 2)).join(', ') + ' s');
  check('Lap count matches distance driven', r.counted === r.expected, `${f(r.distance, 2)} laps driven from the grid, ${r.counted} line crossings counted, ${r.expected} expected`);
  check('Car never sinks or floats', r.height < 0.15, `height error up to ${f(r.height * 100)} cm`);
  await g(page, () => { __game.teleport(300, 200); __game.freeze(false); });
  await page.waitForTimeout(6000);
  const st = await g(page, () => ({ ...__game.stats(), kmh: __game.car.kmh, off: __game.car.offTrack, renderer: (() => {
    const gl = __game.game.renderer.getContext();
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown';
  })() }));
  console.log(`info  1080p, low preset: ${f(st.fps)} fps, ${st.calls} draw calls, ${st.triangles} triangles, physics ${f(st.physicsMs, 2)} ms per frame`);
  console.log(`info  Renderer: ${st.renderer}`);
  if (shots) await page.screenshot({ path: `${shots}/rolling.png`, timeout: 60000 });
  check('Autopilot recovers from a mid-lap start', !st.off && st.kmh > 150, `${f(st.kmh, 0)} km/h on the road`);
  check('No page or console errors (laps)', page.problems.length === 0, page.problems[0] ?? '');
  await page.close();
}

/** Sectors, delta, track limits, saved best lap and the ghost. */
async function timing() {
  const page = await open('?preset=low');
  const a = await g(page, () => {
    __game.begin();
    __game.freeze();
    __game.autopilot(true);
    const run = (n) => { for (let t = 0; t < 120 && __game.state().lap < n; t += 0.05) __game.fastForward(0.05); };
    run(2);
    const one = __game.game.timer.last;
    __game.autopilot(true, 0.96);
    __game.fastForward(30);
    const hud = __game.game.session.hud();
    const ghost = __game.game.session.ghostPose(0);
    const at = __game.track.locate(ghost.x, ghost.z);
    const mine = __game.state().s;
    run(3);
    const two = __game.game.timer.last;
    // Straight on across the outside of a corner, then back to racing.
    __game.autopilot(true, 1);
    __game.teleport(1000, 60, 13);
    __game.fastForward(0.2);
    const cut = __game.state().lapValid;
    run(4);
    return { one, two, hud, ahead: at.s - mine, cut, three: __game.game.timer.last, best: __game.game.records.time('trial') };
  });
  const sum = a.one.sectors.reduce((x, y) => x + y, 0);
  check('Sectors add up to the lap', Math.abs(sum - a.one.time) < 0.002, `${a.one.sectors.map((x) => f(x, 3)).join(' + ')} = ${f(a.one.time, 3)}`);
  check('Delta and ghost agree on a slower lap', a.hud.delta > 0.2 && a.ahead > 5 && a.two.time > a.one.time, `delta +${f(a.hud.delta, 3)} s with the ghost ${f(a.ahead)} m ahead, lap ${f(a.two.time, 2)} against ${f(a.one.time, 2)}`);
  check('A lap outside the track limits does not count', a.cut === false && a.three.valid === false && a.best === Math.min(a.one.time, a.two.time), `best stays ${f(a.best, 3)}`);
  await page.reload();
  await page.waitForFunction(() => window.__game, null, { timeout: 60000 });
  const kept = await g(page, () => { __game.begin(); __game.freeze(); return { time: __game.game.records.time('trial'), ghost: !!__game.game.records.get('trial').ghost }; });
  check('Best lap and ghost survive a reload', Math.abs(kept.time - a.best) < 1e-9 && kept.ghost, `${f(kept.time, 3)} s`);
  check('No page or console errors (timing)', page.problems.length === 0, page.problems[0] ?? '');
  await page.close();
}

/** A whole race from the menu to the results, and a jump start. */
async function race() {
  const page = await open('?preset=low', { width: 1280, height: 720 });
  await page.click('[data-act="mode:race"]');
  await page.click('[data-act="level:hard"]');
  await page.click('[data-act="start:back"]');
  await page.click('[data-act="go"]');
  await g(page, () => __game.freeze());
  const start = await g(page, () => {
    const place = __game.standings().order.findIndex((o) => o.player) + 1;
    const seen = new Set();
    let moved = 0;
    const from = __game.standings().order.map((o) => o.distance);
    for (let t = 0; t < 12 && !__game.standings().started; t += 0.05) {
      seen.add(__game.standings().lit);
      __game.fastForward(0.05);
      if (!__game.standings().started) moved = Math.max(moved, ...__game.standings().order.map((o, i) => Math.abs(o.distance - from[i])));
    }
    return { place, seen: [...seen], moved, started: __game.standings().started };
  });
  check('Five lights, then go, with the grid holding still', start.place === 10 && start.seen.join() === '0,1,2,3,4,5' && start.started && start.moved < 0.05, `lights ${start.seen.join(' ')}, largest creep ${f(start.moved * 100)} cm`);
  const run = await g(page, () => {
    __game.autopilot(true);
    let off = 0, worst = 0;
    const slow = new Map();
    for (let t = 0; t < 700 && !__game.standings().over; t += 0.25) {
      __game.fastForward(0.25);
      const st = __game.standings();
      for (const o of st.order) {
        if (o.offTrack) off += 0.25;
        const n = o.kmh < 15 && st.time > 8 ? (slow.get(o.code) ?? 0) + 0.25 : 0;
        slow.set(o.code, n);
        worst = Math.max(worst, n);
      }
    }
    return { ...__game.standings(), off, worst };
  });
  const me = run.results.find((r) => r.player);
  check('Everyone finishes a 5-lap race', run.over && run.order.every((o) => o.finish && o.finish.laps >= 4) && run.order[0].finish.laps === 5 && run.worst < 6, `${f(run.order[0].finish?.time ?? 0)} s, ${run.overtakes} places gained on track, ${run.contacts} contacts, ${f(run.off)} s off track, longest stop ${f(run.worst)} s`);
  const totals = run.order.map((o) => [o.finish.laps, o.finish.time + o.penalty]);
  check('Results are in finishing order', totals.every((x, i) => i === 0 || x[0] < totals[i - 1][0] || x[1] >= totals[i - 1][1]) && run.results.every((r, i) => r.place === i + 1), `you ${me.grid} to ${me.place}`);
  await g(page, () => { __game.fastForward(4); __game.freeze(false); });
  await page.waitForTimeout(300);
  check('The results sheet comes up', (await page.isVisible('.menu table')) && (await page.locator('.menu tbody tr').count()) === 10, await page.textContent('.menu h1'));
  if (shots) await page.screenshot({ path: `${shots}/results.png`, timeout: 60000 });

  await page.click('[data-act="restart"]');
  await g(page, () => { __game.autopilot(false); __game.freeze(); });
  await page.keyboard.down('KeyW');
  const jump = await g(page, () => { __game.fastForward(2.5); return __game.standings().order.find((o) => o.player); });
  await page.keyboard.up('KeyW');
  check('Jumping the start costs 5 s', jump.penalty === 5, `${jump.penalty} s penalty`);
  await g(page, () => { __game.freeze(false); });
  await page.keyboard.press('Escape');
  await page.click('[data-act="quit"]');
  check('Leaving goes back to the menu', (await page.isVisible('[data-act="mode:race"]')) && (await g(page, () => __game.game.session === null)));
  check('No page or console errors (race)', page.problems.length === 0, page.problems[0] ?? '');
  await page.close();
}

const t0 = Date.now();
try {
  for (const part of await Promise.allSettled([controls(), world(), laps(), timing(), race()])) {
    if (part.status === 'rejected') check('A test group stopped early', false, String(part.reason).slice(0, 400));
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed in ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(results.every(Boolean) ? 0 : 1);
