/** Draws the circuit to an SVG with corner names, speeds, kerbs, run-off, walls and DRS zones. */
import { writeFileSync } from 'node:fs';
import { Track } from '../src/track/track.ts';

const t0 = performance.now();
const t = new Track();
const ms = performance.now() - t0;
const { cl } = t;
const at = (i: number, d: number) => {
  const k = ((i % t.n) + t.n) % t.n;
  return `${(cl.x[k] + Math.cos(cl.heading[k]) * d).toFixed(1)},${(cl.z[k] - Math.sin(cl.heading[k]) * d).toFixed(1)}`;
};
const loop = (f: (i: number) => number) => Array.from({ length: t.n + 1 }, (_, i) => at(i, f(i % t.n))).join(' ');
let svg = '';
for (const side of [t.left, t.right]) {
  for (let i = 0; i < t.n; i++) {
    const c = side.runoffKind[i];
    if (c === 'grass') continue;
    svg += `<polygon points="${at(i, side.sign * side.runoffStart[i])} ${at(i + 1, side.sign * side.runoffStart[i])} ${at(i + 1, side.sign * side.runoffEnd[i])} ${at(i, side.sign * side.runoffEnd[i])}" fill="${c === 'gravel' ? '#d8b98a' : '#8a9099'}"/>`;
  }
}
svg += `<polyline points="${loop((i) => t.halfWidth[i])}" fill="none" stroke="#222"/><polyline points="${loop((i) => -t.halfWidth[i])}" fill="none" stroke="#222"/>`;
for (const side of [t.left, t.right]) {
  svg += `<polyline points="${loop((i) => side.sign * side.wall[i])}" fill="none" stroke="#1d5fd1" stroke-width="1.5"/>`;
  for (let i = 0; i < t.n; i++) if (side.kerb[i] > 0.5) svg += `<line x1="${at(i, side.sign * t.halfWidth[i]).replace(',', '" y1="')}" x2="${at(i + 1, side.sign * t.halfWidth[i]).replace(',', '" y2="')}" stroke="#e0202a" stroke-width="3"/>`;
}
for (let i = 0; i < t.n; i++) {
  const v = t.line.speed[i];
  const hue = (v / 95) * 130;
  svg += `<circle cx="${t.line.x[i].toFixed(1)}" cy="${t.line.z[i].toFixed(1)}" r="1.6" fill="hsl(${hue},90%,40%)"/>`;
}
for (const c of t.corners) {
  const i = Math.round(c.s / cl.ds) % t.n;
  let vmin = 999;
  for (let k = -30; k <= 30; k++) vmin = Math.min(vmin, t.line.speed[(i + k + t.n) % t.n]);
  svg += `<text x="${cl.x[i] + 22}" y="${cl.z[i] - 12}" font-size="20" font-family="sans-serif">${c.name} ${(vmin * 3.6).toFixed(0)} km/h</text>`;
}
for (const z of t.drsZones) {
  for (const [s, col] of [[z.detection, 'orange'], [z.start, 'green'], [z.end, 'purple']] as const) {
    const i = t.indexAt(s);
    svg += `<line x1="${at(i, 14).replace(',', '" y1="')}" x2="${at(i, -14).replace(',', '" y2="')}" stroke="${col}" stroke-width="5"/>`;
  }
}
svg += `<circle cx="${cl.x[0]}" cy="${cl.z[0]}" r="9" fill="none" stroke="#000" stroke-width="4"/>`;
writeFileSync(process.argv[2] ?? 'track.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-860 -80 1660 1080" width="1660" height="1080"><rect x="-860" y="-80" width="1660" height="1080" fill="#cfe0c0"/>${svg}</svg>`);

let time = 0;
let vmax = 0;
for (let i = 0; i < t.n; i++) {
  time += cl.ds / t.line.speed[i];
  vmax = Math.max(vmax, t.line.speed[i]);
}
let kmax = 0;
for (let i = 0; i < t.n; i++) kmax = Math.max(kmax, Math.abs(cl.curvature[i]));
console.log(`length ${t.length.toFixed(0)} m, samples ${t.n}, build ${ms.toFixed(0)} ms`);
console.log(`planned lap ${time.toFixed(2)} s, planned top speed ${(vmax * 3.6).toFixed(0)} km/h, tightest radius ${(1 / kmax).toFixed(1)} m`);
console.log(`elevation ${Math.min(...t.elevation).toFixed(1)} to ${Math.max(...t.elevation).toFixed(1)} m, steepest ${(Math.max(...t.grade.map(Math.abs)) * 100).toFixed(1)}%`);
console.log('drs', t.drsZones.map((z) => `${z.detection.toFixed(0)}/${z.start.toFixed(0)}-${z.end.toFixed(0)}`).join('  '));
console.log('corners', t.corners.map((c) => `${c.name}@${c.s.toFixed(0)}${c.left ? 'L' : 'R'}`).join('  '));
