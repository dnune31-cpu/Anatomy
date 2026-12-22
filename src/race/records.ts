import type { LapResult } from '../core/lapTimer.ts';
import { load, packFloats, save, unpackFloats } from '../core/storage.ts';
import type { Track } from '../track/track.ts';

export interface BestLap {
  time: number;
  sectors: [number, number, number];
  marks: Float32Array;
  ghost: Float32Array | null;
}

interface Stored {
  time: number;
  sectors: [number, number, number];
  marks: string;
  ghost: string | null;
}

type Book = Record<string, Stored>;

/** Best laps kept between visits, one per mode. A changed circuit starts a fresh book. */
export class Records {
  private readonly key: string;
  private book: Book;

  constructor(track: Track) {
    this.key = `records.v1.${track.def.name}.${Math.round(track.length * 10)}`;
    this.book = load<Book>(this.key, {});
  }

  time(mode: string): number | null {
    return this.book[mode]?.time ?? null;
  }

  get(mode: string): BestLap | null {
    const b = this.book[mode];
    if (!b) return null;
    try {
      return { time: b.time, sectors: b.sectors, marks: unpackFloats(b.marks), ghost: b.ghost ? unpackFloats(b.ghost) : null };
    } catch {
      return null;
    }
  }

  /** Keep a lap if it is the best yet. Returns true when it is. */
  offer(mode: string, r: LapResult, ghost: Float32Array | null): boolean {
    const old = this.book[mode];
    if (!r.valid || (old && old.time <= r.time)) return false;
    this.book[mode] = { time: r.time, sectors: r.sectors, marks: packFloats(r.marks), ghost: ghost ? packFloats(ghost) : null };
    save(this.key, this.book);
    return true;
  }

  clear(): void {
    this.book = {};
    save(this.key, this.book);
  }
}
