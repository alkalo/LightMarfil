/**
 * Importa imagen → SVG (vector paths o bitmap XCS).
 * Por defecto analiza el contenido (dibujo vs foto) y elige conversión + modo.
 * Equivale a la acción de servidor de la tienda, pero corre en el navegador.
 */

import {
  LASER_MODE_LABELS,
  LASER_MODES,
  type LaserMode,
  type LaserParams,
  defaultLaserParams,
  laserParamsFromForm,
  suggestLaserParams,
} from "@/lib/laser-params";
import { LASER_PRESETS } from "@/lib/presets";
import { analyzeImageForLaser } from "./analyze";
import { type Gray, decodeImage, imageToGray } from "./raster";
import { imageToSvgMarkup } from "./vectorize";

export type LightMarfilImportImageResult =
  | {
      ok: true;
      svgText: string;
      filename: string;
      laserSummary?: string;
      /** Modo efectivamente usado (tras Auto). */
      resolvedMode?: LaserMode;
      widthMm?: number;
      heightMm?: number;
      /** Params XCS aplicados (para sincronizar Avanzado). */
      laserParams?: LaserParams;
    }
  | { ok: false; error: string };

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/bmp",
  "image/tiff",
  "image/avif",
]);

function parseLaserMode(raw: FormDataEntryValue | null): LaserMode | "auto" {
  const v = String(raw || "auto").trim().toLowerCase();
  if (v === "auto" || v === "") return "auto";
  return (LASER_MODES as string[]).includes(v) ? (v as LaserMode) : "auto";
}

function parseConvertKind(raw: FormDataEntryValue | null): "auto" | "vector" | "bitmap" {
  const v = String(raw || "auto").trim().toLowerCase();
  if (v === "vector" || v === "bitmap") return v;
  return "auto";
}

export async function convertImage(formData: FormData): Promise<LightMarfilImportImageResult> {
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: "Falta el archivo de imagen." };
  }
  if (file.size > 40 * 1024 * 1024) {
    return { ok: false, error: "La imagen supera 40 MB." };
  }

  const modeChoice = parseLaserMode(formData.get("mode"));
  const kindChoice = parseConvertKind(formData.get("kind"));
  const useFormLaser = String(formData.get("laserParamsSource") || "") === "form";
  const presets = LASER_PRESETS;

  const type = (file.type || "").toLowerCase();
  const name = file.name.toLowerCase();
  const looksImage =
    IMAGE_TYPES.has(type) || /\.(jpe?g|png|webp|gif|bmp|tiff?|avif)$/i.test(name);
  if (!looksImage) {
    return {
      ok: false,
      error: "Formato no soportado. Usa JPG, PNG, WebP, GIF, BMP o similar.",
    };
  }

  const bitmap = await decodeImage(file);
  let image: Gray;
  try {
    image = imageToGray(bitmap);
  } finally {
    bitmap.close();
  }
  {
    const analysis = analyzeImageForLaser(image);

    const mode: LaserMode = modeChoice === "auto" ? analysis.suggestedMode : modeChoice;
    const resolvedKind = kindChoice === "auto" ? analysis.convertKind : kindChoice;

    const photoQuality = {
      mean: analysis.mean,
      stdev: analysis.stdev,
    };

    const params: LaserParams = useFormLaser
      ? laserParamsFromForm(formData, mode, presets, { readCheckboxes: true })
      : suggestLaserParams(mode, photoQuality, presets);

    const modeDefaultSize = defaultLaserParams(mode, presets).sizeMm;

    const widthRaw = Number(formData.get("widthMm") || formData.get("sizeMm") || 0);
    const heightRaw = Number(formData.get("heightMm") || formData.get("sizeMm") || 0);
    const formHasSize =
      Number.isFinite(widthRaw) &&
      widthRaw > 0 &&
      Number.isFinite(heightRaw) &&
      heightRaw > 0;

    // Auto sin override: lienzo cuadrado del preset (sizeMm×sizeMm).
    // Override: mm del panel (modo forzado, Avanzado, o Ancho/Alto editados).
    const presetSize = params.sizeMm || modeDefaultSize;
    const mmOverridden =
      formHasSize &&
      (Math.abs(widthRaw - presetSize) > 0.05 || Math.abs(heightRaw - presetSize) > 0.05);

    let widthMm: number;
    let heightMm: number;
    if ((useFormLaser || mmOverridden) && formHasSize) {
      widthMm = widthRaw;
      heightMm = heightRaw;
    } else {
      widthMm = presetSize;
      heightMm = presetSize;
    }
    params.sizeMm = Math.max(widthMm, heightMm);

    const svgText = await imageToSvgMarkup(image, {
      kind: resolvedKind,
      mode,
      widthMm,
      heightMm,
      storedPresets: presets,
      photoQuality,
      laserParams: params,
      contentClass: analysis.contentClass,
    });

    const modeLabel = LASER_MODE_LABELS[mode];
    const kindLabel = resolvedKind === "bitmap" ? "bitmap XCS" : "vector";
    const laserSummary = `Detectado: ${analysis.labelEs} → ${kindLabel} · ${modeLabel} · ${widthMm}×${heightMm} mm · ${params.powerPercent}% · ${params.speedMmS} mm/s`;

    const base = file.name.replace(/\.[^.]+$/, "") || "imagen";
    return {
      ok: true,
      svgText,
      filename: `${base}.svg`,
      laserSummary,
      resolvedMode: mode,
      widthMm,
      heightMm,
      laserParams: params,
    };
  }
}
