/**
 * Morfología sobre imágenes binarias (0 = tinta, 255 = papel):
 * engordar/adelgazar líneas, rellenar huecos y dibujar discos
 * (grosor de línea, borde y agujero del llavero).
 */

import type { Gray } from "./raster";

/**
 * Distancia chaflán 3-4 (en píxeles) de cada píxel al píxel más cercano
 * cuyo valor sea `target` (0 tinta o 255 papel).
 */
function chamferDistance(g: Gray, target: 0 | 255): Uint16Array {
  const { width: w, height: h, data } = g;
  const INF = 65535;
  const d = new Uint16Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = data[i] === target ? 0 : INF;
  // Pasada directa
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i]!;
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1]! + 3);
      if (y > 0) {
        v = Math.min(v, d[i - w]! + 3);
        if (x > 0) v = Math.min(v, d[i - w - 1]! + 4);
        if (x < w - 1) v = Math.min(v, d[i - w + 1]! + 4);
      }
      d[i] = Math.min(INF, v);
    }
  }
  // Pasada inversa
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i]!;
      if (v === 0) continue;
      if (x < w - 1) v = Math.min(v, d[i + 1]! + 3);
      if (y < h - 1) {
        v = Math.min(v, d[i + w]! + 3);
        if (x < w - 1) v = Math.min(v, d[i + w + 1]! + 4);
        if (x > 0) v = Math.min(v, d[i + w - 1]! + 4);
      }
      d[i] = Math.min(INF, v);
    }
  }
  return d;
}

/** Engorda la tinta `radiusPx` píxeles (disco aproximado). */
export function dilateInk(g: Gray, radiusPx: number): Gray {
  if (radiusPx <= 0) return g;
  const dist = chamferDistance(g, 0);
  const limit = radiusPx * 3;
  const out = new Uint8Array(g.data.length);
  for (let i = 0; i < out.length; i++) out[i] = dist[i]! <= limit ? 0 : 255;
  return { data: out, width: g.width, height: g.height };
}

/** Adelgaza la tinta `radiusPx` píxeles. */
export function erodeInk(g: Gray, radiusPx: number): Gray {
  if (radiusPx <= 0) return g;
  const dist = chamferDistance(g, 255);
  const limit = radiusPx * 3;
  const out = new Uint8Array(g.data.length);
  for (let i = 0; i < out.length; i++) out[i] = g.data[i] === 0 && dist[i]! > limit ? 0 : 255;
  return { data: out, width: g.width, height: g.height };
}

/** Rellena los huecos interiores: todo el papel que no toca el borde pasa a tinta. */
export function fillHoles(g: Gray): Gray {
  const { width: w, height: h, data } = g;
  const outside = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let top = 0;
  const seed = (i: number) => {
    if (!outside[i] && data[i] !== 0) {
      outside[i] = 1;
      stack[top++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (top > 0) {
    const i = stack[--top]!;
    const x = i % w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (i >= w) seed(i - w);
    if (i < w * (h - 1)) seed(i + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 255 : 0;
  return { data: out, width: w, height: h };
}

/** Copia la imagen en un lienzo mayor (papel alrededor). */
export function padGray(g: Gray, left: number, top: number, right: number, bottom: number): Gray {
  const w = g.width + left + right;
  const h = g.height + top + bottom;
  const out = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < g.height; y++) {
    out.set(g.data.subarray(y * g.width, (y + 1) * g.width), (y + top) * w + left);
  }
  return { data: out, width: w, height: h };
}

/** Dibuja un disco lleno con `value` (in situ). */
export function drawDisc(g: Gray, cx: number, cy: number, r: number, value: 0 | 255) {
  const { width: w, height: h, data } = g;
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(h - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    const span = r2 - dy * dy;
    if (span < 0) continue;
    const dx = Math.sqrt(span);
    const x0 = Math.max(0, Math.ceil(cx - dx - 0.5));
    const x1 = Math.min(w - 1, Math.floor(cx + dx - 0.5));
    if (x1 >= x0) data.fill(value, y * w + x0, y * w + x1 + 1);
  }
}

/** Caja de la tinta (o null si no hay). */
export function inkBounds(g: Gray): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const { width: w, height: h, data } = g;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (data[row + x] === 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX < 0 ? null : { minX, minY, maxX, maxY };
}

/** Número de manchas de tinta separadas con al menos `minArea` píxeles. */
export function countInkBlobs(g: Gray, minArea: number): number {
  const { width: w, height: h, data } = g;
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let blobs = 0;
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || data[start] !== 0) continue;
    let top = 0;
    let area = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const i = stack[--top]!;
      area++;
      const x = i % w;
      const nbs = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < w * (h - 1) ? i + w : -1];
      for (const n of nbs) {
        if (n >= 0 && !seen[n] && data[n] === 0) {
          seen[n] = 1;
          stack[top++] = n;
        }
      }
    }
    if (area >= minArea) blobs++;
  }
  return blobs;
}

/** Desenfoque de caja (una pasada horizontal + vertical) sobre Float32. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))]!;
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / win;
      acc += src[row + Math.min(w - 1, x + r + 1)]! - src[row + Math.max(0, x - r)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / win;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x]! - tmp[Math.max(0, y - r) * w + x]!;
    }
  }
  return out;
}

/**
 * Suaviza los bordes de una imagen binaria (desenfoque casi gaussiano + umbral):
 * quita dientes de sierra y motas pequeñas, para un trazo más limpio.
 */
export function smoothBinary(g: Gray, radiusPx: number): Gray {
  const r = Math.max(1, Math.round(radiusPx / 1.7));
  let f: Float32Array = new Float32Array(g.data.length);
  for (let i = 0; i < f.length; i++) f[i] = g.data[i]!;
  for (let k = 0; k < 3; k++) f = boxBlur(f, g.width, g.height, r);
  const out = new Uint8Array(g.data.length);
  for (let i = 0; i < out.length; i++) out[i] = f[i]! < 128 ? 0 : 255;
  return { data: out, width: g.width, height: g.height };
}
