# Vellmare GP

An open-wheel racing game for the desktop browser, built with Vite, TypeScript and Three.js. It is at stage (a): one car on the circuit, ready for a handling test. See [PLAN.md](PLAN.md) for what comes next.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`.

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
| Esc | Pause and assists |

A standard gamepad works too: triggers for the pedals, left stick to steer, bumpers to shift.

## Tune it

Every tuning value lives in `src/config.ts`. The F2 panel changes them live and remembers them in the browser. "Copy changed values" puts your changes on the clipboard.

To change the circuit, edit the points in `src/track/circuit.ts`. Everything else is generated from them.

## Check it

| Command | What it does |
|---|---|
| `npm run measure` | Runs the physics without a browser: acceleration, braking, cornering, laps with each assist off |
| `npm run verify` | Plays the game in a real browser through key presses and `window.__game`. Needs Playwright |
| `npm run track:plot track.svg` | Draws the circuit |
