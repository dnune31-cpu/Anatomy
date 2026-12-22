import { Game } from './core/game.ts';
import { installDebugHook } from './core/debugHook.ts';
import { PRESETS, type Preset } from './core/settings.ts';
import { loadFonts } from './ui/fonts.ts';

const wanted = new URLSearchParams(location.search).get('preset') as Preset | null;

const boot = document.querySelector<HTMLElement>('#boot')!;
await loadFonts();
// Let the message reach the screen before the heavy work starts.
await new Promise((done) => setTimeout(done, 30));

try {
  begin();
  boot.remove();
} catch (e) {
  boot.textContent = canDraw()
    ? 'The game could not start. Reload the page to try again.'
    : 'This browser cannot show 3D graphics. Turn on hardware acceleration in its settings, or try another browser.';
  throw e;
}

function canDraw(): boolean {
  return document.createElement('canvas').getContext('webgl2') !== null;
}

function begin(): void {
  const game = new Game(
    document.querySelector<HTMLCanvasElement>('#view')!,
    document.querySelector<HTMLElement>('#ui')!,
    wanted && PRESETS.includes(wanted) ? wanted : null,
  );
  installDebugHook(game);
  game.start();
}
