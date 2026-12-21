import { CONFIG } from '../config.ts';
import type { CarAssists } from '../physics/car.ts';
import './shell.css';

export type Preset = 'low' | 'medium' | 'high';

export interface ShellOptions {
  assists: CarAssists;
  onStart(): void;
  onResume(): void;
  onRestart(): void;
  onPreset(p: Preset): void;
  onTuning(): void;
  preset: Preset;
}

const KEYS: [string, string][] = [
  ['W A S D or arrows', 'Drive'], ['Q / E', 'Shift down / up'], ['Space', 'DRS in a zone'], ['Shift', 'ERS boost'],
  ['C', 'Camera'], ['R', 'Reset to track'], ['L', 'Racing line'], ['P', 'Autopilot'], ['F2', 'Tuning panel'], ['Esc', 'Pause'],
];

/** Start card and pause menu for the handling build. */
export class Shell {
  private readonly root = document.createElement('div');
  private started = false;
  /** Measured frame rate, shown in the pause menu. */
  frameRate = '';
  private readonly o: ShellOptions;

  constructor(parent: HTMLElement, o: ShellOptions) {
    this.o = o;
    this.root.className = 'shell';
    parent.append(this.root);
    this.render();
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(on: boolean): void {
    this.root.hidden = !on;
    if (on) {
      this.render();
      this.root.querySelector<HTMLButtonElement>('.go')?.focus();
    } else {
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }

  private render(): void {
    const a = this.o.assists;
    const check = (id: string, label: string, on: boolean) =>
      `<label><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
    this.root.innerHTML = `<div class="card" role="dialog" aria-label="${this.started ? 'Paused' : 'Handling test'}">
      <h1>${this.started ? 'Paused' : 'Vellmare handling test'}</h1>
      <div class="body">
        ${this.started ? '' : '<p>One car, one 4.7 km lap. Steering builds while you hold the key, so tap for small corrections and hold for full lock.</p>'}
        ${matchMedia('(pointer: coarse)').matches ? '<p><b>You need a keyboard or a gamepad to drive.</b></p>' : ''}
        <dl class="keys">${KEYS.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <div class="toggles">
          ${check('tractionControl', 'Traction control', a.tractionControl)}
          ${check('abs', 'ABS', a.abs)}
          ${check('steering', 'Steering assist', a.steering)}
          ${check('automaticGears', 'Automatic gears', a.automaticGears)}
          ${check('racingLine', 'Racing line', CONFIG.assists.racingLine)}
          ${check('shake', 'Camera shake', CONFIG.camera.shake)}
        </div>
        <div class="row">
          <button class="go" id="go">${this.started ? 'Resume' : 'Drive'}</button>
          ${this.started ? '<button id="restart">Restart lap</button><button id="tuning">Tuning</button>' : ''}
          <label class="row">Graphics <select id="preset">${(['low', 'medium', 'high'] as const).map((p) => `<option value="${p}" ${p === this.o.preset ? 'selected' : ''}>${p[0].toUpperCase()}${p.slice(1)}</option>`).join('')}</select></label>
        </div>
        ${this.started && this.frameRate ? `<p>${this.frameRate}</p>` : ''}
      </div></div>`;
    const on = (id: string, ev: string, f: (e: Event) => void) => this.root.querySelector(`#${id}`)?.addEventListener(ev, f);
    for (const k of ['tractionControl', 'abs', 'steering', 'automaticGears'] as const) {
      on(k, 'change', (e) => (a[k] = (e.target as HTMLInputElement).checked));
    }
    on('racingLine', 'change', (e) => (CONFIG.assists.racingLine = (e.target as HTMLInputElement).checked));
    on('shake', 'change', (e) => (CONFIG.camera.shake = (e.target as HTMLInputElement).checked));
    on('preset', 'change', (e) => {
      this.o.preset = (e.target as HTMLSelectElement).value as Preset;
      this.o.onPreset(this.o.preset);
    });
    on('go', 'click', () => {
      const first = !this.started;
      this.started = true;
      this.show(false);
      if (first) this.o.onStart();
      else this.o.onResume();
    });
    on('restart', 'click', () => {
      this.show(false);
      this.o.onRestart();
    });
    on('tuning', 'click', () => {
      this.show(false);
      this.o.onTuning();
    });
  }
}
