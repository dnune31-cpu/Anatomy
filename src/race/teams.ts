import type { LiverySpec } from '../render/themes.ts';

export interface Driver {
  code: string;
  name: string;
  number: string;
  /** Share of the difficulty's pace. Small, so races are decided by racing. */
  skill: number;
  /** How readily the driver tries a pass, 0 to 1. */
  attack: number;
}

export interface Team {
  id: string;
  name: string;
  about: string;
  livery: LiverySpec;
  drivers: [Driver, Driver];
}

/** Ten fictional drivers in five fictional teams. Every car is mechanically identical. */
export const TEAMS: Team[] = [
  {
    id: 'tessera', name: 'Tessera', about: 'Mosaic makers from the old quarter.',
    livery: {
      team: 'Tessera', driver: 'MRC', number: '27',
      base: '#f2eadb', second: '#b8432a', accent: '#0f5c5c', dark: '#1d1b1a',
      halo: '#1f1d1c', glove: '#b8432a', sleeve: '#f2eadb', helmet: '#0f5c5c', tyreBand: '#e8b23a', gloss: 0.85, pattern: 'tiles',
    },
    drivers: [
      { code: 'MRC', name: 'Ilaria Marchetti', number: '27', skill: 1.0, attack: 0.7 },
      { code: 'OKO', name: 'Tobe Okonjo', number: '46', skill: 0.991, attack: 0.55 },
    ],
  },
  {
    id: 'norrvik', name: 'Norrvik', about: 'Quiet, cold and very fast.',
    livery: {
      team: 'Norrvik', driver: 'LND', number: '8',
      base: '#2b3136', second: '#d4e833', accent: '#e9eef0', dark: '#14171a',
      halo: '#d4e833', glove: '#14171a', sleeve: '#2b3136', helmet: '#d4e833', tyreBand: '#e8b23a', gloss: 0.25, pattern: 'chevron',
    },
    drivers: [
      { code: 'LND', name: 'Sefa Lindqvist', number: '8', skill: 1.004, attack: 0.45 },
      { code: 'VAS', name: 'Mika Vasaro', number: '80', skill: 0.988, attack: 0.65 },
    ],
  },
  {
    id: 'kairos', name: 'Kairos', about: 'Late brakers with a taste for night races.',
    livery: {
      team: 'Kairos', driver: 'ADE', number: '19',
      base: '#3a1030', second: '#ff6a4d', accent: '#ffd9c2', dark: '#120810',
      halo: '#120810', glove: '#ffd9c2', sleeve: '#3a1030', helmet: '#ff6a4d', tyreBand: '#e8b23a', gloss: 1, pattern: 'fade',
    },
    drivers: [
      { code: 'ADE', name: 'Noor Adeyemi', number: '19', skill: 1.001, attack: 0.95 },
      { code: 'DLU', name: 'Paz de Luca', number: '91', skill: 0.984, attack: 0.8 },
    ],
  },
  {
    id: 'brisa', name: 'Brisa', about: 'Family team from the coast road.',
    livery: {
      team: 'Brisa', driver: 'TOR', number: '55',
      base: '#7fd0c0', second: '#fff4dc', accent: '#e8552b', dark: '#20262b',
      halo: '#fff4dc', glove: '#e8552b', sleeve: '#fff4dc', helmet: '#fff4dc', tyreBand: '#e8b23a', gloss: 0.7, pattern: 'stripes',
    },
    drivers: [
      { code: 'TOR', name: 'Remi Torralba', number: '55', skill: 0.995, attack: 0.6 },
      { code: 'QUI', name: 'Wen Quintero', number: '5', skill: 0.98, attack: 0.5 },
    ],
  },
  {
    id: 'corvane', name: 'Corvane', about: 'Old money, new wind tunnel.',
    livery: {
      team: 'Corvane', driver: 'BRE', number: '3',
      base: '#1d3f8f', second: '#f2c23c', accent: '#ffffff', dark: '#0c1a3d', halo: '#0c1a3d', glove: '#f2c23c', sleeve: '#1d3f8f', helmet: '#f2c23c', tyreBand: '#e8b23a', gloss: 0.85, pattern: 'chevron',
    },
    drivers: [
      { code: 'BRE', name: 'Anselm Brecht', number: '3', skill: 1.003, attack: 0.75 },
      { code: 'NAK', name: 'Yui Nakasone', number: '30', skill: 0.987, attack: 0.6 },
    ],
  },
];

/** The livery with a given driver's number on it. */
export const liveryFor = (t: Team, d: Driver): LiverySpec => ({ ...t.livery, number: d.number, driver: d.code });

/** Colour used for a team on the leaderboard. */
export const TEAM_COLOR: Record<string, string> = {
  tessera: '#b8432a', norrvik: '#7c8a12', kairos: '#7a2466', brisa: '#1f9a86', corvane: '#1d3f8f',
};
