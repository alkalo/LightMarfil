/**
 * Catálogo de productos que ve la usuaria (paso 1) y reglas de qué se hace con cada uno.
 * Los valores de láser salen de laser-params.ts (+ ajustes guardados del taller).
 */

import {
  type LaserMode,
  type LaserPresetsMap,
  isCutMode,
  resolveModePreset,
} from "@/lib/laser-params";

export type ProductChoice = LaserMode | "auto";

export type ProductIcon =
  | "tile"
  | "magnet-photo"
  | "frame"
  | "bottle"
  | "notebook"
  | "keychain"
  | "cutout"
  | "magnet-wood"
  | "auto";

export type ProductCard = {
  id: ProductChoice;
  title: string;
  /** Qué hace el láser, en palabras llanas. */
  hint: string;
  icon: ProductIcon;
};

export const PRODUCTS: ProductCard[] = [
  { id: "baldosa", title: "Baldosa con foto", hint: "Grabar una foto en baldosa oscura", icon: "tile" },
  { id: "iman-nevera", title: "Imán de cerámica con foto", hint: "Grabar una foto en el imán", icon: "magnet-photo" },
  { id: "marco", title: "Marco con foto", hint: "Grabar una foto en madera", icon: "frame" },
  { id: "portabotellas", title: "Portabotellas con foto", hint: "Grabar una foto en la placa", icon: "bottle" },
  { id: "libreta", title: "Libreta con foto", hint: "Grabar una foto en la tapa", icon: "notebook" },
  { id: "llavero", title: "Llavero de mascota", hint: "Recortar la silueta, con agujero para la anilla", icon: "keychain" },
  { id: "corte", title: "Silueta recortada", hint: "Recortar la forma de un dibujo", icon: "cutout" },
  { id: "iman", title: "Imán de madera recortado", hint: "Recortar la forma de un dibujo", icon: "magnet-wood" },
  { id: "auto", title: "Otra cosa o no lo sé", hint: "La web mira la imagen y decide", icon: "auto" },
];

export function productTitle(id: ProductChoice): string {
  return PRODUCTS.find((p) => p.id === id)?.title ?? "Pieza";
}

/** Nombre corto para el archivo: «baldosa», «llavero»… */
export function productSlug(mode: LaserMode): string {
  return mode === "iman-nevera" ? "iman-ceramica" : mode === "iman" ? "iman-madera" : mode;
}

/**
 * ¿Foto (grabado en tonos de gris) o silueta (vectores)?
 * - Productos de solo grabado: siempre foto (un dibujo también se graba bien así).
 * - Llavero: dibujo/silueta → se recorta; foto → se graba.
 * - Silueta e imán de madera: siempre se recortan (si es una foto, se avisa).
 */
export function decideKind(
  mode: LaserMode,
  contentClass: "line-art" | "photo",
  forced: "auto" | "bitmap" | "vector",
): "bitmap" | "vector" {
  if (forced !== "auto") return forced;
  if (!isCutMode(mode)) return "bitmap";
  if (mode === "llavero") return contentClass === "line-art" ? "vector" : "bitmap";
  return "vector";
}

/** Tamaño del producto (lado, mm) según los ajustes guardados. */
export function productSizeMm(mode: LaserMode, presets?: LaserPresetsMap | null) {
  return resolveModePreset(mode, presets).sizeMm;
}

const numberEs = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const numberEs2 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });

/** 75 → «7,5» */
export function formatCm(mm: number): string {
  return numberEs.format(Math.round(mm) / 10);
}

/** «10 × 10 cm» */
export function sizeLabelCm(widthMm: number, heightMm: number): string {
  return `${formatCm(widthMm)} × ${formatCm(heightMm)} cm`;
}

export function formatNumber(n: number): string {
  return numberEs2.format(n);
}

/** Productos de cerámica (baldosa e imán de cerámica). */
export function isCeramic(mode: LaserMode) {
  return mode === "baldosa" || mode === "iman-nevera";
}

export type MaterialTone = "dark" | "light";

/**
 * Color del material para la vista previa:
 * cerámica → oscura (el láser deja blanco); madera → clara salvo que se grabe con
 * «Invertir» (en el taller eso es madera oscura o pintada).
 */
export function defaultMaterialTone(mode: LaserMode, invert: boolean): MaterialTone {
  if (isCeramic(mode)) return "dark";
  return invert ? "dark" : "light";
}
