/**
 * Dresses a frozen frame for the art direction boards: rivals on track, a full leaderboard
 * and sample timing. Sample data only. Open with ?board&theme=tessera.
 */
import type { Game } from './core/game.ts';
import { Car } from './physics/car.ts';
import { LineDriver } from './physics/driver.ts';
import { CarModel } from './render/carModel.ts';
import type { LiverySpec } from './render/themes.ts';

const RIVALS: Pick<LiverySpec, 'team' | 'driver' | 'number' | 'base' | 'second' | 'accent' | 'dark' | 'pattern'>[] = [
  { team: 'Corvane', driver: 'VAS', number: '3', base: '#1d3f8f', second: '#f2c23c', accent: '#ffffff', dark: '#0c1a3d', pattern: 'chevron' },
  { team: 'Halden', driver: 'IRI', number: '71', base: '#e9e7e1', second: '#d0402c', accent: '#1f2326', dark: '#1f2326', pattern: 'stripes' },
  { team: 'Sable', driver: 'OKO', number: '46', base: '#23262b', second: '#c79a4b', accent: '#efe9da', dark: '#0e0f11', pattern: 'fade' },
];

export function pose(game: Game): void {
  const l = game.theme.livery;
  const rows: [string, string, string][] = [
    ['VAS', '#3d6fe0', 'Interval'], ['IRI', '#d0402c', '+1.482'], ['OKO', '#c79a4b', '+0.731'], [l.driver, l.second, '+0.864'],
    ['BRE', '#58a55c', '+0.612'], ['NAK', '#d98ec0', '+2.205'], ['FEN', '#3d6fe0', '+0.948'], ['DLU', '#d0402c', '+1.377'],
    ['QUI', '#c79a4b', '+3.016'], ['ZAM', '#58a55c', '+0.589'],
  ];
  game.hudData = () => ({
    lapLabel: '3/5',
    board: rows.map(([code, color, gap], i) => ({ position: i + 1, code, color, gap, player: i === 3 })),
    current: 78.412,
    best: 83.671,
    last: 84.026,
    valid: true,
    sectors: [{ time: 27.318, state: 'best' }, { time: 28.904, state: 'slow' }, { time: 22.19, state: 'live' }],
    delta: -0.214,
  });
  for (const r of RIVALS) {
    const spec: LiverySpec = {
      ...l, ...r, halo: r.dark, glove: r.accent, sleeve: r.base, helmet: r.second, tyreBand: l.tyreBand,
    };
    const car = new Car(game.track);
    const model = new CarModel(spec);
    game.extras.push({ car, model, driver: new LineDriver(game.track) });
    game.scene.add(model.root);
  }
  game.shell.show(false);

  // Freeze a pack on the main straight: settle the physics briefly, then hold.
  const L = game.track.length;
  const place = (car: Car, s0: number, d: number, v: number) => {
    car.placeOnTrack(s0, d, v);
    car.inputs.throttle = 1;
    car.inputs.ers = car === game.player;
    car.drsEligible = false;
    for (let i = 0; i < 24; i++) car.step(1 / 120);
  };
  place(game.player, L - 92, 2.7, 71);
  const at: [number, number][] = [[17, -2.4], [34, 3.6], [60, -0.8]];
  game.extras.forEach((e, i) => place(e.car, L - 92 + at[i][0], at[i][1], 71.5));
  game.player.drsZone = 1;
  game.player.steerAngle = -0.035;
  game.player.step(1 / 480);
  game.paused = true;
}
