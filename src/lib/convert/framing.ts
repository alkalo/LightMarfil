/**
 * Encuadre de fotos (compartido entre la página y el worker).
 * - «fill»: la foto llena toda la pieza (se recortan los lados que sobren).
 * - «whole»: la foto entera, sin recortar (la pieza toma la forma de la foto).
 */

export type FitMode = "fill" | "whole";

export type Framing = {
  fit: FitMode;
  /** 1 = sin acercar; hasta 3. */
  zoom: number;
  /** −1 (izquierda/arriba) … 0 (centro) … 1 (derecha/abajo). */
  panX: number;
  panY: number;
};

export const DEFAULT_FRAMING: Framing = { fit: "fill", zoom: 1, panX: 0, panY: 0 };

export const MAX_ZOOM = 3;

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

/** Medidas de la pieza (mm). Las piezas del taller son cuadradas de `sizeMm` de lado. */
export function photoPieceMm(sizeMm: number, imgW: number, imgH: number, fit: FitMode) {
  if (fit === "fill" || imgW <= 0 || imgH <= 0) return { widthMm: sizeMm, heightMm: sizeMm };
  const aspect = imgW / imgH;
  return aspect >= 1
    ? { widthMm: sizeMm, heightMm: round1(sizeMm / aspect) }
    : { widthMm: round1(sizeMm * aspect), heightMm: sizeMm };
}

/** Parte de la foto (en píxeles) que entra en la pieza. */
export function photoCropRect(
  imgW: number,
  imgH: number,
  boxAspect: number,
  framing: Framing,
): { x: number; y: number; w: number; h: number } {
  if (framing.fit === "whole") return { x: 0, y: 0, w: imgW, h: imgH };
  const imgAspect = imgW / imgH;
  let w: number;
  let h: number;
  if (imgAspect > boxAspect) {
    h = imgH;
    w = imgH * boxAspect;
  } else {
    w = imgW;
    h = imgW / boxAspect;
  }
  const zoom = Math.max(1, Math.min(MAX_ZOOM, framing.zoom || 1));
  w /= zoom;
  h /= zoom;
  const px = Math.max(-1, Math.min(1, framing.panX || 0));
  const py = Math.max(-1, Math.min(1, framing.panY || 0));
  const cx = imgW / 2 + (px * (imgW - w)) / 2;
  const cy = imgH / 2 + (py * (imgH - h)) / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** ¿Se puede mover el encuadre en horizontal / vertical? */
export function framingSlack(imgW: number, imgH: number, boxAspect: number, framing: Framing) {
  const r = photoCropRect(imgW, imgH, boxAspect, { ...framing, panX: 0, panY: 0 });
  return { x: imgW - r.w > 1, y: imgH - r.h > 1 };
}

/** Qué parte de la foto se pierde al llenar la pieza (0…1, por eje). */
export function croppedShare(imgW: number, imgH: number, boxAspect: number, framing: Framing) {
  const r = photoCropRect(imgW, imgH, boxAspect, framing);
  return { x: 1 - r.w / imgW, y: 1 - r.h / imgH };
}
