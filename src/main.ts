import { Game } from './core/game.ts';
import { installDebugHook } from './core/debugHook.ts';
import { DEFAULT_THEME, THEMES } from './render/themes.ts';
import { loadFonts } from './ui/fonts.ts';
import type { Preset } from './ui/shell.ts';

const params = new URLSearchParams(location.search);

function savedPreset(): Preset {
  const p = params.get('preset');
  if (p === 'low' || p === 'medium' || p === 'high') return p;
  try {
    const s = localStorage.getItem('openwheel.preset');
    if (s === 'low' || s === 'medium' || s === 'high') return s;
  } catch {
    // Fall through to the default.
  }
  return 'medium';
}

await loadFonts();
const theme = THEMES[params.get('theme') ?? ''] ?? THEMES[DEFAULT_THEME];
const game = new Game(
  document.querySelector<HTMLCanvasElement>('#view')!,
  document.querySelector<HTMLElement>('#ui')!,
  theme,
  savedPreset(),
);
installDebugHook(game);
if (params.has('board')) (await import('./directions.ts')).pose(game);
game.start();
