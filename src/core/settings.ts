import { CONFIG } from '../config.ts';
import type { CarAssists } from '../physics/car.ts';
import { load, save } from './storage.ts';

export type Preset = 'low' | 'medium' | 'high';
export const PRESETS: Preset[] = ['low', 'medium', 'high'];

export interface Settings {
  preset: Preset;
  assists: CarAssists;
  racingLine: boolean;
  shake: boolean;
  /** Draw fewer pixels when that is what it takes to hold 60 frames a second. */
  adaptive: boolean;
  /** 0 to 1. */
  volume: number;
}

const DEFAULTS: Settings = {
  preset: 'medium',
  assists: { tractionControl: true, abs: true, steering: true, automaticGears: true },
  racingLine: true,
  shake: true,
  adaptive: true,
  volume: 0.7,
};

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>('settings.v1', {});
  const out = { ...DEFAULTS, ...s, assists: { ...DEFAULTS.assists, ...s.assists } };
  if (!PRESETS.includes(out.preset)) out.preset = DEFAULTS.preset;
  return out;
}

export function saveSettings(s: Settings): void {
  save('settings.v1', s);
}

/** Copy the switches the simulation reads into place. */
export function applySettings(s: Settings, assists: CarAssists): void {
  Object.assign(assists, s.assists);
  CONFIG.assists.racingLine = s.racingLine;
  CONFIG.camera.shake = s.shake;
}
