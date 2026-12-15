/**
 * Trabajo de conversión (corre en el worker):
 * - load: lee la foto una vez y la deja en memoria (en gris).
 * - render: prepara el SVG con las opciones actuales (encuadre, claridad, detalle…)
 *   sin volver a leer la foto.
 */

import {
  type LaserMode,
  type LaserParams,
  type LaserPresetsMap,
  clampLaserParams,
  operationFor,
  paramsForOutput,
  svgLaserComment,
} from "@/lib/laser-params";
import {
  decideKind,
  defaultMaterialTone,
  isCeramic,
  type MaterialTone,
} from "@/lib/products";
import { analyzeImageForLaser } from "./analyze";
import { croppedShare, photoCropRect, photoPieceMm } from "./framing";
import type { LoadResult, RenderOptions, RenderResult } from "./job-types";
import {
  type Gray,
  decodeImage,
  extractGray,
  fitInside,
  grayToJpegBase64,
  imageToGray,
  linearGray,
  normalizeGray,
  resizeGray,
} from "./raster";
import {
  applyLightness,
  burnMaskToPng,
  enhanceDetails,
  grayToPngBlob,
  stuckiBurnMask,
  type Rgb,
} from "./tone";
import {
  buildXcsBitmapSvg,
  fitCanvasMm,
  photoPxPerMm,
  resizeVectorSvgMm,
  vectorizeDetail,
} from "./vectorize";

/** Lado máximo que se guarda en memoria (más no mejora nada y gasta mucha). */
const MAX_SIDE = 4800;
/** Lado máximo de la foto incrustada. */
const MAX_PHOTO_PX = 4000;
/** Lado máximo de la vista previa tramada. */
const MAX_PREVIEW_PX = 1600;
const MAX_BYTES = 40 * 1024 * 1024;

const PALETTES: Record<MaterialTone, { base: Rgb; burn: Rgb }> = {
  // Cerámica o madera oscura: el láser deja claro.
  dark: { base: [30, 29, 31], burn: [236, 232, 224] },
  // Madera clara: el láser oscurece.
  light: { base: [222, 196, 152], burn: [70, 44, 26] },
};

type Loaded = { id: number; gray: Gray; contentClass: "line-art" | "photo"; mean: number; stdev: number; suggestedMode: LaserMode };

let current: Loaded | null = null;
let loadCounter = 0;
let vectorCache: {
  key: string;
  svg: string;
  aspect: number;
  pieces: number;
  warnings: string[];
} | null = null;

const IMAGE_EXT = /\.(jpe?g|jfif|png|webp|gif|bmp|tiff?|avif|heic|heif)$/i;

function isHeic(type: string, name: string) {
  return /hei[cf]/i.test(type) || /\.hei[cf]$/i.test(name);
}

export async function loadImage(file: Blob, name: string): Promise<LoadResult> {
  const type = (file.type || "").toLowerCase();
  if (!type.startsWith("image/") && !IMAGE_EXT.test(name)) {
    return {
      ok: false,
      error: "No hemos podido abrir este archivo: no parece una foto. Prueba con una foto .jpg o .png.",
    };
  }
  if (file.size > MAX_BYTES) {
    return {
      ok: false,
      error: "La foto es demasiado grande (más de 40 MB). Envíatela por WhatsApp o hazle una captura y prueba otra vez.",
    };
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await decodeImage(file);
  } catch {
    return {
      ok: false,
      error: isHeic(type, name)
        ? "Esta foto es del iPhone (formato HEIC) y este navegador no sabe abrirla. Envíatela por WhatsApp y descárgala desde allí (llega como JPG), o en el iPhone ve a Ajustes → Cámara → Formatos y elige «Más compatible»."
        : "No hemos podido abrir esta foto. Puede que esté dañada o en un formato raro. Prueba con una foto .jpg o .png.",
    };
  }
  let gray: Gray;
  try {
    gray = imageToGray(bitmap);
  } finally {
    bitmap.close();
  }
  if (Math.max(gray.width, gray.height) > MAX_SIDE) {
    const s = fitInside(gray.width, gray.height, MAX_SIDE, MAX_SIDE);
    gray = resizeGray(gray, s.width, s.height);
  }
  const analysis = analyzeImageForLaser(gray);
  current = {
    id: ++loadCounter,
    gray,
    contentClass: analysis.contentClass,
    mean: analysis.mean,
    stdev: analysis.stdev,
    suggestedMode: analysis.suggestedMode,
  };
  vectorCache = null;
  return {
    ok: true,
    width: gray.width,
    height: gray.height,
    contentClass: analysis.contentClass,
    suggestedMode: analysis.suggestedMode,
    mean: analysis.mean,
    stdev: analysis.stdev,
  };
}

function withOverride(params: LaserParams, opts: RenderOptions): LaserParams {
  if (!opts.laser) return params;
  const o = opts.laser;
  return clampLaserParams({
    ...params,
    ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)),
    suggestedBy: "manual",
  } as LaserParams);
}

export async function renderJob(opts: RenderOptions, presets: LaserPresetsMap): Promise<RenderResult> {
  if (!current) return { ok: false, error: "Vuelve a elegir la foto.", notLoaded: true };
  const img = current;
  const mode: LaserMode = opts.product === "auto" ? img.suggestedMode : opts.product;
  const kind = decideKind(mode, img.contentClass, opts.kind);
  const photoForCut = kind === "vector" && opts.kind === "auto" && img.contentClass === "photo";
  if (kind === "bitmap") return renderPhoto(img, mode, opts, presets, photoForCut);
  return renderVector(img, mode, opts, presets, photoForCut);
}

async function renderPhoto(
  img: Loaded,
  mode: LaserMode,
  opts: RenderOptions,
  presets: LaserPresetsMap,
  photoForCut: boolean,
): Promise<RenderResult> {
  const W = img.gray.width;
  const H = img.gray.height;
  let params = paramsForOutput(mode, "bitmap", presets, { mean: img.mean, stdev: img.stdev });
  params = withOverride(params, opts);
  const sizeMm = opts.sizeMm && opts.sizeMm > 0 ? opts.sizeMm : params.sizeMm;
  const { widthMm, heightMm } = photoPieceMm(sizeMm, W, H, opts.framing.fit);
  params = { ...params, sizeMm: Math.max(widthMm, heightMm) };

  const ppm = photoPxPerMm(params.linesPerCm);
  let outW = Math.max(16, Math.round(widthMm * ppm));
  let outH = Math.max(16, Math.round(heightMm * ppm));
  const long = Math.max(outW, outH);
  if (long > MAX_PHOTO_PX) {
    outW = Math.max(16, Math.round((outW * MAX_PHOTO_PX) / long));
    outH = Math.max(16, Math.round((outH * MAX_PHOTO_PX) / long));
  }

  const crop = photoCropRect(W, H, widthMm / heightMm, opts.framing);
  const cx = Math.max(0, Math.min(W - 1, Math.round(crop.x)));
  const cy = Math.max(0, Math.min(H - 1, Math.round(crop.y)));
  const cw = Math.max(1, Math.min(W - cx, Math.round(crop.w)));
  const ch = Math.max(1, Math.min(H - cy, Math.round(crop.h)));
  const region = cx === 0 && cy === 0 && cw === W && ch === H ? img.gray : extractGray(img.gray, cx, cy, cw, ch);

  // Orden de sharp en la tienda: resize → linear → normalize. Luego los retoques nuevos.
  let g = normalizeGray(linearGray(resizeGray(region, outW, outH), params.contrast, params.brightness));
  if (opts.enhance) g = enhanceDetails(g);
  g = applyLightness(g, opts.lightness);

  const b64 = await grayToJpegBase64(g, 0.85);
  const svgText = buildXcsBitmapSvg(b64, outW, outH, widthMm, heightMm, params);

  // Vista previa: tramado Stucki a las líneas/cm reales, con los colores del material.
  const dotsPerMm = Math.max(1, params.linesPerCm / 10);
  let dw = Math.max(8, Math.round(widthMm * dotsPerMm));
  let dh = Math.max(8, Math.round(heightMm * dotsPerMm));
  const dLong = Math.max(dw, dh);
  if (dLong > MAX_PREVIEW_PX) {
    dw = Math.max(8, Math.round((dw * MAX_PREVIEW_PX) / dLong));
    dh = Math.max(8, Math.round((dh * MAX_PREVIEW_PX) / dLong));
  }
  const dots = resizeGray(g, dw, dh);
  const tone: MaterialTone =
    opts.materialTone === "auto" || isCeramic(mode)
      ? defaultMaterialTone(mode, params.invert)
      : opts.materialTone;
  const palette = PALETTES[tone];
  const mask = stuckiBurnMask(dots, params.invert);
  const preview = await burnMaskToPng(mask, dw, dh, palette.base, palette.burn);
  const png = await grayToPngBlob(g);

  const warnings: string[] = [];
  if (opts.framing.fit === "fill") {
    const share = croppedShare(W, H, widthMm / heightMm, opts.framing);
    if (Math.max(share.x, share.y) > 0.06) {
      warnings.push(
        "Para llenar la pieza se recortan partes de la foto (lo que queda fuera del recuadro). Puedes moverla o elegir «Foto entera».",
      );
    }
  }
  if (cw < outW * 0.4 || ch < outH * 0.4) {
    warnings.push("La foto tiene poca resolución para este tamaño: puede salir algo borrosa.");
  }

  return {
    ok: true,
    svgText,
    mode,
    kind: "bitmap",
    operation: "engrave-photo",
    widthMm,
    heightMm,
    params,
    preview,
    png,
    pixelW: outW,
    pixelH: outH,
    pieces: 1,
    warnings,
    photoForCut,
    materialTone: tone,
  };
}

function renderVector(
  img: Loaded,
  mode: LaserMode,
  opts: RenderOptions,
  presets: LaserPresetsMap,
  photoForCut: boolean,
): RenderResult {
  let params = paramsForOutput(mode, "vector", presets);
  params = withOverride(params, opts);
  const sizeMm = opts.sizeMm && opts.sizeMm > 0 ? opts.sizeMm : params.sizeMm;
  const keyring =
    mode === "llavero" && (opts.keyring.hole || opts.keyring.borderMm > 0) ? opts.keyring : null;
  const operation = operationFor(mode, "vector");
  const key = JSON.stringify({
    img: img.id,
    detail: opts.detail,
    thickness: opts.thickness,
    keyring,
    // El agujero y el borde dependen de los mm; si no, basta con reescalar.
    size: keyring ? sizeMm : 0,
  });

  let svg: string;
  let widthMm: number;
  let heightMm: number;
  let pieces: number;
  let warnings: string[];
  const comment = svgLaserComment({ ...params, sizeMm }, operation);
  if (vectorCache && vectorCache.key === key) {
    const fitted = fitCanvasMm(sizeMm, sizeMm, vectorCache.aspect);
    widthMm = fitted.widthMm;
    heightMm = fitted.heightMm;
    svg = resizeVectorSvgMm(vectorCache.svg, widthMm, heightMm, comment);
    pieces = vectorCache.pieces;
    warnings = [...vectorCache.warnings];
  } else {
    const r = vectorizeDetail(img.gray, sizeMm, sizeMm, comment, {
      detail: opts.detail,
      thickness: opts.thickness,
      keyring,
    });
    svg = r.svg;
    widthMm = r.widthMm;
    heightMm = r.heightMm;
    pieces = r.pieces;
    warnings = r.warnings;
    vectorCache = {
      key,
      svg,
      aspect: r.widthMm / Math.max(0.01, r.heightMm),
      pieces,
      warnings: [...warnings],
    };
  }
  if (!/<path\b/i.test(svg)) {
    return {
      ok: false,
      error: "No se ha encontrado ningún dibujo que recortar. Prueba con una imagen en blanco y negro más clara.",
    };
  }
  params = { ...params, sizeMm: Math.max(widthMm, heightMm) };
  return {
    ok: true,
    svgText: svg,
    mode,
    kind: "vector",
    operation,
    widthMm,
    heightMm,
    params,
    preview: null,
    png: null,
    pixelW: null,
    pixelH: null,
    pieces,
    warnings,
    photoForCut,
    materialTone: defaultMaterialTone(mode, params.invert),
  };
}
