import { CONFIG } from '../config.ts';
import { formatTime } from '../core/lapTimer.ts';
import { clamp } from '../core/math.ts';
import type { Car } from '../physics/car.ts';
import type { ToastKind } from '../race/session.ts';
import './hud.css';

export interface BoardRow {
  position: number;
  code: string;
  color: string;
  gap: string;
  player?: boolean;
  /** Penalty, 'DRS' while open, or 'flag' once finished. */
  note?: string;
}

export interface HudData {
  title: string;
  lapLabel: string;
  board: BoardRow[] | null;
  current: number;
  best: number | null;
  last: number | null;
  lastValid: boolean;
  valid: boolean;
  /** Sector times with a rating: personal best, slower, or running. */
  sectors: { time: number | null; state: 'best' | 'slow' | 'live' | 'none' }[] | null;
  delta: number | null;
  position: { place: number; of: number; moved: number } | null;
  /** Start lights lit, 0 to 5. Null once the race is on. */
  lights: number | null;
}

const SEGMENTS = 15;

/** The on-screen display. */
export class Hud {
  readonly root = document.createElement('div');
  private readonly el: Record<string, HTMLElement> = {};
  private readonly rpm: HTMLElement[] = [];
  private boardKey = '';
  private cache: Record<string, string> = {};

  constructor(parent: HTMLElement) {
    this.root.className = 'hud';
    this.root.innerHTML = `
      <section class="board" data-k="board">
        <header><span data-k="title"></span><b data-k="lap"></b></header>
        <ol data-k="rows"></ol>
      </section>
      <section class="timing" data-k="timing">
        <div class="now"><span>Lap time</span><b data-k="current"></b></div>
        <div class="delta" data-k="delta"></div>
        <div class="sectors" data-k="sectors"></div>
        <div class="ref" data-k="lastRow"><span>Last</span><b data-k="last"></b></div>
        <div class="ref"><span>Best</span><b data-k="best"></b></div>
      </section>
      <section class="cluster">
        <div class="rpm" data-k="rpm"></div>
        <div class="gear" data-k="gear"></div>
        <div class="speed"><b data-k="speed"></b><span>km/h</span></div>
        <div class="drs" data-k="drs">DRS</div>
        <div class="wing" data-k="wing" hidden></div>
        <div class="ers" data-k="ers"><span>ERS</span><i><em data-k="charge"></em></i><b data-k="pct"></b></div>
      </section>
      <div class="place" data-k="place" hidden><b data-k="placeNo"></b><span data-k="placeOf"></span></div>
      <div class="lights" data-k="lights" hidden>${'<i></i>'.repeat(5)}</div>
      <p class="toast" data-k="toast" role="status"></p>`;
    this.root.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => (this.el[e.dataset.k!] = e));
    for (let i = 0; i < SEGMENTS; i++) {
      const s = document.createElement('i');
      s.style.setProperty('--i', String(i));
      s.dataset.band = i < 6 ? 'low' : i < 11 ? 'mid' : 'high';
      this.el.rpm.append(s);
      this.rpm.push(s);
    }
    parent.append(this.root);
  }

  toast(text: string, kind: ToastKind = 'info'): void {
    const t = this.el.toast;
    t.textContent = text;
    t.dataset.kind = kind;
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
  }

  update(car: Car, d: HudData): void {
    this.text('gear', car.gear < 0 ? 'R' : String(car.gear));
    this.text('speed', String(Math.round(car.kmh)));
    this.text('title', d.title);
    this.text('lap', d.lapLabel);
    this.flag(this.el.lastRow, 'void', !d.lastValid, 'lastValid');
    this.el.place.hidden = !d.position;
    if (d.position) {
      this.text('placeNo', `P${d.position.place}`);
      this.text('placeOf', `of ${d.position.of}`);
      if (d.position.moved !== 0) {
        this.el.place.classList.remove('gain', 'loss');
        void this.el.place.offsetWidth;
        this.el.place.classList.add(d.position.moved > 0 ? 'gain' : 'loss');
      }
    }
    this.el.lights.hidden = d.lights === null;
    if (d.lights !== null) [...this.el.lights.children].forEach((e, i) => this.flag(e as HTMLElement, 'on', i < d.lights!, `l${i}`));
    const wing = Math.round(car.frontWing * 100);
    this.el.wing.hidden = wing > 97;
    if (wing <= 97) this.text('wing', wing < 5 ? 'Front wing lost' : `Front wing ${wing}%`);
    this.text('current', formatTime(d.current));
    this.text('last', formatTime(d.last));
    this.text('best', formatTime(d.best));
    const lit = clamp((car.rpm / CONFIG.engine.maxRpm - 0.6) / 0.38, 0, 1) * SEGMENTS;
    this.rpm.forEach((s, i) => this.flag(s, 'on', i < lit, `r${i}`));
    this.flag(this.root, 'shift', car.rpm > CONFIG.gearbox.autoUpshiftRpm * 0.985, 'shift');
    const drs = car.drsOpen ? 'open' : car.drsZone >= 0 && car.drsEligible ? 'ready' : 'off';
    this.attr(this.el.drs, 'state', drs);
    const charge = car.ersCharge / CONFIG.ers.capacity;
    this.el.charge.style.setProperty('--v', charge.toFixed(3));
    this.text('pct', `${Math.round(charge * 100)}`);
    this.attr(this.el.ers, 'state', car.ersDeploying ? 'deploy' : car.ersHarvesting ? 'harvest' : 'idle');
    this.flag(this.el.timing, 'invalid', !d.valid, 'invalid');

    this.el.rows.hidden = !d.board;
    if (d.board) {
      const key = JSON.stringify(d.board);
      if (key !== this.boardKey) {
        this.boardKey = key;
        this.el.rows.replaceChildren(...d.board.map((r) => {
          const li = document.createElement('li');
          if (r.player) li.className = 'you';
          li.style.setProperty('--team', r.color);
          if (r.note === 'flag') li.classList.add('done');
          for (const [c, v] of [['pos', String(r.position)], ['code', r.code], ['note', r.note === 'flag' ? '' : (r.note ?? '')], ['gap', r.gap]]) {
            const s = document.createElement('span');
            s.className = c;
            s.textContent = v;
            li.append(s);
          }
          return li;
        }));
      }
    }
    this.el.delta.hidden = d.delta === null;
    if (d.delta !== null) {
      this.text('delta', `${d.delta <= 0 ? '−' : '+'}${Math.abs(d.delta).toFixed(3)}`);
      this.attr(this.el.delta, 'state', d.delta <= 0 ? 'up' : 'down');
    }
    this.el.sectors.hidden = !d.sectors;
    if (d.sectors) {
      const html = d.sectors
        .map((s, i) => `<div data-state="${s.state}"><span>S${i + 1}</span><b>${s.time === null ? '--.---' : s.time.toFixed(3)}</b></div>`)
        .join('');
      if (this.cache.sectors !== html) {
        this.cache.sectors = html;
        this.el.sectors.innerHTML = html;
      }
    }
  }

  private text(k: string, v: string): void {
    if (this.cache[k] === v) return;
    this.cache[k] = v;
    this.el[k].textContent = v;
  }
  private attr(e: HTMLElement, name: string, v: string): void {
    if (e.dataset[name] !== v) e.dataset[name] = v;
  }
  private flag(e: HTMLElement, c: string, on: boolean, key: string): void {
    const v = on ? '1' : '';
    if (this.cache[key] === v) return;
    this.cache[key] = v;
    e.classList.toggle(c, on);
  }
}
