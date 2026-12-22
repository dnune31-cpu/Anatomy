/** Light and colour of the place, and what a team's paint is made of. */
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
}

/** Golden Tessera: low evening sun, ivory and terracotta. */
export const THEME: Theme = {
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
};
