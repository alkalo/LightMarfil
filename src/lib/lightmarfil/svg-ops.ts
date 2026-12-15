/**
 * Operaciones SVG mínimas para LightMarfil (selección, borrar, desagrupar, tamaño).
 */

import { splitAbsoluteMovetoSubpaths } from "@/lib/lightmarfil/path-d";

const SELECTABLE =
  "path, polyline, polygon, line, rect, circle, ellipse, image, text, g";
const SELECTABLE_TAGS = new Set(
  SELECTABLE.split(", ").map((t) => t.trim()),
);

const CONTENT_ATTR = "data-lm-content";
const SVG_NS = "http://www.w3.org/2000/svg";

/** Contador monotónico: evita colisiones de data-lm-id en el mismo ms. */
let lmIdSeq = 0;

function isMetaTag(tag: string) {
  return (
    tag === "defs" ||
    tag === "metadata" ||
    tag === "title" ||
    tag === "desc" ||
    tag === "style"
  );
}

function isSelectableEl(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (!SELECTABLE_TAGS.has(tag)) return false;
  if (el.getAttribute("data-lm-ui") != null) return false;
  if (el.getAttribute(CONTENT_ATTR) != null) return false;
  return true;
}

function directSelectableChildren(parent: Element): Element[] {
  return Array.from(parent.children).filter((c) => isSelectableEl(c));
}

/**
 * Contenedor de lámina (no pieza atómica): un solo <g> que envuelve varias
 * piezas/paths. No confundir con g[data-lm-piece] ni capas capa-N.
 */
function isSheetWrapperGroup(el: Element): boolean {
  if (el.tagName.toLowerCase() !== "g") return false;
  if (el.getAttribute(CONTENT_ATTR) != null) return false;
  if (el.getAttribute("data-lm-piece") != null) return false;
  if (el.getAttribute("data-lm-hole") != null) return false;
  const id = el.getAttribute("id") || "";
  if (/^capa-\d+/i.test(id)) return false;
  return directSelectableChildren(el).length >= 2;
}

/** Abre wrappers triviales para que la selección/escala no actúe sobre toda la lámina. */
function unwrapSheetWrappers(elements: Element[]): Element[] {
  let current = elements.filter((el) => el.isConnected);
  for (let depth = 0; depth < 8; depth++) {
    if (current.length === 1 && isSheetWrapperGroup(current[0]!)) {
      current = directSelectableChildren(current[0]!);
      continue;
    }
    break;
  }
  return current;
}

/**
 * Si la selección apunta a un wrapper de lámina, usa sus hijos (piezas reales).
 * g[data-lm-piece] y capas capa-N se dejan intactos.
 */
export function expandToAtomicPieces(elements: Element[]): Element[] {
  const out: Element[] = [];
  const queue = [...elements];
  while (queue.length) {
    const el = queue.shift()!;
    if (!el.isConnected) continue;
    if (isSheetWrapperGroup(el)) {
      const kids = directSelectableChildren(el);
      if (kids.length) {
        queue.unshift(...kids);
        continue;
      }
    }
    out.push(el);
  }
  return out;
}

/** Grupo raíz del dibujo; el fit/centrado vive aquí y no rompe transforms de piezas. */
export function ensureContentGroup(svg: SVGSVGElement): SVGGElement {
  const existing = svg.querySelector(
    `:scope > g[${CONTENT_ATTR}]`,
  ) as SVGGElement | null;
  if (existing) return existing;

  const g = svg.ownerDocument!.createElementNS(SVG_NS, "g") as SVGGElement;
  g.setAttribute(CONTENT_ATTR, "1");

  const toMove = Array.from(svg.children).filter((el) => {
    if (el.getAttribute("data-lm-ui") != null) return false;
    return !isMetaTag(el.tagName.toLowerCase());
  });
  for (const el of toMove) g.appendChild(el);
  svg.appendChild(g);
  return g;
}

function contentRoot(svg: SVGSVGElement): Element {
  return (
    (svg.querySelector(`:scope > g[${CONTENT_ATTR}]`) as Element | null) || svg
  );
}

export function listSelectable(svg: SVGSVGElement): Element[] {
  const root = contentRoot(svg);
  const rootKids = Array.from(root.children).filter((el) => {
    const tag = el.tagName.toLowerCase();
    if (isMetaTag(tag)) return false;
    if (el.getAttribute("data-lm-ui") != null) return false;
    if (el.getAttribute(CONTENT_ATTR) != null) return false;
    return true;
  });
  const topLevel = rootKids.filter((el) =>
    SELECTABLE_TAGS.has(el.tagName.toLowerCase()),
  );
  if (topLevel.length > 0) return unwrapSheetWrappers(topLevel);

  const nested = Array.from(root.querySelectorAll(SELECTABLE)).filter((el) => {
    if (el.closest("[data-lm-ui]")) return false;
    if (el.getAttribute(CONTENT_ATTR) != null) return false;
    const parent = el.parentNode;
    if (
      parent &&
      parent !== root &&
      parent instanceof Element &&
      parent.tagName.toLowerCase() === "g"
    ) {
      return false;
    }
    return true;
  });
  return unwrapSheetWrappers(nested);
}

export function ensureElementIds(svg: SVGSVGElement) {
  ensureContentGroup(svg);
  const used = new Set<string>();
  for (const el of listSelectable(svg)) {
    const existing = el.getAttribute("data-lm-id");
    if (existing && !used.has(existing)) {
      used.add(existing);
      continue;
    }
    let id = "";
    do {
      id = `lm-${(++lmIdSeq).toString(36)}`;
    } while (used.has(id));
    el.setAttribute("data-lm-id", id);
    used.add(id);
  }
}

export function deleteElements(svg: SVGSVGElement, elements: Element[]) {
  for (const el of [...elements]) {
    if (!el.isConnected) continue;

    // Borrar un “ojo” transparente → quitar ese subpath del path anfitrión
    if (el.getAttribute("data-lm-hole") === "1") {
      const hostId = el.getAttribute("data-lm-hole-host");
      const holeD = (el.getAttribute("d") || "").trim();
      if (hostId && holeD) {
        const host = svg.querySelector(
          `[data-lm-id="${cssEscape(hostId)}"]`,
        ) as Element | null;
        if (host) removeSubpathFromHost(host, holeD);
      }
      el.remove();
      continue;
    }

    // Borrar el cuerpo → quitar overlays de hueco ligados
    const id = el.getAttribute("data-lm-id");
    if (id) {
      svg
        .querySelectorAll(`[data-lm-hole-host="${cssEscape(id)}"]`)
        .forEach((h) => h.remove());
    }
    el.remove();
  }
}

function cssEscape(id: string) {
  // Evitar romper el selector si el id tiene comillas (nuestros ids son lm-…)
  return id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function normalizePathD(d: string) {
  return d.replace(/\s+/g, " ").trim();
}

/** Quita un subpath `M…` del `d` del anfitrión (tras borrar el overlay del hueco). */
function removeSubpathFromHost(host: Element, holeD: string) {
  const d = (host.getAttribute("d") || "").trim();
  const parts = splitAbsoluteMovetoSubpaths(d);
  if (!parts || parts.length <= 1) return;
  const want = normalizePathD(holeD);
  const next = parts.filter((p) => normalizePathD(p) !== want);
  if (next.length === parts.length) return;
  if (!next.length) {
    host.remove();
    return;
  }
  host.setAttribute("d", next.join(" "));
  if (next.length === 1) host.setAttribute("fill-rule", "nonzero");
}

/**
 * Incluye overlays de hueco (o el anfitrión) para mover/escalar juntos
 * y no desalinear el aspecto evenodd.
 */
export function withLinkedHoleOverlays(
  svg: SVGSVGElement,
  elements: Element[],
): Element[] {
  const out = new Set<Element>();
  for (const el of elements) {
    if (!el.isConnected) continue;
    out.add(el);
    const holeHost = el.getAttribute("data-lm-hole-host");
    if (el.getAttribute("data-lm-hole") === "1" && holeHost) {
      const host = svg.querySelector(
        `[data-lm-id="${cssEscape(holeHost)}"]`,
      ) as Element | null;
      if (host) out.add(host);
      svg
        .querySelectorAll(`[data-lm-hole-host="${cssEscape(holeHost)}"]`)
        .forEach((h) => out.add(h));
      continue;
    }
    const id = el.getAttribute("data-lm-id");
    if (id) {
      svg
        .querySelectorAll(`[data-lm-hole-host="${cssEscape(id)}"]`)
        .forEach((h) => out.add(h));
    }
  }
  return [...out];
}

/**
 * Elementos sobre los que aplicar move/scale/rotate:
 * abre wrappers de lámina y mantiene overlays de hueco alineados.
 */
export function resolveEditableElements(
  svg: SVGSVGElement,
  elements: Element[],
): Element[] {
  return withLinkedHoleOverlays(svg, expandToAtomicPieces(elements));
}

/** Desagrupar <g>: hijos suben al padre. Propaga transform y presentación. */
export function ungroupElements(elements: Element[]) {
  const PRESENTATION = [
    "fill",
    "fill-opacity",
    "fill-rule",
    "stroke",
    "stroke-width",
    "stroke-opacity",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-dasharray",
    "opacity",
    "color",
  ] as const;

  for (const el of elements) {
    if (el.tagName.toLowerCase() !== "g") continue;
    if (el.getAttribute(CONTENT_ATTR) != null) continue;
    const parent = el.parentNode;
    if (!parent) continue;
    const gTransform = el.getAttribute("transform") || "";
    for (const child of Array.from(el.childNodes)) {
      if (!(child instanceof Element)) {
        parent.insertBefore(child, el);
        continue;
      }
      if (gTransform) {
        const existing = child.getAttribute("transform") || "";
        child.setAttribute("transform", `${gTransform} ${existing}`.trim());
      }
      for (const attr of PRESENTATION) {
        const v = el.getAttribute(attr);
        if (v != null && !child.hasAttribute(attr)) {
          child.setAttribute(attr, v);
        }
      }
      parent.insertBefore(child, el);
    }
    el.remove();
  }
}

type PathPartBox = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
  cx: number;
  cy: number;
};

/** BBox + área vía getBBox (reutiliza un path temporal). */
function pathPartBBox(svg: SVGSVGElement, d: string): PathPartBox | null {
  const doc = svg.ownerDocument;
  if (!doc) return null;
  let tmp = svg.querySelector(
    "path[data-lm-tmp-bbox]",
  ) as SVGPathElement | null;
  if (!tmp) {
    tmp = doc.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    ) as SVGPathElement;
    tmp.setAttribute("data-lm-tmp-bbox", "1");
    tmp.setAttribute("data-lm-ui", "1");
    tmp.setAttribute("fill", "none");
    tmp.setAttribute("visibility", "hidden");
    tmp.setAttribute("pointer-events", "none");
    svg.appendChild(tmp);
  }
  tmp.setAttribute("d", d);
  try {
    const b = tmp.getBBox();
    const w = Math.max(0, b.width);
    const h = Math.max(0, b.height);
    if (w < 0.25 && h < 0.25) return null;
    return {
      minX: b.x,
      minY: b.y,
      maxX: b.x + w,
      maxY: b.y + h,
      area: w * h,
      cx: b.x + w / 2,
      cy: b.y + h / 2,
    };
  } catch {
    return null;
  }
}

function clearTmpBBox(svg: SVGSVGElement) {
  svg.querySelectorAll("path[data-lm-tmp-bbox]").forEach((el) => el.remove());
}

/** Área aproximada vía getBBox (para decidir contorno vs hueco). */
function pathPartArea(svg: SVGSVGElement, d: string): number {
  return pathPartBBox(svg, d)?.area ?? 0;
}

function isSolidPaint(fill: string | null): boolean {
  if (fill == null) return true;
  const v = fill.trim().toLowerCase();
  return v !== "" && v !== "none" && v !== "transparent";
}

/**
 * Parte paths compuestos (varios M absolutos) en piezas independientes:
 * un path por contorno exterior + sus huecos (evenodd).
 * Devuelve cuántas piezas nuevas se crearon (raíces − paths procesados).
 */
export function splitCompoundPathsIntoPieces(
  svg: SVGSVGElement,
  elements: Element[],
): number {
  let created = 0;
  for (const el of [...elements]) {
    if (!el.isConnected) continue;
    if (el.tagName.toLowerCase() !== "path") continue;
    if (el.getAttribute("data-lm-hole") === "1") continue;
    if (!isSolidPaint(el.getAttribute("fill"))) continue;

    const d = (el.getAttribute("d") || "").trim();
    if (!d) continue;
    const parts = splitAbsoluteMovetoSubpaths(d);
    if (!parts || parts.length <= 1) continue;

    const parent = el.parentNode;
    if (!parent) continue;

    const hostId = el.getAttribute("data-lm-id");
    if (hostId) {
      svg
        .querySelectorAll(`[data-lm-hole-host="${cssEscape(hostId)}"]`)
        .forEach((h) => h.remove());
    }

    type Sub = PathPartBox & { part: string; i: number };
    const subs: Sub[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const box = pathPartBBox(svg, part);
      if (!box || box.area < 0.5) continue;
      subs.push({ ...box, part, i });
    }
    if (subs.length <= 1) continue;

    const contains = (outer: Sub, inner: Sub) => {
      // Contenedor claramente mayor; centro del hijo dentro del bbox
      if (outer.area < inner.area * 1.5) return false;
      return (
        inner.cx >= outer.minX &&
        inner.cx <= outer.maxX &&
        inner.cy >= outer.minY &&
        inner.cy <= outer.maxY
      );
    };

    const parentOf = subs.map(() => -1);
    for (let i = 0; i < subs.length; i++) {
      let best = -1;
      let bestArea = Infinity;
      for (let j = 0; j < subs.length; j++) {
        if (i === j) continue;
        if (!contains(subs[j]!, subs[i]!)) continue;
        if (subs[j]!.area < bestArea) {
          bestArea = subs[j]!.area;
          best = j;
        }
      }
      parentOf[i] = best;
    }

    let roots = subs.map((_, i) => i).filter((i) => parentOf[i] === -1);

    // Un solo “fondo” enorme que engulle todo → promover piezas medianas a raíz
    if (roots.length <= 1 && subs.length >= 3) {
      const areas = subs.map((s) => s.area).sort((a, b) => a - b);
      const median = areas[Math.floor(areas.length / 2)]!;
      const minRoot = Math.max(median * 0.25, areas[0]! * 2);
      for (let i = 0; i < subs.length; i++) {
        if (subs[i]!.area >= minRoot) parentOf[i] = -1;
      }
      // Reasignar huecos pequeños al contenedor más pequeño
      for (let i = 0; i < subs.length; i++) {
        if (parentOf[i] === -1 && subs[i]!.area >= minRoot) continue;
        let best = -1;
        let bestArea = Infinity;
        for (let j = 0; j < subs.length; j++) {
          if (i === j) continue;
          if (parentOf[j] !== -1) continue; // solo raíces candidatas
          if (subs[j]!.area < minRoot) continue;
          if (!contains(subs[j]!, subs[i]!)) continue;
          if (subs[j]!.area < bestArea) {
            bestArea = subs[j]!.area;
            best = j;
          }
        }
        parentOf[i] = best;
      }
      roots = subs.map((_, i) => i).filter((i) => parentOf[i] === -1);
    }

    if (roots.length <= 1) continue;

    const childrenOf = (root: number): string[] => {
      const out: string[] = [subs[root]!.part];
      for (let i = 0; i < subs.length; i++) {
        if (i === root) continue;
        // Cadena de padres hasta root
        let p = parentOf[i]!;
        let guard = 0;
        while (p >= 0 && p !== root && guard++ < subs.length) {
          p = parentOf[p]!;
        }
        if (p === root) out.push(subs[i]!.part);
      }
      return out;
    };

    const transform = el.getAttribute("transform");
    const fill = el.getAttribute("fill") || "#000000";
    const fillOpacity = el.getAttribute("fill-opacity");
    const opacity = el.getAttribute("opacity");

    for (let r = 0; r < roots.length; r++) {
      const root = roots[r]!;
      const pieceD = childrenOf(root).join(" ");
      const p = el.cloneNode(false) as Element;
      p.setAttribute("d", pieceD);
      p.setAttribute("fill", fill);
      p.setAttribute("fill-rule", "evenodd");
      p.setAttribute("stroke", "none");
      if (fillOpacity != null) p.setAttribute("fill-opacity", fillOpacity);
      if (opacity != null) p.setAttribute("opacity", opacity);
      if (transform) p.setAttribute("transform", transform);
      p.setAttribute("data-lm-piece", String(r + 1));
      p.removeAttribute("data-lm-id");
      p.removeAttribute("data-lm-selected");
      p.removeAttribute("data-lm-hole");
      p.removeAttribute("data-lm-hole-host");
      parent.insertBefore(p, el);
      created++;
    }
    el.remove();
  }
  clearTmpBBox(svg);
  ensureElementIds(svg);
  return created;
}

/**
 * Prepara huecos seleccionables SIN cambiar el dibujo:
 * el path original (evenodd) se deja igual; se añaden overlays transparentes
 * por cada subpath interior para poder seleccionarlos y borrarlos.
 */
export function breakApartElements(svg: SVGSVGElement, elements: Element[]) {
  ensureElementIds(svg);
  for (const el of [...elements]) {
    if (!el.isConnected) continue;
    if (el.tagName.toLowerCase() === "g") {
      ungroupElements([el]);
      continue;
    }
    if (el.tagName.toLowerCase() !== "path") continue;
    if (el.getAttribute("data-lm-hole") === "1") continue;

    const hostId = el.getAttribute("data-lm-id");
    if (!hostId) continue;
    // Ya extraído
    if (svg.querySelector(`[data-lm-hole-host="${cssEscape(hostId)}"]`)) {
      continue;
    }

    const d = (el.getAttribute("d") || "").trim();
    if (!d) continue;
    const parts = splitAbsoluteMovetoSubpaths(d);
    if (!parts || parts.length <= 1) continue;
    if (!isSolidPaint(el.getAttribute("fill"))) continue;

    const parent = el.parentNode;
    if (!parent) continue;

    const ranked = parts
      .map((part, i) => ({
        part,
        i,
        area: pathPartArea(svg, part),
      }))
      .sort((a, b) => b.area - a.area || a.i - b.i);
    const bodyIdx = ranked[0]?.i ?? 0;

    // Overlays solo para subpaths que no son el contorno mayor
    for (const { part, i } of ranked) {
      if (i === bodyIdx) continue;
      const p = el.cloneNode(false) as Element;
      p.setAttribute("d", part);
      p.setAttribute("fill", "transparent");
      p.setAttribute("fill-opacity", "0");
      p.setAttribute("stroke", "none");
      p.setAttribute("pointer-events", "all");
      p.setAttribute("data-lm-hole", "1");
      p.setAttribute("data-lm-hole-host", hostId);
      p.removeAttribute("data-lm-id");
      p.removeAttribute("data-lm-selected");
      // Encima del cuerpo para recibir el clic en el ojo
      if (el.nextSibling) parent.insertBefore(p, el.nextSibling);
      else parent.appendChild(p);
    }
  }
  ensureElementIds(svg);
}

/**
 * Desagrupa <g> y separa paths compuestos en piezas independientes.
 * En selecciones pequeñas (≤6 paths, sin split) prepara overlays de ojos.
 */
export function ungroupOrBreakApart(
  svg: SVGSVGElement,
  elements: Element[],
): number {
  if (!elements.length) return 0;
  const targets = [...elements];
  const before = listSelectable(svg).length;
  const groups = targets.filter((el) => el.tagName.toLowerCase() === "g");
  const singletonPaths: Element[] = [];
  for (const g of groups) {
    const paths = Array.from(g.querySelectorAll("path"));
    if (paths.length === 1 && paths[0]) singletonPaths.push(paths[0]);
  }
  const didUngroup = groups.length > 0;
  ungroupElements(groups);

  const paths = [
    ...targets.filter(
      (el) => el.isConnected && el.tagName.toLowerCase() === "path",
    ),
    ...singletonPaths.filter((el) => el.isConnected),
  ];

  // Láminas densas: partir path compuesto en piezas seleccionables
  const splitCreated = splitCompoundPathsIntoPieces(svg, paths);

  // Overlay de ojos solo si no separamos y la selección es manejable
  const remaining = paths.filter((el) => el.isConnected);
  if (splitCreated === 0 && remaining.length > 0 && remaining.length <= 6) {
    breakApartElements(svg, remaining);
  }

  ensureElementIds(svg);
  const after = listSelectable(svg).length;
  const delta = after - before;
  if (splitCreated > 0) return Math.max(delta, splitCreated);
  if (didUngroup && delta <= 0) return Math.max(1, paths.length || 1);
  return Math.max(0, delta);
}

/** Bounds de elementos en coords del viewBox SVG (independiente del zoom CSS). */
export function unionBoundsSvg(
  svg: SVGSVGElement,
  elements: Element[],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  const svgScreen = svg.getScreenCTM();

  for (const el of elements) {
    try {
      const g = el as SVGGraphicsElement;
      const b = g.getBBox();
      if (!Number.isFinite(b.width) || !Number.isFinite(b.height)) continue;
      // getScreenCTM del elemento + inverso del SVG → user space del viewBox
      // (no mezclar getCTM con getScreenCTM: eso dependía del zoom CSS)
      const elScreen = g.getScreenCTM();
      if (!elScreen || !svgScreen) {
        const corners = [
          [b.x, b.y],
          [b.x + b.width, b.y],
          [b.x, b.y + b.height],
          [b.x + b.width, b.y + b.height],
        ];
        for (const [x, y] of corners) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
          any = true;
        }
        continue;
      }
      const toSvg = svgScreen.inverse().multiply(elScreen);
      const corners = [
        [b.x, b.y],
        [b.x + b.width, b.y],
        [b.x, b.y + b.height],
        [b.x + b.width, b.y + b.height],
      ] as const;
      for (const [x, y] of corners) {
        const p = svg.createSVGPoint();
        p.x = x;
        p.y = y;
        const t = p.matrixTransform(toSvg);
        minX = Math.min(minX, t.x);
        minY = Math.min(minY, t.y);
        maxX = Math.max(maxX, t.x);
        maxY = Math.max(maxY, t.y);
        any = true;
      }
    } catch {
      /* ignore */
    }
  }
  if (!any) return null;
  return { minX, minY, maxX, maxY };
}

/** Consolida la cadena transform en una sola matriz (evita drift). */
export function bakeElementTransform(el: Element) {
  const g = el as SVGGraphicsElement;
  try {
    const list = g.transform?.baseVal;
    if (list && list.numberOfItems > 1) {
      list.consolidate();
    }
  } catch {
    /* ignore */
  }
}

function bakeAll(elements: Element[]) {
  for (const el of elements) bakeElementTransform(el);
}

function viewBoxSize(svg: SVGSVGElement): { vbW: number; vbH: number } {
  const vb = svg.viewBox?.baseVal;
  return {
    vbW: vb && vb.width > 0 ? vb.width : 100,
    vbH: vb && vb.height > 0 ? vb.height : 100,
  };
}

function fitTransformForBounds(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  vbW: number,
  vbH: number,
  margin: number,
): string | null {
  const contentW = Math.max(0.001, bounds.maxX - bounds.minX);
  const contentH = Math.max(0.001, bounds.maxY - bounds.minY);
  const targetW = vbW * (1 - margin * 2);
  const targetH = vbH * (1 - margin * 2);
  const factor = Math.min(targetW / contentW, targetH / contentH);
  if (!Number.isFinite(factor) || factor <= 0) return null;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return `translate(${vbW / 2} ${vbH / 2}) scale(${factor}) translate(${-cx} ${-cy})`;
}

/**
 * Escala y centra el contenido para llenar el viewBox del lienzo (con margen %).
 * Sin selección: sustituye el transform del grupo raíz (no apila).
 * Con selección: mide, aplica un fit y consolida (no apila sin control).
 */
export function fitContentToCanvas(
  svg: SVGSVGElement,
  elements?: Element[],
  margin = 0.04,
): boolean {
  ensureContentGroup(svg);
  const { vbW, vbH } = viewBoxSize(svg);

  if (!elements?.length) {
    const g = ensureContentGroup(svg);
    g.removeAttribute("transform");
    const els = listSelectable(svg);
    if (!els.length) return false;
    const bounds = unionBoundsSvg(svg, els);
    if (!bounds) return false;
    const fit = fitTransformForBounds(bounds, vbW, vbH, margin);
    if (!fit) return false;
    g.setAttribute("transform", fit);
    return true;
  }

  bakeAll(elements);
  const bounds = unionBoundsSvg(svg, elements);
  if (!bounds) return false;
  const contentW = Math.max(0.001, bounds.maxX - bounds.minX);
  const contentH = Math.max(0.001, bounds.maxY - bounds.minY);
  const targetW = vbW * (1 - margin * 2);
  const targetH = vbH * (1 - margin * 2);
  const factor = Math.min(targetW / contentW, targetH / contentH);
  if (!Number.isFinite(factor) || factor <= 0) return false;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  for (const el of elements) {
    const local = rootUserToParentLocal(svg, el, cx, cy);
    scaleElementsAboutPoint(svg, [el], factor, factor, local.x, local.y);
  }
  // Remedir: con CTM no uniforme el centro puede derivar tras el scale
  const after = unionBoundsSvg(svg, elements);
  if (!after) return true;
  const cx2 = (after.minX + after.maxX) / 2;
  const cy2 = (after.minY + after.maxY) / 2;
  nudgeElementsRootSpace(svg, elements, vbW / 2 - cx2, vbH / 2 - cy2);
  bakeAll(elements);
  return true;
}

/** Centra la selección en el lienzo sin escalar. */
export function centerContentOnCanvas(
  svg: SVGSVGElement,
  elements?: Element[],
): boolean {
  ensureContentGroup(svg);
  const els = elements?.length ? elements : listSelectable(svg);
  if (!els.length) return false;
  const { vbW, vbH } = viewBoxSize(svg);

  if (!elements?.length) {
    const g = ensureContentGroup(svg);
    bakeElementTransform(g);
    const afterBake = unionBoundsSvg(svg, els);
    if (!afterBake) return false;
    const cx2 = (afterBake.minX + afterBake.maxX) / 2;
    const cy2 = (afterBake.minY + afterBake.maxY) / 2;
    const dx2 = vbW / 2 - cx2;
    const dy2 = vbH / 2 - cy2;
    if (!dx2 && !dy2) return true;
    const existing = g.getAttribute("transform") || "";
    g.setAttribute("transform", `translate(${dx2} ${dy2}) ${existing}`.trim());
    bakeElementTransform(g);
    return true;
  }

  const bounds = unionBoundsSvg(svg, els);
  if (!bounds) return false;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const dx = vbW / 2 - cx;
  const dy = vbH / 2 - cy;
  if (!dx && !dy) return true;
  nudgeElementsRootSpace(svg, els, dx, dy);
  bakeAll(els);
  return true;
}

/** Borra la pieza con mayor área en espacio del viewBox (suele ser el fondo). */
export function deleteLargestElement(svg: SVGSVGElement): boolean {
  const els = listSelectable(svg);
  if (!els.length) return false;
  let best: Element | null = null;
  let bestArea = -1;
  for (const el of els) {
    if (el.getAttribute("data-lm-hole") === "1") continue;
    const b = unionBoundsSvg(svg, [el]);
    if (!b) continue;
    const area = Math.abs((b.maxX - b.minX) * (b.maxY - b.minY));
    if (area > bestArea) {
      bestArea = area;
      best = el;
    }
  }
  if (!best) return false;
  deleteElements(svg, [best]);
  return true;
}

export function setSvgSizeMm(
  svg: SVGSVGElement,
  widthMm: number,
  heightMm?: number,
  opts?: { preserveAspectRatio?: string },
) {
  const h = heightMm ?? widthMm;
  svg.setAttribute("width", `${widthMm}mm`);
  svg.setAttribute("height", `${h}mm`);
  // No forzar "meet": el caller decide (libre = "none")
  if (opts?.preserveAspectRatio) {
    svg.setAttribute("preserveAspectRatio", opts.preserveAspectRatio);
  }
}

/** Lee aspect del viewBox (ancho/alto). */
export function getSvgViewAspect(svg: SVGSVGElement): number | null {
  const vb = svg.viewBox?.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) return vb.width / vb.height;
  const w = Number.parseFloat(svg.getAttribute("width") || "");
  const h = Number.parseFloat(svg.getAttribute("height") || "");
  if (w > 0 && h > 0) return w / h;
  return null;
}

export function clientToSvgPoint(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: 0, y: 0 };
  const pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const local = pt.matrixTransform(ctm.inverse());
  return { x: local.x, y: local.y };
}

/**
 * Punto de pantalla → espacio de usuario del *padre* del elemento.
 * Las piezas viven bajo g[data-lm-content] (con scale/translate del fit);
 * translate/scale de la pieza van en ese espacio, no en el viewBox raíz.
 */
export function clientToParentUserPoint(
  svg: SVGSVGElement,
  el: Element,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const parent = el.parentNode;
  const ctm =
    parent instanceof SVGGraphicsElement
      ? parent.getScreenCTM()
      : svg.getScreenCTM();
  if (!ctm) return { x: 0, y: 0 };
  const pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const local = pt.matrixTransform(ctm.inverse());
  return { x: local.x, y: local.y };
}

/** viewBox raíz → espacio del padre del elemento (para anclas de escala/rotación). */
export function rootUserToParentLocal(
  svg: SVGSVGElement,
  el: Element,
  x: number,
  y: number,
): { x: number; y: number } {
  const svgCtm = svg.getScreenCTM();
  const parent = el.parentNode;
  const parentCtm =
    parent instanceof SVGGraphicsElement
      ? parent.getScreenCTM()
      : svgCtm;
  if (!svgCtm || !parentCtm) return { x, y };
  const pt = svg.createSVGPoint();
  pt.x = x;
  pt.y = y;
  const screen = pt.matrixTransform(svgCtm);
  const q = svg.createSVGPoint();
  q.x = screen.x;
  q.y = screen.y;
  const local = q.matrixTransform(parentCtm.inverse());
  return { x: local.x, y: local.y };
}

/** Delta en viewBox raíz → delta en espacio del padre. */
export function rootDeltaToParentLocal(
  svg: SVGSVGElement,
  el: Element,
  dx: number,
  dy: number,
): { dx: number; dy: number } {
  const a = rootUserToParentLocal(svg, el, 0, 0);
  const b = rootUserToParentLocal(svg, el, dx, dy);
  return { dx: b.x - a.x, dy: b.y - a.y };
}

function rectOverlapArea(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): number {
  const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return w * h;
}

/**
 * Selección por recuadro: piezas compactas cuyo centro cae en el marco
 * o que están mayormente cubiertas. Ignora fondos/lámina enorme.
 * Con includeHoles (Shift/aditivo) también incluye overlays de ojo.
 */
export function hitTestMarquee(
  svg: SVGSVGElement,
  screenRect: { left: number; top: number; right: number; bottom: number },
  opts?: { includeHoles?: boolean },
): string[] {
  const frame = svg.getBoundingClientRect();
  const frameArea = Math.max(1, frame.width * frame.height);
  const frameMax = Math.max(frame.width, frame.height);
  const mqW = Math.max(1, screenRect.right - screenRect.left);
  const mqH = Math.max(1, screenRect.bottom - screenRect.top);
  const mqArea = mqW * mqH;
  const all = listSelectable(svg);
  const many = all.length >= 6;
  const includeHoles = opts?.includeHoles === true;
  // Marco pequeño sobre pocos elementos → incluir ojos para borrado en bloque
  const smallMarquee = mqArea < frameArea * 0.12;

  type Cand = { id: string; area: number; frac: number; hole: boolean };
  const cands: Cand[] = [];

  for (const el of all) {
    const id = el.getAttribute("data-lm-id");
    if (!id) continue;
    const isHole = el.getAttribute("data-lm-hole") === "1";
    if (isHole && !includeHoles && !(smallMarquee && all.length <= 40)) {
      continue;
    }

    const r = selectionScreenBounds([el]);
    if (!r || r.width < 1 || r.height < 1) continue;

    const area = r.width * r.height;
    const frac = area / frameArea;
    const span = Math.max(r.width, r.height) / frameMax;
    const ratio = r.width / Math.max(1, r.height);

    // Líneas/títulos y fondos de lámina: no enmarcan piezas (sí en marco aditivo chico)
    if (!isHole && many && (ratio > 8 || ratio < 0.12) && !includeHoles) {
      continue;
    }
    if (!isHole && many && frac > 0.45 && span > 0.7) continue;
    // Pieza mucho más grande que el marco → solo rozaba el borde
    if (!isHole && many && area > mqArea * 6 && frac > 0.15) continue;

    const overlap = rectOverlapArea(r, screenRect);
    if (overlap <= 0) continue;

    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const centerIn =
      cx >= screenRect.left &&
      cx <= screenRect.right &&
      cy >= screenRect.top &&
      cy <= screenRect.bottom;
    const covered = overlap / area;
    const mqCovered = overlap / mqArea;
    // Centro dentro, ≥15% de la pieza cubierta, o pieza casi dentro del marco
    if (!centerIn && covered < 0.15 && mqCovered < 0.06) continue;

    cands.push({ id, area, frac, hole: isHole });
  }

  if (!cands.length) return [];

  // Si el marco pilló un outlier enorme junto a piezas chicas, quitarlo
  if (cands.length >= 3) {
    const solid = cands.filter((c) => !c.hole);
    const pool = solid.length >= 3 ? solid : cands;
    const areas = pool.map((c) => c.area).sort((a, b) => a - b);
    const median = areas[Math.floor(areas.length / 2)]!;
    const filtered = cands.filter(
      (c) => c.hole || c.area <= median * 20 || c.frac < 0.35,
    );
    if (filtered.length) return filtered.map((c) => c.id);
  }
  return cands.map((c) => c.id);
}

/**
 * Elige la pieza más adecuada bajo el punto.
 * Prefiere collares compactos frente a títulos/líneas, pero siempre
 * permite seleccionar si solo hay 1–3 piezas o el hit es claro.
 */
export function pickSelectableAt(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): Element | null {
  const frame = svg.getBoundingClientRect();
  const frameArea = Math.max(1, frame.width * frame.height);
  const frameMax = Math.max(frame.width, frame.height);
  const all = listSelectable(svg);
  const hits: { el: Element; score: number; frac: number; ratio: number }[] =
    [];

  for (const el of all) {
    const r = selectionScreenBounds([el]);
    if (!r || r.width < 1 || r.height < 1) continue;
    if (
      clientX < r.left ||
      clientX > r.right ||
      clientY < r.top ||
      clientY > r.bottom
    ) {
      continue;
    }
    const area = r.width * r.height;
    const ratio = r.width / Math.max(1, r.height);
    const frac = area / frameArea;
    const span = Math.max(r.width, r.height) / frameMax;
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const dist =
      ((clientX - cx) ** 2 + (clientY - cy) ** 2) / Math.max(1, area);

    // Filtrar solo líneas/títulos extremos cuando hay muchas piezas
    const many = all.length >= 6;
    if (many && (ratio > 8 || ratio < 0.12)) continue;
    if (many && frac > 0.55 && span > 0.75) continue;

    const tooSmall = frac < 0.0004;
    const score = area * (1 + dist * 4) * (tooSmall ? 30 : 1);
    hits.push({ el, score, frac, ratio });
  }

  if (!hits.length) {
    // Sin candidatos compactos: solo fallback si hay pocas piezas
    if (all.length >= 6) return null;
    for (const el of all) {
      if (el.getAttribute("data-lm-hole") === "1") continue;
      const r = selectionScreenBounds([el]);
      if (!r) continue;
      if (
        clientX >= r.left &&
        clientX <= r.right &&
        clientY >= r.top &&
        clientY <= r.bottom
      ) {
        return preferAtomicHit(el, clientX, clientY);
      }
    }
    return null;
  }
  hits.sort((a, b) => a.score - b.score);
  return preferAtomicHit(hits[0]!.el, clientX, clientY);
}

/** Si el hit es un wrapper de lámina, elige el hijo más pequeño bajo el cursor. */
function preferAtomicHit(
  el: Element,
  clientX: number,
  clientY: number,
): Element {
  if (!isSheetWrapperGroup(el)) return el;
  const kids = directSelectableChildren(el);
  let best: Element | null = null;
  let bestArea = Infinity;
  for (const kid of kids) {
    const r = selectionScreenBounds([kid]);
    if (!r || r.width < 1 || r.height < 1) continue;
    if (
      clientX < r.left ||
      clientX > r.right ||
      clientY < r.top ||
      clientY > r.bottom
    ) {
      continue;
    }
    const area = r.width * r.height;
    if (area < bestArea) {
      bestArea = area;
      best = kid;
    }
  }
  return best ?? el;
}

/** Mueve sin destruir transforms compuestos (prepend + bake).
 * dx/dy están en espacio del *padre* de cada elemento.
 */
export function nudgeElements(elements: Element[], dx: number, dy: number) {
  if (!dx && !dy) return;
  for (const el of elements) {
    const existing = el.getAttribute("transform") || "";
    el.setAttribute("transform", `translate(${dx} ${dy}) ${existing}`.trim());
    bakeElementTransform(el);
  }
}

/** Mueve según delta en coords del viewBox raíz (convierte al padre). */
export function nudgeElementsRootSpace(
  svg: SVGSVGElement,
  elements: Element[],
  dxRoot: number,
  dyRoot: number,
) {
  if (!dxRoot && !dyRoot) return;
  for (const el of elements) {
    const { dx, dy } = rootDeltaToParentLocal(svg, el, dxRoot, dyRoot);
    nudgeElements([el], dx, dy);
  }
}

/** Arrastre con el ratón: delta de pantalla → espacio del padre. */
export function nudgeElementsByClientDrag(
  svg: SVGSVGElement,
  elements: Element[],
  fromClientX: number,
  fromClientY: number,
  toClientX: number,
  toClientY: number,
) {
  if (!elements.length) return;
  const el0 = elements[0]!;
  const a = clientToParentUserPoint(svg, el0, fromClientX, fromClientY);
  const b = clientToParentUserPoint(svg, el0, toClientX, toClientY);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (!dx && !dy) return;
  // Misma delta para todos si comparten padre (caso normal: g contenido)
  const parent0 = el0.parentNode;
  const sameParent = elements.every((el) => el.parentNode === parent0);
  if (sameParent) {
    nudgeElements(elements, dx, dy);
    return;
  }
  for (const el of elements) {
    const pa = clientToParentUserPoint(svg, el, fromClientX, fromClientY);
    const pb = clientToParentUserPoint(svg, el, toClientX, toClientY);
    nudgeElements([el], pb.x - pa.x, pb.y - pa.y);
  }
}

/** Posición visual (esquina superior izquierda del bbox) en coords SVG. */
export function getElementVisualOrigin(
  svg: SVGSVGElement,
  el: Element,
): { x: number; y: number; width: number; height: number } | null {
  const b = unionBoundsSvg(svg, [el]);
  if (!b) return null;
  return {
    x: b.minX,
    y: b.minY,
    width: b.maxX - b.minX,
    height: b.maxY - b.minY,
  };
}

/**
 * Aplica X/Y como esquina del bbox; escala y rotación son deltas relativos al centro.
 */
export function applyVisualTransform(
  svg: SVGSVGElement,
  el: Element,
  opts: { x: number; y: number; scale: number; rotate: number },
) {
  const before = unionBoundsSvg(svg, [el]);
  if (!before) return;
  const dxRoot = opts.x - before.minX;
  const dyRoot = opts.y - before.minY;
  if (dxRoot || dyRoot) nudgeElementsRootSpace(svg, [el], dxRoot, dyRoot);

  const scale = opts.scale > 0 ? opts.scale : 1;
  if (scale !== 1) scaleElementsAboutCenter(svg, [el], scale);

  if (opts.rotate) rotateElementsBy(svg, [el], opts.rotate);
}

/** @deprecated Usar getElementVisualOrigin / applyVisualTransform */
export function getElementTransform(el: Element) {
  const t = el.getAttribute("transform") || "";
  let translate: [number, number] = [0, 0];
  let scale = 1;
  let rotate = 0;
  const tr = /translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)/.exec(t);
  if (tr) translate = [Number(tr[1]), Number(tr[2])];
  const sc = /scale\(\s*([-\d.]+)(?:[,\s]+[-\d.]+)?\s*\)/.exec(t);
  if (sc) scale = Number(sc[1]);
  const rot = /rotate\(\s*([-\d.]+)/.exec(t);
  if (rot) rotate = Number(rot[1]);
  return { translate, scale, rotate };
}

/** @deprecated Usar applyVisualTransform */
export function setElementTransform(
  el: Element,
  opts: { tx: number; ty: number; scale: number; rotate: number },
) {
  const parts: string[] = [];
  if (opts.tx || opts.ty) parts.push(`translate(${opts.tx} ${opts.ty})`);
  if (opts.rotate) parts.push(`rotate(${opts.rotate})`);
  if (opts.scale !== 1) parts.push(`scale(${opts.scale})`);
  if (parts.length) el.setAttribute("transform", parts.join(" "));
  else el.removeAttribute("transform");
}

/** Rota alrededor del centro visual de la selección. */
export function rotateElementsBy(
  svg: SVGSVGElement,
  elements: Element[],
  degrees: number,
) {
  if (!elements.length || !degrees) return;
  const center = unionCenterSvg(svg, elements);
  if (!center) return;
  for (const el of elements) {
    const local = rootUserToParentLocal(svg, el, center.cx, center.cy);
    const existing = el.getAttribute("transform") || "";
    const rot = `translate(${local.x} ${local.y}) rotate(${degrees}) translate(${-local.x} ${-local.y})`;
    el.setAttribute("transform", `${rot} ${existing}`.trim());
    bakeElementTransform(el);
  }
}

/** Centro del conjunto en coordenadas SVG. */
export function unionCenterSvg(
  svg: SVGSVGElement,
  elements: Element[],
): { cx: number; cy: number } | null {
  const b = unionBoundsSvg(svg, elements);
  if (!b) return null;
  return { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2 };
}

/** Escala la selección alrededor de su centro (factor 1 = 100%). */
export function scaleElementsAboutCenter(
  svg: SVGSVGElement,
  elements: Element[],
  factor: number,
) {
  if (!elements.length || !Number.isFinite(factor) || factor <= 0) return;
  const center = unionCenterSvg(svg, elements);
  if (!center) return;
  for (const el of elements) {
    const local = rootUserToParentLocal(svg, el, center.cx, center.cy);
    scaleElementsAboutPoint(svg, [el], factor, factor, local.x, local.y);
  }
}

/**
 * Escala respecto a un punto ancla.
 * Si se pasa `svg`, el ancla se interpreta en viewBox raíz y se convierte
 * al espacio del padre de cada elemento (multi-sel / grupos anidados).
 * Sin `svg`, `ox`/`oy` van ya en espacio del padre (mismo para todos).
 */
export function scaleElementsAboutPoint(
  svg: SVGSVGElement | null | undefined,
  elements: Element[],
  factorX: number,
  factorY: number,
  ox: number,
  oy: number,
  opts?: { anchorInRoot?: boolean },
) {
  if (!elements.length) return;
  if (!Number.isFinite(factorX) || !Number.isFinite(factorY)) return;
  if (factorX === 0 || factorY === 0) return;
  const asRoot = Boolean(svg && opts?.anchorInRoot);
  for (const el of elements) {
    let ax = ox;
    let ay = oy;
    if (asRoot && svg) {
      const local = rootUserToParentLocal(svg, el, ox, oy);
      ax = local.x;
      ay = local.y;
    }
    const existing = el.getAttribute("transform") || "";
    const scale = `translate(${ax} ${ay}) scale(${factorX} ${factorY}) translate(${-ax} ${-ay})`;
    el.setAttribute("transform", `${scale} ${existing}`.trim());
    bakeElementTransform(el);
  }
}

/**
 * Bounds de la selección en coordenadas de pantalla (lo que el usuario ve).
 * getBoundingClientRect es la fuente de verdad visual; getBBox+CTM fallaba
 * con letterbox / grupo de contenido transformado.
 */
export function selectionScreenBounds(elements: Element[]): {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
} | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  let any = false;

  for (const el of elements) {
    if (!(el instanceof Element) || !el.isConnected) continue;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0.25 || r.height > 0.25)) continue;
    left = Math.min(left, r.left);
    top = Math.min(top, r.top);
    right = Math.max(right, r.right);
    bottom = Math.max(bottom, r.bottom);
    any = true;
  }
  if (!any) return null;
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}
