/**
 * Operaciones de imagen en el navegador que reproducen las de `sharp`/libvips
 * que usaba la tienda, para que los SVG salgan igual:
 * - gris: Y en luz lineal (Rec. 709) y vuelta a sRGB (colourspace B_W)
 * - redimensionar: ampliar con bicúbica Catmull-Rom; reducir con Lanczos3
 * - enfocar y normalizar: sobre L* (CIELAB), como vips_sharpen / sharp normalise
 * Todo trabaja con gris de 1 canal (0 = negro). Pensado para un Web Worker.
 */

export type Gray = {
  data: Uint8Array;
  width: number;
  height: number;
};

type Canvas2D = OffscreenCanvasRenderingContext2D;

function makeCanvas(width: number, height: number) {
  const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true }) as Canvas2D | null;
  if (!ctx) throw new Error("El navegador no permite procesar imágenes (sin canvas 2D).");
  return { canvas, ctx };
}

// ---------- Color: sRGB ⇄ luz lineal ⇄ L* ----------

function srgbToLinear(v: number) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(y: number) {
  const c = y <= 0.0031308 ? y * 12.92 : 1.055 * Math.pow(y, 1 / 2.4) - 0.055;
  return c * 255;
}

const SRGB_TO_LIN = new Float64Array(256);
for (let v = 0; v < 256; v++) SRGB_TO_LIN[v] = srgbToLinear(v);

/** Luz lineal (0–1, 16 bits) → gris sRGB 0–255. */
const LIN16_TO_SRGB = new Uint8Array(65536);
for (let i = 0; i < 65536; i++) {
  LIN16_TO_SRGB[i] = Math.max(0, Math.min(255, Math.round(linearToSrgb(i / 65535))));
}

function linToGray8(y: number) {
  const i = y <= 0 ? 0 : y >= 1 ? 65535 : Math.round(y * 65535);
  return LIN16_TO_SRGB[i]!;
}

const LAB_E = 216 / 24389;
const LAB_K = 24389 / 27;

function yToL(y: number) {
  return y > LAB_E ? 116 * Math.cbrt(y) - 16 : LAB_K * y;
}

function lToY(l: number) {
  return l > 8 ? Math.pow((l + 16) / 116, 3) : l / LAB_K;
}

const GRAY8_TO_L = new Float64Array(256);
for (let v = 0; v < 256; v++) GRAY8_TO_L[v] = yToL(SRGB_TO_LIN[v]!);

function lToGray8(l: number) {
  return linToGray8(lToY(l));
}

// ---------- Lectura ----------

/** Lee la imagen respetando la orientación EXIF (como sharp().rotate()). */
export async function decodeImage(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    try {
      return await createImageBitmap(blob);
    } catch {
      throw new Error(
        "No se pudo leer la imagen. Prueba con un JPG o PNG (algunos formatos como TIFF o HEIC no los abre el navegador).",
      );
    }
  }
}

/**
 * Imagen a tamaño real → gris (sharp().grayscale()).
 * Lo transparente cuenta como papel blanco.
 */
export function imageToGray(source: ImageBitmap): Gray {
  const w = source.width;
  const h = source.height;
  const { ctx } = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const out = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = rgba[p + 3]!;
    let y =
      0.2126 * SRGB_TO_LIN[rgba[p]!]! +
      0.7152 * SRGB_TO_LIN[rgba[p + 1]!]! +
      0.0722 * SRGB_TO_LIN[rgba[p + 2]!]!;
    if (a < 255) {
      const t = a / 255;
      y = 1 + (y - 1) * t;
    }
    out[i] = linToGray8(y);
  }
  return { data: out, width: w, height: h };
}

/** Tamaño "fit inside" (como sharp resize fit: inside). */
export function fitInside(srcW: number, srcH: number, maxW: number, maxH: number) {
  const scale = Math.min(maxW / Math.max(1, srcW), maxH / Math.max(1, srcH));
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

// ---------- Redimensionado ----------

function catmullRom(x: number) {
  const a = -0.5;
  const t = Math.abs(x);
  if (t < 1) return (a + 2) * t * t * t - (a + 3) * t * t + 1;
  if (t < 2) return a * t * t * t - 5 * a * t * t + 8 * a * t - 4 * a;
  return 0;
}

function sinc(x: number) {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function lanczos3(x: number) {
  const t = Math.abs(x);
  return t < 3 ? sinc(t) * sinc(t / 3) : 0;
}

type Taps = { start: Int32Array; count: number; weights: Float32Array };

/** Pesos por píxel de salida para un eje (centro de píxel, bordes repetidos). */
function buildTaps(inSize: number, outSize: number): Taps {
  const scale = outSize / inSize;
  const up = scale >= 1;
  const filterScale = up ? 1 : 1 / scale;
  const support = (up ? 2 : 3) * filterScale;
  const kernel = up ? catmullRom : lanczos3;
  const count = Math.ceil(support) * 2 + 1;
  const start = new Int32Array(outSize);
  const weights = new Float32Array(outSize * count);
  for (let o = 0; o < outSize; o++) {
    // Ampliar: vips_affine (idx 0.5) → o/s − 0.5. Reducir: vips_reduce, centro de píxel.
    const center = up ? o / scale - 0.5 : (o + 0.5) / scale - 0.5;
    const first = Math.floor(center - support) + 1;
    start[o] = first;
    let sum = 0;
    for (let k = 0; k < count; k++) {
      const w = kernel((first + k - center) / filterScale);
      weights[o * count + k] = w;
      sum += w;
    }
    if (sum !== 0) for (let k = 0; k < count; k++) weights[o * count + k]! /= sum;
  }
  return { start, count, weights };
}

/**
 * Reescala un gris (sharp resize con kernel lanczos3:
 * ampliar = bicúbica Catmull-Rom; reducir = Lanczos3).
 * `nearest` = vecino más cercano (kernel nearest).
 */
export function resizeGray(g: Gray, width: number, height: number, mode: "auto" | "nearest" = "auto"): Gray {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (w === g.width && h === g.height) return { data: g.data.slice(), width: w, height: h };
  if (mode === "nearest") {
    const out = new Uint8Array(w * h);
    const xMap = new Uint32Array(w);
    for (let x = 0; x < w; x++) {
      xMap[x] = Math.min(g.width - 1, Math.floor((x * g.width) / w));
    }
    for (let y = 0; y < h; y++) {
      const sy = Math.min(g.height - 1, Math.floor((y * g.height) / h));
      const row = sy * g.width;
      const o = y * w;
      for (let x = 0; x < w; x++) out[o + x] = g.data[row + xMap[x]!]!;
    }
    return { data: out, width: w, height: h };
  }

  // Horizontal
  const tx = buildTaps(g.width, w);
  const tmp = new Float32Array(w * g.height);
  const lastX = g.width - 1;
  for (let y = 0; y < g.height; y++) {
    const row = y * g.width;
    const orow = y * w;
    for (let x = 0; x < w; x++) {
      const s = tx.start[x]!;
      const base = x * tx.count;
      let acc = 0;
      for (let k = 0; k < tx.count; k++) {
        const wt = tx.weights[base + k]!;
        if (wt === 0) continue;
        let sx = s + k;
        if (sx < 0) sx = 0;
        else if (sx > lastX) sx = lastX;
        acc += g.data[row + sx]! * wt;
      }
      tmp[orow + x] = acc;
    }
  }
  // Vertical
  const ty = buildTaps(g.height, h);
  const out = new Uint8Array(w * h);
  const lastY = g.height - 1;
  for (let y = 0; y < h; y++) {
    const s = ty.start[y]!;
    const base = y * ty.count;
    const orow = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = 0; k < ty.count; k++) {
        const wt = ty.weights[base + k]!;
        if (wt === 0) continue;
        let sy = s + k;
        if (sy < 0) sy = 0;
        else if (sy > lastY) sy = lastY;
        acc += tmp[sy * w + x]! * wt;
      }
      const r = Math.round(acc);
      out[orow + x] = r < 0 ? 0 : r > 255 ? 255 : r;
    }
  }
  return { data: out, width: w, height: h };
}

/** Recorte rectangular (como sharp extract). */
export function extractGray(
  g: Gray,
  left: number,
  top: number,
  width: number,
  height: number,
): Gray {
  const w = Math.max(1, Math.min(width, g.width - left));
  const h = Math.max(1, Math.min(height, g.height - top));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const src = (top + y) * g.width + left;
    out.set(g.data.subarray(src, src + w), y * w);
  }
  return { data: out, width: w, height: h };
}

// ---------- Ajustes de tono ----------

/** v·a + b (sharp().linear(a, b) sobre uchar: redondea y recorta a 0–255). */
export function linearGray(g: Gray, a: number, b: number): Gray {
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    lut[v] = Math.max(0, Math.min(255, Math.round(v * a + b)));
  }
  const out = new Uint8Array(g.data.length);
  for (let i = 0; i < out.length; i++) out[i] = lut[g.data[i]!]!;
  return { data: out, width: g.width, height: g.height };
}

/**
 * Umbral de vips_percent sobre L*: histograma de L truncado a entero (0..máx),
 * acumulado normalizado a (casillas − 1) y truncado, y primera casilla
 * estrictamente mayor que (p / 100) · casillas. Con L* (101 casillas) el
 * «1 %» de sharp acaba siendo ~2 % y el «99 %» prácticamente el máximo.
 */
function vipsPercentL(bins: Uint32Array, xs: number, n: number, p: number) {
  const limit = (p / 100) * xs;
  const scale = (xs - 1) / n;
  let acc = 0;
  for (let b = 0; b < xs; b++) {
    acc += bins[b]!;
    if (Math.trunc(acc * scale) > limit) return b;
  }
  return xs;
}

/**
 * sharp().normalize() (lower 1, upper 99): estira la luminosidad L* para que
 * el umbral bajo pase a 0 y el alto a 100 (no estira el gris directamente).
 */
export function normalizeGray(g: Gray, lower = 1, upper = 99): Gray {
  const n = g.data.length;
  const counts = new Uint32Array(256);
  for (let i = 0; i < n; i++) counts[g.data[i]!]++;
  const bins = new Uint32Array(101);
  let maxBin = 0;
  for (let v = 0; v < 256; v++) {
    if (!counts[v]) continue;
    const b = Math.max(0, Math.min(100, Math.trunc(GRAY8_TO_L[v]!)));
    bins[b] += counts[v]!;
    if (b > maxBin) maxBin = b;
  }
  const xs = maxBin + 1;
  const min = vipsPercentL(bins, xs, n, lower);
  const max = vipsPercentL(bins, xs, n, upper);
  const lut = new Uint8Array(256);
  if (Math.abs(max - min) > 1) {
    const f = 100 / (max - min);
    const a = -(min * f);
    for (let v = 0; v < 256; v++) lut[v] = lToGray8(GRAY8_TO_L[v]! * f + a);
  } else {
    for (let v = 0; v < 256; v++) lut[v] = v;
  }
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = lut[g.data[i]!]!;
  return { data: out, width: g.width, height: g.height };
}

/**
 * sharp().sharpen({ sigma, m1, m2 }) = vips_sharpen sobre L*:
 * pendiente m1 en zonas planas (|d| < x1), m2 en bordes,
 * aclarado máx. y2 y oscurecido máx. y3 (valores por defecto de sharp).
 */
export function sharpenGray(
  g: Gray,
  opts: { sigma: number; m1: number; m2: number; x1?: number; y2?: number; y3?: number },
): Gray {
  const x1 = opts.x1 ?? 2;
  const y2 = opts.y2 ?? 10;
  const y3 = opts.y3 ?? 20;
  const { width: w, height: h } = g;
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = GRAY8_TO_L[g.data[i]!]!;

  // Máscara gaussiana cortada al 20 % de amplitud (vips_gaussmat min_ampl 0.2)
  const sigma = opts.sigma;
  let radius = 0;
  while (radius < 8 * sigma + 1 && Math.exp(-((radius + 1) ** 2) / (2 * sigma * sigma)) >= 0.2) radius++;
  const kernel = new Float32Array(radius * 2 + 1);
  let ksum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = v;
    ksum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i]! /= ksum;

  const tmp = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
        acc += L[row + xx]! * kernel[k + radius]!;
      }
      tmp[row + x] = acc;
    }
  }
  const out = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let blur = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
        blur += tmp[yy * w + x]! * kernel[k + radius]!;
      }
      const i = y * w + x;
      const v = L[i]!;
      const d = v - blur;
      let s: number;
      if (d < -x1) s = (d + x1) * opts.m2 - x1 * opts.m1;
      else if (d < x1) s = d * opts.m1;
      else s = (d - x1) * opts.m2 + x1 * opts.m1;
      if (s < -y3) s = -y3;
      if (s > y2) s = y2;
      out[i] = lToGray8(v + s);
    }
  }
  return { data: out, width: w, height: h };
}

// ---------- Salida ----------

/** Gris → JPEG (base64), para embeber en el SVG de XCS. */
export async function grayToJpegBase64(g: Gray, quality: number): Promise<string> {
  const { canvas, ctx } = makeCanvas(g.width, g.height);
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
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
