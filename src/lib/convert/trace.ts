/**
 * potrace en el navegador: le damos la luminancia directamente
 * (en el servidor se le pasaba un PNG que leía con Jimp).
 */
// @ts-expect-error — módulo CommonJS interno de potrace sin tipos propios
import PotraceImpl from "potrace/lib/Potrace";
// @ts-expect-error — módulo CommonJS interno de potrace sin tipos propios
import BitmapImpl from "potrace/lib/types/Bitmap";
import type { Gray } from "./raster";

export type TraceOptions = {
  turdSize?: number;
  optTolerance?: number;
  optCurve?: boolean;
  alphaMax?: number;
  threshold?: number;
  turdPolicy?: string;
  blackOnWhite?: boolean;
  color?: string;
  background?: string;
};

type PotraceInstance = {
  _luminanceData: unknown;
  _imageLoaded: boolean;
  getSVG(): string;
};

type BitmapInstance = { data: Uint8Array };

const Potrace = PotraceImpl as unknown as new (opts: TraceOptions) => PotraceInstance;
const Bitmap = BitmapImpl as unknown as new (w: number, h: number) => BitmapInstance;

export function traceSvg(g: Gray, options: TraceOptions): string {
  const p = new Potrace(options);
  const bitmap = new Bitmap(g.width, g.height);
  bitmap.data.set(g.data);
  p._luminanceData = bitmap;
  p._imageLoaded = true;
  const svg = p.getSVG();
  if (!svg) throw new Error("No se pudo vectorizar");
  return svg;
}
