/**
 * Asistente de LightMarfil en tres pasos:
 * 1. ¿Qué vas a hacer?  2. Elige la foto  3. Revisa y descarga  (+ «Listo»).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LightMarfilApp } from "@/components/lightmarfil-app";
import { loadImageFile, renderImage } from "@/lib/convert/client";
import { DEFAULT_RENDER_OPTIONS } from "@/lib/convert/defaults";
import { MAX_ZOOM, framingSlack } from "@/lib/convert/framing";
import type { LoadInfo, RenderOk, RenderOptions } from "@/lib/convert/job-types";
import { clearJob, loadJob, saveJob, type SavedJob } from "@/lib/job-store";
import { svgElementToDxfDetailed } from "@/lib/lightmarfil/export-dxf";
import { loadPresets } from "@/lib/preset-store";
import {
  PRODUCTS,
  type ProductChoice,
  formatCm,
  formatNumber,
  productSizeMm,
  productSlug,
  productTitle,
  sizeLabelCm,
} from "@/lib/products";
import { ExpertPanel } from "./expert-panel";
import { Enlarged, OriginalView, ResultView } from "./preview";
import { ProductIcon } from "./product-icon";
import { Recipe } from "./recipe";
import { BackLink, Btn, Choice, ConfirmDialog, Notice, Steps, Toggle } from "./ui";

type Step = "product" | "photo" | "review" | "done";
type FileRef = { blob: Blob; name: string };

const LAST_PRODUCT_KEY = "lightmarfil.lastProduct";
const SIZE_STEP_MM = 5;
const PAN_STEP = 0.34;

function readLastProduct(): ProductChoice | null {
  try {
    const v = localStorage.getItem(LAST_PRODUCT_KEY);
    return PRODUCTS.some((p) => p.id === v) ? (v as ProductChoice) : null;
  } catch {
    return null;
  }
}

function baseName(name: string) {
  const b = name
    .replace(/\.[^.]+$/, "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return b || "foto";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function timeAgo(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const hm = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return sameDay ? `hoy a las ${hm}` : `el ${d.toLocaleDateString("es-ES", { day: "numeric", month: "long" })}`;
}

function firstImageFile(list: DataTransferItemList | FileList | null | undefined): File | null {
  if (!list) return null;
  for (let i = 0; i < list.length; i++) {
    const it = list[i] as DataTransferItem | File;
    if (it instanceof File) {
      if (it.type.startsWith("image/") || /\.(hei[cf]|jpe?g|png|webp)$/i.test(it.name)) return it;
    } else if (it.kind === "file") {
      const f = it.getAsFile();
      if (f && (f.type.startsWith("image/") || /\.(hei[cf]|jpe?g|png|webp)$/i.test(f.name))) return f;
    }
  }
  return null;
}

/** Título de paso que recibe el foco al cambiar de pantalla. */
function StepTitle({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h2 ref={ref} tabIndex={-1} className="font-display text-4xl font-semibold text-ink outline-none sm:text-5xl">
      {children}
    </h2>
  );
}

function Stepper({
  label,
  value,
  onLess,
  onMore,
  lessLabel,
  moreLabel,
  disabledLess,
  disabledMore,
  extra,
}: {
  label: string;
  value: string;
  onLess: () => void;
  onMore: () => void;
  lessLabel: string;
  moreLabel: string;
  disabledLess?: boolean;
  disabledMore?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div>
      <p className="mb-2 text-lg font-semibold text-ink">
        {label}: <span className="font-normal">{value}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Btn onClick={onLess} disabled={disabledLess}>
          <span aria-hidden="true" className="text-2xl leading-none">
            −
          </span>{" "}
          {lessLabel}
        </Btn>
        <Btn onClick={onMore} disabled={disabledMore}>
          <span aria-hidden="true" className="text-2xl leading-none">
            +
          </span>{" "}
          {moreLabel}
        </Btn>
        {extra}
      </div>
    </div>
  );
}

const LIGHTNESS_NAMES: Record<number, string> = {
  [-2]: "mucho más oscura",
  [-1]: "un poco más oscura",
  0: "normal",
  1: "un poco más clara",
  2: "mucho más clara",
};
const THICKNESS_NAMES: Record<number, string> = {
  [-2]: "mucho más finas",
  [-1]: "más finas",
  0: "normales",
  1: "más gruesas",
  2: "mucho más gruesas",
};

export function Wizard() {
  const [step, setStep] = useState<Step>("product");
  const [product, setProduct] = useState<ProductChoice | null>(null);
  const [lastProduct, setLastProduct] = useState<ProductChoice | null>(() => readLastProduct());
  const [file, setFile] = useState<FileRef | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [info, setInfo] = useState<LoadInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<RenderOptions>(DEFAULT_RENDER_OPTIONS);
  const [result, setResult] = useState<RenderOk | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [presets, setPresets] = useState(() => loadPresets());
  const [editedSvg, setEditedSvg] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorSeed, setEditorSeed] = useState<string | null>(null);
  const [downloadedName, setDownloadedName] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [resume, setResume] = useState<SavedJob | null>(null);
  const [pendingFile, setPendingFile] = useState<FileRef | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [enlarged, setEnlarged] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const renderToken = useRef(0);
  const stepRef = useRef(step);
  stepRef.current = step;

  // ---------- Al abrir: ¿hay un trabajo a medias? ----------
  useEffect(() => {
    let alive = true;
    void loadJob().then((job) => {
      if (alive && job) setResume(job);
    });
    return () => {
      alive = false;
    };
  }, []);

  // ---------- URL de la foto original ----------
  useEffect(() => {
    if (!file) {
      setFileUrl(null);
      return;
    }
    const url = URL.createObjectURL(file.blob);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // ---------- Vista previa (PNG del worker) ----------
  useEffect(() => {
    if (!result?.preview) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(result.preview);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  const goTo = useCallback((s: Step) => {
    setStep(s);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  // ---------- Abrir una foto ----------
  const startFile = useCallback(
    async (f: FileRef, opts?: { keep?: { options: RenderOptions; editedSvg: string | null } }) => {
      setLoading(true);
      setError(null);
      setNotice(null);
      const loaded = await loadImageFile(f.blob, f.name);
      setLoading(false);
      if (!loaded.ok) {
        // La foto anterior (si la había) sigue abierta: solo se avisa.
        setError(loaded.error);
        goTo("photo");
        return;
      }
      setResult(null);
      setEditorOpen(false);
      setEditorSeed(null);
      setEditedSvg(opts?.keep?.editedSvg ?? null);
      setFile(f);
      setInfo(loaded);
      setDownloadedName(null);
      setOptions((prev) =>
        opts?.keep
          ? opts.keep.options
          : {
              ...DEFAULT_RENDER_OPTIONS,
              product: prev.product,
            },
      );
      setProduct((p) => p ?? "auto");
      goTo("review");
    },
    [goTo],
  );

  /** Foto nueva: si ya hay una pieza en marcha, preguntar antes de cambiarla. */
  const acceptFile = useCallback(
    (f: FileRef) => {
      if (stepRef.current === "review" && result) {
        setPendingFile(f);
        return;
      }
      if (!product) setProduct("auto");
      void startFile(f);
    },
    [product, result, startFile],
  );

  // ---------- Arrastrar y soltar en toda la página, y pegar (Ctrl+V) ----------
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    function onDragEnter(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragOver(true);
    }
    function onDragOver(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    }
    function onDragLeave(e: DragEvent) {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragOver(false);
    }
    function onDrop(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragOver(false);
      const f = firstImageFile(e.dataTransfer?.files);
      if (f) acceptFile({ blob: f, name: f.name });
      else setError("Eso no parece una foto. Prueba con una foto .jpg o .png.");
    }
    function onPaste(e: ClipboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const f = firstImageFile(e.clipboardData?.items);
      if (!f) return;
      e.preventDefault();
      acceptFile({ blob: f, name: f.name && f.name !== "image.png" ? f.name : "foto-pegada.png" });
    }
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, [acceptFile]);

  // ---------- Preparar el archivo cada vez que cambia algo ----------
  useEffect(() => {
    if (!info || !product || (step !== "review" && step !== "done")) return;
    const token = ++renderToken.current;
    setRendering(true);
    const t = window.setTimeout(async () => {
      const r = await renderImage({ ...options, product }, presets);
      if (token !== renderToken.current) return;
      setRendering(false);
      if (r.ok) {
        setResult(r);
        setError(null);
        setDirty(true);
      } else {
        setError(r.error);
      }
    }, 180);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, product, options, presets]);

  // ---------- Guardado automático del trabajo ----------
  useEffect(() => {
    if (!file || !product) return;
    const t = window.setTimeout(() => {
      void saveJob({
        product,
        file: file.blob,
        fileName: file.name,
        options: { ...options, product },
        editedSvg,
        savedAt: Date.now(),
      });
    }, 700);
    return () => window.clearTimeout(t);
  }, [file, product, options, editedSvg]);

  // ---------- Aviso al cerrar con una pieza sin descargar ----------
  useEffect(() => {
    if (!result || !dirty) return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [result, dirty]);

  // El editor arranca con el resultado actual mientras no haya retoques.
  useEffect(() => {
    if (editorOpen && !editedSvg && result) setEditorSeed(result.svgText);
  }, [editorOpen, editedSvg, result]);

  const patch = useCallback((p: Partial<RenderOptions>) => setOptions((o) => ({ ...o, ...p })), []);

  function chooseProduct(p: ProductChoice) {
    setProduct(p);
    setLastProduct(p);
    try {
      localStorage.setItem(LAST_PRODUCT_KEY, p);
    } catch {
      /* ignorar */
    }
    setOptions((o) => ({ ...o, product: p, sizeMm: null, kind: "auto", laser: null }));
    setEditedSvg(null);
    setEditorOpen(false);
    setResume(null);
    goTo(file && info ? "review" : "photo");
  }

  function resumeJob(job: SavedJob) {
    setResume(null);
    setProduct(job.product);
    void startFile(
      { blob: job.file, name: job.fileName },
      { keep: { options: { ...DEFAULT_RENDER_OPTIONS, ...job.options }, editedSvg: job.editedSvg } },
    );
  }

  function discardResume() {
    setResume(null);
    void clearJob();
  }

  function newPiece() {
    setFile(null);
    setInfo(null);
    setResult(null);
    setEditedSvg(null);
    setEditorOpen(false);
    setDownloadedName(null);
    setDirty(false);
    setError(null);
    setOptions(DEFAULT_RENDER_OPTIONS);
    setProduct(null);
    void clearJob();
    goTo("product");
  }

  const mode = result?.mode ?? (product && product !== "auto" ? product : null);
  const filename = useMemo(() => {
    if (!result || !file) return "lightmarfil.svg";
    return `${productSlug(result.mode)}-${formatCm(result.widthMm)}x${formatCm(result.heightMm)}cm-${baseName(file.name)}.svg`;
  }, [result, file]);

  function downloadSvg() {
    if (!result) return;
    const text = editedSvg ?? result.svgText;
    downloadBlob(new Blob([text], { type: "image/svg+xml" }), filename);
    setDownloadedName(filename);
    setDirty(false);
    goTo("done");
  }

  function downloadPng() {
    if (!result?.png) return;
    downloadBlob(result.png, filename.replace(/\.svg$/, ".png"));
  }

  function downloadDxf() {
    if (!result) return;
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:800px;visibility:hidden";
    host.innerHTML = (editedSvg ?? result.svgText).replace(/<\?xml[^>]*>/, "");
    document.body.appendChild(host);
    try {
      const svg = host.querySelector("svg");
      if (!svg) throw new Error("Sin dibujo");
      const { text } = svgElementToDxfDetailed(svg as SVGSVGElement, {
        widthMm: result.widthMm,
        heightMm: result.heightMm,
      });
      downloadBlob(new Blob([text], { type: "application/dxf" }), filename.replace(/\.svg$/, ".dxf"));
    } catch {
      setNotice("No se ha podido crear el DXF de esta pieza. Usa el archivo normal (SVG).");
    } finally {
      host.remove();
    }
  }

  const productSize = mode ? productSizeMm(mode, presets) : null;
  const currentLong = result ? Math.max(result.widthMm, result.heightMm) : (options.sizeMm ?? productSize ?? 100);
  const locked = Boolean(editedSvg);
  const isPhoto = result?.kind === "bitmap";
  const boxAspect = result ? result.widthMm / result.heightMm : 1;
  const slack =
    info && result && isPhoto && options.framing.fit === "fill"
      ? framingSlack(info.width, info.height, boxAspect, options.framing)
      : { x: false, y: false };

  function setFraming(p: Partial<RenderOptions["framing"]>) {
    patch({ framing: { ...options.framing, ...p } });
  }

  function changeSize(delta: number) {
    const next = Math.min(300, Math.max(10, Math.round((currentLong + delta) / SIZE_STEP_MM) * SIZE_STEP_MM));
    patch({ sizeMm: next });
  }

  // ---------- Pantallas ----------

  const dropOverlay = dragOver ? (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-6">
      <p className="rounded-2xl bg-paper px-8 py-6 text-center font-display text-4xl font-semibold text-ink shadow-xl">
        Suelta la foto aquí
      </p>
    </div>
  ) : null;

  const confirm = (
    <ConfirmDialog
      open={Boolean(pendingFile)}
      title="¿Usar la foto nueva?"
      body={<p>La pieza que tienes ahora se cerrará. Si aún no la has descargado, se perderá.</p>}
      yes="Sí, usar la foto nueva"
      no="No, seguir con esta"
      onYes={() => {
        const f = pendingFile;
        setPendingFile(null);
        if (f) void startFile(f);
      }}
      onNo={() => setPendingFile(null)}
    />
  );

  if (step === "product") {
    return (
      <div>
        {dropOverlay}
        <Steps step={1} />
        <StepTitle>¿Qué vas a hacer?</StepTitle>
        <p className="mt-2 text-xl text-ink-soft">Elige la pieza. Luego eliges la foto.</p>
        {resume ? (
          <div className="mt-6 rounded-2xl border-2 border-wood-deep/50 bg-white p-5">
            <p className="text-xl">
              Tienes una pieza a medias
              {resume.product !== "auto" ? (
                <>
                  : <strong>{productTitle(resume.product)}</strong>
                </>
              ) : null}{" "}
              con «{resume.fileName}» ({timeAgo(resume.savedAt)}).
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Btn variant="primary" onClick={() => resumeJob(resume)}>
                Seguir con ella
              </Btn>
              <Btn onClick={discardResume}>No, empezar una nueva</Btn>
            </div>
          </div>
        ) : null}
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PRODUCTS.map((p) => {
            const size = p.id === "auto" ? null : productSizeMm(p.id, presets);
            const last = p.id === lastProduct;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => chooseProduct(p.id)}
                  className={`flex h-full min-h-28 w-full items-center gap-4 rounded-2xl border-2 bg-white p-4 text-left transition-colors hover:border-ink hover:bg-paper-deep/30 ${
                    last ? "border-wood-deep" : "border-ink/20"
                  }`}
                >
                  <ProductIcon kind={p.icon} className="h-20 w-20 shrink-0" />
                  <span className="min-w-0">
                    {last ? (
                      <span className="mb-1 inline-block rounded-full bg-wood-deep px-3 py-0.5 text-sm font-semibold text-white">
                        La última vez
                      </span>
                    ) : null}
                    <span className="block text-2xl font-semibold leading-tight text-ink">{p.title}</span>
                    <span className="mt-1 block text-lg text-ink-soft">
                      {size ? `${sizeLabelCm(size, size)} · ` : ""}
                      {p.hint}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  if (step === "photo") {
    const forTitle = product ? productTitle(product) : "tu pieza";
    return (
      <div>
        {dropOverlay}
        <BackLink onClick={() => goTo("product")}>Elegir otra pieza</BackLink>
        <Steps step={2} />
        <StepTitle>Elige la foto</StepTitle>
        <p className="mt-2 text-xl text-ink-soft">
          Para: <strong className="text-ink">{forTitle}</strong>
          {product && product !== "auto"
            ? ` · ${sizeLabelCm(productSizeMm(product, presets), productSizeMm(product, presets))}`
            : ""}
        </p>

        {error ? (
          <div className="mt-5">
            <Notice tone="error">{error}</Notice>
          </div>
        ) : null}

        <div className="mt-6 rounded-2xl border-[3px] border-dashed border-ink/30 bg-white px-5 py-10 text-center">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.heic,.heif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void startFile({ blob: f, name: f.name });
            }}
          />
          <Btn variant="primary" size="lg" onClick={() => fileInputRef.current?.click()} disabled={loading}>
            {loading ? "Abriendo la foto…" : "Elegir foto del ordenador"}
          </Btn>
          <p className="mt-4 text-lg text-ink-soft">
            También puedes arrastrar la foto hasta aquí, o copiarla y pegarla con{" "}
            <kbd className="rounded border border-ink/30 bg-paper px-1.5">Ctrl</kbd> +{" "}
            <kbd className="rounded border border-ink/30 bg-paper px-1.5">V</kbd>.
          </p>
          {loading ? (
            <p className="mt-4 flex items-center justify-center gap-3 text-xl" role="status">
              <span className="lm-spinner" aria-hidden="true" /> Abriendo la foto…
            </p>
          ) : null}
        </div>

        {file && info && !loading ? (
          <div className="mt-4">
            <Btn
              onClick={() => {
                setError(null);
                goTo("review");
              }}
            >
              Seguir con la foto de antes («{file.name}»)
            </Btn>
          </div>
        ) : null}

        <details className="mt-6 rounded-2xl border-2 border-ink/15 bg-white">
          <summary className="flex min-h-16 cursor-pointer items-center px-5 text-xl font-semibold">
            ¿La foto está en el móvil o en WhatsApp?
          </summary>
          <div className="space-y-4 border-t-2 border-ink/10 p-5 text-lg">
            <div>
              <p className="font-semibold">Desde WhatsApp en este ordenador</p>
              <ol className="mt-1 list-decimal space-y-1 pl-6">
                <li>
                  Abre <strong>web.whatsapp.com</strong> (o la aplicación de WhatsApp del ordenador).
                </li>
                <li>Abre la conversación y pulsa sobre la foto para verla en grande.</li>
                <li>Pulsa la flecha de descargar (↓). La foto queda en la carpeta Descargas.</li>
                <li>Vuelve aquí, pulsa «Elegir foto del ordenador» y búscala en Descargas.</li>
              </ol>
            </div>
            <div>
              <p className="font-semibold">Más rápido: copiar y pegar</p>
              <p>
                Con la foto abierta en grande, pulsa el botón derecho del ratón → «Copiar imagen». Vuelve aquí y pulsa
                Ctrl + V.
              </p>
            </div>
            <div>
              <p className="font-semibold">Fotos del iPhone</p>
              <p>
                Si la foto no se abre, envíatela por WhatsApp y descárgala desde allí: así llega como JPG, que se abre
                siempre.
              </p>
            </div>
          </div>
        </details>

        <p className="mt-6 text-lg text-ink-soft">🔒 Tu foto no sale de este ordenador: todo se hace aquí.</p>
      </div>
    );
  }

  if (step === "done" && result) {
    return (
      <div>
        {confirm}
        {dropOverlay}
        <div className="rounded-2xl border-2 border-emerald-700/40 bg-emerald-50 p-6">
          <StepTitle>✓ ¡Listo! Archivo guardado</StepTitle>
          <p className="mt-3 text-xl">
            Se llama <strong className="break-all">{downloadedName ?? filename}</strong> y está en tu carpeta{" "}
            <strong>Descargas</strong>.
          </p>
          <p className="mt-1 text-xl">Ahora ábrelo en XCS y pon los valores de la receta.</p>
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
          <Recipe result={result} filename={downloadedName ?? filename} />
          <div className="lm-no-print flex flex-col gap-3">
            <Btn variant="primary" size="lg" onClick={newPiece}>
              Hacer otra pieza
            </Btn>
            <Btn onClick={() => goTo("review")}>Volver a esta pieza</Btn>
            <Btn onClick={downloadSvg}>Descargar otra vez</Btn>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Paso 3: revisar y descargar ----------
  const kindSentence = result
    ? result.kind === "bitmap"
      ? `Se grabará como foto, en tonos de gris: ${productTitle(result.mode).toLowerCase()} de ${sizeLabelCm(result.widthMm, result.heightMm)}.`
      : result.operation === "cut"
        ? `El láser recortará la silueta: ${productTitle(result.mode).toLowerCase()} de ${sizeLabelCm(result.widthMm, result.heightMm)}.`
        : `El láser grabará las líneas del dibujo: ${sizeLabelCm(result.widthMm, result.heightMm)}.`
    : "Preparando la pieza…";

  return (
    <div>
      {confirm}
      {dropOverlay}
      <div className="flex flex-wrap gap-x-6">
        <BackLink onClick={() => goTo("photo")}>Cambiar la foto</BackLink>
        <BackLink onClick={() => goTo("product")}>Cambiar la pieza</BackLink>
      </div>
      <Steps step={3} />
      <StepTitle>Revisa y descarga</StepTitle>
      <p className="mt-2 text-xl text-ink" role="status" aria-live="polite">
        {kindSentence}
      </p>

      <div className="mt-4 space-y-3">
        {product === "auto" && result ? (
          <Notice>
            {info?.contentClass === "photo" ? "Parece una foto" : "Parece un dibujo"}, así que la preparo como{" "}
            <strong>{productTitle(result.mode)}</strong>.{" "}
            <button
              type="button"
              className="font-semibold underline decoration-2 underline-offset-4"
              onClick={() => goTo("product")}
            >
              ¿Es otra cosa? Elegir la pieza
            </button>
          </Notice>
        ) : null}
        {result?.photoForCut ? (
          <Notice tone="warn">
            <p>
              Esto parece una <strong>foto</strong>. Para recortar una silueta hace falta un dibujo o una silueta en
              blanco y negro; con una foto el corte saldrá raro.
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <Btn onClick={() => patch({ kind: "bitmap" })}>Grabarla como foto</Btn>
              <Btn variant="quiet" onClick={() => goTo("photo")}>
                Elegir otra imagen
              </Btn>
            </div>
          </Notice>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {notice ? <Notice tone="warn">{notice}</Notice> : null}
        {result?.warnings.map((w) => (
          <Notice key={w} tone="warn">
            {w}
          </Notice>
        ))}
        {locked ? (
          <Notice>
            <p>Has retocado la pieza a mano. Para no perder esos retoques, los demás ajustes están bloqueados.</p>
            <div className="mt-3">
              <Btn
                onClick={() => {
                  setEditedSvg(null);
                  if (result) setEditorSeed(result.svgText);
                }}
              >
                Descartar mis retoques
              </Btn>
            </div>
          </Notice>
        ) : null}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_25rem]">
        {/* Vista previa */}
        {/* En el móvil va primero «Así quedará», luego los ajustes y después la descarga. */}
        <div className="order-1 grid gap-4 sm:grid-cols-2 lg:order-none">
          {fileUrl && info ? (
            <div className="order-2 min-w-0 sm:order-none">
              <OriginalView
                url={fileUrl}
                imgW={info.width}
                imgH={info.height}
                framing={options.framing}
                boxAspect={boxAspect}
                showCrop={Boolean(isPhoto && options.framing.fit === "fill")}
                label={info.contentClass === "photo" ? "Tu foto" : "Tu imagen"}
              />
            </div>
          ) : null}
          <div className="order-1 min-w-0 sm:order-none">
            <ResultView
              result={result}
              previewUrl={previewUrl}
              busy={rendering || loading}
              onEnlarge={() => setEnlarged(true)}
            />
          </div>
        </div>

        {/* Descarga y receta */}
        <aside className="order-3 space-y-6 lg:order-none lg:row-span-2">
          <div className="lm-no-print rounded-2xl border-2 border-ink/20 bg-white p-5">
            <Btn variant="primary" size="lg" className="w-full" onClick={downloadSvg} disabled={!result || rendering}>
              Descargar archivo para el láser
            </Btn>
            <p className="mt-3 break-all text-base text-ink-soft">
              Se guardará en Descargas como <strong className="text-ink">{filename}</strong>
            </p>
          </div>
          {result ? <Recipe result={result} filename={filename} /> : null}
        </aside>

        {/* Ajustes sencillos */}
        <fieldset
          disabled={locked || !result}
          className="order-2 min-w-0 space-y-6 rounded-2xl border-2 border-ink/15 bg-white/70 p-5 lg:order-none"
        >
          <legend className="px-2 font-display text-3xl font-semibold">Ajustes</legend>
          {result && isPhoto ? (
            <>
              <Choice
                label="Encuadre"
                value={options.framing.fit}
                onChange={(fit) => setFraming({ fit, zoom: 1, panX: 0, panY: 0 })}
                options={[
                  { value: "fill", label: "Llenar toda la pieza" },
                  { value: "whole", label: "Foto entera, sin recortar" },
                ]}
              />
              {options.framing.fit === "fill" ? (
                <div className="space-y-3">
                  <Stepper
                    label="Acercar"
                    value={options.framing.zoom > 1 ? `${formatNumber(options.framing.zoom)} veces` : "sin acercar"}
                    lessLabel="Alejar"
                    moreLabel="Acercar"
                    onLess={() =>
                      setFraming({ zoom: Math.max(1, Math.round((options.framing.zoom - 0.25) * 100) / 100) })
                    }
                    onMore={() =>
                      setFraming({ zoom: Math.min(MAX_ZOOM, Math.round((options.framing.zoom + 0.25) * 100) / 100) })
                    }
                    disabledLess={options.framing.zoom <= 1}
                    disabledMore={options.framing.zoom >= MAX_ZOOM}
                  />
                  {slack.x || slack.y ? (
                    <div>
                      <p className="mb-2 text-lg font-semibold">Mover el recuadro</p>
                      <div className="flex flex-wrap gap-2">
                        {slack.x ? (
                          <>
                            <Btn
                              onClick={() => setFraming({ panX: Math.max(-1, options.framing.panX - PAN_STEP) })}
                              disabled={options.framing.panX <= -0.99}
                            >
                              ◀ Izquierda
                            </Btn>
                            <Btn
                              onClick={() => setFraming({ panX: Math.min(1, options.framing.panX + PAN_STEP) })}
                              disabled={options.framing.panX >= 0.99}
                            >
                              Derecha ▶
                            </Btn>
                          </>
                        ) : null}
                        {slack.y ? (
                          <>
                            <Btn
                              onClick={() => setFraming({ panY: Math.max(-1, options.framing.panY - PAN_STEP) })}
                              disabled={options.framing.panY <= -0.99}
                            >
                              ▲ Arriba
                            </Btn>
                            <Btn
                              onClick={() => setFraming({ panY: Math.min(1, options.framing.panY + PAN_STEP) })}
                              disabled={options.framing.panY >= 0.99}
                            >
                              Abajo ▼
                            </Btn>
                          </>
                        ) : null}
                        {options.framing.panX || options.framing.panY ? (
                          <Btn variant="quiet" onClick={() => setFraming({ panX: 0, panY: 0 })}>
                            Centrar
                          </Btn>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <Stepper
                label="Claridad"
                value={LIGHTNESS_NAMES[options.lightness] ?? "normal"}
                lessLabel="Más oscura"
                moreLabel="Más clara"
                onLess={() => patch({ lightness: Math.max(-2, options.lightness - 1) })}
                onMore={() => patch({ lightness: Math.min(2, options.lightness + 1) })}
                disabledLess={options.lightness <= -2}
                disabledMore={options.lightness >= 2}
                extra={
                  options.lightness ? (
                    <Btn variant="quiet" onClick={() => patch({ lightness: 0 })}>
                      Normal
                    </Btn>
                  ) : null
                }
              />
              <Toggle
                label="Realzar detalles"
                hint="Marca más las caras, el pelo y las sombras."
                checked={options.enhance}
                onChange={(v) => patch({ enhance: v })}
              />
            </>
          ) : null}

          {result && !isPhoto ? (
            <>
              <Choice
                label="Detalle"
                value={options.detail}
                onChange={(d) => patch({ detail: d })}
                options={[
                  { value: 0, label: "Todo el detalle" },
                  { value: 1, label: "Más limpio" },
                  { value: 2, label: "Muy simple" },
                ]}
              />
              <Stepper
                label="Líneas"
                value={THICKNESS_NAMES[options.thickness] ?? "normales"}
                lessLabel="Más finas"
                moreLabel="Más gruesas"
                onLess={() => patch({ thickness: Math.max(-2, options.thickness - 1) })}
                onMore={() => patch({ thickness: Math.min(2, options.thickness + 1) })}
                disabledLess={options.thickness <= -2}
                disabledMore={options.thickness >= 2}
                extra={
                  options.thickness ? (
                    <Btn variant="quiet" onClick={() => patch({ thickness: 0 })}>
                      Normales
                    </Btn>
                  ) : null
                }
              />
              {result.mode === "llavero" ? (
                <>
                  <Toggle
                    label="Agujero para la anilla"
                    hint={`Arriba, de ${formatNumber(options.keyring.holeMm)} mm, con 3 mm de madera alrededor.`}
                    checked={options.keyring.hole}
                    onChange={(v) => patch({ keyring: { ...options.keyring, hole: v } })}
                  />
                  <Choice
                    label="Borde alrededor"
                    value={options.keyring.borderMm}
                    onChange={(b) => patch({ keyring: { ...options.keyring, borderMm: b } })}
                    options={[
                      { value: 0, label: "Sin borde" },
                      { value: 2, label: "2 mm" },
                      { value: 3, label: "3 mm" },
                    ]}
                  />
                  {options.keyring.borderMm > 0 ? (
                    <p className="text-base text-ink-soft">
                      El borde hace la pieza más fuerte, pero rellena el interior: los detalles de dentro no se cortan.
                    </p>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}

          {result ? (
            <Stepper
              label="Tamaño"
              value={sizeLabelCm(result.widthMm, result.heightMm)}
              lessLabel="Más pequeña"
              moreLabel="Más grande"
              onLess={() => changeSize(-SIZE_STEP_MM)}
              onMore={() => changeSize(SIZE_STEP_MM)}
              disabledLess={currentLong <= 10}
              disabledMore={currentLong >= 300}
              extra={
                options.sizeMm != null && productSize ? (
                  <Btn variant="quiet" onClick={() => patch({ sizeMm: null })}>
                    Tamaño del producto ({formatCm(productSize)} cm)
                  </Btn>
                ) : null
              }
            />
          ) : null}
        </fieldset>
      </div>

      {result ? (
        <div className="mt-8 space-y-4">
          <ExpertPanel
            result={result}
            options={options}
            onOptions={patch}
            editorOpen={editorOpen}
            onToggleEditor={() => setEditorOpen((v) => !v)}
            onDownloadDxf={downloadDxf}
            onDownloadPng={downloadPng}
            onPresetsChanged={() => setPresets(loadPresets())}
            hasEdits={locked}
          />
          {editorOpen && editorSeed ? (
            <div className="lm-no-print" data-lm-outside-editor>
              <LightMarfilApp
                embedded
                initialSvgMarkup={editorSeed}
                onSvgChange={(svg) => {
                  setEditedSvg(svg);
                  setDirty(true);
                }}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      <Enlarged open={enlarged} onClose={() => setEnlarged(false)} result={result} previewUrl={previewUrl} />
    </div>
  );
}
