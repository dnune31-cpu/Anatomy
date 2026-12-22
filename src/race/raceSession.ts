import { CONFIG } from '../config.ts';
import { formatTime } from '../core/lapTimer.ts';
import type { BoardRow, HudData } from '../ui/hud.ts';
import { sectorView } from '../ui/sectors.ts';
import type { ResultRow } from '../ui/menu.ts';
import { RaceControl, type Entry, type RaceEvent } from './race.ts';
import { resetClear, type Level } from './racer.ts';
import type { BestLap, Records } from './records.ts';
import type { Session, Stage } from './session.ts';
import { TEAM_COLOR, TEAMS } from './teams.ts';

export interface RaceSetup {
  team: number;
  driver: number;
  level: Level;
  /** Grid slot, 0 for pole. */
  slot: number;
  laps?: number;
  seed?: number;
}

/** Seconds after the player's finish before the results sheet comes up. */
const RESULTS_AFTER = 3.5;

/** Five laps against nine rivals, seen from the player's side. */
export class RaceSession implements Session {
  readonly kind = 'race';
  readonly control: RaceControl;
  readonly me: Entry;
  /** Other listeners, such as sound. */
  onEvent: (e: RaceEvent) => void = () => {};
  showResults: () => void = () => {};
  autopilot = false;
  private readonly stage: Stage;
  private readonly records: Records;
  private best: BestLap | null;
  private rows: BoardRow[] = [];
  private boardClock = 0;
  private sinceFinish = -1;
  private hintClock = 0;
  private lastPlace = 0;

  constructor(stage: Stage, records: Records, setup: RaceSetup) {
    this.stage = stage;
    this.records = records;
    this.best = records.get('race');
    const field = TEAMS.flatMap((team) => team.drivers.map((driver) => ({ team, driver })));
    this.control = new RaceControl(stage.player.track, field, {
      level: setup.level, player: setup.team * 2 + setup.driver, slot: setup.slot, laps: setup.laps ?? CONFIG.race.laps,
      seed: setup.seed ?? Math.floor(Math.random() * 1e6),
    }, stage.player);
    this.me = this.control.player!;
    this.lastPlace = this.me.position;
    this.control.onEvent = (e) => this.handle(e);
    this.board();
  }

  private handle(e: RaceEvent): void {
    this.onEvent(e);
    const { stage, me } = this;
    if (e.type === 'jump' && e.entry === me) stage.toast(`Jump start: ${CONFIG.race.jumpPenalty} s penalty`, 'bad');
    if (e.type === 'invalid' && e.entry === me && !me.finish) {
      if (e.reason === 'limits') stage.toast('Track limits: lap time will not count', 'bad');
    }
    if (e.type === 'lap' && e.entry === me) {
      if (this.records.offer('race', e.result, null)) {
        this.best = this.records.get('race');
        if (!me.finish) stage.toast(`Best race lap: ${formatTime(e.result.time)}`, 'good');
      } else if (e.result.lap === this.control.laps - 1) stage.toast('Last lap');
      else if (e.result.lap + 1 === CONFIG.race.drsFromLap) stage.toast('DRS enabled: get within 1 second');
    }
    if (e.type === 'finish' && e.entry === me) {
      this.sinceFinish = 0;
      stage.toast(`Finished P${this.place()}`, 'good');
    }
  }

  before(dt: number): void {
    this.control.before(dt, this.autopilot);
  }

  after(dt: number): void {
    const c = this.control;
    c.after(dt);
    this.boardClock -= dt;
    if (this.boardClock <= 0) {
      this.boardClock = 0.25;
      this.board();
    }
    const { player } = this.stage;
    if (this.sinceFinish >= 0) {
      const was = this.sinceFinish;
      this.sinceFinish += dt;
      if (was < RESULTS_AFTER && this.sinceFinish >= RESULTS_AFTER) this.showResults();
    } else if (c.started && c.time > 6 && player.speed < 2) {
      this.hintClock += dt;
      if (this.hintClock > 2.5) {
        this.hintClock = -6;
        this.stage.toast('Press R to go back to the track');
      }
    } else this.hintClock = Math.min(this.hintClock, 0);
  }

  playerReset(): void {
    if (!this.control.started) return;
    const others = this.control.cars.filter((c) => c !== this.stage.player);
    if (!resetClear(this.stage.player, others)) this.stage.player.resetToTrack();
    this.stage.player.frontWing = 1;
    this.me.timer.relocate();
  }

  /** Position by finishing order once finished, otherwise on the road. */
  place(): number {
    return this.me.position;
  }

  private board(): void {
    const c = this.control;
    this.rows = c.order.map((e, i) => {
      let gap = 'Interval';
      if (i > 0) {
        const g = c.interval(e);
        gap = !c.started ? '' : g === null ? '+1 lap' : `+${g.toFixed(3)}`;
      }
      if (e.finish && i === 0) gap = 'Finished';
      return {
        position: i + 1, code: e.driver.code, color: TEAM_COLOR[e.team.id], gap, player: e === this.me,
        note: e.penalty ? `+${e.penalty}s` : e.finish ? 'flag' : e.car.drsOpen ? 'DRS' : '',
      };
    });
  }

  hud(): HudData {
    const c = this.control;
    const t = this.me.timer;
    const lap = Math.min(c.laps, Math.max(1, t.lap));
    const place = this.place();
    const moved = this.lastPlace - place;
    this.lastPlace = place;
    return {
      title: 'Lap',
      lapLabel: `${lap}/${c.laps}`,
      board: this.rows,
      current: this.me.finish ? (t.last?.time ?? 0) : t.lap === 0 ? 0 : t.current,
      best: this.best?.time ?? null,
      last: t.last?.time ?? null,
      lastValid: t.last?.valid ?? true,
      valid: t.lap === 0 || t.valid,
      sectors: sectorView(t, this.best?.sectors ?? null),
      delta: this.me.finish ? null : t.deltaTo(this.best?.marks ?? null, this.stage.player),
      position: { place, of: c.entries.length, moved },
      lights: c.started ? null : c.lit,
    };
  }

  results(): ResultRow[] {
    const c = this.control;
    const winner = c.order[0];
    return c.order.map((e, i) => {
      let time = '';
      if (e.finish) {
        const behind = winner.finish!.laps - e.finish.laps;
        time = i === 0 ? formatTime(e.total) : behind > 0 ? `+${behind} lap${behind > 1 ? 's' : ''}` : `+${(e.total - winner.total).toFixed(3)}`;
      }
      return {
        place: i + 1, name: e.driver.name, code: e.driver.code, team: e.team.name, color: TEAM_COLOR[e.team.id], grid: e.grid + 1,
        time, running: !e.finish, best: e.best?.time ?? null, fastest: c.fastest?.entry === e, penalty: e.penalty, player: e === this.me,
      };
    });
  }
}
