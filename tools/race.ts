/**
 * Runs whole AI races without a browser and reports how they went.
 * Usage: npm run race [-- level=hard seeds=3 laps=5 trace=1]
 */
import { CONFIG } from '../src/config.ts';
import { RaceControl } from '../src/race/race.ts';
import type { Level } from '../src/race/racer.ts';
import { Track } from '../src/track/track.ts';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(k + '='))?.slice(k.length + 1) ?? d;
const { TEAMS } = await import('../src/race/teams.ts');
const levels = arg('level', 'easy,medium,hard').split(',') as Level[];
const seeds = Number(arg('seeds', '2'));
const laps = Number(arg('laps', '5'));
const trace = arg('trace', '') !== '';
const track = new Track();
const field = TEAMS.flatMap((team) => team.drivers.map((driver) => ({ team, driver })));
const DT = 1 / CONFIG.sim.hz;

for (const level of levels) {
  for (let seed = 1; seed <= seeds; seed++) {
    const race = new RaceControl(track, field, { level, player: -1, slot: 0, laps, seed });
    let hard = 0;
    let worst = 0;
    let off = 0;
    let slow = 0;
    let defends = 0;
    let passes = 0;
    const offBy = new Map<string, number>();
    const mood = new Map<unknown, string>();
    race.onEvent = (e) => {
      if (e.type === 'contact') {
        const k = e.contact;
        worst = Math.max(worst, k.speed);
        if (k.speed > 3) {
          hard++;
          if (trace) {
            const n = (c: unknown) => race.entries.find((x) => x.car === c)!;
            const a = n(k.a);
            const b = n(k.b);
            console.log(`  ${race.time.toFixed(1)}s hit ${k.speed.toFixed(1)} m/s ${a.driver.code}(${a.racer.mood} d${k.a.pose.d.toFixed(1)} ${k.a.kmh.toFixed(0)}) ${b.driver.code}(${b.racer.mood} d${k.b.pose.d.toFixed(1)} ${k.b.kmh.toFixed(0)}) at ${k.a.pose.s.toFixed(0)} m`);
          }
        }
      }
    };
    let t = 0;
    const t0 = performance.now();
    while (!race.over && t < 60 + laps * 150) {
      race.before(DT);
      for (const c of race.cars) c.step(DT);
      race.after(DT);
      t += DT;
      for (const e of race.entries) {
        if (e.car.offTrack) {
          off += DT;
          offBy.set(e.driver.code, (offBy.get(e.driver.code) ?? 0) + DT);
        }
        if (e.car.speed < 5 && race.time > 6) slow += DT;
        const m = e.racer.mood;
        if (mood.get(e) !== m) {
          if (m === 'pass') passes++;
          if (m === 'defend') defends++;
          mood.set(e, m);
        }
      }
    }
    const best = race.fastest?.lap.time ?? 0;
    const spread = race.order.at(-1)!.total - race.order[0].total;
    console.log(`${level.padEnd(6)} seed ${seed}: ${race.over ? 'finished' : 'NOT FINISHED'} ${race.order[0].total.toFixed(1)} s, best lap ${best.toFixed(2)}, spread ${spread.toFixed(1)} s, ` +
      `places gained ${race.overtakes}, pass tries ${passes}, defends ${defends}, contacts ${race.contacts} (${hard} over 3 m/s, worst ${worst.toFixed(1)}), ` +
      `off ${off.toFixed(1)} s, crawling ${slow.toFixed(1)} s, wings ${race.entries.filter((e) => e.car.frontWing < 0.95).length}, ${((performance.now() - t0) / 1000).toFixed(1)} s to run`);
    if (trace) console.log('  ' + race.order.map((e) => `${e.position}.${e.driver.code}(P${e.grid + 1}) ${e.finish?.laps}L ${e.total.toFixed(1)}`).join('  '), [...offBy].map(([k, v]) => `${k} off ${v.toFixed(1)}`).join(', '));
  }
}
