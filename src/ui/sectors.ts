import type { LapTimer } from '../core/lapTimer.ts';

export interface SectorView {
  time: number | null;
  state: 'best' | 'slow' | 'live' | 'none';
}

/** How long the finished lap stays on show after crossing the line, seconds. */
const HOLD = 4;

/** Sector times for the HUD. Holds the finished lap for a moment before moving on. */
export function sectorView(t: LapTimer, best: readonly number[] | null): SectorView[] {
  if (t.lap === 0) return [0, 1, 2].map(() => ({ time: null, state: 'none' as const }));
  const rate = (v: number, i: number) => (!best || v <= best[i] + 1e-4 ? 'best' as const : 'slow' as const);
  if (t.last && t.current < HOLD) return t.last.sectors.map((v, i) => ({ time: v, state: rate(v, i) }));
  const done = t.splits.reduce((a, b) => a + b, 0);
  return [0, 1, 2].map((i) => {
    if (i < t.splits.length) return { time: t.splits[i], state: rate(t.splits[i], i) };
    if (i === t.sector) return { time: t.current - done, state: 'live' as const };
    return { time: null, state: 'none' as const };
  });
}
