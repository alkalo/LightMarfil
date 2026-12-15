/**
 * Utilidades de path `d` para LightMarfil (DXF / desagrupar).
 */

/** Parte un `d` en subpaths. Solo es seguro si todos empiezan con `M` absoluto. */
export function splitAbsoluteMovetoSubpaths(d: string): string[] | null {
  const parts = d
    .split(/(?=[Mm])/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  if (parts.some((p) => p[0] === "m")) return null; // relativos: no partir a ciegas
  return parts;
}

/**
 * Muestrea un path SVG (longitud → puntos locales).
 * `minSeg` / `maxSeg` acotan densidad.
 */
export function samplePathLocal(
  el: SVGGeometryElement,
  opts?: { minSeg?: number; maxSeg?: number; step?: number },
): Array<[number, number]> {
  let length = 0;
  try {
    length = el.getTotalLength();
  } catch {
    return [];
  }
  if (!Number.isFinite(length) || length <= 0) return [];
  const minSeg = opts?.minSeg ?? 12;
  const maxSeg = opts?.maxSeg ?? 400;
  const step = opts?.step ?? 1.2;
  const n = Math.max(minSeg, Math.min(maxSeg, Math.ceil(length / step)));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const p = el.getPointAtLength((length * i) / n);
    pts.push([p.x, p.y]);
  }
  return pts;
}
