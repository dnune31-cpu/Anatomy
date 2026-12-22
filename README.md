# Vellmare Grand Prix

An open-wheel racing game for the desktop browser, built with Vite, TypeScript and Three.js. Race nine AI cars over five laps, or chase the ghost of your best lap in Time Trial. Teams, drivers, sponsors and the circuit are invented. [PLAN.md](PLAN.md) records how it was built and what is still open.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`. `npm run build:single` writes the whole game as one HTML file to `dist-single/`.

## Controls

| Key | Action |
|---|---|
| WASD or arrows | Drive |
| Q, E | Shift down, shift up |
| Space | DRS, in a marked zone |
| Shift | ERS boost |
| C | Camera |
| R | Reset to track |
| L | Racing line |
| P | Autopilot |
| F2 | Tuning panel |
| Esc | Pause, settings and assists |

A standard gamepad works too: triggers for the pedals, left stick to steer, bumpers to shift.

## Graphics and speed

Settings has three presets: low, medium and high. High adds bloom, larger shadows, more grass and mirrors that redraw every frame. "Hold 60 fps" lowers the resolution when frames run long. The pause menu shows the average frame rate of the session.

## Tune it

Every tuning value lives in `src/config.ts`. The F2 panel changes them live and remembers them in the browser. "Copy changed values" puts your changes on the clipboard.

To change the circuit, edit the points in `src/track/circuit.ts`. Everything else is generated from them.

## Check it

| Command | What it does |
|---|---|
| `npm run race -- level=hard seeds=3` | Runs whole races without a browser and reports passes, contacts, off-track time and gaps |
| `npm run measure` | Runs the physics without a browser: acceleration, braking, cornering, laps with each assist off |
| `npm run verify` | Plays the game in a real browser through key presses and `window.__game`. Needs Playwright |
| `npm run track:plot track.svg` | Draws the circuit |
