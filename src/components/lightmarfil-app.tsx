"use client";

import { XTOOL_S1, fitsXtoolS1 } from "@/lib/xtool";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { importLightMarfilImageAction } from "@/lib/convert/import-image";
import { sanitizeSvgMarkup, serializeSvgElement, serializeSvgForDownload } from "@/lib/lightmarfil/sanitize";
import {
  applyVisualTransform,
  clientToParentUserPoint,
  clientToSvgPoint,
  deleteElements,
  deleteLargestElement,
  ensureElementIds,
  fitContentToCanvas,
  centerContentOnCanvas,
  getElementVisualOrigin,
  hitTestMarquee,
  listSelectable,
  nudgeElementsByClientDrag,
  nudgeElementsRootSpace,
  pickSelectableAt,
  resolveEditableElements,
  rotateElementsBy,
  scaleElementsAboutCenter,
  scaleElementsAboutPoint,
  selectionScreenBounds,
  setSvgSizeMm,
  getSvgViewAspect,
  ungroupOrBreakApart,
} from "@/lib/lightmarfil/svg-ops";
import { svgElementToDxfDetailed } from "@/lib/lightmarfil/export-dxf";
import {
  LASER_MODES,
  LASER_MODE_LABELS,
  defaultLaserParams,
  type BitmapMode,
  type LaserMode,
  type LaserParams,
  type LightMarfilModeDefaultFields,
  type LightMarfilModeDefaults,
} from "@/lib/laser-params";

type StatusTone = "idle" | "ok" | "err" | "busy";
type HandleCorner = "nw" | "ne" | "sw" | "se";
type ConvertKind = "auto" | "vector" | "bitmap";
/** Auto = analizar imagen (foto→baldosa/bitmap, dibujo→corte/vector). */
type LaserModeChoice = "auto" | LaserMode;

const BITMAP_MODES: BitmapMode[] = [
  "Stucki",
  "Grayscale",
  "Jarvis",
  "Floyd",
  "Atkinson",
  "Sierra",
  "Bayer",
];

function fieldsFromLaserParams(p: LaserParams): LightMarfilModeDefaultFields {
  return {
    sizeMm: p.sizeMm,
    speedMmS: p.speedMmS,
    powerPercent: p.powerPercent,
    passes: p.passes,
    material: p.material,
    bitmapMode: p.bitmapMode,
    linesPerCm: p.linesPerCm,
    greyscale: p.greyscale,
    invert: p.invert,
    bidirectional: p.bidirectional,
    contrast: p.contrast,
    brightness: p.brightness,
    notes: p.notes,
  };
}

function builtInFields(mode: LaserMode): LightMarfilModeDefaultFields {
  return fieldsFromLaserParams(defaultLaserParams(mode));
}

export type { LightMarfilModeDefaults };

function escapeAttr(id: unknown) {
  if (typeof id !== "string" || !id) return "";
  return id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function normalizeIdList(ids: unknown): string[] {
  const raw = Array.isArray(ids) ? ids : [ids];
  return raw.filter((id): id is string => typeof id === "string" && id.length > 0);
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function LightMarfilApp({
  initialSvgUrl,
  initialSvgMarkup,
  modeDefaults,
  embedded = false,
  onSvgChange,
}: {
  initialSvgUrl?: string | null;
  /** SVG con el que arranca (modo integrado en el asistente). */
  initialSvgMarkup?: string | null;
  modeDefaults?: LightMarfilModeDefaults;
  /** Dentro del asistente: sin importar ni descargar (lo hace el asistente). */
  embedded?: boolean;
  /** Se llama con el SVG listo para descargar tras cada cambio. */
  onSvgChange?: (svgText: string) => void;
} = {}) {
  const onSvgChangeRef = useRef(onSvgChange);
  onSvgChangeRef.current = onSvgChange;
  const svgHostRef = useRef<HTMLDivElement>(null);
  const canvasFrameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const modeDefaultsRef = useRef(modeDefaults);
  modeDefaultsRef.current = modeDefaults;

  function fieldsForMode(mode: LaserMode): LightMarfilModeDefaultFields {
    const fromServer = modeDefaultsRef.current?.[mode];
    return fromServer ? { ...fromServer } : builtInFields(mode);
  }
  const selectedIdsRef = useRef<string[]>([]);
  const dragRef = useRef<{
    pointerId: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    clickedId: string | null;
    additive: boolean;
  } | null>(null);
  /** Clic en pieza no seleccionada: si arrastra → marco; si no → seleccionar esa. */
  const pendingSelectRef = useRef<{
    pointerId: number;
    x0: number;
    y0: number;
    id: string;
    additive: boolean;
  } | null>(null);
  const marqueeRef = useRef<{
    pointerId: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    additive: boolean;
  } | null>(null);
  const handleDragRef = useRef<{
    pointerId: number;
    corner: HandleCorner;
    /** Ancla en espacio del padre de el0 (para factores relativos). */
    anchorParent: { x: number; y: number };
    /** Misma ancla en viewBox raíz (para aplicar a cada pieza). */
    anchorRoot: { x: number; y: number };
    startVec: { x: number; y: number };
    lastFx: number;
    lastFy: number;
    moved: boolean;
  } | null>(null);
  const importGenRef = useRef(0);
  const lockAspectRef = useRef(true);
  const nudgeDirtyRef = useRef(false);
  const [nudgeDirty, setNudgeDirty] = useState(false);
  const capturedPointerRef = useRef<number | null>(null);
  const actionsRef = useRef<{
    undo: () => void;
    redo: () => void;
    doDelete: () => void;
    doNudge: (dx: number, dy: number, opts?: { recordHistory?: boolean }) => void;
  }>({
    undo: () => {},
    redo: () => {},
    doDelete: () => {},
    doNudge: () => {},
  });

  function markNudgeDirty(dirty: boolean) {
    nudgeDirtyRef.current = dirty;
    setNudgeDirty(dirty);
  }

  function cancelActiveGestures() {
    dragRef.current = null;
    pendingSelectRef.current = null;
    handleDragRef.current = null;
    marqueeRef.current = null;
    setMarqueeBox(null);
    markNudgeDirty(false);
    const host = svgHostRef.current;
    const pid = capturedPointerRef.current;
    if (host && pid != null) {
      try {
        if (host.hasPointerCapture?.(pid)) host.releasePointerCapture(pid);
      } catch {
        /* ignore */
      }
      capturedPointerRef.current = null;
    }
  }

  const [svgReady, setSvgReady] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [laserMode, setLaserMode] = useState<LaserModeChoice>("auto");
  const [convertKind, setConvertKind] = useState<ConvertKind>("auto");
  const [showAdvancedImport, setShowAdvancedImport] = useState(false);
  const [advancedDirty, setAdvancedDirty] = useState(false);
  const initialFields = fieldsForMode("baldosa");
  const [widthMm, setWidthMm] = useState(initialFields.sizeMm);
  const [heightMm, setHeightMm] = useState(initialFields.sizeMm);
  const [laserFields, setLaserFields] =
    useState<LightMarfilModeDefaultFields>(initialFields);
  const [viewAspect, setViewAspect] = useState(1);
  const [lockAspect, setLockAspect] = useState(true);
  const [viewZoom, setViewZoom] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const [scale, setScale] = useState(1);
  const [rotate, setRotate] = useState(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pieceCount, setPieceCount] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [marqueeBox, setMarqueeBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [selBox, setSelBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [status, setStatus] = useState<{ tone: StatusTone; text: string }>({
    tone: "idle",
    text: "Sube una imagen: Auto analiza si es foto (bitmap baldosa) o dibujo lineal (vector) y aplica presets.",
  });
  const [importing, setImporting] = useState(false);
  const [ungrouping, setUngrouping] = useState(false);
  const [, startTransition] = useTransition();

  const historyRef = useRef(history);
  const historyIndexRef = useRef(historyIndex);
  historyRef.current = history;
  historyIndexRef.current = historyIndex;
  selectedIdsRef.current = selectedIds;
  lockAspectRef.current = lockAspect;

  const getSvg = useCallback(() => {
    return svgHostRef.current?.querySelector("svg") as SVGSVGElement | null;
  }, []);

  /** Avisa al asistente del SVG actual (tras editar, deshacer o rehacer). */
  const emitChange = useCallback(() => {
    const cb = onSvgChangeRef.current;
    const svg = svgHostRef.current?.querySelector("svg") as SVGSVGElement | null;
    if (!cb || !svg) return;
    cb(serializeSvgForDownload(svg));
  }, []);

  const selectedElements = useCallback(() => {
    const svg = getSvg();
    if (!svg) return [];
    // Solo piezas de listSelectable (no wrappers de lámina ni ancestros sueltos)
    const byId = new Map<string, Element>();
    for (const el of listSelectable(svg)) {
      const id = el.getAttribute("data-lm-id");
      if (id) byId.set(id, el);
    }
    return normalizeIdList(selectedIdsRef.current)
      .map((id) => byId.get(id))
      .filter((el): el is Element => Boolean(el));
  }, [getSvg]);

  const refreshSelBox = useCallback(() => {
    const els = selectedElements();
    const frame = canvasFrameRef.current;
    if (!els.length || !frame) {
      setSelBox((prev) => (prev ? null : prev));
      return;
    }
    const b = selectionScreenBounds(els);
    if (!b || b.width < 1 || b.height < 1) {
      setSelBox((prev) => (prev ? null : prev));
      return;
    }
    const fr = frame.getBoundingClientRect();
    // Redondeo a subpíxel estable (evita jitter 0.5px al arrastrar)
    const next = {
      left: Math.round((b.left - fr.left) * 2) / 2,
      top: Math.round((b.top - fr.top) * 2) / 2,
      width: Math.round(b.width * 2) / 2,
      height: Math.round(b.height * 2) / 2,
    };
    setSelBox((prev) => {
      if (
        prev &&
        Math.abs(prev.left - next.left) < 0.25 &&
        Math.abs(prev.top - next.top) < 0.25 &&
        Math.abs(prev.width - next.width) < 0.25 &&
        Math.abs(prev.height - next.height) < 0.25
      ) {
        return prev;
      }
      return next;
    });
  }, [selectedElements]);

  /** clientX/Y → coords del lienzo (absolute). Evita `fixed` bajo padres con transform. */
  const clientToFrameBox = useCallback(
    (x0: number, y0: number, x1: number, y1: number) => {
      const frame = canvasFrameRef.current;
      if (!frame) {
        return {
          left: Math.min(x0, x1),
          top: Math.min(y0, y1),
          width: Math.abs(x1 - x0),
          height: Math.abs(y1 - y0),
        };
      }
      const fr = frame.getBoundingClientRect();
      const left = Math.min(x0, x1) - fr.left;
      const top = Math.min(y0, y1) - fr.top;
      return {
        left,
        top,
        width: Math.abs(x1 - x0),
        height: Math.abs(y1 - y0),
      };
    },
    [],
  );

  const syncTransformFields = useCallback(
    (opts?: { resetRelative?: boolean }) => {
      const resetRelative = opts?.resetRelative ?? false;
      const svg = getSvg();
      const els = selectedElements();
      if (svg && els.length === 1) {
        const o = getElementVisualOrigin(svg, els[0]!);
        if (o) {
          const vb = svg.viewBox?.baseVal;
          const vbW = vb && vb.width > 0 ? vb.width : 100;
          const vbH = vb && vb.height > 0 ? vb.height : 100;
          const wMm = Math.max(1, widthMm);
          const hMm = Math.max(1, heightMm);
          setTx(Math.round((o.x / vbW) * wMm * 100) / 100);
          setTy(Math.round((o.y / vbH) * hMm * 100) / 100);
        }
        if (resetRelative) {
          setScale(1);
          setRotate(0);
        }
      } else {
        setTx(0);
        setTy(0);
        if (resetRelative) {
          setScale(1);
          setRotate(0);
        }
      }
      refreshSelBox();
    },
    [getSvg, selectedElements, refreshSelBox, widthMm, heightMm],
  );

  const pushHistory = useCallback(() => {
    const svg = getSvg();
    if (!svg) return;
    const snap = serializeSvgElement(svg);
    const prev = historyRef.current;
    const idx = historyIndexRef.current;
    // Evitar entradas idénticas consecutivas (p. ej. flush + otra acción)
    if (prev[idx] === snap) {
      markNudgeDirty(false);
      return;
    }
    let next = prev.slice(0, idx + 1);
    next.push(snap);
    // Tope por pasos y por bytes (láminas densas)
    const MAX_STEPS = 40;
    const MAX_BYTES = 6_000_000;
    while (next.length > MAX_STEPS) next.shift();
    let bytes = next.reduce((s, x) => s + x.length, 0);
    while (next.length > 4 && bytes > MAX_BYTES) {
      const dropped = next.shift();
      bytes -= dropped?.length ?? 0;
    }
    historyRef.current = next;
    historyIndexRef.current = next.length - 1;
    setHistory(next);
    setHistoryIndex(next.length - 1);
    markNudgeDirty(false);
    emitChange();
  }, [getSvg, emitChange]);

  /** Si hay nudge de flechas sin keyup, lo fija en el historial antes de undo/otra acción. */
  const flushPendingNudge = useCallback(() => {
    if (!nudgeDirtyRef.current) return;
    pushHistory(); // limpia nudgeDirtyRef al grabar
  }, [pushHistory]);

  const mountSvg = useCallback(
    (
      markup: string,
      opts?: {
        skipHistory?: boolean;
        keepSelection?: boolean;
        /** Restauración de historial: no reescribir mm del snapshot. */
        restore?: boolean;
      },
    ) => {
      const host = svgHostRef.current;
      if (!host) return 0;
      cancelActiveGestures();

      const prevSel = opts?.keepSelection ? [...selectedIdsRef.current] : [];
      const clean = sanitizeSvgMarkup(markup);
      host.innerHTML = clean;
      const svg = host.querySelector("svg") as SVGSVGElement | null;
      if (!svg) throw new Error("No se pudo montar el SVG.");
      svg.setAttribute("data-lm-root", "1");
      svg.setAttribute(
        "preserveAspectRatio",
        lockAspectRef.current ? "xMidYMid meet" : "none",
      );
      svg.style.width = "100%";
      svg.style.height = "100%";
      svg.style.display = "block";
      svg.style.maxHeight = "100%";
      svg.style.overflow = "hidden";
      svg.style.touchAction = "none";
      ensureElementIds(svg);

      const wAttr = svg.getAttribute("width") || "";
      const hAttr = svg.getAttribute("height") || "";
      const wm = /(\d+(?:\.\d+)?)\s*mm/i.exec(wAttr);
      const hm = /(\d+(?:\.\d+)?)\s*mm/i.exec(hAttr);
      if (wm) setWidthMm(Number(wm[1]));
      if (hm) setHeightMm(Number(hm[1]));

      const aspect = getSvgViewAspect(svg);
      if (aspect && aspect > 0) {
        setViewAspect(aspect);
        // Solo al import fresco con proporción bloqueada — nunca en undo/redo
        if (
          !opts?.restore &&
          !opts?.keepSelection &&
          lockAspectRef.current &&
          wm &&
          hm
        ) {
          const w = Number(wm[1]);
          const h = Number(hm[1]);
          if (Math.abs(w / h - aspect) > 0.02) {
            const fittedH = Math.round((w / aspect) * 100) / 100;
            setHeightMm(fittedH);
            setSvgSizeMm(svg, w, fittedH, {
              preserveAspectRatio: "xMidYMid meet",
            });
          }
        }
      }

      const count = listSelectable(svg).length;
      setPieceCount(count);
      setSvgReady(true);
      if (opts?.keepSelection && prevSel.length) {
        const alive = prevSel.filter((id) =>
          svg.querySelector(`[data-lm-id="${escapeAttr(id)}"]`),
        );
        setSelectedIds(alive);
        selectedIdsRef.current = alive;
      } else {
        setSelectedIds([]);
        selectedIdsRef.current = [];
        setSelBox(null);
      }
      if (!opts?.skipHistory) {
        const snap = serializeSvgElement(svg);
        historyRef.current = [snap];
        historyIndexRef.current = 0;
        setHistory([snap]);
        setHistoryIndex(0);
      }
      return count;
    },
    [],
  );

  const restoreSnapshot = useCallback(
    (snap: string) => {
      mountSvg(snap, {
        skipHistory: true,
        keepSelection: true,
        restore: true,
      });
    },
    [mountSvg],
  );

  useEffect(() => {
    if (!initialSvgMarkup) return;
    try {
      const count = mountSvg(initialSvgMarkup);
      setStatus({
        tone: "ok",
        text: `${plural(count, "pieza", "piezas")}. Clic en una pieza para elegirla; arrastra para moverla.`,
      });
    } catch (err) {
      setStatus({
        tone: "err",
        text: err instanceof Error ? err.message : "No se pudo abrir el diseño en el editor.",
      });
    }
  }, [initialSvgMarkup, mountSvg]);

  useEffect(() => {
    if (!initialSvgUrl) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(initialSvgUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const markup = await res.text();
        if (cancelled) return;
        mountSvg(markup, { skipHistory: true });
        setFileName(initialSvgUrl.split("/").pop() || "produccion.svg");
        setStatus({
          tone: "ok",
          text: "SVG de producción cargado (capas CUT/SCORE/ENGRAVE).",
        });
      } catch (err) {
        if (!cancelled) {
          setStatus({
            tone: "err",
            text: `No se pudo cargar el SVG: ${
              err instanceof Error ? err.message : String(err)
            }`,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialSvgUrl, mountSvg]);

  function undo() {
    if (importing || dragRef.current || handleDragRef.current) return;
    flushPendingNudge();
    const idx = historyIndexRef.current;
    const hist = historyRef.current;
    if (idx <= 0) return;
    const nextIdx = idx - 1;
    historyIndexRef.current = nextIdx;
    setHistoryIndex(nextIdx);
    restoreSnapshot(hist[nextIdx]!);
    emitChange();
    setStatus({ tone: "ok", text: "Deshecho." });
  }

  function redo() {
    if (importing || dragRef.current || handleDragRef.current) return;
    flushPendingNudge();
    const idx = historyIndexRef.current;
    const hist = historyRef.current;
    if (idx >= hist.length - 1) return;
    const nextIdx = idx + 1;
    historyIndexRef.current = nextIdx;
    setHistoryIndex(nextIdx);
    restoreSnapshot(hist[nextIdx]!);
    emitChange();
    setStatus({ tone: "ok", text: "Rehecho." });
  }

  useEffect(() => {
    const svg = getSvg();
    if (!svg) return;
    for (const el of listSelectable(svg)) {
      const id = el.getAttribute("data-lm-id");
      if (id && selectedIds.includes(id)) {
        el.setAttribute("data-lm-selected", "1");
      } else {
        el.removeAttribute("data-lm-selected");
      }
    }
    // Solo al cambiar selección: resetear escala/° relativos del panel
    setScale(1);
    setRotate(0);
  }, [selectedIds, getSvg, svgReady]);

  useEffect(() => {
    syncTransformFields({ resetRelative: false });
  }, [selectedIds, widthMm, heightMm, svgReady, syncTransformFields]);

  const selBoxRef = useRef(selBox);
  selBoxRef.current = selBox;

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as Window & {
      __lmMount?: (markup: string) => number;
      __lmSelect?: (id: string | string[]) => void;
      __lmSelBox?: () => unknown;
      __lmRefreshBox?: () => void;
    };
    w.__lmMount = (markup: string) => {
      const n = mountSvg(markup);
      requestAnimationFrame(() => {
        const svg = getSvg();
        if (svg) {
          fitContentToCanvas(svg);
          setPieceCount(listSelectable(svg).length);
        }
        setViewZoom(1);
      });
      return n;
    };
    w.__lmSelect = (id: string | string[]) => {
      const next = normalizeIdList(id);
      setSelectedIds(next);
      selectedIdsRef.current = next;
    };
    w.__lmSelBox = () => selBoxRef.current;
    w.__lmRefreshBox = () => refreshSelBox();
    return () => {
      delete w.__lmMount;
      delete w.__lmSelect;
      delete w.__lmSelBox;
      delete w.__lmRefreshBox;
    };
  }, [mountSvg, getSvg, refreshSelBox]);

  useEffect(() => {
    const svg = getSvg();
    if (!svg || !svgReady) return;
    svg.setAttribute(
      "preserveAspectRatio",
      lockAspect ? "xMidYMid meet" : "none",
    );
    // El aspectRatio CSS del marco cambia → asas viejas; refrescar tras layout
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => refreshSelBox());
    });
    return () => cancelAnimationFrame(id);
  }, [lockAspect, svgReady, getSvg, refreshSelBox]);

  useEffect(() => {
    function onScrollOrResize() {
      refreshSelBox();
    }
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [refreshSelBox]);

  // Marco de selección al reflow del lienzo (mm, aspect, tipografía…)
  useEffect(() => {
    const frame = canvasFrameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      requestAnimationFrame(() => refreshSelBox());
    });
    ro.observe(frame);
    return () => ro.disconnect();
  }, [refreshSelBox, svgReady]);

  // Recalcular marco tras zoom de vista (el layout cambia un frame después)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => refreshSelBox());
    });
    return () => cancelAnimationFrame(id);
  }, [viewZoom, widthMm, heightMm, refreshSelBox]);

  // Pointer on canvas
  useEffect(() => {
    const hostEl = svgHostRef.current;
    if (!hostEl || !svgReady) return;
    const host: HTMLDivElement = hostEl;

    function onPointerDown(e: PointerEvent) {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement)?.closest?.("[data-lm-handle]")) return;
      const svg = getSvg();
      if (!svg) return;
      const target = e.target as Element | null;
      if (!target) return;

      let hit = pickSelectableAt(svg, e.clientX, e.clientY);
      if (!hit) {
        const domHit = target.closest("[data-lm-id]") as Element | null;
        // No aceptar wrappers: solo ids que listSelectable considera piezas
        if (
          domHit &&
          svg.contains(domHit) &&
          listSelectable(svg).includes(domHit)
        ) {
          hit = domHit;
        }
      }
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;

      if (hit && svg.contains(hit)) {
        ensureElementIds(svg);
        const id = hit.getAttribute("data-lm-id");
        if (!id) return;
        e.preventDefault();
        const already = selectedIdsRef.current.includes(id);

        // Pieza ya seleccionada → arrastrar para mover (Shift = añadir/quitar al soltar sin mover)
        if (already && !additive) {
          dragRef.current = {
            pointerId: e.pointerId,
            lastX: e.clientX,
            lastY: e.clientY,
            moved: false,
            clickedId: id,
            additive: false,
          };
          host.setPointerCapture(e.pointerId);
          capturedPointerRef.current = e.pointerId;
          return;
        }

        // Pieza nueva (o Shift): clic = seleccionar; arrastrar = marco multi-pieza
        pendingSelectRef.current = {
          pointerId: e.pointerId,
          x0: e.clientX,
          y0: e.clientY,
          id,
          additive,
        };
        host.setPointerCapture(e.pointerId);
        capturedPointerRef.current = e.pointerId;
        return;
      }

      e.preventDefault();
      if (!additive) {
        setSelectedIds([]);
        selectedIdsRef.current = [];
      }
      pendingSelectRef.current = null;
      marqueeRef.current = {
        pointerId: e.pointerId,
        x0: e.clientX,
        y0: e.clientY,
        x1: e.clientX,
        y1: e.clientY,
        additive,
      };
      setMarqueeBox(clientToFrameBox(e.clientX, e.clientY, e.clientX, e.clientY));
      host.setPointerCapture(e.pointerId);
      capturedPointerRef.current = e.pointerId;
    }

    function onPointerMove(e: PointerEvent) {
      const pending = pendingSelectRef.current;
      if (pending && pending.pointerId === e.pointerId) {
        const dist =
          Math.abs(e.clientX - pending.x0) + Math.abs(e.clientY - pending.y0);
        if (dist < 8) return;
        // Convertir a marco: seleccionar varias piezas individuales al arrastrar
        pendingSelectRef.current = null;
        if (!pending.additive) {
          setSelectedIds([]);
          selectedIdsRef.current = [];
        }
        marqueeRef.current = {
          pointerId: pending.pointerId,
          x0: pending.x0,
          y0: pending.y0,
          x1: e.clientX,
          y1: e.clientY,
          additive: pending.additive,
        };
        setMarqueeBox(
          clientToFrameBox(pending.x0, pending.y0, e.clientX, e.clientY),
        );
        return;
      }

      const drag = dragRef.current;
      if (drag && drag.pointerId === e.pointerId) {
        const svg = getSvg();
        if (!svg) return;
        const dxScreen = e.clientX - drag.lastX;
        const dyScreen = e.clientY - drag.lastY;
        if (Math.abs(dxScreen) + Math.abs(dyScreen) < 1) return;
        drag.moved = true;
        const els = resolveEditableElements(svg, selectedElements());
        nudgeElementsByClientDrag(
          svg,
          els,
          drag.lastX,
          drag.lastY,
          e.clientX,
          e.clientY,
        );
        drag.lastX = e.clientX;
        drag.lastY = e.clientY;
        refreshSelBox();
        return;
      }
      const mq = marqueeRef.current;
      if (mq && mq.pointerId === e.pointerId) {
        mq.x1 = e.clientX;
        mq.y1 = e.clientY;
        setMarqueeBox(clientToFrameBox(mq.x0, mq.y0, mq.x1, mq.y1));
      }
    }

    function onPointerUp(e: PointerEvent) {
      if (capturedPointerRef.current === e.pointerId) {
        capturedPointerRef.current = null;
      }

      const pending = pendingSelectRef.current;
      if (pending && pending.pointerId === e.pointerId) {
        pendingSelectRef.current = null;
        let next = selectedIdsRef.current;
        if (pending.additive) {
          next = next.includes(pending.id)
            ? next.filter((x) => x !== pending.id)
            : [...next, pending.id];
        } else {
          next = [pending.id];
        }
        setSelectedIds(next);
        selectedIdsRef.current = next;
        return;
      }

      const drag = dragRef.current;
      if (drag && drag.pointerId === e.pointerId) {
        if (drag.moved) {
          pushHistory();
          syncTransformFields({ resetRelative: false });
        } else if (
          !drag.additive &&
          drag.clickedId &&
          selectedIdsRef.current.length > 1
        ) {
          const next = [drag.clickedId];
          setSelectedIds(next);
          selectedIdsRef.current = next;
        }
        dragRef.current = null;
      }
      const mq = marqueeRef.current;
      if (mq && mq.pointerId === e.pointerId) {
        const svg = getSvg();
        const left = Math.min(mq.x0, mq.x1);
        const top = Math.min(mq.y0, mq.y1);
        const right = Math.max(mq.x0, mq.x1);
        const bottom = Math.max(mq.y0, mq.y1);
        marqueeRef.current = null;
        setMarqueeBox(null);
        if (svg && right - left >= 10 && bottom - top >= 10) {
          const ids = hitTestMarquee(
            svg,
            { left, top, right, bottom },
            { includeHoles: mq.additive },
          );
          const MAX_SEL = 500;
          const hitLimited = ids.length > MAX_SEL ? ids.slice(0, MAX_SEL) : ids;
          let next = mq.additive
            ? Array.from(new Set([...selectedIdsRef.current, ...hitLimited]))
            : hitLimited;
          const beforeCap = next.length;
          if (next.length > MAX_SEL) next = next.slice(0, MAX_SEL);
          setSelectedIds(next);
          selectedIdsRef.current = next;
          if (ids.length > MAX_SEL || beforeCap > MAX_SEL) {
            setStatus({
              tone: "idle",
              text: `Seleccionadas ${next.length} (máx. ${MAX_SEL} del marco).`,
            });
          } else if (next.length > 1) {
            setStatus({
              tone: "ok",
              text: `${next.length} piezas seleccionadas.`,
            });
          } else if (next.length === 1) {
            setStatus({ tone: "idle", text: "1 pieza seleccionada." });
          }
        }
      }
    }

    host.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      host.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [
    svgReady,
    getSvg,
    pushHistory,
    syncTransformFields,
    refreshSelBox,
    selectedElements,
    clientToFrameBox,
  ]);

  // Handle drag: escala en espacio del padre (g contenido), no viewBox raíz
  useEffect(() => {
    function onMove(e: PointerEvent) {
      const h = handleDragRef.current;
      if (!h || h.pointerId !== e.pointerId) return;
      const svg = getSvg();
      const els = svg ? resolveEditableElements(svg, selectedElements()) : [];
      if (!svg || !els.length) return;

      const cur = clientToParentUserPoint(svg, els[0]!, e.clientX, e.clientY);
      const vx = cur.x - h.anchorParent.x;
      const vy = cur.y - h.anchorParent.y;
      const minAxis = 1e-3;
      let fx =
        Math.abs(h.startVec.x) > minAxis ? vx / h.startVec.x : 1;
      let fy =
        Math.abs(h.startVec.y) > minAxis ? vy / h.startVec.y : 1;

      if (!(h.corner.includes("e") || h.corner.includes("w"))) fx = 1;
      if (!(h.corner.includes("s") || h.corner.includes("n"))) fy = 1;

      if (e.shiftKey) {
        const u = (Math.abs(fx) + Math.abs(fy)) / 2;
        fx = Math.sign(fx || 1) * u;
        fy = Math.sign(fy || 1) * u;
      }
      fx = Math.min(3, Math.max(0.15, Math.abs(fx))) * Math.sign(fx || 1);
      fy = Math.min(3, Math.max(0.15, Math.abs(fy))) * Math.sign(fy || 1);
      if (fx < 0) fx = 0.15;
      if (fy < 0) fy = 0.15;

      let relX = fx / h.lastFx;
      let relY = fy / h.lastFy;
      relX = Math.min(1.25, Math.max(0.8, relX));
      relY = Math.min(1.25, Math.max(0.8, relY));
      if (Math.abs(relX - 1) < 0.002 && Math.abs(relY - 1) < 0.002) return;
      h.moved = true;
      h.lastFx *= relX;
      h.lastFy *= relY;
      scaleElementsAboutPoint(
        svg,
        els,
        relX,
        relY,
        h.anchorRoot.x,
        h.anchorRoot.y,
        { anchorInRoot: true },
      );
      refreshSelBox();
    }

    function onUp(e: PointerEvent) {
      const h = handleDragRef.current;
      if (!h || h.pointerId !== e.pointerId) return;
      const moved = h.moved;
      handleDragRef.current = null;
      if (moved) pushHistory();
      syncTransformFields();
      refreshSelBox();
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [
    getSvg,
    selectedElements,
    pushHistory,
    syncTransformFields,
    refreshSelBox,
  ]);

  // Ctrl/Cmd + rueda = zoom de vista (anclado al cursor, sin saltos de cámara)
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;
    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const stage = stageRef.current;
      if (!stage) return;
      const before = stage.getBoundingClientRect();
      const contentX = e.clientX - before.left + stage.scrollLeft;
      const contentY = e.clientY - before.top + stage.scrollTop;
      const delta = e.deltaY > 0 ? -0.06 : 0.06;
      setViewZoom((z) => {
        const next = Math.min(
          3,
          Math.max(0.25, Math.round((z + delta) * 100) / 100),
        );
        if (next === z) return z;
        const ratio = next / z;
        requestAnimationFrame(() => {
          const st = stageRef.current;
          if (!st) return;
          st.scrollLeft = contentX * ratio - (e.clientX - before.left);
          st.scrollTop = contentY * ratio - (e.clientY - before.top);
          refreshSelBox();
        });
        return next;
      });
    }
    stageEl.addEventListener("wheel", onWheel, { passive: false });
    return () => stageEl.removeEventListener("wheel", onWheel);
  }, [refreshSelBox]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.target as HTMLElement)?.closest?.("[data-lm-outside]")) return;
      const act = actionsRef.current;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) act.redo();
        else act.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        act.redo();
        return;
      }
      // Solo Supr (no Retroceso) y nunca con el foco en un botón o enlace.
      if (e.key === "Delete" && tag !== "BUTTON" && tag !== "A") {
        e.preventDefault();
        act.doDelete();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const svgAll = getSvg();
        if (!svgAll) return;
        const all = listSelectable(svgAll);
        const solids = all.filter(
          (el) => el.getAttribute("data-lm-hole") !== "1",
        );
        const pick = solids.length > 0 ? solids : all;
        const ids = pick
          .map((el) => el.getAttribute("data-lm-id"))
          .filter((id): id is string => typeof id === "string" && id.length > 0);
        setSelectedIds(ids);
        selectedIdsRef.current = ids;
        setStatus({
          tone: "ok",
          text:
            ids.length > 1
              ? `${ids.length} piezas seleccionadas.`
              : ids.length === 1
                ? "1 pieza seleccionada."
                : "Nada que seleccionar.",
        });
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        const dragMoved = Boolean(dragRef.current?.moved);
        const handleMoved = Boolean(handleDragRef.current?.moved);
        const nudgeMoved = nudgeDirtyRef.current;
        const hadMarquee = Boolean(marqueeRef.current);
        cancelActiveGestures();
        if (dragMoved || handleMoved || nudgeMoved) {
          // Cancelar gesto: volver al último snapshot (no dejar transform a medias)
          const snap = historyRef.current[historyIndexRef.current];
          if (snap) restoreSnapshot(snap);
        }
        setSelectedIds([]);
        selectedIdsRef.current = [];
        setSelBox(null);
        if (!dragMoved && !handleMoved && !nudgeMoved && hadMarquee) {
          refreshSelBox();
        }
        return;
      }
      const svg = getSvg();
      const hasSelection = selectedIdsRef.current.length > 0;
      const vbW = svg?.viewBox?.baseVal?.width || 1000;
      const unit = Math.max(0.5, vbW / 500);
      const step = (e.shiftKey ? 5 : 1) * unit;
      const arrow =
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown";
      if (!arrow) return;
      if (!hasSelection) return;
      e.preventDefault();
      // Solo mover aquí; un pushHistory al keyup (evita inundar con key-repeat)
      if (e.key === "ArrowLeft") act.doNudge(-step, 0, { recordHistory: false });
      else if (e.key === "ArrowRight") act.doNudge(step, 0, { recordHistory: false });
      else if (e.key === "ArrowUp") act.doNudge(0, -step, { recordHistory: false });
      else if (e.key === "ArrowDown") act.doNudge(0, step, { recordHistory: false });
      markNudgeDirty(true);
    }
    function onKeyUp(e: KeyboardEvent) {
      if (
        e.key !== "ArrowLeft" &&
        e.key !== "ArrowRight" &&
        e.key !== "ArrowUp" &&
        e.key !== "ArrowDown"
      ) {
        return;
      }
      if (!nudgeDirtyRef.current) return;
      // No borrar dirty antes: si no hay SVG, pushHistory sale sin grabar
      pushHistory();
      syncTransformFields({ resetRelative: false });
    }
    function onWindowBlur() {
      flushPendingNudge();
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") flushPendingNudge();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [getSvg, pushHistory, syncTransformFields, refreshSelBox, restoreSnapshot, flushPendingNudge]);

  function startHandleDrag(e: ReactPointerEvent, corner: HandleCorner) {
    e.preventDefault();
    e.stopPropagation();
    const svg = getSvg();
    const els = selectedElements();
    const box = selectionScreenBounds(els);
    if (!svg || !box || !els.length) return;
    const el0 = els[0]!;

    const opposite: Record<HandleCorner, { x: number; y: number }> = {
      nw: { x: box.right, y: box.bottom },
      ne: { x: box.left, y: box.bottom },
      sw: { x: box.right, y: box.top },
      se: { x: box.left, y: box.top },
    };
    const active: Record<HandleCorner, { x: number; y: number }> = {
      nw: { x: box.left, y: box.top },
      ne: { x: box.right, y: box.top },
      sw: { x: box.left, y: box.bottom },
      se: { x: box.right, y: box.bottom },
    };
    const anchorParent = clientToParentUserPoint(
      svg,
      el0,
      opposite[corner].x,
      opposite[corner].y,
    );
    const anchorRoot = clientToSvgPoint(
      svg,
      opposite[corner].x,
      opposite[corner].y,
    );
    const startPt = clientToParentUserPoint(
      svg,
      el0,
      active[corner].x,
      active[corner].y,
    );
    const probe = clientToParentUserPoint(
      svg,
      el0,
      active[corner].x + 24,
      active[corner].y + 24,
    );
    const minX = Math.abs(probe.x - startPt.x) || 1;
    const minY = Math.abs(probe.y - startPt.y) || 1;
    let sx = startPt.x - anchorParent.x;
    let sy = startPt.y - anchorParent.y;
    if (Math.abs(sx) < minX) sx = Math.sign(sx || 1) * minX;
    if (Math.abs(sy) < minY) sy = Math.sign(sy || 1) * minY;

    handleDragRef.current = {
      pointerId: e.pointerId,
      corner,
      anchorParent,
      anchorRoot,
      startVec: { x: sx, y: sy },
      lastFx: 1,
      lastFy: 1,
      moved: false,
    };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function doNudge(
    dx: number,
    dy: number,
    opts?: { recordHistory?: boolean },
  ) {
    const svg = getSvg();
    if (!svg) return;
    const els = resolveEditableElements(svg, selectedElements());
    if (!els.length) return;
    nudgeElementsRootSpace(svg, els, dx, dy);
    syncTransformFields({ resetRelative: false });
    if (opts?.recordHistory !== false) pushHistory();
  }

  function doDelete() {
    const svg = getSvg();
    const els = selectedElements();
    if (!svg || !els.length) {
      setStatus({ tone: "err", text: "Selecciona algo para borrar." });
      return;
    }
    cancelActiveGestures();
    deleteElements(svg, els);
    const n = els.length;
    setSelectedIds([]);
    setPieceCount(listSelectable(svg).length);
    pushHistory();
    setStatus({
      tone: "ok",
      text: n > 1 ? `${n} piezas borradas.` : "Pieza borrada.",
    });
  }

  // Mantener atajos de teclado con closures frescas
  actionsRef.current = { undo, redo, doDelete, doNudge };

  function applyTransformParams() {
    const svg = getSvg();
    const els = selectedElements();
    if (!svg || els.length !== 1) {
      setStatus({
        tone: "err",
        text: "Para números X/Y/escala/°, selecciona una sola pieza.",
      });
      return;
    }
    const vb = svg.viewBox?.baseVal;
    const vbW = vb && vb.width > 0 ? vb.width : 100;
    const vbH = vb && vb.height > 0 ? vb.height : 100;
    const wMm = Math.max(1, widthMm);
    const hMm = Math.max(1, heightMm);
    // X/Y en el panel están en mm → viewBox
    applyVisualTransform(svg, els[0]!, {
      x: (tx / wMm) * vbW,
      y: (ty / hMm) * vbH,
      scale: scale > 0 ? scale : 1,
      rotate,
    });
    setScale(1);
    setRotate(0);
    pushHistory();
    syncTransformFields({ resetRelative: false });
    setStatus({
      tone: "ok",
      text: "Transformación aplicada (X/Y en mm del lienzo).",
    });
  }

  function doRotate(deg: number) {
    const svg = getSvg();
    const els = svg
      ? resolveEditableElements(svg, selectedElements())
      : [];
    if (!svg || !els.length) return;
    rotateElementsBy(svg, els, deg);
    syncTransformFields();
    pushHistory();
  }

  function doScaleSelection(factor: number) {
    const svg = getSvg();
    const els = svg
      ? resolveEditableElements(svg, selectedElements())
      : [];
    if (!svg || !els.length) return;
    scaleElementsAboutCenter(svg, els, factor);
    syncTransformFields();
    pushHistory();
  }

  async function doUngroup() {
    const svg = getSvg();
    if (!svg || ungrouping) return;
    const els = selectedElements();
    if (!els.length) {
      setStatus({
        tone: "err",
        text: "Selecciona una pieza o grupo y pulsa Desagrupar.",
      });
      return;
    }
    setUngrouping(true);
    setStatus({ tone: "busy", text: "Desagrupando…" });
    // Dejar pintar el loading antes del trabajo pesado
    await new Promise<void>((r) =>
      requestAnimationFrame(() => requestAnimationFrame(() => r())),
    );
    try {
      const beforeIds = new Set(
        listSelectable(svg)
          .map((el) => el.getAttribute("data-lm-id"))
          .filter(Boolean) as string[],
      );
      const added = ungroupOrBreakApart(svg, els);
      const after = listSelectable(svg);
      // Piezas nuevas (no overlays de hueco)
      const newIds = after
        .filter((el) => el.getAttribute("data-lm-hole") !== "1")
        .map((el) => el.getAttribute("data-lm-id"))
        .filter(
          (id): id is string => typeof id === "string" && !beforeIds.has(id),
        );
      const keepIds = els
        .map((el) => el.getAttribute("data-lm-id"))
        .filter(
          (id): id is string =>
            Boolean(id) &&
            after.some((a) => a.getAttribute("data-lm-id") === id),
        );
      // Tras separar: dejar piezas nuevas seleccionadas para borrar en bloque.
      const next = newIds.length > 0 ? newIds : keepIds;
      setSelectedIds(next);
      selectedIdsRef.current = next;
      setPieceCount(after.length);
      pushHistory();
      refreshSelBox();
      setStatus({
        tone: added ? "ok" : "idle",
        text: added
          ? newIds.length > 1
            ? `Separadas ${newIds.length} piezas. Marco / Shift / Ctrl+A y Borrar = en bloque.`
            : `Desagrupado (+${added}). Clic en una pieza y tecla Supr para quitarla.`
          : "Nada que desagrupar: no hay grupo ni path compuesto que partir.",
      });
    } finally {
      setUngrouping(false);
    }
  }

  function doFitToCanvas() {
    const svg = getSvg();
    if (!svg) return;
    const els = selectedElements();
    const ok = fitContentToCanvas(svg, els.length ? els : undefined);
    if (!ok) {
      setStatus({ tone: "err", text: "No se pudo ajustar al lienzo." });
      return;
    }
    syncTransformFields();
    pushHistory();
    setStatus({
      tone: "ok",
      text: els.length
        ? "Selección ajustada al lienzo."
        : "Todo el dibujo ajustado al lienzo.",
    });
  }

  function doCenterOnCanvas() {
    const svg = getSvg();
    if (!svg) return;
    const els = selectedElements();
    const ok = centerContentOnCanvas(svg, els.length ? els : undefined);
    if (!ok) return;
    syncTransformFields();
    pushHistory();
    setStatus({ tone: "ok", text: "Centrado en el lienzo." });
  }

  function doRemoveBackground() {
    const svg = getSvg();
    if (!svg) return;
    const ok = deleteLargestElement(svg);
    if (!ok) {
      setStatus({ tone: "err", text: "No hay piezas para quitar." });
      return;
    }
    setSelectedIds([]);
    setPieceCount(listSelectable(svg).length);
    pushHistory();
    setStatus({
      tone: "ok",
      text: "Borrada la pieza más grande. Pulsa «Deshacer» si no era la que querías.",
    });
  }

  function applyCanvasSize() {
    const svg = getSvg();
    if (!svg) return;
    const w = Math.max(1, widthMm);
    let h = Math.max(1, heightMm);
    const aspect = getSvgViewAspect(svg) || viewAspect;
    if (lockAspect && aspect > 0) {
      h = Math.round((w / aspect) * 100) / 100;
      setHeightMm(h);
      setViewAspect(aspect);
      setSvgSizeMm(svg, w, h, { preserveAspectRatio: "xMidYMid meet" });
    } else {
      setSvgSizeMm(svg, w, h, { preserveAspectRatio: "none" });
    }
    pushHistory();
    setStatus({
      tone: "ok",
      text: lockAspect
        ? `Lienzo ${w}×${h} mm (proporción de la imagen).`
        : `Lienzo ${w}×${h} mm (libre: la vista y el DXF usan estos mm).`,
    });
  }

  function onWidthMmChange(next: number) {
    const w = Math.max(1, next);
    setWidthMm(w);
    if (lockAspect && viewAspect > 0) {
      setHeightMm(Math.round((w / viewAspect) * 100) / 100);
    }
  }

  function onHeightMmChange(next: number) {
    const h = Math.max(1, next);
    setHeightMm(h);
    if (lockAspect && viewAspect > 0) {
      setWidthMm(Math.round(h * viewAspect * 100) / 100);
    }
  }

  function downloadSvg() {
    flushPendingNudge();
    const svg = getSvg();
    if (!svg) {
      setStatus({ tone: "err", text: "No hay dibujo para descargar." });
      return;
    }
    // mm solo en el clone: no mutar el SVG vivo ni el historial
    const text = serializeSvgForDownload(svg, {
      widthMm: Math.max(1, widthMm),
      heightMm: Math.max(1, heightMm),
    });
    const blob = new Blob([text], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download =
      (fileName || "lightmarfil").replace(/\.dxf$/i, "").replace(/\.svg$/i, "") +
      ".svg";
    a.click();
    URL.revokeObjectURL(url);
    setStatus({
      tone: "ok",
      text: `SVG del lienzo (${widthMm}×${heightMm} mm) descargado.`,
    });
  }

  function downloadDxf() {
    flushPendingNudge();
    const svg = getSvg();
    if (!svg) {
      setStatus({ tone: "err", text: "No hay dibujo para descargar." });
      return;
    }
    try {
      const { text, entityCount, skipped } = svgElementToDxfDetailed(svg, {
        widthMm: Math.max(1, widthMm),
        heightMm: Math.max(1, heightMm),
      });
      const blob = new Blob([text], { type: "application/dxf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        (fileName || "lightmarfil").replace(/\.svg$/i, "").replace(/\.dxf$/i, "") +
        ".dxf";
      a.click();
      URL.revokeObjectURL(url);
      setStatus({
        tone: "ok",
        text:
          `DXF (${widthMm}×${heightMm} mm, ${entityCount} polilíneas)` +
          (skipped ? ` · ${skipped} omitidas` : "") +
          ".",
      });
    } catch (error) {
      setStatus({
        tone: "err",
        text:
          error instanceof Error
            ? error.message
            : "No se pudo generar el DXF.",
      });
    }
  }

  function onPickFile(file: File | null) {
    if (!file || importing) return;
    const gen = ++importGenRef.current;
    setImporting(true);
    setStatus({
      tone: "busy",
      text:
        laserMode === "auto" && convertKind === "auto"
          ? "Analizando imagen y convirtiendo…"
          : convertKind === "bitmap"
            ? "Generando SVG bitmap XCS…"
            : convertKind === "vector"
              ? "Vectorizando al detalle…"
              : "Convirtiendo con presets láser…",
    });
    const fd = new FormData();
    fd.set("file", file);
    fd.set("mode", laserMode);
    fd.set("kind", convertKind);
    fd.set("widthMm", String(widthMm));
    fd.set("heightMm", String(heightMm));
    fd.set("sizeMm", String(Math.max(widthMm, heightMm)));
    fd.set("speedMmS", String(laserFields.speedMmS));
    fd.set("powerPercent", String(laserFields.powerPercent));
    fd.set("passes", String(laserFields.passes));
    fd.set("material", laserFields.material);
    fd.set("bitmapMode", laserFields.bitmapMode);
    fd.set("linesPerCm", String(laserFields.linesPerCm));
    fd.set("contrast", String(laserFields.contrast));
    fd.set("brightness", String(laserFields.brightness));
    fd.set("notes", laserFields.notes);
    if (laserFields.greyscale) fd.set("greyscale", "on");
    if (laserFields.invert) fd.set("invert", "on");
    if (laserFields.bidirectional) fd.set("bidirectional", "on");
    const useFormLaser = laserMode !== "auto" || advancedDirty;
    fd.set("laserParamsSource", useFormLaser ? "form" : "suggest");
    startTransition(async () => {
      try {
        const result = await importLightMarfilImageAction(fd);
        if (gen !== importGenRef.current) return;
        if (!result.ok) {
          setStatus({ tone: "err", text: result.error });
          return;
        }
        try {
          if (gen !== importGenRef.current) return;
          if (result.widthMm && result.heightMm) {
            setWidthMm(result.widthMm);
            setHeightMm(result.heightMm);
            setViewAspect(
              result.heightMm > 0 ? result.widthMm / result.heightMm : 1,
            );
          }
          if (result.laserParams && !advancedDirty) {
            setLaserFields(fieldsFromLaserParams(result.laserParams));
          }
          const count = mountSvg(result.svgText, { skipHistory: true });
          if (gen !== importGenRef.current) return;
          setFileName(result.filename);
          const svg = getSvg();
          const summary = result.laserSummary
            ? ` · ${result.laserSummary}`
            : "";
          if (svg) {
            let fitted = fitContentToCanvas(svg);
            if (!fitted) {
              // A veces el CTM aún no está listo justo tras montar
              await new Promise<void>((r) =>
                requestAnimationFrame(() => requestAnimationFrame(() => r())),
              );
              if (gen !== importGenRef.current) return;
              fitted = fitContentToCanvas(svg);
            }
            const snap = serializeSvgElement(svg);
            historyRef.current = [snap];
            historyIndexRef.current = 0;
            setHistory([snap]);
            setHistoryIndex(0);
            setPieceCount(listSelectable(svg).length);
            setViewZoom(1);
            const stage = stageRef.current;
            if (stage) {
              stage.scrollTop = 0;
              stage.scrollLeft = 0;
            }
            setStatus({
              tone: fitted ? "ok" : "idle",
              text: fitted
                ? `Listo (${plural(count, "pieza", "piezas")})${summary}. Clic = seleccionar · arrastra · asas = escalar.`
                : `Importado (${plural(count, "pieza", "piezas")})${summary}, pero no se pudo ajustar al lienzo. Prueba «Ajustar al lienzo».`,
            });
          } else {
            setStatus({
              tone: "ok",
              text: `Listo (${plural(count, "pieza", "piezas")})${summary}. Clic = seleccionar · arrastra · asas = escalar.`,
            });
          }
        } catch (error) {
          if (gen !== importGenRef.current) return;
          setSvgReady(false);
          setStatus({
            tone: "err",
            text:
              error instanceof Error
                ? error.message
                : "El SVG se generó pero no se pudo mostrar en el editor.",
          });
        }
      } finally {
        if (gen === importGenRef.current) setImporting(false);
      }
    });
  }

  function applyModeFields(mode: LaserMode) {
    const fields = fieldsForMode(mode);
    setLaserFields(fields);
    setWidthMm(fields.sizeMm);
    setHeightMm(fields.sizeMm);
    setViewAspect(1);
  }

  function patchLaserFields(patch: Partial<LightMarfilModeDefaultFields>) {
    setLaserFields((prev) => ({ ...prev, ...patch }));
    setAdvancedDirty(true);
  }

  function onLaserModeChange(mode: LaserModeChoice) {
    setLaserMode(mode);
    setAdvancedDirty(false);
    applyModeFields(mode === "auto" ? "baldosa" : mode);
  }

  function setViewZoomAnchored(nextZoom: number) {
    const stage = stageRef.current;
    const clamped = Math.min(3, Math.max(0.25, Math.round(nextZoom * 100) / 100));
    if (!stage) {
      setViewZoom(clamped);
      return;
    }
    const before = stage.getBoundingClientRect();
    const cx = before.left + before.width / 2;
    const cy = before.top + before.height / 2;
    const contentX = cx - before.left + stage.scrollLeft;
    const contentY = cy - before.top + stage.scrollTop;
    setViewZoom((z) => {
      if (clamped === z) return z;
      const ratio = clamped / z;
      requestAnimationFrame(() => {
        const st = stageRef.current;
        if (!st) return;
        const after = st.getBoundingClientRect();
        st.scrollLeft = contentX * ratio - (cx - after.left);
        st.scrollTop = contentY * ratio - (cy - after.top);
        refreshSelBox();
      });
      return clamped;
    });
  }

  const hasSel = selectedIds.length > 0;
  const singleSel = selectedIds.length === 1;
  const liveSvg = svgReady ? getSvg() : null;
  const hasPhoto = Boolean(liveSvg?.querySelector("image"));
  const hasVectors = Boolean(liveSvg?.querySelector("path, polygon, polyline, rect, circle, ellipse, line"));
  // Bloqueado: proporción del viewBox. Libre: mm del panel (= export DXF/SVG).
  const aspect = lockAspect
    ? viewAspect > 0
      ? String(viewAspect)
      : widthMm > 0 && heightMm > 0
        ? `${widthMm} / ${heightMm}`
        : "1 / 1"
    : widthMm > 0 && heightMm > 0
      ? `${widthMm} / ${heightMm}`
      : "1 / 1";

  const handlePositions: { corner: HandleCorner; style: CSSProperties }[] =
    selBox
      ? [
          {
            corner: "nw",
            style: {
              left: selBox.left,
              top: selBox.top,
              transform: "translate(-50%, -50%)",
            },
          },
          {
            corner: "ne",
            style: {
              left: selBox.left + selBox.width,
              top: selBox.top,
              transform: "translate(-50%, -50%)",
            },
          },
          {
            corner: "sw",
            style: {
              left: selBox.left,
              top: selBox.top + selBox.height,
              transform: "translate(-50%, -50%)",
            },
          },
          {
            corner: "se",
            style: {
              left: selBox.left + selBox.width,
              top: selBox.top + selBox.height,
              transform: "translate(-50%, -50%)",
            },
          },
        ]
      : [];

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-paper-deep/20">
      {!embedded ? (
      <div className="space-y-3 border-b border-line bg-paper px-3 py-3">
        <p className="text-sm font-semibold uppercase tracking-[0.12em] text-ink-soft">
          1. Importar
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-h-11 flex-col justify-center gap-0.5 text-sm text-ink-soft">
            <span className="font-medium text-ink">Modo: Automático</span>
            <span>Analiza foto vs dibujo y elige presets</span>
          </div>
          <MmField
            label="Ancho mm"
            value={widthMm}
            onChange={onWidthMmChange}
          />
          <MmField
            label="Alto mm"
            value={heightMm}
            onChange={onHeightMmChange}
          />
          <label className="flex min-h-11 items-center gap-2 text-sm text-ink-soft">
            <input
              type="checkbox"
              checked={lockAspect}
              onChange={(e) => setLockAspect(e.target.checked)}
              className="h-4 w-4"
            />
            Bloquear proporción imagen
          </label>
          {!fitsXtoolS1(widthMm, heightMm) ? (
            <p className="w-full rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              ⚠ {widthMm} × {heightMm} mm no cabe en el {XTOOL_S1.name} (área {XTOOL_S1.widthMm} × {XTOOL_S1.heightMm} mm).
              Reduce el tamaño o pártelo en piezas.
            </p>
          ) : null}
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff"
            className="hidden"
            onChange={(e) => {
              onPickFile(e.target.files?.[0] || null);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
            className="min-h-11 rounded-lg bg-ink px-5 text-sm font-medium text-paper disabled:opacity-50"
          >
            {importing ? "Analizando…" : "Subir imagen"}
          </button>
          {svgReady ? (
            <button
              type="button"
              onClick={applyCanvasSize}
              className="min-h-11 rounded-lg border border-line px-3 text-sm"
            >
              Aplicar tamaño lienzo
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShowAdvancedImport((v) => !v)}
            className="min-h-11 rounded-lg border border-line px-3 text-sm text-ink-soft"
          >
            {showAdvancedImport ? "Ocultar avanzado" : "Avanzado"}
          </button>
        </div>
        {showAdvancedImport ? (
          <div className="space-y-3 rounded-lg border border-line bg-paper-deep/30 p-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm text-ink-soft">
                Forzar modo láser
                <select
                  value={laserMode}
                  onChange={(e) =>
                    onLaserModeChange(e.target.value as LaserModeChoice)
                  }
                  className="min-h-11 min-w-[10rem] rounded-lg border border-line bg-paper px-2 text-sm text-ink"
                >
                  <option value="auto">Automático</option>
                  {LASER_MODES.map((m) => (
                    <option key={m} value={m}>
                      {LASER_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm text-ink-soft">
                Forzar conversión
                <select
                  value={convertKind}
                  onChange={(e) => setConvertKind(e.target.value as ConvertKind)}
                  className="min-h-11 min-w-[12rem] rounded-lg border border-line bg-paper px-2 text-sm text-ink"
                >
                  <option value="auto">Automático (según imagen)</option>
                  <option value="vector">Vector paths</option>
                  <option value="bitmap">Grabado bitmap XCS</option>
                </select>
              </label>
            </div>
            <p className="text-sm font-medium uppercase tracking-[0.08em] text-ink-soft">
              Parámetros xTool / XCS
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <NumField
                label="Velocidad mm/s"
                value={laserFields.speedMmS}
                onChange={(n) => patchLaserFields({ speedMmS: n })}
                step={0.5}
              />
              {laserFields.speedMmS > XTOOL_S1.maxSpeedMmS ? (
                <p className="w-full text-sm text-amber-900">
                  ⚠ El {XTOOL_S1.name} va como máximo a {XTOOL_S1.maxSpeedMmS} mm/s.
                </p>
              ) : null}
              <NumField
                label="Potencia %"
                value={laserFields.powerPercent}
                onChange={(n) => patchLaserFields({ powerPercent: n })}
                step={1}
              />
              <NumField
                label="Pasadas"
                value={laserFields.passes}
                onChange={(n) => patchLaserFields({ passes: n })}
                step={1}
              />
              <NumField
                label="Líneas/cm"
                value={laserFields.linesPerCm}
                onChange={(n) => patchLaserFields({ linesPerCm: n })}
                step={1}
              />
              <NumField
                label="Contraste"
                value={laserFields.contrast}
                onChange={(n) => patchLaserFields({ contrast: n })}
                step={0.01}
              />
              <NumField
                label="Brillo"
                value={laserFields.brightness}
                onChange={(n) => patchLaserFields({ brightness: n })}
                step={1}
              />
              <label className="flex flex-col gap-1 text-sm text-ink-soft">
                Bitmap XCS
                <select
                  value={laserFields.bitmapMode}
                  onChange={(e) =>
                    patchLaserFields({
                      bitmapMode: e.target.value as BitmapMode,
                    })
                  }
                  className="min-h-11 min-w-[9rem] rounded-lg border border-line bg-paper px-2 text-sm text-ink"
                >
                  {BITMAP_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-sm text-ink-soft">
                Material
                <input
                  type="text"
                  value={laserFields.material}
                  onChange={(e) =>
                    patchLaserFields({ material: e.target.value })
                  }
                  className="min-h-11 rounded-lg border border-line bg-paper px-2 text-sm text-ink"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  checked={laserFields.greyscale}
                  onChange={(e) =>
                    patchLaserFields({ greyscale: e.target.checked })
                  }
                  className="h-4 w-4"
                />
                Escala de grises
              </label>
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  checked={laserFields.invert}
                  onChange={(e) =>
                    patchLaserFields({ invert: e.target.checked })
                  }
                  className="h-4 w-4"
                />
                Invertir
              </label>
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  checked={laserFields.bidirectional}
                  onChange={(e) =>
                    patchLaserFields({ bidirectional: e.target.checked })
                  }
                  className="h-4 w-4"
                />
                Bidireccional
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm text-ink-soft">
              Notas (comentario SVG)
              <input
                type="text"
                value={laserFields.notes}
                onChange={(e) => patchLaserFields({ notes: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-paper px-2 text-sm text-ink"
                placeholder="Opcional para el taller / XCS"
              />
            </label>
          </div>
        ) : null}
        <p className="text-sm text-ink-soft">
          Automático: foto / tono continuo → bitmap XCS + baldosa; dibujo lineal
          B/N → vector + corte/llavero. Ancho/Alto mm salen del preset del modo
          (p. ej. baldosa 100×100). En Avanzado puedes forzar modo y parámetros
          xTool (velocidad, potencia, Stucki…).
        </p>
      </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-paper px-3 py-2.5">
        <p className="mr-1 text-sm font-semibold uppercase tracking-[0.12em] text-ink-soft">
          {embedded ? "Retocar" : "2. Editar"}
        </p>
        <button
          type="button"
          disabled={!hasSel}
          onClick={doDelete}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          Borrar
        </button>
        <button
          type="button"
          disabled={!hasSel || ungrouping}
          onClick={() => void doUngroup()}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
          title="Abre grupos y separa paths compuestos en piezas; en 1–6 piezas prepara ojos clicables"
        >
          {ungrouping ? "Desagrupando…" : "Desagrupar"}
        </button>
        <button
          type="button"
          disabled={!svgReady}
          onClick={doFitToCanvas}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          Ajustar al lienzo
        </button>
        <button
          type="button"
          disabled={!svgReady}
          onClick={doCenterOnCanvas}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          Centrar
        </button>
        {!hasPhoto ? (
          <button
            type="button"
            disabled={!svgReady}
            onClick={doRemoveBackground}
            className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
          >
            Borrar la pieza más grande
          </button>
        ) : null}
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => doRotate(-90)}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          −90°
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => doRotate(90)}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          +90°
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => doScaleSelection(0.9)}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          −10%
        </button>
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => doScaleSelection(1.1)}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          +10%
        </button>
        <span className="mx-1 h-8 w-px bg-line" />
        <button
          type="button"
          disabled={!svgReady}
          onClick={() => setViewZoomAnchored(viewZoom - 0.1)}
          className="min-h-11 min-w-11 rounded-lg border border-line text-sm disabled:opacity-40"
          title="Alejar vista"
        >
          −
        </button>
        <button
          type="button"
          disabled={!svgReady}
          onClick={() => {
            setViewZoom(1);
            const stage = stageRef.current;
            if (stage) {
              stage.scrollTop = 0;
              stage.scrollLeft = 0;
            }
            requestAnimationFrame(() => refreshSelBox());
          }}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
          title="Vista 100%"
        >
          {Math.round(viewZoom * 100)}%
        </button>
        <button
          type="button"
          disabled={!svgReady}
          onClick={() => setViewZoomAnchored(viewZoom + 0.1)}
          className="min-h-11 min-w-11 rounded-lg border border-line text-sm disabled:opacity-40"
          title="Acercar vista"
        >
          +
        </button>
        <button
          type="button"
          disabled={importing || (historyIndex <= 0 && !nudgeDirty)}
          onClick={undo}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
          title={
            nudgeDirty && historyIndex <= 0
              ? "Deshacer el último movimiento con flechas"
              : undefined
          }
        >
          Deshacer
        </button>
        <button
          type="button"
          disabled={
            importing || historyIndex < 0 || historyIndex >= history.length - 1
          }
          onClick={redo}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          Rehacer
        </button>
        {!embedded ? (
          <>
            <button
              type="button"
              disabled={!svgReady}
              onClick={downloadSvg}
              className="min-h-11 rounded-lg bg-moss px-4 text-sm font-medium text-paper disabled:opacity-40"
            >
              Descargar SVG
            </button>
            <button
              type="button"
              disabled={!svgReady || !hasVectors}
              onClick={downloadDxf}
              title={!hasVectors ? "El DXF solo sirve para dibujos y cortes" : undefined}
              className="min-h-11 rounded-lg bg-ink px-4 text-sm font-medium text-paper disabled:opacity-40"
            >
              Descargar DXF
            </button>
          </>
        ) : null}
        <span className="text-sm text-ink-soft">
          {pieceCount ? plural(pieceCount, "pieza", "piezas") : ""}
          {fileName ? ` · ${fileName}` : ""}
        </span>
      </div>

      <div className="flex min-h-[4.75rem] flex-wrap items-end gap-2 border-b border-line bg-paper px-3 py-2">
        <p className="w-full text-sm text-ink-soft">
          {hasSel
            ? singleSel
              ? "Arrastra para mover · cuadrados = escalar (Shift = proporcional) · X/Y en mm · Escala/° relativos"
              : `Marco / Shift+clic / Ctrl+A · ${selectedIds.length} seleccionadas · Borrar en bloque · X/Y solo con 1`
            : "Clic = 1 pieza · arrastra = varias · clic en seleccionada + arrastrar = mover"}
        </p>
        <NumField
          label="X mm"
          value={tx}
          onChange={setTx}
          disabled={!singleSel}
        />
        <NumField
          label="Y mm"
          value={ty}
          onChange={setTy}
          disabled={!singleSel}
        />
        <NumField
          label="Escala"
          value={scale}
          onChange={setScale}
          step={0.05}
          disabled={!singleSel}
        />
        <NumField
          label="°"
          value={rotate}
          onChange={setRotate}
          step={1}
          disabled={!singleSel}
        />
        <button
          type="button"
          disabled={!singleSel}
          onClick={applyTransformParams}
          className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
        >
          Aplicar números
        </button>
      </div>

      <p
        className={`border-b border-line px-3 py-2 text-sm ${
          status.tone === "err"
            ? "bg-red-50 text-red-800"
            : status.tone === "ok"
              ? "bg-moss/10 text-ink"
              : status.tone === "busy"
                ? "bg-paper-deep text-ink-soft"
                : "text-ink-soft"
        }`}
      >
        {status.text}
      </p>

      <div
        ref={stageRef}
        className={`relative ${embedded ? "min-h-[60vh]" : "min-h-[75vh]"} overflow-auto bg-[linear-gradient(45deg,#ece8e0_25%,transparent_25%),linear-gradient(-45deg,#ece8e0_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#ece8e0_75%),linear-gradient(-45deg,transparent_75%,#ece8e0_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] p-4 sm:p-8`}
      >
        <div
          className="mx-auto"
          style={{
            width: `${Math.max(35, 100 * viewZoom)}%`,
            maxWidth: `${Math.max(240, 1100 * viewZoom)}px`,
          }}
        >
          <div className="mb-1 flex justify-between text-sm text-ink-soft">
            <span>
              Lienzo {widthMm} × {heightMm} mm
            </span>
            <span>
              Vista {Math.round(viewZoom * 100)}%<span className="hidden [@media(pointer:fine)]:inline"> · Ctrl+rueda = zoom</span>
            </span>
          </div>
          <div
            ref={canvasFrameRef}
            className="relative w-full overflow-visible bg-paper shadow-[0_0_0_2px_rgba(0,0,0,0.12)]"
            style={{ aspectRatio: aspect }}
          >
            <div
              ref={svgHostRef}
              className="lm-svg-host absolute inset-0 cursor-default touch-none bg-[linear-gradient(45deg,#f3f0ea_25%,transparent_25%),linear-gradient(-45deg,#f3f0ea_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f3f0ea_75%),linear-gradient(-45deg,transparent_75%,#f3f0ea_75%)] bg-[length:12px_12px] bg-paper [&_svg]:h-full [&_svg]:w-full [&_svg]:touch-none [&_svg_[data-lm-selected]]:outline [&_svg_[data-lm-selected]]:outline-2 [&_svg_[data-lm-selected]]:outline-[#e67e22]"
            />
            {selBox ? (
              <>
                <div
                  className="pointer-events-none absolute z-40 border-2 border-[#e67e22]"
                  style={{
                    left: selBox.left,
                    top: selBox.top,
                    width: selBox.width,
                    height: selBox.height,
                  }}
                />
                {handlePositions.map(({ corner, style }) => (
                  <button
                    key={corner}
                    type="button"
                    data-lm-handle={corner}
                    aria-label={`Escalar ${corner}`}
                    onPointerDown={(ev) => startHandleDrag(ev, corner)}
                    className="absolute z-50 h-7 w-7 border-2 border-ink bg-[#e67e22] shadow-md touch-manipulation before:absolute before:-inset-2 before:content-['']"
                    style={{
                      ...style,
                      cursor:
                        corner === "ne" || corner === "sw"
                          ? "nesw-resize"
                          : "nwse-resize",
                    }}
                  />
                ))}
              </>
            ) : null}
            {marqueeBox && marqueeBox.width + marqueeBox.height > 0 ? (
              <div
                className="pointer-events-none absolute z-50 border border-wood-deep bg-wood-deep/10"
                style={{
                  left: marqueeBox.left,
                  top: marqueeBox.top,
                  width: marqueeBox.width,
                  height: marqueeBox.height,
                }}
              />
            ) : null}
          </div>
        </div>
        {!svgReady ? (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-ink-soft">
            Sube una imagen. Se vectoriza el dibujo completo (bolas y detalles
            incluidos). Desagrupar no cambia el dibujo; separa piezas que luego puedes borrar con Supr.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function MmField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(String(value));
  }, [value]);

  function commit(raw: string) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) onChange(n);
    else setDraft(String(value));
  }

  return (
    <label className="flex flex-col gap-1 text-sm text-ink-soft">
      {label}
      <input
        type="number"
        min={1}
        step={0.1}
        value={draft}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onBlur={() => {
          focusedRef.current = false;
          if (draft.trim() === "") {
            setDraft(String(value));
            return;
          }
          commit(draft);
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value.trim() === "") return;
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n > 0) onChange(n);
        }}
        inputMode="decimal"
        className="min-h-12 w-24 rounded-lg border border-line bg-white px-2 text-base text-ink"
      />
    </label>
  );
}

function NumField({
  label,
  value,
  onChange,
  step = 0.5,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  step?: number;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(String(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(String(value));
  }, [value]);

  return (
    <label className="flex flex-col gap-1 text-sm text-ink-soft">
      {label}
      <input
        type="number"
        step={step}
        value={draft}
        disabled={disabled}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onBlur={() => {
          focusedRef.current = false;
          if (draft.trim() === "") {
            setDraft(String(value));
            return;
          }
          const n = Number(draft);
          if (Number.isFinite(n)) onChange(n);
          else setDraft(String(value));
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value.trim() === "") return;
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        inputMode="decimal"
        className="min-h-12 w-24 rounded-lg border border-line bg-white px-2 text-base text-ink disabled:opacity-40"
      />
    </label>
  );
}
