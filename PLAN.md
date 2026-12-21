# Plan: Vellmare GP

A browser open-wheel racing game. The player races AI cars from a camera above the driver's helmet. Handling matters most, then the cockpit view, then everything else.

## References

`references/` was not in the repository, on any branch, or among the uploads, so nothing here has been compared with the target images yet. Stage (a) follows the written description of `01-cockpit-hud.png`: helmet camera, halo framing, exposed front tyres, gloved hands on a wheel with a live display, floating line markers, stands and boards. The notes for `02` and `03` were still blank templates.

Once the images are in, the first job is to compare the helmet view and HUD against `01` and correct the framing.

## Tools

| Tool | Status | Use |
|---|---|---|
| Vite, TypeScript, Three.js | Working | The game |
| Blender | No Blender tool connected | Procedural geometry in code. The hosted Blender in Higgsfield is an option for stage (e) |
| Higgsfield | Connected, nothing spent | Sky, boards, liveries, menu art, effect textures. Cost is quoted and approved first |
| Obsidian | Not connected | Records go in this file until it is |

## How the code is laid out

| Folder | Holds |
|---|---|
| `src/config.ts` | Every tuning value, and the slider range for each |
| `src/physics/` | Car, tyre curve, grip envelope, line-following driver |
| `src/track/` | Circuit points, spline, racing line, kerbs, run-off, walls, DRS zones |
| `src/render/` | Car model, track and scenery meshes, sky and light, cameras, line markers |
| `src/ui/` | HUD, menus, tuning panel |
| `src/core/` | Game loop, input, lap timer, `window.__game` |
| `tools/` | Handling measurements, track plot, browser checks |

Rules that keep it honest:

- `src/track/circuit.ts` is the only description of the circuit. Road, kerbs, walls, racing line, DRS zones, stands and boards are all derived from it.
- AI cars use the same `Car` class and the same inputs as the player. No grip bonuses and no rubber-banding.
- Physics runs at 120 Hz with four sub-steps, and the renderer interpolates between steps.

## Targets

| Measure | Target | Stage (a) |
|---|---|---|
| 0 to 100 km/h | 2.6 s | 2.61 s |
| Top speed | 330 km/h | 329 km/h, or 350 km/h with DRS and ERS together |
| Peak braking | near 5 g at high speed | 5.07 g from 320 km/h |
| Cornering | far more grip when fast | 1.8 g at 70 km/h, 3.9 g at 280 km/h |
| Circuit length | 4 to 5 km | 4.71 km, 27 m of elevation change |
| Frame rate | 60 fps at 1080p | Not measured. The build machine has no graphics card |

Run `npm run measure` for the handling numbers and `npm run verify` for the browser checks.

## Stages

- [x] **a. One car with finished handling.** Physics, assists, keyboard and gamepad input, circuit, placeholder art, tuning panel, debug hook.
- [ ] **Stop.** Handling feedback, and a choice of visual direction.
- [ ] **b. Cockpit view, cameras and HUD.** Match reference 01. Live mirrors, all four cameras finished, final HUD layout.
- [ ] **c. Laps, timing and Time Trial.** Sectors, delta, track limits, saved best times, ghost.
- [ ] **d. AI and race flow.** Nine rivals, three difficulty levels, overtaking and defending, slipstream, car contact, menu, team select, grid, five lights, jump starts, results.
- [ ] **e. Final art, light, effects and audio.** Chosen direction, final car model, smoke, sparks and dust, Web Audio engine and surroundings.
- [ ] **f. Performance and polish.** Measure on real hardware, tune the presets, full race tests.

## Visual directions

All four are built into the engine and can be loaded with `?theme=`:

| Direction | `theme` | Time of day | HUD |
|---|---|---|---|
| Golden Tessera | `tessera` | Late afternoon | Printed timing sheets |
| Nordic Overcast | `norrvik` | Morning after rain | Thin instrument lines |
| Night Session | `kairos` | Floodlit night | Round rev counter and slabs |
| Coastal Midday | `brisa` | Clear noon | Race programme blocks |

Add `&board` to see the posed comparison view with sample race data. Livery, HUD and time of day are independent, so they can be mixed.
