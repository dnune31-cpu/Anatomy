# Plan: Vellmare Grand Prix

A browser open-wheel racing game. The player races AI cars from a camera above the driver's helmet. Handling matters most, then the cockpit view, then everything else.

## References

`references/` was not in the repository, on any branch, or among the uploads, so nothing here has been compared with the target images. The game follows the written description of `01-cockpit-hud.png`: helmet camera, halo framing, exposed front tyres, gloved hands on a wheel with a live display, floating line markers, stands and boards. The notes for `02` and `03` were blank templates.

If the images turn up, compare the helmet view and HUD against `01` first. Camera height, distance and angle are in the `camera` section of `src/config.ts`.

## Tools

| Tool | Status | Use |
|---|---|---|
| Vite, TypeScript, Three.js | Working | The game |
| Blender | No Blender tool connected | Procedural geometry in code, as the brief asks for in that case |
| Higgsfield | Connected, nothing spent | Everything in the game is drawn in code. Generated art would need a quote and approval first |
| Obsidian | Not connected | Records go in this file until it is |

## How the code is laid out

| Folder | Holds |
|---|---|
| `src/config.ts` | Every tuning value, and the slider range for each |
| `src/physics/` | Car, tyre curve, grip envelope, line-following driver |
| `src/track/` | Circuit points, spline, racing line, kerbs, run-off, walls, DRS zones |
| `src/race/` | Teams, AI racers, race control, Time Trial, ghost, saved records |
| `src/render/` | Car, track and scenery, sky and light, cameras, mirrors, smoke and sparks |
| `src/audio/` | Synthesised sounds, the mix, and what each sound listens to in the car |
| `src/ui/` | HUD, menus, tuning panel |
| `src/core/` | Game loop, input, settings, lap timer, adaptive resolution, `window.__game` |
| `tools/` | Handling measurements, headless races, track plot, browser checks |

Rules that keep it honest:

- `src/track/circuit.ts` is the only description of the circuit. Road, kerbs, walls, racing line, DRS zones, stands and boards are all derived from it.
- AI cars use the same `Car` class and the same inputs as the player. No grip bonuses and no rubber-banding.
- Physics runs at 120 Hz with four sub-steps, and the renderer interpolates between steps.

## Targets

| Measure | Target | Measured |
|---|---|---|
| 0 to 100 km/h | 2.6 s | 2.61 s |
| Top speed | 330 km/h | 329 km/h, or 350 km/h with DRS and ERS together |
| Peak braking | near 5 g at high speed | 5.07 g from 320 km/h |
| Cornering | far more grip when fast | 1.8 g at 70 km/h, 3.9 g at 280 km/h |
| Circuit length | 4 to 5 km | 4.71 km, 27 m of elevation change |
| Frame rate | 60 fps at 1080p | Reported smooth on the owner's laptop at medium. No figure recorded yet |

Run `npm run measure` for the handling numbers and `npm run verify` for the browser checks.

## Stages

- [x] **a. One car with finished handling.** Physics, assists, keyboard and gamepad input, circuit, tuning panel, debug hook.
- [x] **Visual direction.** Four were shown. Golden Tessera was picked: late afternoon light, ivory and terracotta mosaic liveries, a HUD like printed timing sheets.
- [x] **b. Cockpit view, cameras and HUD.** Live mirrors, four cameras, live wheel display, final HUD layout.
- [x] **c. Laps, timing and Time Trial.** Sectors, delta, track limits, saved best times, ghost.
- [x] **d. AI and race flow.** Nine rivals, three difficulty levels, overtaking and defending, slipstream, car contact, menu, team select, grid, five lights, jump starts, results.
- [x] **e. Final art, light, effects and audio.** Sculpted hands and overalls, baked shading, trees, grass, crowd, smoke, sparks, dust, skid marks, bloom, and all sound synthesised with the Web Audio API.
- [x] **f. Performance and polish.** Simpler distant cars and crowds, merged track meshes, adaptive resolution, loading and error messages, full race checks.

## Handling feedback

Turning felt stiff on the first drive. Grip was not the cause: the car already used all of it. Keyboard steering now builds faster, unwinds twice as fast when the opposite key is pressed, and the view leans further into corners. The owner says it feels right. With the steering assist off the calmer timing stays, because a quick flick would spin the car.

## Still open

- **A frame rate figure.** Medium was reported smooth on a real laptop, without a number or a resolution. "Hold 60 fps" may have lowered the resolution to get there; the pause menu shows both. The build machine only has software rendering, at about 1 frame per second. Draw cost at 1080p in a full race is about 330 draw calls and 0.5 million triangles on low, 540 and 1.0 million on medium, 680 and 1.5 million on high.
- **Reference images.** See above.
- **Sound by ear.** Pitch, level and clipping were checked by measurement. Nobody has listened to the mix yet. Levels are in the `audio` section of `src/config.ts`.
- **Obsidian.** Not connected, so this file is the record.
