/** Tipos compartidos entre la página y el worker de conversión. */

import type {
  BitmapMode,
  LaserMode,
  LaserOperation,
  LaserParams,
  LaserPresetsMap,
} from "@/lib/laser-params";
import type { MaterialTone, ProductChoice } from "@/lib/products";
import type { Framing } from "./framing";

export type { ProductChoice };

/** Valores de láser que se pueden cambiar a mano para un trabajo (Opciones para expertos). */
export type LaserOverride = Partial<{
  powerPercent: number;
  speedMmS: number;
  passes: number;
  linesPerCm: number;
  bitmapMode: BitmapMode;
  greyscale: boolean;
  invert: boolean;
  bidirectional: boolean;
}>;

export type KeyringOptions = { hole: boolean; holeMm: number; borderMm: number };

export type RenderOptions = {
  product: ProductChoice;
  /** auto = según producto e imagen. */
  kind: "auto" | "bitmap" | "vector";
  /** Lado largo de la pieza en mm; null = el del producto. */
  sizeMm: number | null;
  framing: Framing;
  /** −2…2, positivo = más claro (solo fotos). */
  lightness: number;
  /** Contraste local (solo fotos). */
  enhance: boolean;
  /** 0 = todo el detalle, 1 = más limpio, 2 = muy simple (solo dibujos). */
  detail: 0 | 1 | 2;
  /** −2…2 (solo dibujos). */
  thickness: number;
  keyring: KeyringOptions;
  laser: LaserOverride | null;
  /** Color del material en la vista previa (auto = según producto). */
  materialTone: "auto" | MaterialTone;
};

export type LoadInfo = {
  width: number;
  height: number;
  contentClass: "line-art" | "photo";
  suggestedMode: LaserMode;
  mean: number;
  stdev: number;
};

export type RenderOk = {
  ok: true;
  svgText: string;
  mode: LaserMode;
  kind: "bitmap" | "vector";
  operation: LaserOperation;
  widthMm: number;
  heightMm: number;
  params: LaserParams;
  /** Solo fotos: simulación del grabado sobre el material (PNG). */
  preview: Blob | null;
  /** Solo fotos: la imagen exacta que va dentro del SVG (PNG). */
  png: Blob | null;
  pixelW: number | null;
  pixelH: number | null;
  pieces: number;
  warnings: string[];
  /** Se pidió recortar pero la imagen parece una foto. */
  photoForCut: boolean;
  /** Tono del material usado en la vista previa. */
  materialTone: MaterialTone;
};

export type RenderResult = RenderOk | { ok: false; error: string; notLoaded?: boolean };

export type LoadResult = ({ ok: true } & LoadInfo) | { ok: false; error: string };

export type WorkerRequest =
  | { id: number; type: "load"; file: Blob; name: string }
  | { id: number; type: "render"; options: RenderOptions; presets: LaserPresetsMap };

export type WorkerResponse =
  | { id: number; type: "load"; result: LoadResult }
  | { id: number; type: "render"; result: RenderResult };
