/**
 * Exporta el SVG del editor LightMarfil a DXF (R12) con polilíneas en mm.
 * Usa el viewBox raíz (estable al zoom CSS) y escala a width/height mm del lienzo.
 * Cada subpath (M…) es una POLYLINE aparte — evita unir contorno y huecos con cortes espurios.
 */

import { samplePathLocal, splitAbsoluteMovetoSubpaths } from "@/lib/lightmarfil/path-d";

function viewBoxSize(svg: SVGSVGElement): {
  vbX: number;
  vbY: number;
  vbW: number;
  vbH: number;
} {
  const vb = svg.viewBox?.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) {
    return { vbX: vb.x, vbY: vb.y, vbW: vb.width, vbH: vb.height };
  }
  return { vbX: 0, vbY: 0, vbW: 100, vbH: 100 };
}

function parseMmAttr(svg: SVGSVGElement, which: "width" | "height"): number {
  const raw = svg.getAttribute(which) || "";
  const m = /(\d+(?:\.\d+)?)\s*mm/i.exec(raw);
  if (m) return Number(m[1]);
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : 100;
}

function localToRoot(
  svg: SVGSVGElement,
  el: SVGGeometryElement,
  x: number,
  y: number,
): [number, number] {
  const elScreen = el.getScreenCTM();
  const svgScreen = svg.getScreenCTM();
  const toRoot =
    elScreen && svgScreen
      ? svgScreen.inverse().multiply(elScreen)
      : el.getCTM();
  if (!toRoot) return [x, y];
  const pt = svg.createSVGPoint();
  pt.x = x;
  pt.y = y;
  const t = pt.matrixTransform(toRoot);
  return [t.x, t.y];
}

function toRootPts(
  svg: SVGSVGElement,
  ctmEl: SVGGeometryElement,
  local: Array<[number, number]>,
): Array<[number, number]> {
  return local.map(([x, y]) => localToRoot(svg, ctmEl, x, y));
}

/** Escala aproximada local→raíz (compensa fit/scale del grupo contenido). */
function rootScaleOf(
  svg: SVGSVGElement,
  el: SVGGeometryElement,
): number {
  const elScreen = el.getScreenCTM();
  const svgScreen = svg.getScreenCTM();
  const toRoot =
    elScreen && svgScreen
      ? svgScreen.inverse().multiply(elScreen)
      : el.getCTM();
  if (!toRoot) return 1;
  const sx = Math.hypot(toRoot.a, toRoot.b);
  const sy = Math.hypot(toRoot.c, toRoot.d);
  return Math.max(sx, sy, 1e-6);
}

function sampleOptsForRoot(
  svg: SVGSVGElement,
  ctmEl: SVGGeometryElement,
  base: { minSeg: number; maxSeg: number; stepRoot: number },
) {
  const scale = rootScaleOf(svg, ctmEl);
  // step en local ≈ step deseado en raíz / scale
  const stepLocal = base.stepRoot / scale;
  const maxSeg = Math.min(2000, Math.max(base.maxSeg, Math.ceil(base.maxSeg * scale)));
  return {
    minSeg: base.minSeg,
    maxSeg,
    step: Math.max(0.15, stepLocal),
  };
}

/**
 * Muestrea geometría en espacio del viewBox raíz.
 * Densidad según longitud en raíz (no solo local: tras «Ajustar» el scale engaña).
 */
function sampleGeometryRoot(
  svg: SVGSVGElement,
  el: SVGGeometryElement,
  ctmEl: SVGGeometryElement = el,
): Array<[number, number]> {
  const local = samplePathLocal(
    el,
    sampleOptsForRoot(svg, ctmEl, { minSeg: 16, maxSeg: 500, stepRoot: 1.0 }),
  );
  return toRootPts(svg, ctmEl, local);
}

/**
 * Parte el muestreo en polilíneas donde hay saltos (nuevo subpath / hueco).
 * Respaldo cuando el `d` tiene movetos relativos.
 */
function splitByJumps(
  pts: Array<[number, number]>,
): Array<Array<[number, number]>> {
  if (pts.length < 2) return [];
  const steps: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(
      pts[i]![0] - pts[i - 1]![0],
      pts[i]![1] - pts[i - 1]![1],
    );
    if (d > 1e-9) steps.push(d);
  }
  steps.sort((a, b) => a - b);
  const median = steps.length
    ? steps[Math.floor(steps.length / 2)]!
    : 1;
  // Umbral agresivo: un M cercano al contorno aún suele saltar > 4× el paso típico
  const jump = Math.max(median * 6, median + 1.5, 1.0);

  const out: Array<Array<[number, number]>> = [];
  let cur: Array<[number, number]> = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(
      pts[i]![0] - pts[i - 1]![0],
      pts[i]![1] - pts[i - 1]![1],
    );
    if (d > jump) {
      if (cur.length >= 2) out.push(cur);
      cur = [pts[i]!];
    } else {
      cur.push(pts[i]!);
    }
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

/** Preferir un path temporal por cada `M` absoluto (potrace); si no, saltos. */
function samplePathPolylines(
  svg: SVGSVGElement,
  pathEl: SVGPathElement,
): Array<Array<[number, number]>> {
  const d = (pathEl.getAttribute("d") || "").trim();
  if (!d) return [];
  const parts = splitAbsoluteMovetoSubpaths(d);
  const parent = pathEl.parentNode;

  if (parts && parts.length > 1 && parent) {
    const out: Array<Array<[number, number]>> = [];
    for (const part of parts) {
      const tmp = pathEl.cloneNode(false) as SVGPathElement;
      tmp.setAttribute("d", part);
      tmp.setAttribute("fill", "none");
      tmp.setAttribute("stroke", "none");
      tmp.setAttribute("opacity", "0");
      tmp.setAttribute("pointer-events", "none");
      parent.insertBefore(tmp, pathEl);
      try {
        const local = samplePathLocal(
          tmp,
          sampleOptsForRoot(svg, pathEl, {
            minSeg: 20,
            maxSeg: 360,
            stepRoot: 0.85,
          }),
        );
        const pts = toRootPts(svg, pathEl, local);
        if (pts.length >= 2) out.push(pts);
      } finally {
        tmp.remove();
      }
    }
    if (out.length) return out;
  }

  const pts = sampleGeometryRoot(svg, pathEl);
  if (pts.length < 2) return [];
  return splitByJumps(pts);
}

function sampleElementPolylines(
  svg: SVGSVGElement,
  el: SVGGeometryElement,
): Array<Array<[number, number]>> {
  if (el.tagName.toLowerCase() === "path") {
    return samplePathPolylines(svg, el as SVGPathElement);
  }
  const pts = sampleGeometryRoot(svg, el);
  return pts.length >= 2 ? [pts] : [];
}

function appendPolyline(
  lines: string[],
  ptsMm: Array<[number, number]>,
  closeEps: number,
) {
  if (ptsMm.length < 2) return false;
  const first = ptsMm[0]!;
  const last = ptsMm[ptsMm.length - 1]!;
  const closed =
    Math.hypot(first[0] - last[0], first[1] - last[1]) < closeEps ? 1 : 0;

  lines.push("0", "POLYLINE");
  lines.push("8", "0");
  lines.push("66", "1");
  lines.push("70", String(closed));

  for (const [x, y] of ptsMm) {
    lines.push("0", "VERTEX");
    lines.push("8", "0");
    lines.push("10", String(Math.round(x * 1000) / 1000));
    lines.push("20", String(Math.round(y * 1000) / 1000));
    lines.push("30", "0");
  }
  lines.push("0", "SEQEND");
  return true;
}

export type DxfExportResult = {
  text: string;
  entityCount: number;
  skipped: number;
};

/** Genera DXF ASCII R12 (POLYLINE) en milímetros del lienzo. */
export function svgElementToDxf(
  svg: SVGSVGElement,
  opts?: { widthMm?: number; heightMm?: number },
): string {
  return svgElementToDxfDetailed(svg, opts).text;
}

export function svgElementToDxfDetailed(
  svg: SVGSVGElement,
  opts?: { widthMm?: number; heightMm?: number },
): DxfExportResult {
  const geometries = Array.from(
    svg.querySelectorAll("path, polyline, polygon, line, rect, circle, ellipse"),
  ).filter((el) => {
    if (el.closest("[data-lm-ui]")) return false;
    if (el.getAttribute("data-lm-hole") === "1") return false;
    if (el.closest("defs, clipPath, mask, symbol, pattern, marker")) return false;
    if (el.getAttribute("display") === "none") return false;
    if (el.closest("[display='none']")) return false;
    // Ocultos / transparentes: no cortar
    let node: Element | null = el;
    while (node && node !== svg) {
      const vis = (node.getAttribute("visibility") || "").toLowerCase();
      if (vis === "hidden" || vis === "collapse") return false;
      const disp = (node.getAttribute("display") || "").toLowerCase();
      if (disp === "none") return false;
      const op = node.getAttribute("opacity");
      if (op != null && Number(op) === 0) return false;
      const st = (node.getAttribute("style") || "").toLowerCase();
      if (
        /visibility\s*:\s*hidden/.test(st) ||
        /display\s*:\s*none/.test(st) ||
        /opacity\s*:\s*0(?:\.0+)?\s*(;|$)/.test(st)
      ) {
        return false;
      }
      node = node.parentElement;
    }
    return true;
  }) as SVGGeometryElement[];

  const { vbX, vbY, vbW, vbH } = viewBoxSize(svg);
  const widthMm = opts?.widthMm ?? parseMmAttr(svg, "width");
  const heightMm = opts?.heightMm ?? parseMmAttr(svg, "height");
  const sx = widthMm / Math.max(0.001, vbW);
  const sy = heightMm / Math.max(0.001, vbH);

  const lines: string[] = [
    "0",
    "SECTION",
    "2",
    "HEADER",
    "9",
    "$ACADVER",
    "1",
    "AC1009",
    "0",
    "ENDSEC",
    "0",
    "SECTION",
    "2",
    "ENTITIES",
  ];

  let entityCount = 0;
  let skipped = 0;
  const closeEps = Math.max(0.05, Math.min(widthMm, heightMm) * 0.002);

  for (const el of geometries) {
    const polylines = sampleElementPolylines(svg, el);
    if (!polylines.length) {
      skipped++;
      continue;
    }
    for (const raw of polylines) {
      const ptsMm = raw.map(([x, y]) => {
        const xMm = (x - vbX) * sx;
        const yMm = (vbH - (y - vbY)) * sy;
        return [xMm, yMm] as [number, number];
      });
      if (appendPolyline(lines, ptsMm, closeEps)) entityCount++;
      else skipped++;
    }
  }

  lines.push("0", "ENDSEC", "0", "EOF");

  if (!entityCount) {
    throw new Error("No hay geometría para exportar a DXF.");
  }
  return { text: lines.join("\n"), entityCount, skipped };
}
