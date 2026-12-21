// Self-hosted, so the game never depends on a font service.
import '@fontsource/saira-extra-condensed/latin-700.css';
import '@fontsource/saira-extra-condensed/latin-800.css';
import '@fontsource/archivo-narrow/latin-400.css';
import '@fontsource/archivo-narrow/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import '@fontsource/big-shoulders-display/latin-500';
import '@fontsource/big-shoulders-display/latin-700';
import '@fontsource/big-shoulders-display/latin-800';

export async function loadFonts(): Promise<void> {
  const need = ['800 40px "Saira Extra Condensed"', '700 40px "Saira Extra Condensed"', '700 20px "Archivo Narrow"', '400 20px "JetBrains Mono"', '700 20px "Big Shoulders Display"'];
  await Promise.race([Promise.all(need.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 2500))]);
}
