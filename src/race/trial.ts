import { CONFIG } from '../config.ts';
import { LapTimer, formatTime } from '../core/lapTimer.ts';
import type { CarPose } from '../physics/car.ts';
import type { HudData } from '../ui/hud.ts';
import { sectorView } from '../ui/sectors.ts';
import { Ghost, GhostRecorder } from './ghost.ts';
import type { BestLap, Records } from './records.ts';
import type { Session, Stage } from './session.ts';

/** Alone against the clock and the ghost of the best lap. */
export class Trial implements Session {
  readonly kind = 'trial';
  readonly timer: LapTimer;
  private readonly stage: Stage;
  private readonly records: Records;
  private readonly recorder = new GhostRecorder();
  private best: BestLap | null;
  private ghost: Ghost | null = null;

  constructor(stage: Stage, records: Records) {
    this.stage = stage;
    this.records = records;
    this.timer = new LapTimer(stage.player.track);
    this.best = records.get('trial');
    this.ghost = this.best?.ghost ? new Ghost(this.best.ghost) : null;
    this.timer.onInvalid = (why) => stage.toast(why === 'limits' ? 'Track limits: lap will not count' : 'Reset: lap will not count', 'bad');
    this.timer.onLap = (r) => {
      const lap = this.recorder.take();
      this.recorder.start();
      const first = this.best === null;
      const gain = this.best ? r.time - this.best.time : 0;
      if (this.records.offer('trial', r, lap)) {
        this.best = { time: r.time, sectors: r.sectors, marks: r.marks, ghost: lap };
        this.ghost = new Ghost(lap);
        stage.toast(first ? `First lap set: ${formatTime(r.time)}` : `New best: ${formatTime(r.time)} (−${Math.abs(gain).toFixed(3)})`, 'good');
      }
    };
    this.restart();
  }

  restart(): void {
    const { player } = this.stage;
    player.placeOnTrack(player.track.length - 330, 0, 30);
    player.frontWing = 1;
    player.ersCharge = CONFIG.ers.capacity;
    player.drsEligible = true;
    this.timer.reset();
    this.recorder.start();
  }

  playerReset(): void {
    this.stage.player.resetToTrack();
    this.timer.relocate();
  }

  before(): void {}

  after(dt: number): void {
    const { player } = this.stage;
    this.timer.step(player, dt);
    if (this.timer.lap > 0) this.recorder.step(player, this.timer.current);
  }

  /** Where the ghost is right now, or null when there is none to show. */
  ghostPose(ahead: number): CarPose | null {
    if (!this.ghost || this.timer.lap === 0) return null;
    return this.ghost.poseAt(this.timer.current + ahead);
  }

  hud(): HudData {
    const t = this.timer;
    const { player } = this.stage;
    return {
      title: t.lap === 0 ? 'Out lap' : 'Lap',
      lapLabel: t.lap === 0 ? '' : String(t.lap),
      board: null,
      current: t.current,
      best: this.best?.time ?? null,
      last: t.last?.time ?? null,
      lastValid: t.last?.valid ?? true,
      valid: t.lap === 0 || t.valid,
      sectors: sectorView(t, this.best?.sectors ?? null),
      delta: t.deltaTo(this.best?.marks ?? null, player),
      position: null,
      lights: null,
    };
  }
}
