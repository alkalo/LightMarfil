/**
 * Imagen → SVG para LightMarfil, en el navegador.
 * Misma lógica que la tienda (src/lib/ai/vectorize.ts), sin sharp ni servidor:
 * - bitmap: SVG estilo XCS con JPEG embebido (grabado de baldosa).
 * - vector: potrace a paths con la preparación «detail» de alta fidelidad.
 */

import {
  type LaserMode,
  type LaserParams,
  type LaserPresetsMap,
  defaultLaserParams,
  suggestLaserParams,
  svgLaserComment,
  usesBitmapEngrave,
} from "@/lib/laser-params";
import {
  type Gray,
  extractGray,
  fitInside,
  grayToJpegBase64,
  linearGray,
  normalizeGray,
  resizeGray,
  sharpenGray,
} from "./raster";
import { type TraceOptions, traceSvg } from "./trace";

const NEIGHBORS_8: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const NEIGHBORS_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Dilata tinta negra (8-vecinos). Para detección: une marco+detalle del mismo collar
 * sin fusionar vecinos si el radio es menor que el hueco entre colgantes.
 */
function dilateBlackInk(g: Gray, passes = 1): Gray {
  const { width, height } = g;
  const offsets = NEIGHBORS_8.map(([dx, dy]) => dy * width + dx);
  let data = g.data;
  for (let p = 0; p < passes; p++) {
    const next = data.slice();
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (data[i] === 0) continue; // ya negro
        for (let k = 0; k < offsets.length; k++) {
          if (data[i + offsets[k]!] === 0) {
            next[i] = 0;
            break;
          }
        }
      }
    }
    data = next;
  }
  return { data, width, height };
}

function erodeBlackInk(g: Gray, passes = 1): Gray {
  const { width, height } = g;
  const offsets = NEIGHBORS_4.map(([dx, dy]) => dy * width + dx);
  let data = g.data;
  for (let p = 0; p < passes; p++) {
    const next = data.slice();
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (data[i]! > 0) continue;
        for (let k = 0; k < offsets.length; k++) {
          if (data[i + offsets[k]!]! > 0) {
            next[i] = 255;
            break;
          }
        }
      }
    }
    data = next;
  }
  return { data, width, height };
}

/**
 * Lado objetivo del bitmap de trazo (láminas, capturas y exports ChatGPT).
 * Prioriza fidelidad: más píxeles = potrace más preciso en curvas finas.
 */
function detailTargetSide(srcW: number, srcH: number): number {
  const long = Math.max(srcW, srcH);
  const area = srcW * srcH;
  if (long < 160) return Math.min(3200, Math.max(2200, Math.round(long * 20)));
  if (long < 400) return Math.min(4000, Math.round(long * 10));
  if (long < 900) return Math.min(4800, Math.round(long * 5.5));
  if (area > 2_500_000) return 4800;
  if (long >= 900) return 4800;
  return 4200;
}

/** Otsu completo (histograma 0–255), opcionalmente acotado a [lo, hi]. */
function otsuThreshold(gray: Uint8Array, lo = 0, hi = 255): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]!]++;
  const total = gray.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i]!;
  let sumB = 0;
  let wB = 0;
  let best = Math.round((lo + hi) / 2);
  let bestVar = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t]!;
    if (t < lo || t > hi) continue;
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > bestVar) {
      bestVar = v;
      best = t;
    }
  }
  return best;
}

/**
 * Histéresis: núcleos oscuros siempre tinta; grises solo si tocan un núcleo.
 * Conserva trazos finos y evita el halo AA que engorda el SVG.
 */
function hysteresisBinary(
  gray: Uint8Array,
  width: number,
  height: number,
  tStrong: number,
  tWeak: number,
): Uint8Array {
  const n = width * height;
  const ink = new Uint8Array(n);
  const stack = new Int32Array(n);
  let top = 0;
  for (let i = 0; i < n; i++) {
    if (gray[i]! <= tStrong) {
      ink[i] = 1;
      stack[top++] = i;
    }
  }
  while (top > 0) {
    const cur = stack[--top]!;
    const x = cur % width;
    const y = (cur / width) | 0;
    for (const [dx, dy] of NEIGHBORS_4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      if (ink[ni]) continue;
      if (gray[ni]! <= tWeak) {
        ink[ni] = 1;
        stack[top++] = ni;
      }
    }
  }
  const out = new Uint8Array(n).fill(255);
  for (let i = 0; i < n; i++) {
    if (ink[i]) out[i] = 0;
  }
  return out;
}

/** Blanquea rejilla/papel y fija núcleos de tinta (antes del upscale).
 * Umbrales un poco más agresivos para exports ChatGPT (AA suave / fondo gris).
 */
function flattenLineArtPaper(g: Gray): Gray {
  const out = new Uint8Array(g.data.length);
  for (let i = 0; i < g.data.length; i++) {
    const v = g.data[i]!;
    if (v >= 220) out[i] = 255;
    else if (v <= 85) out[i] = 0;
    else out[i] = v;
  }
  return { data: out, width: g.width, height: g.height };
}

/**
 * Prep line-art: flatten → upscale → nitidez → histéresis (+ crestas en grises).
 * Histéresis recupera detalle fino; crestas evitan engordar el halo AA.
 */
function prepareDetailBitmap(original: Gray): Gray {
  const srcW = original.width;
  const srcH = original.height;
  const flat = flattenLineArtPaper(original);

  const maxSide = detailTargetSide(srcW, srcH);
  const long = Math.max(srcW, srcH);
  const upscale = maxSide / Math.max(1, long);

  // Orden real de sharp: resize → sharpen → normalize (no el de la cadena de llamadas)
  const size = fitInside(srcW, srcH, maxSide, maxSide);
  const up = normalizeGray(
    sharpenGray(resizeGray(flat, size.width, size.height), {
      sigma: 0.65,
      m1: 0.55,
      m2: 1.6,
    }),
  );

  const otsu = otsuThreshold(up.data, 120, 185);
  // Núcleo estricto; borde débil selectivo (menos halo AA)
  const tStrong = Math.max(72, Math.min(122, otsu - 48));
  const tWeak = Math.min(158, Math.max(132, otsu - 6));

  let binaryData: Uint8Array;
  if (upscale >= 6) {
    // Capturas tiny: umbral simple + cierre posterior
    binaryData = new Uint8Array(up.data.length);
    for (let i = 0; i < up.data.length; i++) {
      binaryData[i] = up.data[i]! <= tWeak ? 0 : 255;
    }
  } else {
    binaryData = hysteresisBinary(up.data, up.width, up.height, tStrong, tWeak);
  }

  let binary: Gray = { data: binaryData, width: up.width, height: up.height };

  // Solo capturas muy pequeñas: cierre para unir roturas del upscale
  if (upscale >= 8) {
    binary = dilateBlackInk(binary, 1);
    binary = erodeBlackInk(binary, 1);
  }
  return binary;
}

type PixelBox = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
};

/** Componentes conexos de píxeles negros (0) en imagen binaria. */
function findBlackComponents(g: Gray): PixelBox[] {
  const { data, width, height } = g;
  const visited = new Uint8Array(width * height);
  const comps: PixelBox[] = [];
  const stack = new Int32Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (visited[i]) continue;
      if (data[i]! > 0) {
        visited[i] = 1;
        continue;
      }

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;
      let top = 0;
      stack[top++] = i;
      visited[i] = 1;
      while (top > 0) {
        const cur = stack[--top]!;
        const cx = cur % width;
        const cy = (cur / width) | 0;
        area++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cx + 1 < width) {
          const ni = cur + 1;
          if (!visited[ni]) {
            visited[ni] = 1;
            if (data[ni] === 0) stack[top++] = ni;
          }
        }
        if (cx > 0) {
          const ni = cur - 1;
          if (!visited[ni]) {
            visited[ni] = 1;
            if (data[ni] === 0) stack[top++] = ni;
          }
        }
        if (cy + 1 < height) {
          const ni = cur + width;
          if (!visited[ni]) {
            visited[ni] = 1;
            if (data[ni] === 0) stack[top++] = ni;
          }
        }
        if (cy > 0) {
          const ni = cur - width;
          if (!visited[ni]) {
            visited[ni] = 1;
            if (data[ni] === 0) stack[top++] = ni;
          }
        }
      }
      if (area >= 8) {
        comps.push({ minX, minY, maxX, maxY, area });
      }
    }
  }
  return comps;
}

function extractPathDs(svgMarkup: string): string[] {
  const out: string[] = [];
  const re = /<path\b[^>]*\sd=(["'])([^"']+)\1/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svgMarkup))) {
    if (m[2]) out.push(m[2]);
  }
  return out;
}

const DETAIL_TRACE: TraceOptions = {
  turdSize: 1,
  /** Curvas limpias sin fusionar huecos finos (mandalas / line-art ChatGPT). */
  optTolerance: 0.1,
  optCurve: true,
  alphaMax: 0.92,
  threshold: 128,
  blackOnWhite: true,
  color: "#000000",
  background: "transparent",
};

/** Capturas muy ampliadas: más suavizado; láminas HD: máxima fidelidad. */
function detailTraceFor(pixelW: number, pixelH: number): TraceOptions {
  const short = Math.min(pixelW, pixelH);
  if (short < 1800) {
    return {
      ...DETAIL_TRACE,
      turdSize: 0,
      optTolerance: 0.16,
      alphaMax: 0.98,
    };
  }
  if (short >= 3600) {
    return {
      ...DETAIL_TRACE,
      turdSize: 1,
      optTolerance: 0.08,
      alphaMax: 0.9,
    };
  }
  return DETAIL_TRACE;
}

/** ¿Parece colgante (compacto) y no línea/título? */
function looksLikePendantPiece(c: PixelBox, imgW: number, imgH: number): boolean {
  const bw = c.maxX - c.minX + 1;
  const bh = c.maxY - c.minY + 1;
  if (bw < 12 || bh < 12) return false;
  const ratio = bw / Math.max(1, bh);
  if (ratio > 4.5 || ratio < 0.22) return false; // líneas / texto largo
  const frac = (bw * bh) / Math.max(1, imgW * imgH);
  if (frac > 0.2) return false; // demasiado grande (no es un collar)
  if (frac < 0.00015) return false;
  // área de tinta vs bbox: textos/líneas suelen ser muy huecos o muy densos extremos
  const fill = c.area / Math.max(1, bw * bh);
  if (fill < 0.02) return false;
  return true;
}

/**
 * Vectoriza el dibujo. Detecta manchas negras para recortar el lienzo al
 * dibujo; en láminas de colgantes separa cada pieza en un <g> independiente.
 */
function vectorizeDetail(
  image: Gray,
  widthMm: number,
  heightMm: number,
  laserComment?: string,
): string {
  const bitmap = prepareDetailBitmap(image);
  const info = { width: bitmap.width, height: bitmap.height };

  // Cierre ligero solo para DETECTAR piezas (une detalle al marco del collar).
  // El trazo real sigue usando el binario nítido, no el dilatado.
  const detectPasses = Math.max(
    2,
    Math.min(5, Math.round(Math.min(info.width, info.height) / 700)),
  );
  const detectBmp = dilateBlackInk(bitmap, detectPasses);

  const comps = findBlackComponents(detectBmp);
  const imgArea = info.width * info.height;
  const minArea = Math.max(120, Math.floor(imgArea * 0.00008));

  const pendantLike = comps
    .filter(
      (c) =>
        c.area >= minArea &&
        c.area < imgArea * 0.35 &&
        looksLikePendantPiece(c, info.width, info.height),
    )
    .sort((a, b) => b.area - a.area || a.minY - b.minY || a.minX - b.minX);

  // Si hay muchos colgantes similares → lámina; si no, fallback a manchas crudas
  const medianArea =
    pendantLike.length > 0 ? pendantLike[Math.floor(pendantLike.length / 2)]!.area : 0;
  const cluster = pendantLike.filter(
    (p) => p.area >= medianArea * 0.35 && p.area <= medianArea * 3.2,
  );

  const pieces = (
    cluster.length >= 6
      ? cluster
      : pendantLike.length >= 3
        ? pendantLike
        : comps.filter((c) => c.area >= minArea && c.area < imgArea * 0.55)
  )
    .sort((a, b) => b.area - a.area || a.minY - b.minY || a.minX - b.minX)
    .slice(0, 80);

  const blackTotal = comps
    .filter((c) => c.area >= minArea)
    .reduce((s, c) => s + c.area, 0);
  const primary = pieces[0];
  const primaryShare = primary ? primary.area / Math.max(1, blackTotal) : 1;
  const peers = primary ? pieces.filter((p) => p.area >= primary.area * 0.18).length : 0;
  // Diseño suelto: todas las manchas caben en una zona compacta del lienzo
  // (atrapasueños + plumas). Lámina: unionFrac alto.
  let unionMinX = info.width;
  let unionMinY = info.height;
  let unionMaxX = 0;
  let unionMaxY = 0;
  for (const p of pieces) {
    if (p.minX < unionMinX) unionMinX = p.minX;
    if (p.minY < unionMinY) unionMinY = p.minY;
    if (p.maxX > unionMaxX) unionMaxX = p.maxX;
    if (p.maxY > unionMaxY) unionMaxY = p.maxY;
  }
  const unionFrac =
    pieces.length > 0
      ? ((unionMaxX - unionMinX + 1) * (unionMaxY - unionMinY + 1)) / Math.max(1, imgArea)
      : 1;
  const treatAsSingle =
    pieces.length < 3 ||
    primaryShare > 0.48 ||
    peers < 3 ||
    (pieces.length < 10 && unionFrac < 0.5);

  /**
   * Lámina densa: un solo potrace de toda la hoja (texto + separadores + collares).
   * La prep por histéresis ya da la fidelidad; trocear perdía títulos/líneas.
   */
  const sheetMode = cluster.length >= 12;
  if (sheetMode) {
    const svg = traceSvg(bitmap, detailTraceFor(info.width, info.height));
    const fitted = fitCanvasMm(widthMm, heightMm, info.width / info.height);
    return finalizeLightMarfilSvg(
      svg,
      info.width,
      info.height,
      fitted.widthMm,
      fitted.heightMm,
      laserComment,
    );
  }

  if (treatAsSingle) {
    const keep = comps.filter((c) => {
      if (c.area < minArea) return false;
      const bw = c.maxX - c.minX + 1;
      const bh = c.maxY - c.minY + 1;
      const touchesEdge =
        c.minX <= 1 || c.minY <= 1 || c.maxX >= info.width - 2 || c.maxY >= info.height - 2;
      const thin = bw < 10 || bh < 10 || bw / Math.max(1, bh) > 12 || bh / Math.max(1, bw) > 12;
      if (touchesEdge && thin) return false;
      if (primary && touchesEdge && c.area < primary.area * 0.04) return false;
      return true;
    });
    const use = keep.length ? keep : primary ? [primary] : [];
    let left = 0;
    let top = 0;
    let width = info.width;
    let height = info.height;
    if (use.length) {
      const pad = Math.max(6, Math.round(Math.min(info.width, info.height) * 0.01));
      const minX = Math.min(...use.map((c) => c.minX));
      const minY = Math.min(...use.map((c) => c.minY));
      const maxX = Math.max(...use.map((c) => c.maxX));
      const maxY = Math.max(...use.map((c) => c.maxY));
      left = Math.max(0, minX - pad);
      top = Math.max(0, minY - pad);
      width = Math.min(info.width - left, maxX - minX + 1 + pad * 2);
      height = Math.min(info.height - top, maxY - minY + 1 + pad * 2);
    }
    let crop = extractGray(bitmap, left, top, width, height);
    const longCrop = Math.max(crop.width, crop.height);
    // Piezas pequeñas: nearest mantiene tinta 1px; luego potrace suaviza
    if (longCrop < 2000) {
      const scale = Math.min(4, 2400 / longCrop);
      crop = resizeGray(
        crop,
        Math.max(1, Math.round(crop.width * scale)),
        Math.max(1, Math.round(crop.height * scale)),
        "nearest",
      );
    }
    const svg = traceSvg(crop, detailTraceFor(crop.width, crop.height));
    const fitted = fitCanvasMm(widthMm, heightMm, crop.width / crop.height);
    return finalizeLightMarfilSvg(
      svg,
      crop.width,
      crop.height,
      fitted.widthMm,
      fitted.heightMm,
      laserComment,
    );
  }

  const pad = Math.max(8, Math.round(Math.min(info.width, info.height) * 0.008));
  const groups: string[] = [];

  for (let i = 0; i < pieces.length; i++) {
    const c = pieces[i]!;
    const left = Math.max(0, c.minX - pad);
    const top = Math.max(0, c.minY - pad);
    const width = Math.min(info.width - left, c.maxX - c.minX + 1 + pad * 2);
    const height = Math.min(info.height - top, c.maxY - c.minY + 1 + pad * 2);
    if (width < 8 || height < 8) continue;

    let cropBin = extractGray(bitmap, left, top, width, height);
    const longCrop = Math.max(width, height);
    let sx = 1;
    let sy = 1;
    if (longCrop < 1400) {
      const scale = Math.min(4.5, 1600 / longCrop);
      const outW = Math.max(1, Math.round(width * scale));
      const outH = Math.max(1, Math.round(height * scale));
      cropBin = resizeGray(cropBin, outW, outH, "nearest");
      sx = width / outW;
      sy = height / outH;
    }

    let pieceSvg: string;
    try {
      pieceSvg = traceSvg(cropBin, detailTraceFor(cropBin.width, cropBin.height));
    } catch {
      continue;
    }
    const ds = extractPathDs(pieceSvg);
    if (!ds.length) continue;
    const scaleAttr =
      Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001 ? ` scale(${sx} ${sy})` : "";
    // Un path por contorno: no unir con evenodd (se agujerearían al solaparse)
    const pathsXml = ds
      .map((d) => `<path d="${d}" fill="#000000" fill-rule="evenodd" stroke="none"/>`)
      .join("");
    groups.push(
      `<g data-lm-piece="${i + 1}" transform="translate(${left} ${top})${scaleAttr}">${pathsXml}</g>`,
    );
  }

  // Si el troceo pierde demasiadas piezas, devolver lámina entera (máxima fidelidad)
  if (!groups.length || (pieces.length >= 12 && groups.length < pieces.length * 0.55)) {
    const svg = traceSvg(bitmap, detailTraceFor(info.width, info.height));
    const fitted = fitCanvasMm(widthMm, heightMm, info.width / info.height);
    return finalizeLightMarfilSvg(
      svg,
      info.width,
      info.height,
      fitted.widthMm,
      fitted.heightMm,
      laserComment,
    );
  }

  const fitted = fitCanvasMm(widthMm, heightMm, info.width / info.height);
  const pieceComment = asciiXmlComment(
    [
      `LightMarfil ${groups.length} piezas`,
      "detail",
      `${fitted.widthMm}x${fitted.heightMm}mm`,
      laserComment,
    ]
      .filter(Boolean)
      .join(" | "),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fitted.widthMm}mm" height="${fitted.heightMm}mm" viewBox="0 0 ${info.width} ${info.height}" preserveAspectRatio="xMidYMid meet">
  <!-- ${pieceComment} -->
  ${groups.join("\n  ")}
</svg>`;
}

/**
 * Ajusta mm del lienzo al aspect ratio de la imagen (que quepa en la caja pedida).
 */
function fitCanvasMm(
  reqW: number,
  reqH: number,
  imageAspect: number,
): { widthMm: number; heightMm: number } {
  const w = Math.max(1, reqW);
  const h = Math.max(1, reqH);
  const boxAspect = w / h;
  if (boxAspect > imageAspect) {
    return {
      widthMm: Math.round(h * imageAspect * 100) / 100,
      heightMm: Math.round(h * 100) / 100,
    };
  }
  return {
    widthMm: Math.round(w * 100) / 100,
    heightMm: Math.round((w / imageAspect) * 100) / 100,
  };
}

/** viewBox = píxeles reales; mm con el mismo aspect (sin deformar). */
function finalizeLightMarfilSvg(
  svg: string,
  pixelW: number,
  pixelH: number,
  widthMm: number,
  heightMm: number,
  laserComment?: string,
): string {
  let out = svg;
  const vb = `0 0 ${pixelW} ${pixelH}`;
  if (/viewBox="[^"]*"/.test(out)) {
    out = out.replace(/viewBox="[^"]*"/, `viewBox="${vb}"`);
  } else {
    out = out.replace(/<svg([^>]*)>/, `<svg$1 viewBox="${vb}">`);
  }

  if (/width="[^"]*"/.test(out)) {
    out = out.replace(/width="[^"]*"/, `width="${widthMm}mm"`);
  } else {
    out = out.replace(/<svg([^>]*)>/, `<svg$1 width="${widthMm}mm">`);
  }
  if (/height="[^"]*"/.test(out)) {
    out = out.replace(/height="[^"]*"/, `height="${heightMm}mm"`);
  } else {
    out = out.replace(/<svg([^>]*)>/, `<svg$1 height="${heightMm}mm">`);
  }

  if (/preserveAspectRatio=/.test(out)) {
    out = out.replace(/preserveAspectRatio="[^"]*"/, 'preserveAspectRatio="xMidYMid meet"');
  } else {
    out = out.replace(/<svg([^>]*)>/, `<svg$1 preserveAspectRatio="xMidYMid meet">`);
  }

  out = out.replace(/fill="[^"]*"/gi, 'fill="#000000"');
  out = out.replace(/stroke="[^"]*"/gi, 'stroke="none"');
  // evenodd obligatorio (huecos potrace)
  out = out.replace(/\sfill-rule="[^"]*"/gi, "");
  out = out.replace(/<path\b/gi, '<path fill-rule="evenodd"');
  // Asegurar fill negro en paths que aún no lo declaran
  out = out.replace(/<path\b(?![^>]*\bfill=)/gi, '<path fill="#000000"');
  out = out.replace(/<!--[\s\S]*?-->\s*/g, "");
  const comment = asciiXmlComment(
    [`LightMarfil ${widthMm}x${heightMm}mm viewBox ${pixelW}x${pixelH}`, laserComment]
      .filter(Boolean)
      .join(" | "),
  );
  out = out.replace(/<svg([^>]*)>/, `<svg$1>\n  <!-- ${comment} -->`);
  return out;
}

/** Resolucion interna de bitmap en exportaciones XCS (p. ej. PerroPutch.svg). */
const XCS_BITMAP_PX = 1254;
/** viewBox en unidades mm que XCS usa al exportar (100 mm = lado baldosa). */
const XCS_VIEWBOX_MM = 100;

/** Comentarios XML solo ASCII: XCS a veces falla con acentos en <!-- -->. */
function asciiXmlComment(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/·/g, "-")
    .replace(/[^\x20-\x7E\n]/g, "?")
    .replace(/--/g, "- -");
}

/**
 * SVG estilo XCS para baldosa fotografica: embebe JPEG como <image> (una sola vez).
 * Formato nativo XCS: viewBox 0 0 100 100 + matrix + imagen 1254px + solo xlink:href.
 */
async function buildXcsBitmapSvg(image: Gray, params: LaserParams) {
  const srcW = image.width || 1024;
  const srcH = image.height || 1024;
  const contrast = Number.isFinite(params.contrast) ? params.contrast : 1;
  const brightness = Number.isFinite(params.brightness) ? params.brightness : 0;

  // Orden real de sharp: grayscale → resize (fill si es cuadrada; si no, cover
  // centrado) → linear → normalize (no el de la cadena de llamadas).
  let sized: Gray;
  if (srcW === srcH) {
    sized = resizeGray(image, XCS_BITMAP_PX, XCS_BITMAP_PX);
  } else {
    const scale = Math.max(XCS_BITMAP_PX / srcW, XCS_BITMAP_PX / srcH);
    const coverW = Math.max(XCS_BITMAP_PX, Math.round(srcW * scale));
    const coverH = Math.max(XCS_BITMAP_PX, Math.round(srcH * scale));
    sized = extractGray(
      resizeGray(image, coverW, coverH),
      Math.floor((coverW - XCS_BITMAP_PX + 1) / 2),
      Math.floor((coverH - XCS_BITMAP_PX + 1) / 2),
      XCS_BITMAP_PX,
      XCS_BITMAP_PX,
    );
  }
  const adjusted = normalizeGray(linearGray(sized, contrast, brightness));
  const b64 = await grayToJpegBase64(adjusted, 0.8);

  const sizeMm = params.sizeMm || XCS_VIEWBOX_MM;
  const viewUnits = XCS_VIEWBOX_MM;
  const scale = viewUnits / XCS_BITMAP_PX;
  const comment = asciiXmlComment(svgLaserComment(params));
  const modeHint = asciiXmlComment(
    `Bitmap ${params.bitmapMode} · grises ${params.greyscale ? "ON" : "OFF"} · invertir ${
      params.invert ? "ON" : "OFF"
    } · lineas/cm ${params.linesPerCm} · ${params.bidirectional ? "bidireccional" : "unidireccional"}`,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Created for xTool Creative Space - El Rincon de Marfil
     ${comment}
     ${modeHint}
     (XCS no guarda invertir/grises en el SVG; dejarlos asi al procesar.)
-->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xcs="https://www.xtool.com/pages/software" version="1.1" preserveAspectRatio="xMinYMin meet" width="${sizeMm}mm" height="${sizeMm}mm" viewBox="0 0 ${viewUnits} ${viewUnits}">
<image transform="matrix(${scale},0,0,${scale},0,0)" stroke="none" fill="none" data-view-type="laser" x="0" y="0" width="${XCS_BITMAP_PX}" height="${XCS_BITMAP_PX}" href="data:image/jpeg;base64,${b64}" xlink:href="data:image/jpeg;base64,${b64}" preserveAspectRatio="xMidYMid meet" xcs:image="true"></image>
</svg>
`;
}

/**
 * Convierte imagen a markup SVG.
 * - bitmap: SVG estilo XCS con JPEG embebido (grabado).
 * - vector: potrace a paths (dibujo completo).
 * - auto: prioriza contentClass (foto→bitmap, dibujo→vector); si no, según modo láser.
 */
export async function imageToSvgMarkup(
  image: Gray,
  options?: {
    kind?: "bitmap" | "vector" | "auto";
    mode?: LaserMode;
    sizeMm?: number;
    widthMm?: number;
    heightMm?: number;
    /** Si se pasa, se usa tal cual (sin suggest). */
    laserParams?: LaserParams;
    storedPresets?: LaserPresetsMap | null;
    photoQuality?: { mean?: number; stdev?: number };
    /** Clasificación de contenido (foto vs dibujo lineal). */
    contentClass?: "line-art" | "photo";
  },
): Promise<string> {
  const mode: LaserMode =
    options?.mode ?? (options?.kind === "vector" ? "corte" : "baldosa");

  let kind: "bitmap" | "vector";
  if (options?.kind === "bitmap" || options?.kind === "vector") {
    kind = options.kind;
  } else if (options?.contentClass === "line-art") {
    kind = "vector";
  } else if (options?.contentClass === "photo") {
    kind = "bitmap";
  } else {
    kind = usesBitmapEngrave(mode) ? "bitmap" : "vector";
  }

  const params: LaserParams = options?.laserParams
    ? { ...options.laserParams }
    : suggestLaserParams(mode, options?.photoQuality, options?.storedPresets);

  const widthMm =
    options?.widthMm ??
    options?.sizeMm ??
    params.sizeMm ??
    defaultLaserParams(mode, options?.storedPresets).sizeMm;
  const heightMm = options?.heightMm ?? options?.widthMm ?? options?.sizeMm ?? widthMm;
  params.sizeMm = widthMm;

  if (kind === "bitmap") {
    return buildXcsBitmapSvg(image, params);
  }

  return vectorizeDetail(image, widthMm, heightMm, svgLaserComment(params));
}
