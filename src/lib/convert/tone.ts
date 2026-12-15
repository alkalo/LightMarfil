/**
 * Retoques de tono para el grabado de fotos y vista previa del resultado:
 * - claridad (curva gamma: no la deshace el «normalize» que va antes),
 * - realzar detalles (contraste local tipo CLAHE),
 * - tramado Stucki para simular cómo lo grabará XCS.
 */

import type { Gray } from "./raster";

/** Claridad −2…2 (positivo = más claro). 0 = sin cambios. */
export function lightnessGamma(lightness: number): number {
  const l = Math.max(-2, Math.min(2, Math.round(lightness)));
  return Math.pow(2, -l * 0.35);
}

export function applyLightness(g: Gray, lightness: number): Gray {
  if (!lightness) return g;
  const gamma = lightnessGamma(lightness);
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, gamma));
  const out = new Uint8Array(g.data.length);
  for (let i = 0; i < out.length; i++) out[i] = lut[g.data[i]!]!;
  return { data: out, width: g.width, height: g.height };
}

/**
 * CLAHE (contraste local con límite). Rejilla de tiles con interpolación bilineal
 * entre las curvas de cada tile. clip = múltiplo del reparto uniforme del histograma.
 */
export function enhanceDetails(g: Gray, opts?: { tiles?: number; clip?: number }): Gray {
  const { width: w, height: h, data } = g;
  const tilesX = Math.max(2, Math.min(16, opts?.tiles ?? 8));
  const tilesY = Math.max(2, Math.min(16, Math.round((tilesX * h) / Math.max(1, w)) || tilesX));
  const clip = opts?.clip ?? 2.2;
  const tw = w / tilesX;
  const th = h / tilesY;
  const luts: Uint8Array[] = [];
  const hist = new Uint32Array(256);
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      hist.fill(0);
      const x0 = Math.floor(tx * tw);
      const x1 = Math.min(w, Math.floor((tx + 1) * tw));
      const y0 = Math.floor(ty * th);
      const y1 = Math.min(h, Math.floor((ty + 1) * th));
      for (let y = y0; y < y1; y++) {
        const row = y * w;
        for (let x = x0; x < x1; x++) hist[data[row + x]!]++;
      }
      const n = Math.max(1, (x1 - x0) * (y1 - y0));
      const limit = Math.max(1, Math.floor((clip * n) / 256));
      let excess = 0;
      for (let i = 0; i < 256; i++) {
        if (hist[i]! > limit) {
          excess += hist[i]! - limit;
          hist[i] = limit;
        }
      }
      const add = Math.floor(excess / 256);
      let rest = excess - add * 256;
      for (let i = 0; i < 256; i++) {
        hist[i] = hist[i]! + add + (rest > 0 ? 1 : 0);
        if (rest > 0) rest--;
      }
      const lut = new Uint8Array(256);
      let cum = 0;
      for (let i = 0; i < 256; i++) {
        cum += hist[i]!;
        lut[i] = Math.min(255, Math.round((cum * 255) / n));
      }
      luts.push(lut);
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = y / th - 0.5;
    const ty0 = Math.max(0, Math.min(tilesY - 1, Math.floor(fy)));
    const ty1 = Math.min(tilesY - 1, ty0 + 1);
    const ay = Math.max(0, Math.min(1, fy - ty0));
    for (let x = 0; x < w; x++) {
      const fx = x / tw - 0.5;
      const tx0 = Math.max(0, Math.min(tilesX - 1, Math.floor(fx)));
      const tx1 = Math.min(tilesX - 1, tx0 + 1);
      const ax = Math.max(0, Math.min(1, fx - tx0));
      const v = data[y * w + x]!;
      const a = luts[ty0 * tilesX + tx0]![v]!;
      const b = luts[ty0 * tilesX + tx1]![v]!;
      const c = luts[ty1 * tilesX + tx0]![v]!;
      const d = luts[ty1 * tilesX + tx1]![v]!;
      const top = a + (b - a) * ax;
      const bottom = c + (d - c) * ax;
      // Mezcla con el original: realza sin el aspecto «HDR» exagerado.
      const eq = top + (bottom - top) * ay;
      out[y * w + x] = Math.round(v * 0.35 + eq * 0.65);
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Tramado Stucki (como el modo «Stucki» de XCS) sobre la intensidad de quemado.
 * Devuelve 1 donde el láser quema y 0 donde no.
 * invert = false: quema lo oscuro (normal); invert = true: quema lo claro.
 */
export function stuckiBurnMask(g: Gray, invert: boolean): Uint8Array {
  const { width: w, height: h, data } = g;
  const err = new Float32Array(w * h);
  for (let i = 0; i < data.length; i++) {
    const v = data[i]! / 255;
    err[i] = invert ? v : 1 - v;
  }
  const mask = new Uint8Array(w * h);
  // Pesos Stucki /42
  const K: Array<[number, number, number]> = [
    [1, 0, 8], [2, 0, 4],
    [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2],
    [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const old = err[i]!;
      const on = old >= 0.5 ? 1 : 0;
      mask[i] = on;
      const e = (old - on) / 42;
      if (e === 0) continue;
      for (const [dx, dy, k] of K) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= w || ny >= h) continue;
        err[ny * w + nx] += e * k;
      }
    }
  }
  return mask;
}

export type Rgb = readonly [number, number, number];

/** Máscara de quemado → PNG con los colores del material. */
export async function burnMaskToPng(
  mask: Uint8Array,
  width: number,
  height: number,
  base: Rgb,
  burn: Rgb,
): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo preparar la vista previa.");
  const img = ctx.createImageData(width, height);
  const d = img.data;
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const c = mask[i] ? burn : base;
    d[p] = c[0];
    d[p + 1] = c[1];
    d[p + 2] = c[2];
    d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

/** Gris → PNG (para «Descargar como imagen» con los píxeles exactos). */
export async function grayToPngBlob(g: Gray): Promise<Blob> {
  const canvas = new OffscreenCanvas(g.width, g.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo preparar la imagen.");
  const img = ctx.createImageData(g.width, g.height);
  const d = img.data;
  for (let i = 0, p = 0; i < g.data.length; i++, p += 4) {
    const v = g.data[i]!;
    d[p] = v;
    d[p + 1] = v;
    d[p + 2] = v;
    d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}
