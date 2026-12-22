import type { Track } from './track.ts';

export interface StandSite {
  /** Middle of the stand along the lap. */
  s: number;
  side: 1 | -1;
  length: number;
  rows: number;
}

/** Trackside places picked from the corners, so they move with the circuit. */
export function standSites(track: Track): StandSite[] {
  const c = (name: string) => track.corners.find((k) => k.name === name) ?? track.corners[0];
  const sites: StandSite[] = [
    { s: 20, side: 1, length: 190, rows: 17 },
    { s: 260, side: 1, length: 150, rows: 13 },
    { s: track.corners[0].s - 130, side: 1, length: 110, rows: 14 },
  ];
  for (const [name, along, length, rows] of [
    [track.corners[0].name, 70, 80, 14], ['Onda Lunga', 0, 110, 12], ['Tornante', -110, 90, 12], ['Cava', 0, 70, 10], ['Faro', -110, 90, 12], ['Molo', 0, 90, 12],
  ] as const) {
    const k = c(name);
    sites.push({ s: k.s + along, side: k.left ? -1 : 1, length, rows });
  }
  return sites;
}
