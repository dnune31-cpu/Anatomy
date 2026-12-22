import type { Car } from '../physics/car.ts';
import type { HudData } from '../ui/hud.ts';

export type ToastKind = 'info' | 'good' | 'bad';

/** What a mode needs from the game around it. */
export interface Stage {
  player: Car;
  toast(text: string, kind?: ToastKind): void;
}

/** One mode of play. The game steps every car, then hands over to the session. */
export interface Session {
  readonly kind: 'trial' | 'race';
  /** Set inputs for cars the player does not drive. Runs before the cars move. */
  before(dt: number): void;
  /** Contact, timing and rules. Runs after the cars move. */
  after(dt: number): void;
  hud(): HudData;
  /** The player asked to be put back on the road. */
  playerReset(): void;
}
