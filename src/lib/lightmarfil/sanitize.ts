/**
 * Sanitiza SVG para el editor LightMarfil.
 */

const FORBIDDEN_TAGS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "embed",
  "object",
  "audio",
  "video",
  "link",
  "meta",
  "style",
]);

const FORBIDDEN_ATTR_PREFIXES = ["on"];

/**
 * ¿Conservar href/xlink:href?
 * - Nunca javascript:
 * - data:image/* solo en <image> (bitmap XCS embebido)
 * - http(s) siempre fuera (XSS / loads remotos)
 */
function shouldKeepHref(tagName: string, value: string): boolean {
  const v = value.trim().toLowerCase();
  if (!v || v.startsWith("javascript:")) return false;
  if (v.startsWith("http:") || v.startsWith("https:")) return false;
  if (v.startsWith("data:")) {
    return tagName === "image" && v.startsWith("data:image/");
  }
  // Fragmentos #id / paths relativos en <use> locales: OK
  return true;
}

/** Limpieza regex (servidor o SVG grandes: evita DOMParser con path d de MBs). */
function sanitizeSvgMarkupLight(text: string): string {
  let out = text;
  out = out.replace(/<script[\s\S]*?<\/script>/gi, "");
  out = out.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "");
  out = out.replace(/<(iframe|embed|object|audio|video|link|meta|style)\b[\s\S]*?<\/\1>/gi, "");
  out = out.replace(/<(iframe|embed|object|audio|video|link|meta)\b[^>]*\/?>/gi, "");
  // Vaciar <style>…</style> (ya cubierto) y tags style sueltos
  out = out.replace(/<style\b[^>]*\/?>/gi, "");
  out = out.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(
    /\s(?:href|xlink:href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi,
    "",
  );
  // Quitar href remotos / data: en cualquier tag salvo data:image en <image>
  out = out.replace(
    /<(use|image|a)\b([^>]*?)>/gi,
    (_full, tag: string, attrs: string) => {
      const t = tag.toLowerCase();
      const cleaned = attrs.replace(
        /\s(xlink:href|href)\s*=\s*("([^"]*)"|'([^']*)')/gi,
        (m, _name: string, _q: string, dq?: string, sq?: string) => {
          const val = dq ?? sq ?? "";
          return shouldKeepHref(t, val) ? m : "";
        },
      );
      return `<${tag}${cleaned}>`;
    },
  );
  if (!/<svg[\s>]/i.test(out)) {
    throw new Error("No es un SVG válido.");
  }
  if (!/\sxmlns\s*=/.test(out)) {
    out = out.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return out;
}

export function sanitizeSvgMarkup(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("SVG vacío.");

  const text = trimmed
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<\?xml[^?]*\?>/gi, "");

  // Path d enormes (láminas) rompen o cuelgan DOMParser+XMLSerializer en el navegador.
  // Bitmaps XCS con JPEG base64 también suelen superar este umbral → ruta light.
  const LARGE_SVG = 400_000;
  if (typeof DOMParser === "undefined" || text.length > LARGE_SVG) {
    return sanitizeSvgMarkupLight(text);
  }

  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  if (doc.querySelector("parsererror")) {
    // Fallback ligero si el parser nativo falla con paths densos
    return sanitizeSvgMarkupLight(text);
  }

  const svg = doc.documentElement;
  if (!svg || svg.tagName.toLowerCase() !== "svg") {
    throw new Error("El archivo no contiene un elemento <svg>.");
  }

  const walker = doc.createTreeWalker(svg, NodeFilter.SHOW_ELEMENT);
  const toRemove: Element[] = [];
  let node = walker.currentNode as Element | null;
  while (node) {
    const tag = node.tagName.toLowerCase();
    if (FORBIDDEN_TAGS.has(tag)) {
      toRemove.push(node);
    } else {
      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase();
        if (FORBIDDEN_ATTR_PREFIXES.some((p) => name.startsWith(p))) {
          node.removeAttribute(attr.name);
          continue;
        }
        if (name === "href" || name === "xlink:href") {
          if (!shouldKeepHref(tag, attr.value)) {
            node.removeAttribute(attr.name);
          }
        }
      }
    }
    node = walker.nextNode() as Element | null;
  }
  for (const el of toRemove) el.remove();

  if (!svg.getAttribute("xmlns")) {
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }

  return new XMLSerializer().serializeToString(svg);
}

function stripEditorAttrs(root: Element) {
  const strip = (el: Element) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith("data-lm-")) {
        el.removeAttribute(attr.name);
      }
    }
  };
  strip(root);
  root.querySelectorAll("*").forEach(strip);
}

/** Serializa el SVG del editor (historial); conserva data-lm-id para restaurar selección. */
export function serializeSvgElement(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll("[data-lm-ui]").forEach((el) => el.remove());
  clone.removeAttribute("data-lm-root");
  clone.style.removeProperty("width");
  clone.style.removeProperty("height");
  clone.style.removeProperty("max-height");
  clone.style.removeProperty("overflow");
  clone.style.removeProperty("touch-action");
  clone.querySelectorAll("*").forEach((el) => {
    el.removeAttribute("data-lm-selected");
  });
  if (!clone.getAttribute("xmlns")) {
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  return new XMLSerializer().serializeToString(clone);
}

/** SVG limpio para descarga (sin attrs internos del editor). */
export function serializeSvgForDownload(
  svg: SVGSVGElement,
  opts?: { widthMm?: number; heightMm?: number },
): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll("[data-lm-ui]").forEach((el) => el.remove());
  // Overlays de hueco solo para edición; el contorno ya está en el path evenodd
  clone.querySelectorAll("[data-lm-hole]").forEach((el) => el.remove());
  clone.style.removeProperty("width");
  clone.style.removeProperty("height");
  clone.style.removeProperty("max-height");
  clone.style.removeProperty("overflow");
  clone.style.removeProperty("touch-action");
  clone.style.removeProperty("display");
  if (opts?.widthMm && opts.widthMm > 0) {
    const h = opts.heightMm && opts.heightMm > 0 ? opts.heightMm : opts.widthMm;
    clone.setAttribute("width", `${opts.widthMm}mm`);
    clone.setAttribute("height", `${h}mm`);
  }
  stripEditorAttrs(clone);
  if (!clone.getAttribute("xmlns")) {
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  return new XMLSerializer().serializeToString(clone);
}
