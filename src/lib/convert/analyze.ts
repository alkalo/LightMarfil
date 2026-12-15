/**
 * Clasifica una imagen para LightMarfil / láser:
 * - line-art: dibujo B/N, silueta, trazo (→ vector potrace)
 * - photo: tono continuo fotográfico (→ bitmap XCS)
 *
 * Misma heurística que la tienda (near-binary, tinta, midtones y bordes),
 * calculada en el navegador.
 */

import type { LaserMode } from "@/lib/laser-params";
import { type Gray, fitInside, imageToGray, resizeGray } from "./raster";

export type ImageContentClass = "line-art" | "photo";

export type ImageLaserAnalysis = {
  contentClass: ImageContentClass;
  /** Conversión recomendada. */
  convertKind: "vector" | "bitmap";
  /** Modo de producto recomendado (presets / tamaño). */
  suggestedMode: LaserMode;
  mean: number;
  stdev: number;
  nearBinaryRatio: number;
  inkRatio: number;
  midtoneRatio: number;
  edgeDensity: number;
  /** Etiqueta corta en español para el estado UI. */
  labelEs: string;
};

const SAMPLE = 256;

function clamp01(n: number) {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function analyzeImageForLaser(image: ImageBitmap | Gray): ImageLaserAnalysis {
  // sharp: rotate → grayscale → resize(256, inside)
  const full = image instanceof ImageBitmap ? imageToGray(image) : image;
  const size = fitInside(full.width, full.height, SAMPLE, SAMPLE);
  const { data, width: w, height: h } = resizeGray(full, size.width, size.height);
  const n = w * h;
  if (n <= 0 || data.length < n) {
    return fallbackPhoto();
  }

  let sum = 0;
  let sumSq = 0;
  let nearBinary = 0;
  let ink = 0;
  let midtone = 0;

  for (let i = 0; i < n; i++) {
    const v = data[i]!;
    sum += v;
    sumSq += v * v;
    if (v < 28 || v > 227) nearBinary += 1;
    if (v < 140) ink += 1;
    if (v >= 40 && v <= 215) midtone += 1;
  }

  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  const stdev = Math.sqrt(variance);
  const nearBinaryRatio = nearBinary / n;
  const inkRatio = ink / n;
  const midtoneRatio = midtone / n;

  // Gradiente simple (Sobel-ish) sobre vecinos horizontales/verticales
  let edge = 0;
  let edgeSamples = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = data[i + 1]! - data[i - 1]!;
      const gy = data[i + w]! - data[i - w]!;
      const mag = Math.abs(gx) + Math.abs(gy);
      if (mag > 40) edge += 1;
      edgeSamples += 1;
    }
  }
  const edgeDensity = edgeSamples > 0 ? edge / edgeSamples : 0;

  // Dibujo lineal / silueta: histogramas casi binarios y pocos midtones.
  // Grabados fotográficos (pelo, piedra, relieve) tienen midtones altos aunque
  // la densidad de bordes sea elevada → deben ir a bitmap XCS, no a potrace.
  const lineArtScore =
    clamp01((nearBinaryRatio - 0.62) / 0.28) * 0.55 +
    clamp01((0.32 - midtoneRatio) / 0.28) * 0.35 +
    clamp01((stdev - 45) / 55) * 0.1;

  const hasDrawableInk = inkRatio > 0.008 && inkRatio < 0.92;
  const isLineArt =
    hasDrawableInk &&
    lineArtScore >= 0.55 &&
    nearBinaryRatio >= 0.68 &&
    midtoneRatio < 0.32;

  if (isLineArt) {
    const aspect = w / h;
    const squareish = aspect > 0.75 && aspect < 1.33;
    // Silueta compacta cuadrada → llavero; dibujo detallado → corte
    const suggestedMode: LaserMode =
      squareish && inkRatio < 0.22 && edgeDensity < 0.18 ? "llavero" : "corte";
    return {
      contentClass: "line-art",
      convertKind: "vector",
      suggestedMode,
      mean,
      stdev,
      nearBinaryRatio,
      inkRatio,
      midtoneRatio,
      edgeDensity,
      labelEs: "dibujo lineal",
    };
  }

  return {
    contentClass: "photo",
    convertKind: "bitmap",
    suggestedMode: "baldosa",
    mean,
    stdev,
    nearBinaryRatio,
    inkRatio,
    midtoneRatio,
    edgeDensity,
    labelEs: "foto / tono continuo",
  };
}

function fallbackPhoto(): ImageLaserAnalysis {
  return {
    contentClass: "photo",
    convertKind: "bitmap",
    suggestedMode: "baldosa",
    mean: 128,
    stdev: 50,
    nearBinaryRatio: 0,
    inkRatio: 0.5,
    midtoneRatio: 0.5,
    edgeDensity: 0,
    labelEs: "foto / tono continuo",
  };
}
