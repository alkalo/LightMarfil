import { DEFAULT_FRAMING } from "./framing";
import type { RenderOptions } from "./job-types";

/** Agujero de anilla por defecto (mm). Medir la anilla del taller y ajustarlo si hace falta. */
export const DEFAULT_HOLE_MM = 4;

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  product: "auto",
  kind: "auto",
  sizeMm: null,
  framing: DEFAULT_FRAMING,
  lightness: 0,
  enhance: false,
  detail: 0,
  thickness: 0,
  keyring: { hole: true, holeMm: DEFAULT_HOLE_MM, borderMm: 0 },
  laser: null,
  materialTone: "auto",
};
