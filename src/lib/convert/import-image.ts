/**
 * Importación directa del editor completo (modo antiguo, sin asistente).
 * Usa el mismo motor que el asistente con las opciones por defecto.
 */

import { LASER_MODES, type LaserMode, type LaserParams } from "@/lib/laser-params";
import { loadPresets } from "@/lib/preset-store";
import { productTitle, sizeLabelCm } from "@/lib/products";
import { loadImageFile, renderImage } from "./client";
import { DEFAULT_RENDER_OPTIONS } from "./defaults";

export type LightMarfilImportImageResult =
  | {
      ok: true;
      svgText: string;
      filename: string;
      laserSummary?: string;
      resolvedMode?: LaserMode;
      widthMm?: number;
      heightMm?: number;
      laserParams?: LaserParams;
    }
  | { ok: false; error: string };

export async function importLightMarfilImageAction(
  formData: FormData,
): Promise<LightMarfilImportImageResult> {
  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Falta la foto." };
  const rawMode = String(formData.get("mode") || "auto");
  const product = (LASER_MODES as string[]).includes(rawMode) ? (rawMode as LaserMode) : "auto";
  const rawKind = String(formData.get("kind") || "auto");
  const kind = rawKind === "bitmap" || rawKind === "vector" ? rawKind : "auto";
  const loaded = await loadImageFile(file, file.name);
  if (!loaded.ok) return loaded;
  const result = await renderImage({ ...DEFAULT_RENDER_OPTIONS, product, kind }, loadPresets());
  if (!result.ok) return { ok: false, error: result.error };
  const base = file.name.replace(/\.[^.]+$/, "") || "imagen";
  return {
    ok: true,
    svgText: result.svgText,
    filename: `${base}.svg`,
    laserSummary: `${productTitle(result.mode)} · ${sizeLabelCm(result.widthMm, result.heightMm)}`,
    resolvedMode: result.mode,
    widthMm: result.widthMm,
    heightMm: result.heightMm,
    laserParams: result.params,
  };
}
