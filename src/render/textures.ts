import * as THREE from 'three';
import { rng } from '../core/math.ts';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export function finish(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 12;
  return t;
}

/** Tileable speckle centred on mid grey, multiplied over a surface colour. */
export function grain(size: number, amount: number, blobs: number, seed: number): THREE.CanvasTexture {
  const [c, g] = canvas(size, size);
  const img = g.createImageData(size, size);
  const r = rng(seed);
  const field = new Float32Array(size * size);
  for (let i = 0; i < field.length; i++) field[i] = (r() - 0.5) * amount;
  for (let b = 0; b < blobs; b++) {
    const x = r() * size;
    const y = r() * size;
    const rad = 1.5 + r() * 6;
    const v = (r() - 0.5) * amount * 1.4;
    const m = Math.ceil(rad);
    for (let dy = -m; dy <= m; dy++) {
      for (let dx = -m; dx <= m; dx++) {
        const q = 1 - Math.hypot(dx, dy) / rad;
        if (q <= 0) continue;
        const px = (Math.round(x + dx) + size) % size;
        const py = (Math.round(y + dy) + size) % size;
        field[py * size + px] += v * q;
      }
    }
  }
  for (let i = 0; i < field.length; i++) {
    const v = Math.max(0, Math.min(255, 188 + field[i]));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return finish(c);
}

export const SPONSORS: [string, string, string][] = [
  ['NUMBRA', '#17233b', '#f4f1e8'],
  ['OSTRO TYRES', '#e8b530', '#17181a'],
  ['Quillon', '#f4f1e8', '#7a2233'],
  ['CORDINO', '#d2452c', '#ffffff'],
  ['Hexwater', '#0f6d78', '#e6fbf6'],
  ['VELAGO AIR', '#f7f7f5', '#1d4fa0'],
  ['Sorrel & Pike', '#26402f', '#efe6cf'],
  ['PELTRANO', '#ffffff', '#111417'],
];

/** Eight 8 m boards in one strip, repeated along the barriers. */
export function boardStrip(): THREE.CanvasTexture {
  const [c, g] = canvas(4096, 128);
  SPONSORS.forEach(([name, bg, ink], i) => {
    const x = i * 512;
    g.fillStyle = bg;
    g.fillRect(x, 0, 512, 128);
    g.fillStyle = ink;
    const caps = name === name.toUpperCase();
    g.font = caps ? '800 88px "Saira Extra Condensed", "Arial Narrow", sans-serif' : 'italic 700 74px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, x + 256, 70, 460);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(x, 0, 4, 128);
  });
  return finish(c);
}

export function kerbTexture(a: string, b: string): THREE.CanvasTexture {
  const [c, g] = canvas(256, 64);
  g.fillStyle = a;
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = b;
  g.fillRect(128, 0, 128, 64);
  const r = rng(5);
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(20,20,20,${r() * 0.16})`;
    g.fillRect(r() * 256, r() * 64, 2 + r() * 26, 1 + r() * 2);
  }
  // Sawtooth ridges across the direction of travel.
  for (let x = 0; x < 256; x += 32) {
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(x, 0, 5, 64);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(x + 5, 0, 4, 64);
  }
  return finish(c);
}

export function fenceTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(176,184,190,0.85)';
  g.lineWidth = 2;
  for (let i = -256; i <= 256; i += 32) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 256, 256);
    g.moveTo(i + 256, 0);
    g.lineTo(i, 256);
    g.stroke();
  }
  g.fillStyle = 'rgba(120,128,134,0.95)';
  g.fillRect(0, 0, 256, 5);
  g.fillRect(0, 126, 256, 3);
  return finish(c);
}

export function tyreWallTexture(a: string, b: string): THREE.CanvasTexture {
  const [c, g] = canvas(256, 128);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = i % 2 ? b : a;
    g.fillRect(i * 64, 0, 64, 128);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(i * 64, 0, 3, 128);
    g.fillRect(i * 64, 62, 64, 4);
  }
  return finish(c);
}

export function labelTexture(
  text: string, w: number, h: number, bg: string, ink: string, size: number, font = '800',
): THREE.CanvasTexture {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = ink;
  g.font = `${font} ${size}px "Saira Extra Condensed", "Arial Narrow", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + size * 0.05, w * 0.94);
  return finish(c, true, false);
}
