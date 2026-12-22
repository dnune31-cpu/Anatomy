/**
 * Visual directions. A theme covers the light, the colours of the place, the player's
 * livery and the HUD style. The game reads only this data, so switching direction is one line.
 */
export interface LiverySpec {
  team: string;
  driver: string;
  number: string;
  base: string;
  second: string;
  accent: string;
  dark: string;
  halo: string;
  glove: string;
  sleeve: string;
  helmet: string;
  tyreBand: string;
  /** 0 matte to 1 mirror-like. */
  gloss: number;
  pattern: 'tiles' | 'chevron' | 'stripes' | 'fade';
}

export interface Theme {
  id: string;
  name: string;
  time: string;
  sky: {
    zenith: string;
    horizon: string;
    ground: string;
    haze: string;
    /** Sun direction: compass bearing and height, degrees. */
    azimuth: number;
    height: number;
    sunColor: string;
    sunIntensity: number;
    sunGlow: number;
    clouds: number;
    cloudColor: string;
    stars: number;
  };
  ambient: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fogColor: string;
  fogDensity: number;
  exposure: number;
  floodlights: boolean;
  grass: string;
  grassDry: string;
  asphalt: string;
  gravel: string;
  runoff: string;
  kerbA: string;
  kerbB: string;
  hills: string;
  foliage: string;
  livery: LiverySpec;
  hud: 'ledger' | 'instrument' | 'neonless' | 'poster';
}

export const THEMES: Record<string, Theme> = {
  tessera: {
    id: 'tessera',
    name: 'Golden Tessera',
    time: 'Late afternoon, 18:10',
    sky: {
      zenith: '#4f7fb0', horizon: '#f3c892', ground: '#b98d63', haze: '#ffd9a3',
      azimuth: 62, height: 15, sunColor: '#ffc37d', sunIntensity: 4.6, sunGlow: 1, clouds: 0.42,
      cloudColor: '#ffe6c8', stars: 0,
    },
    ambient: 0.62, hemiSky: '#bcd0e4', hemiGround: '#8a6a45', hemiIntensity: 0.75,
    fogColor: '#e9c79c', fogDensity: 0.00042, exposure: 0.92, floodlights: false,
    grass: '#6f7a35', grassDry: '#a8934a', asphalt: '#5a5652', gravel: '#cbb089', runoff: '#6f6a66',
    kerbA: '#c4492d', kerbB: '#f4ead8', hills: '#8d8a62', foliage: '#566a34',
    livery: {
      team: 'Tessera', driver: 'MRC', number: '27',
      base: '#f2eadb', second: '#b8432a', accent: '#0f5c5c', dark: '#1d1b1a',
      halo: '#1f1d1c', glove: '#b8432a', sleeve: '#f2eadb', helmet: '#0f5c5c', tyreBand: '#e8b23a',
      gloss: 0.85, pattern: 'tiles',
    },
    hud: 'ledger',
  },
  norrvik: {
    id: 'norrvik',
    name: 'Nordic Overcast',
    time: 'Morning after rain, 09:20',
    sky: {
      zenith: '#8fa0ad', horizon: '#d5dcdf', ground: '#7f8a86', haze: '#e4e9ea',
      azimuth: 120, height: 38, sunColor: '#e9f0f4', sunIntensity: 1.5, sunGlow: 0.25, clouds: 0.95,
      cloudColor: '#f3f6f7', stars: 0,
    },
    ambient: 1.05, hemiSky: '#d6e0e6', hemiGround: '#59635a', hemiIntensity: 1.5,
    fogColor: '#c9d2d5', fogDensity: 0.00105, exposure: 0.92, floodlights: false,
    grass: '#4c6b3b', grassDry: '#6b7a48', asphalt: '#3d4246', gravel: '#9a968c', runoff: '#565c61',
    kerbA: '#1f2a33', kerbB: '#e9eef0', hills: '#5f7268', foliage: '#2f4a36',
    livery: {
      team: 'Norrvik', driver: 'LDH', number: '58',
      base: '#2b3136', second: '#d4e833', accent: '#e9eef0', dark: '#14171a',
      halo: '#d4e833', glove: '#14171a', sleeve: '#2b3136', helmet: '#d4e833', tyreBand: '#e9eef0',
      gloss: 0.25, pattern: 'chevron',
    },
    hud: 'instrument',
  },
  kairos: {
    id: 'kairos',
    name: 'Night Session',
    time: 'Floodlit night, 21:00',
    sky: {
      zenith: '#060812', horizon: '#1d2238', ground: '#0a0c14', haze: '#38324a',
      azimuth: 128, height: 66, sunColor: '#e6ecff', sunIntensity: 3.3, sunGlow: 0, clouds: 0.25,
      cloudColor: '#2a2d44', stars: 1,
    },
    ambient: 0.7, hemiSky: '#a9b6dc', hemiGround: '#6b6470', hemiIntensity: 1.9,
    fogColor: '#1a1d2c', fogDensity: 0.0009, exposure: 1.08, floodlights: true,
    grass: '#3c5a34', grassDry: '#56603a', asphalt: '#54555c', gravel: '#a39378', runoff: '#5f626e',
    kerbA: '#d63b4a', kerbB: '#f3f3f6', hills: '#10131f', foliage: '#1c2b22',
    livery: {
      team: 'Kairos', driver: 'ADE', number: '9',
      base: '#3a1030', second: '#ff6a4d', accent: '#ffd9c2', dark: '#120810',
      halo: '#120810', glove: '#ffd9c2', sleeve: '#3a1030', helmet: '#ff6a4d', tyreBand: '#ff6a4d',
      gloss: 1, pattern: 'fade',
    },
    hud: 'neonless',
  },
  brisa: {
    id: 'brisa',
    name: 'Coastal Midday',
    time: 'Clear noon, 13:00',
    sky: {
      zenith: '#1f6fc0', horizon: '#a9d6ef', ground: '#9fae8c', haze: '#dff2fb',
      azimuth: 205, height: 56, sunColor: '#fff6e4', sunIntensity: 5.0, sunGlow: 0.55, clouds: 0.34,
      cloudColor: '#ffffff', stars: 0,
    },
    ambient: 0.75, hemiSky: '#c4e2f7', hemiGround: '#8c8458', hemiIntensity: 0.9,
    fogColor: '#bfe0f0', fogDensity: 0.00034, exposure: 0.8, floodlights: false,
    grass: '#5a9138', grassDry: '#8fa049', asphalt: '#5f6266', gravel: '#dac8a2', runoff: '#74787c',
    kerbA: '#e2452f', kerbB: '#ffffff', hills: '#7ba06f', foliage: '#3f7a35',
    livery: {
      team: 'Brisa', driver: 'TOR', number: '14',
      base: '#7fd0c0', second: '#fff4dc', accent: '#e8552b', dark: '#20262b',
      halo: '#fff4dc', glove: '#e8552b', sleeve: '#fff4dc', helmet: '#fff4dc', tyreBand: '#e8552b',
      gloss: 0.7, pattern: 'stripes',
    },
    hud: 'poster',
  },
};

export const DEFAULT_THEME = 'tessera';
