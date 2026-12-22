import { CONFIG } from '../config.ts';
import type { Car } from '../physics/car.ts';
import { KeyboardSmoother } from './controls.ts';
import { clamp, damp, lerp } from './math.ts';

export type Action = 'camera' | 'reset' | 'pause' | 'debug' | 'autopilot' | 'line' | 'help';

const DRIVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE',
]);

/** Reads the keyboard and any gamepad, and writes smoothed inputs into the player's car. */
export class PlayerInput {
  readonly keys = new Set<string>();
  readonly keyboard = new KeyboardSmoother();
  onAction: (a: Action) => void = () => {};
  /** Set while a menu is open. Gets the pad's buttons instead of the car. */
  menuPad: ((k: 'up' | 'down' | 'ok' | 'back') => void) | null = null;
  device: 'keyboard' | 'gamepad' = 'keyboard';
  private padSteer = 0;
  private padButtons: boolean[] = [];
  private pending = { up: false, down: false, drs: false };

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea, .menu') && e.code !== 'Escape') return;
      if (DRIVE_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.device = 'keyboard';
      if (e.code === 'KeyE') this.pending.up = true;
      if (e.code === 'KeyQ') this.pending.down = true;
      if (e.code === 'Space') this.pending.drs = true;
      if (e.code === 'KeyC') this.onAction('camera');
      if (e.code === 'KeyR') this.onAction('reset');
      if (e.code === 'Escape') this.onAction('pause');
      if (e.code === 'Backquote' || e.code === 'F2') this.onAction('debug');
      if (e.code === 'KeyP') this.onAction('autopilot');
      if (e.code === 'KeyL') this.onAction('line');
      if (e.code === 'KeyH') this.onAction('help');
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }

  /** Drop everything held or queued. */
  clear(): void {
    this.keys.clear();
    this.keyboard.reset();
    this.pending = { up: false, down: false, drs: false };
  }

  /** Called once per physics step. */
  apply(car: Car, dt: number): void {
    const k = this.keys;
    const held = (...codes: string[]) => codes.some((c) => k.has(c));
    const speed = car.speed;
    this.keyboard.update(dt, {
      left: held('KeyA', 'ArrowLeft'),
      right: held('KeyD', 'ArrowRight'),
      up: held('KeyW', 'ArrowUp'),
      down: held('KeyS', 'ArrowDown'),
    }, speed, CONFIG, car.assists.steering);
    const i = car.inputs;
    i.steerAngle = undefined;
    i.throttle = this.keyboard.throttle;
    i.brake = this.keyboard.brake;
    i.steer = this.keyboard.steer;
    i.ers = held('ShiftLeft', 'ShiftRight');

    const pad = this.pad();
    if (pad) {
      const s = CONFIG.steering;
      const raw = pad.axes[0] ?? 0;
      const mag = clamp((Math.abs(raw) - s.padDeadzone) / (1 - s.padDeadzone), 0, 1);
      const target = -Math.sign(raw) * lerp(mag, mag ** 3, s.padExpo);
      this.padSteer = lerp(this.padSteer, target, damp(dt, s.padResponse));
      const gas = pad.buttons[7]?.value ?? 0;
      const stop = pad.buttons[6]?.value ?? 0;
      if (mag > 0 || gas > 0.03 || stop > 0.03) this.device = 'gamepad';
      if (this.device === 'gamepad') {
        i.throttle = Math.max(i.throttle, gas);
        i.brake = Math.max(i.brake, stop);
        if (Math.abs(this.keyboard.steer) < 0.01) i.steer = this.padSteer;
        i.ers ||= pad.buttons[1]?.pressed ?? false;
      }
    }
    i.shiftUp = this.pending.up;
    i.shiftDown = this.pending.down;
    i.toggleDrs = this.pending.drs;
    this.pending.up = this.pending.down = this.pending.drs = false;
  }

  /** Poll one-shot pad buttons. Called once per frame. */
  pollPad(): void {
    const pad = this.pad();
    if (!pad) return;
    const hit = (b: number) => (pad.buttons[b]?.pressed ?? false) && !this.padButtons[b];
    const menu = this.menuPad;
    if (menu) {
      if (hit(12) || hit(14)) menu('up');
      if (hit(13) || hit(15)) menu('down');
      if (hit(0)) menu('ok');
      if (hit(1)) menu('back');
      this.padButtons = pad.buttons.map((b) => b.pressed);
      return;
    }
    if (hit(0)) this.pending.drs = true;
    if (hit(5)) this.pending.up = true;
    if (hit(4)) this.pending.down = true;
    if (hit(3)) this.onAction('camera');
    if (hit(8)) this.onAction('reset');
    if (hit(9)) this.onAction('pause');
    this.padButtons = pad.buttons.map((b) => b.pressed);
  }

  private pad(): Gamepad | null {
    try {
      for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && p.mapping === 'standard') return p;
    } catch {
      // Embedded pages can refuse gamepad access. The keyboard still works.
    }
    return null;
  }
}
