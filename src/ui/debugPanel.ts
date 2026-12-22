import GUI from 'lil-gui';
import { CONFIG, TUNING_RANGES } from '../config.ts';

const KEY = 'openwheel.tuning.v1';

function resolve(path: string): [Record<string, unknown>, string] {
  const parts = path.split('.');
  const last = parts.pop()!;
  let o = CONFIG as unknown as Record<string, unknown>;
  for (const p of parts) o = o[p] as Record<string, unknown>;
  return [o, last];
}

const DEFAULTS: Record<string, number> = {};
for (const path of Object.keys(TUNING_RANGES)) {
  const [o, k] = resolve(path);
  DEFAULTS[path] = o[k] as number;
}

/** Values changed from the defaults in config.ts. */
export function changedTuning(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const path of Object.keys(TUNING_RANGES)) {
    const [o, k] = resolve(path);
    if (o[k] !== DEFAULTS[path]) out[path] = o[k] as number;
  }
  return out;
}

export function loadTuning(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>;
    for (const [path, v] of Object.entries(saved)) {
      if (!(path in TUNING_RANGES) || typeof v !== 'number') continue;
      const [o, k] = resolve(path);
      o[k] = v;
    }
  } catch {
    // No storage available: run on the defaults.
  }
}

export function createDebugPanel(onChange: () => void): GUI {
  const gui = new GUI({ title: 'Tuning', width: 330 });
  gui.domElement.style.setProperty('--font-size', '12px');
  const folders = new Map<string, GUI>();
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(changedTuning()));
    } catch {
      // Ignore: changes still apply for this session.
    }
  };
  for (const [path, [min, max, step]] of Object.entries(TUNING_RANGES)) {
    const group = path.split('.')[0];
    let f = folders.get(group);
    if (!f) {
      f = gui.addFolder(group);
      f.close();
      folders.set(group, f);
    }
    const [o, k] = resolve(path);
    f.add(o, k, min, max, step).name(path.split('.').slice(1).join('.')).onChange(() => {
      save();
      onChange();
    });
  }
  const actions = {
    copyChanges: () => {
      const text = JSON.stringify(changedTuning(), null, 2);
      navigator.clipboard?.writeText(text).catch(() => {});
      console.info('[tuning] changed values\n' + text);
    },
    resetAll: () => {
      for (const [path, v] of Object.entries(DEFAULTS)) {
        const [o, k] = resolve(path);
        o[k] = v;
      }
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      save();
      onChange();
    },
  };
  gui.add(actions, 'copyChanges').name('Copy changed values');
  gui.add(actions, 'resetAll').name('Reset to defaults');
  gui.hide();
  return gui;
}
