import type { Settings } from '../core/settings.ts';
import { PRESETS } from '../core/settings.ts';
import { formatTime } from '../core/lapTimer.ts';
import { load, save } from '../core/storage.ts';
import { LEVELS, type Level } from '../race/racer.ts';
import type { Records } from '../race/records.ts';
import { TEAMS } from '../race/teams.ts';
import type { Track } from '../track/track.ts';
import './menu.css';

export type Screen = 'home' | 'entry' | 'settings' | 'pause' | 'results';
export type Mode = 'race' | 'trial';

export interface ResultRow {
  place: number;
  name: string;
  code: string;
  team: string;
  color: string;
  grid: number;
  time: string;
  running: boolean;
  best: number | null;
  fastest: boolean;
  penalty: number;
  player: boolean;
}

/** What the player picked on the entry sheet. */
export interface EntryForm {
  team: number;
  driver: number;
  level: Level;
  start: 'front' | 'middle' | 'back';
}

export interface MenuHost {
  track: Track;
  records: Records;
  settings: Settings;
  onSettings(presetChanged: boolean): void;
  onPreview(form: EntryForm): void;
  onStart(mode: Mode, form: EntryForm): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onTuning(): void;
  results(): { rows: ResultRow[]; laps: number; done: boolean };
}

const KEYS: [string, string][] = [
  ['W A S D or arrows', 'Drive'], ['Q / E', 'Shift down / up'], ['Space', 'DRS in a zone'], ['Shift', 'ERS boost'],
  ['C', 'Camera'], ['R', 'Reset to track'], ['L', 'Racing line'], ['P', 'Autopilot'], ['F2', 'Tuning panel'], ['Esc', 'Pause'],
];
const STARTS: EntryForm['start'][] = ['front', 'middle', 'back'];
const START_LABEL = { front: 'Pole', middle: '6th', back: 'Last' };
const LEVEL_NOTE: Record<Level, string> = {
  easy: 'Rivals leave a lot of grip unused.',
  medium: 'A clean lap keeps you with them.',
  hard: 'Close to the limit in every corner, and they defend.',
};
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Every sheet outside the driving: home, entry, settings, pause and results. */
export class Menu {
  readonly root = document.createElement('div');
  readonly form: EntryForm;
  mode: Mode = 'race';
  screen: Screen = 'home';
  /** Measured frame rate, shown in the pause menu. */
  frameRate = '';
  private readonly o: MenuHost;
  private back: Screen = 'home';
  private readonly map: string;
  private resultsKey = '';

  constructor(parent: HTMLElement, o: MenuHost) {
    this.o = o;
    const f = load<Partial<EntryForm>>('entry.v1', {});
    this.form = {
      team: TEAMS[f.team ?? 0] ? (f.team ?? 0) : 0, driver: f.driver === 1 ? 1 : 0,
      level: LEVELS.includes(f.level as Level) ? f.level! : 'medium', start: STARTS.includes(f.start as 'front') ? f.start! : 'middle',
    };
    this.map = circuitMap(o.track);
    this.root.className = 'menu';
    this.root.hidden = true;
    parent.append(this.root);
    this.root.addEventListener('click', (e) => this.click(e));
    this.root.addEventListener('change', (e) => this.change(e));
    this.root.addEventListener('input', (e) => {
      if ((e.target as HTMLInputElement).id === 'volume') this.change(e);
    });
    this.root.addEventListener('keydown', (e) => this.key(e));
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(screen: Screen): void {
    if (screen === 'settings') this.back = this.screen;
    this.screen = screen;
    this.root.hidden = false;
    this.root.dataset.screen = screen;
    this.resultsKey = '';
    this.draw();
    this.root.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
  }

  hide(): void {
    this.root.hidden = true;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Escape from the game loop. Returns true when the menu dealt with it. */
  escape(): boolean {
    if (!this.open) return false;
    if (this.screen === 'settings') this.show(this.back);
    else if (this.screen === 'entry') this.show('home');
    else if (this.screen === 'pause') this.o.onResume();
    return true;
  }

  /** Gamepad and arrow-key movement between controls. */
  move(step: number): void {
    const all = [...this.root.querySelectorAll<HTMLElement>('button, input, select')].filter((e) => !(e as HTMLButtonElement).disabled);
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + step + all.length) % all.length]?.focus();
  }

  press(): void {
    (document.activeElement as HTMLElement | null)?.click?.();
  }

  /** Keep the results sheet up to date while cars are still coming in. */
  tick(): void {
    if (!this.open || this.screen !== 'results') return;
    const { rows, done } = this.o.results();
    const key = rows.map((r) => r.code + r.time + r.best).join() + done;
    if (key === this.resultsKey) return;
    this.resultsKey = key;
    const body = this.root.querySelector('tbody');
    if (body) body.innerHTML = this.rows(rows);
    const note = this.root.querySelector('.note');
    if (note) note.textContent = this.resultNote(rows, done);
  }

  private key(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    const vertical = e.code === 'ArrowDown' ? 1 : e.code === 'ArrowUp' ? -1 : 0;
    const sideways = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
    if (t.matches('select') && vertical) return;
    if (t.matches('input[type=range]') && sideways) return;
    if (!vertical && !sideways) return;
    e.preventDefault();
    this.move(vertical || sideways);
  }

  private click(e: Event): void {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!b) return;
    const { o, form } = this;
    const [act, value = ''] = b.dataset.act!.split(':');
    const redraw = () => {
      save('entry.v1', form);
      const top = this.root.querySelector('.sheet')?.scrollTop ?? 0;
      this.draw();
      this.root.querySelector('.sheet')!.scrollTop = top;
      this.root.querySelector<HTMLElement>(`[data-act="${b.dataset.act}"]`)?.focus({ preventScroll: true });
    };
    switch (act) {
      case 'mode':
        this.mode = value as Mode;
        this.show('entry');
        o.onPreview(form);
        break;
      case 'team':
        form.team = Number(value);
        redraw();
        o.onPreview(form);
        break;
      case 'driver':
        form.driver = Number(value);
        redraw();
        o.onPreview(form);
        break;
      case 'level':
        form.level = value as Level;
        redraw();
        break;
      case 'start':
        form.start = value as EntryForm['start'];
        redraw();
        break;
      case 'go': o.onStart(this.mode, form); break;
      case 'home': this.show('home'); break;
      case 'settings': this.show('settings'); break;
      case 'back': this.show(this.back); break;
      case 'resume': o.onResume(); break;
      case 'restart': o.onRestart(); break;
      case 'quit': o.onQuit(); break;
      case 'tuning': o.onTuning(); break;
    }
  }

  private change(e: Event): void {
    const t = e.target as HTMLInputElement;
    const s = this.o.settings;
    if (t.id === 'preset') s.preset = t.value as Settings['preset'];
    else if (t.id === 'volume') s.volume = Number(t.value);
    else if (t.id === 'racingLine') s.racingLine = t.checked;
    else if (t.id === 'shake') s.shake = t.checked;
    else if (t.id === 'adaptive') s.adaptive = t.checked;
    else if (t.id in s.assists) s.assists[t.id as keyof Settings['assists']] = t.checked;
    this.o.onSettings(t.id === 'preset');
  }

  private draw(): void {
    const body = { home: () => this.home(), entry: () => this.entry(), settings: () => this.settings(), pause: () => this.pause(), results: () => this.results() }[this.screen]();
    this.root.innerHTML = `<div class="sheet" role="dialog" aria-label="${cap(this.screen)}"><div class="mosaic" aria-hidden="true"></div>${body}</div>`;
  }

  private home(): string {
    const { track, records } = this.o;
    const best = (m: string) => (records.time(m) === null ? 'No lap yet' : `Best ${formatTime(records.time(m))}`);
    const coarse = matchMedia('(pointer: coarse)').matches ? '<p class="warn">You need a keyboard or a gamepad to drive.</p>' : '';
    return `<header class="mast"><h1>Vellmare<br>Grand Prix</h1></header>
      ${coarse}
      <nav class="lines">
        <button data-act="mode:race" data-first><b>Race</b><span>5 laps, 9 rivals</span></button>
        <button data-act="mode:trial"><b>Time Trial</b><span>${best('trial')}</span></button>
        <button data-act="settings"><b>Settings and controls</b><span>${cap(this.o.settings.preset)} graphics</span></button>
      </nav>
      <figure class="circuit">${this.map}
        <figcaption><b>${track.def.name}</b><span>${(track.length / 1000).toFixed(2)} km, ${track.corners.length} corners, ${track.drsZones.length} DRS zones</span></figcaption>
      </figure>`;
  }

  private entry(): string {
    const { form } = this;
    const team = TEAMS[form.team];
    const race = this.mode === 'race';
    const pick = (act: string, value: string, label: string, on: boolean) =>
      `<button data-act="${act}:${value}" aria-pressed="${on}">${label}</button>`;
    return `<header class="mast small"><h1>${race ? 'Race entry' : 'Time Trial'}</h1></header>
      <h2>Team</h2>
      <div class="teams">${TEAMS.map((t, i) => `<button data-act="team:${i}" aria-pressed="${i === form.team}" ${i === form.team ? 'data-first' : ''}>
        <i style="--a:${t.livery.base};--b:${t.livery.second};--c:${t.livery.accent}"></i><b>${t.name}</b><span>${t.about}</span></button>`).join('')}</div>
      <h2>Driver</h2>
      <div class="pick two">${team.drivers.map((d, i) => pick('driver', String(i), `<em>${d.number}</em>${d.name}`, i === form.driver)).join('')}</div>
      ${race ? `<h2>Rivals</h2><div class="pick three">${LEVELS.map((l) => pick('level', l, cap(l), l === form.level)).join('')}</div>
      <p class="hint">${LEVEL_NOTE[form.level]}</p>
      <h2>Grid position</h2><div class="pick three">${STARTS.map((s) => pick('start', s, START_LABEL[s], s === form.start)).join('')}</div>`
        : '<p class="hint">One car, a full battery at the start and DRS in every zone. Your best lap drives with you as a ghost.</p>'}
      <footer><button class="go" data-act="go">${race ? 'Go to the grid' : 'Start lap'}</button><button data-act="home">Back</button></footer>`;
  }

  private settings(): string {
    const s = this.o.settings;
    const check = (id: string, label: string, on: boolean, first = false) =>
      `<label><span>${label}</span><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${first ? 'data-first' : ''}></label>`;
    return `<header class="mast small"><h1>Settings</h1></header>
      <h2>Driving assists</h2>
      <div class="switches">
        ${check('tractionControl', 'Traction control', s.assists.tractionControl, true)}
        ${check('abs', 'ABS', s.assists.abs)}
        ${check('steering', 'Steering assist', s.assists.steering)}
        ${check('automaticGears', 'Automatic gears', s.assists.automaticGears)}
        ${check('racingLine', 'Racing line', s.racingLine)}
        ${check('shake', 'Camera shake', s.shake)}
      </div>
      <h2>Picture and sound</h2>
      <div class="switches">
        <label><span>Graphics</span><select id="preset">${PRESETS.map((p) => `<option value="${p}" ${p === s.preset ? 'selected' : ''}>${cap(p)}</option>`).join('')}</select></label>
        ${check('adaptive', 'Hold 60 fps', s.adaptive)}
        <label><span>Volume</span><input type="range" id="volume" min="0" max="1" step="0.05" value="${s.volume}"></label>
      </div>
      <h2>Controls</h2>
      <dl class="keys">${KEYS.map(([k, v]) => `<div><dt>${v}</dt><dd>${k}</dd></div>`).join('')}</dl>
      <p class="hint">Gamepad: triggers for throttle and brake, left stick to steer, A for DRS, B for ERS, bumpers to shift, Y for camera, View to reset, Menu to pause.</p>
      <footer><button class="go" data-act="back">Done</button></footer>`;
  }

  private pause(): string {
    return `<header class="mast small"><h1>Paused</h1></header>
      <nav class="lines">
        <button data-act="resume" data-first><b>Resume</b></button>
        <button data-act="restart"><b>Restart</b></button>
        <button data-act="settings"><b>Settings and controls</b></button>
        <button data-act="tuning"><b>Tuning panel</b></button>
        <button data-act="quit"><b>Leave for the menu</b></button>
      </nav>
      ${this.frameRate ? `<p class="hint">${this.frameRate}</p>` : ''}`;
  }

  private rows(rows: ResultRow[]): string {
    return rows.map((r) => {
      const moved = r.grid - r.place;
      return `<tr class="${r.player ? 'you' : ''}"><td>${r.place}</td><td><i style="--team:${r.color}"></i>${r.name}</td><td class="wide">${r.team}</td>
        <td class="wide">${r.grid}<small>${moved > 0 ? `▲${moved}` : moved < 0 ? `▼${-moved}` : ''}</small></td>
        <td>${r.best === null ? '' : formatTime(r.best)}${r.fastest ? '<small class="fast">Fastest</small>' : ''}</td>
        <td>${r.running ? 'On track' : r.time}${r.penalty ? `<small>incl. ${r.penalty} s</small>` : ''}</td></tr>`;
    }).join('');
  }

  private resultNote(rows: ResultRow[], done: boolean): string {
    if (!done) return `${rows.filter((r) => r.running).length} still on track. Positions can change with penalties.`;
    return 'Final classification.';
  }

  private results(): string {
    const { rows, laps, done } = this.o.results();
    const me = rows.find((r) => r.player);
    return `<header class="mast small"><h1>${me ? `You finished ${ordinal(me.place)}` : 'Results'}</h1><p>${laps} laps, ${this.o.track.def.name}</p></header>
      <div class="scroll"><table><thead><tr><th></th><th>Driver</th><th class="wide">Team</th><th class="wide">Grid</th><th>Best lap</th><th>Time</th></tr></thead>
      <tbody>${this.rows(rows)}</tbody></table></div>
      <p class="hint note">${this.resultNote(rows, done)}</p>
      <footer><button class="go" data-act="restart" data-first>Race again</button><button data-act="quit">Main menu</button></footer>`;
  }
}

export const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

/** The circuit from above, drawn from the same spline as the road. */
function circuitMap(track: Track): string {
  const { cl } = track;
  const xs = [...cl.x];
  const zs = [...cl.z];
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...zs) - z0;
  const pad = 70;
  const pt = (i: number) => `${(cl.x[i % cl.n] - x0 + pad).toFixed(0)} ${(cl.z[i % cl.n] - z0 + pad).toFixed(0)}`;
  const path = (a: number, b: number, step = 6) => {
    const p: string[] = [];
    for (let i = a; i <= b; i += step) p.push(pt(i));
    return `M${p.join('L')}`;
  };
  const zones = track.drsZones.map((z) => {
    const a = track.indexAt(z.start);
    let b = track.indexAt(z.end);
    if (b < a) b += cl.n;
    return `<path class="zone" d="${path(a, b)}"/>`;
  }).join('');
  const nx = Math.cos(cl.heading[0]) * 42;
  const nz = -Math.sin(cl.heading[0]) * 42;
  const sx = cl.x[0] - x0 + pad;
  const sz = cl.z[0] - z0 + pad;
  return `<svg viewBox="0 0 ${(w + pad * 2).toFixed(0)} ${(h + pad * 2).toFixed(0)}" role="img" aria-label="Map of the circuit">
    <path class="road" d="${path(0, cl.n - 1)}Z"/>${zones}<path class="start" d="M${sx - nx} ${sz - nz}L${sx + nx} ${sz + nz}"/></svg>`;
}
