import * as THREE from 'three';
import { rng } from '../core/math.ts';
import type { LiverySpec } from './themes.ts';

const FONT = '"Saira Extra Condensed", "Barlow Condensed", "Arial Narrow", sans-serif';

/**
 * Paints the body texture. U is distance along the car (left edge = tail, right edge = nose)
 * and V runs round the body: bottom of the image is the underside, the left flank is a
 * quarter of the way up, the top of the car is the middle, the right flank three quarters.
 */
export function paintLivery(l: LiverySpec): THREE.CanvasTexture {
  const W = 2048;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = l.base;
  g.fillRect(0, 0, W, H);
  const random = rng(7);

  if (l.pattern === 'tiles') {
    // Triangular mosaic that thins out towards the nose.
    const s = 64;
    const h = s * 0.866;
    for (let row = -1; row < H / h + 1; row++) {
      for (let col = -1; col < W / (s / 2) + 1; col++) {
        const x = (col * s) / 2;
        const y = row * h;
        const density = Math.max(0, 1 - x / (W * 0.72));
        if (random() > density * 0.92) continue;
        const up = (row + col) % 2 === 0;
        g.fillStyle = random() < 0.24 ? l.accent : random() < 0.16 ? l.dark : l.second;
        g.beginPath();
        g.moveTo(x, up ? y + h : y);
        g.lineTo(x + s / 2, up ? y : y + h);
        g.lineTo(x + s, up ? y + h : y);
        g.closePath();
        g.fill();
        g.strokeStyle = l.base;
        g.lineWidth = 5;
        g.stroke();
      }
    }
  } else if (l.pattern === 'chevron') {
    g.fillStyle = l.dark;
    g.fillRect(0, 0, W * 0.34, H);
    g.fillStyle = l.second;
    for (const [x, w] of [[W * 0.34, 34], [W * 0.38, 16], [W * 0.405, 8], [W * 0.86, 60]] as const) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + w, 0);
      g.lineTo(x + w + 150, H / 2);
      g.lineTo(x + w, H);
      g.lineTo(x, H);
      g.lineTo(x + 150, H / 2);
      g.closePath();
      g.fill();
    }
    g.fillStyle = l.accent;
    g.fillRect(W * 0.46, H * 0.5 - 3, W * 0.4, 6);
  } else if (l.pattern === 'stripes') {
    // Four parallel bands wrapping the flanks, plus one over the spine.
    const bands: [number, string][] = [[0.055, l.second], [0.035, l.accent], [0.02, l.dark]];
    for (const flank of [0.27, 0.73]) {
      let v = flank - 0.055;
      for (const [w, col] of bands) {
        g.fillStyle = col;
        const y = H * (1 - v - w);
        g.beginPath();
        g.moveTo(0, y - H * 0.07 * (flank < 0.5 ? 1 : -1));
        g.bezierCurveTo(W * 0.3, y - H * 0.07 * (flank < 0.5 ? 1 : -1), W * 0.3, y, W * 0.55, y);
        g.lineTo(W, y);
        g.lineTo(W, y + H * w);
        g.lineTo(W * 0.55, y + H * w);
        g.bezierCurveTo(W * 0.3, y + H * w, W * 0.3, y + H * w - H * 0.07 * (flank < 0.5 ? 1 : -1), 0, y + H * w - H * 0.07 * (flank < 0.5 ? 1 : -1));
        g.closePath();
        g.fill();
        v += w + 0.004;
      }
    }
    g.fillStyle = l.second;
    g.fillRect(0, H * 0.478, W, H * 0.044);
    g.fillStyle = l.accent;
    g.fillRect(0, H * 0.492, W, H * 0.016);
  } else {
    const grad = g.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, l.second);
    grad.addColorStop(0.25, l.second);
    grad.addColorStop(0.55, l.base);
    grad.addColorStop(1, l.dark);
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    // Fine speed lines dissolve the fade.
    for (let i = 0; i < 420; i++) {
      const x = W * (0.12 + random() * 0.5);
      g.fillStyle = random() < 0.5 ? l.second : l.base;
      g.globalAlpha = 0.55;
      g.fillRect(x, random() * H, 60 + random() * 240, 2 + random() * 5);
    }
    g.globalAlpha = 1;
    g.fillStyle = l.accent;
    g.fillRect(W * 0.62, H * 0.497, W * 0.38, H * 0.006);
  }

  // Lettering. The left flank reads towards the tail, the right flank towards the nose.
  const text = (s: string, u: number, v: number, size: number, color: string, stroke?: string) => {
    for (const left of [true, false]) {
      g.save();
      g.translate(W * u, H * (1 - (left ? v : 1 - v)));
      g.scale(left ? -1 : 1, left ? 1 : -1);
      g.font = `800 ${size}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (stroke) {
        g.lineWidth = size * 0.14;
        g.lineJoin = 'round';
        g.strokeStyle = stroke;
        g.strokeText(s, 0, 0);
      }
      g.fillStyle = color;
      g.fillText(s, 0, 0);
      g.restore();
    }
  };
  text(l.number, 0.2, 0.36, 170, l.accent, l.base);
  text(l.team.toUpperCase(), 0.42, 0.29, 96, l.pattern === 'chevron' ? l.accent : l.dark, l.pattern === 'fade' ? l.accent : l.base);

  // Number on top of the nose, read from in front of the car.
  g.save();
  g.translate(W * 0.865, H * 0.5);
  g.rotate(Math.PI / 2);
  g.scale(1, 1);
  g.font = `800 120px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = l.pattern === 'chevron' ? l.dark : l.accent;
  g.fillText(l.number, 0, 0);
  g.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Woven carbon for the wings, floor and halo. */
export function carbonTexture(): THREE.CanvasTexture {
  // Twill: each thread passes over two and under two, one step along on every row.
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const over = (x + y) % 4 < 2;
      const k = g.createLinearGradient(...(over ? [x * 16, 0, x * 16 + 16, 0] : [0, y * 16, 0, y * 16 + 16]) as [number, number, number, number]);
      const [dark, light] = over ? ['#1b1c1f', '#34363a'] : ['#141517', '#222427'];
      k.addColorStop(0, dark);
      k.addColorStop(0.5, light);
      k.addColorStop(1, dark);
      g.fillStyle = k;
      g.fillRect(x * 16, y * 16, 16, 16);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // UVs are in metres. One tile is 24 mm.
  t.repeat.set(42, 42);
  t.anisotropy = 4;
  return t;
}

export function tyreTexture(band: string): THREE.CanvasTexture {
  // V runs across the tyre profile: sidewall, tread, sidewall. U runs round it.
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#292a2c';
  g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#35363a';
  g.fillRect(0, 62, 1024, 132);
  const random = rng(3);
  // Graining runs round the tread, heaviest on the shoulders.
  for (let i = 0; i < 9000; i++) {
    const side = random() < 0.5 ? -1 : 1;
    const v = 128 + side * 64 * random() ** 0.6;
    const k = 26 + random() * 62;
    g.fillStyle = `rgba(${k},${k},${k * 1.04},0.4)`;
    g.fillRect(random() * 1024, v, 6 + random() * 40, 1);
  }
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (const y of [60, 194]) g.fillRect(0, y, 1024, 2);
  for (const flip of [false, true]) {
    g.save();
    if (flip) {
      g.translate(0, 256);
      g.scale(1, -1);
    }
    // Moulded rings, then the compound band broken by the maker's name.
    g.fillStyle = 'rgba(255,255,255,0.06)';
    for (const y of [14, 54]) g.fillRect(0, y, 1024, 1.5);
    g.fillStyle = band;
    for (let k = 0; k < 2; k++) g.fillRect(k * 512 + 30, 27, 310, 9);
    g.font = `800 34px ${FONT}`;
    g.textBaseline = 'middle';
    g.fillStyle = '#e6e4de';
    for (let k = 0; k < 2; k++) g.fillText('OSTRO', k * 512 + 382, 33);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
