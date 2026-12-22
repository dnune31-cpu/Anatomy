import { Game } from './core/game.ts';
import { installDebugHook } from './core/debugHook.ts';
import { PRESETS, type Preset } from './core/settings.ts';
import { loadFonts } from './ui/fonts.ts';

const wanted = new URLSearchParams(location.search).get('preset') as Preset | null;

await loadFonts();
const game = new Game(
  document.querySelector<HTMLCanvasElement>('#view')!,
  document.querySelector<HTMLElement>('#ui')!,
  wanted && PRESETS.includes(wanted) ? wanted : null,
);
installDebugHook(game);
game.start();
