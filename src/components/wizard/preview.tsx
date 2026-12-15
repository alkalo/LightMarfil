/** «Tu foto» al lado de «Así quedará». */

import { useEffect, useMemo, useRef, useState } from "react";
import { photoCropRect, type Framing } from "@/lib/convert/framing";
import type { RenderOk } from "@/lib/convert/job-types";
import { isCeramic, sizeLabelCm } from "@/lib/products";

export function OriginalView({
  url,
  imgW,
  imgH,
  framing,
  boxAspect,
  showCrop,
  label,
}: {
  url: string;
  imgW: number;
  imgH: number;
  framing: Framing;
  boxAspect: number;
  showCrop: boolean;
  label: string;
}) {
  const r = photoCropRect(imgW, imgH, boxAspect, framing);
  const crop = {
    left: `${(r.x / imgW) * 100}%`,
    top: `${(r.y / imgH) * 100}%`,
    width: `${(r.w / imgW) * 100}%`,
    height: `${(r.h / imgH) * 100}%`,
  };
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 text-lg font-semibold text-ink">{label}</figcaption>
      <div className="flex aspect-square items-center justify-center rounded-xl border-2 border-ink/15 bg-[#e9e4da] p-2">
        <div className="relative max-h-full max-w-full overflow-hidden" style={{ aspectRatio: `${imgW} / ${imgH}`, height: imgH >= imgW ? "100%" : "auto", width: imgW > imgH ? "100%" : "auto" }}>
          <img src={url} alt="La imagen que has elegido" className="block h-full w-full object-contain" />
          {showCrop ? (
            <div
              className="pointer-events-none absolute border-[3px] border-white shadow-[0_0_0_9999px_rgba(20,16,12,0.6)] outline outline-2 outline-ink"
              style={crop}
            />
          ) : null}
        </div>
      </div>
      {showCrop ? (
        <p className="mt-2 text-base text-ink-soft">Lo oscurecido queda fuera de la pieza.</p>
      ) : null}
    </figure>
  );
}

/** Colorea el SVG vectorial como pieza de madera recortada o como grabado. */
function VectorResult({ result }: { result: RenderOk }) {
  const cut = result.operation === "cut";
  const ceramic = isCeramic(result.mode);
  const cls = cut
    ? "lm-vec-cut bg-[repeating-linear-gradient(45deg,#ece7de_0_10px,#e4ded3_10px_20px)]"
    : ceramic
      ? "lm-vec-engrave-dark bg-[#1e1d1f]"
      : "lm-vec-engrave-light bg-[#dec498]";
  // El SVG es nuestro (potrace), no viene de fuera.
  const markup = useMemo(() => result.svgText.replace(/<\?xml[^>]*>/, ""), [result.svgText]);
  return (
    <div
      className={`lm-vec h-full w-full p-3 ${cls}`}
      role="img"
      aria-label={cut ? "Así quedará la pieza recortada" : "Así quedará el grabado"}
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

export function ResultView({
  result,
  previewUrl,
  busy,
  onEnlarge,
}: {
  result: RenderOk | null;
  previewUrl: string | null;
  busy: boolean;
  onEnlarge: () => void;
}) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex items-baseline justify-between gap-2 text-lg font-semibold text-ink">
        <span>Así quedará</span>
        {result ? (
          <span className="text-base font-normal text-ink-soft">
            {sizeLabelCm(result.widthMm, result.heightMm)}
          </span>
        ) : null}
      </figcaption>
      <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border-2 border-ink/15 bg-[#e9e4da] p-2">
        {result ? (
          <button
            type="button"
            onClick={onEnlarge}
            className="flex h-full w-full items-center justify-center"
            aria-label="Ver más grande"
          >
            {result.kind === "bitmap" && previewUrl ? (
              <img
                src={previewUrl}
                alt="Simulación del grabado"
                className="max-h-full max-w-full shadow-md"
                style={{ aspectRatio: `${result.widthMm} / ${result.heightMm}` }}
              />
            ) : result.kind === "vector" ? (
              <div className="h-full w-full">
                <VectorResult result={result} />
              </div>
            ) : null}
          </button>
        ) : null}
        {busy ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-paper/80 text-xl font-semibold text-ink">
            <span className="lm-spinner" aria-hidden="true" />
            Preparando…
          </div>
        ) : null}
      </div>
      {result ? (
        <p className="mt-2 text-base text-ink-soft">
          {result.kind === "bitmap"
            ? "Simulación aproximada del grabado. Toca la imagen para verla más grande."
            : result.operation === "cut"
              ? "La pieza recortada. Toca la imagen para verla más grande."
              : "Las partes claras son lo que graba el láser."}
        </p>
      ) : null}
    </figure>
  );
}

/** Vista ampliada a pantalla completa. */
export function Enlarged({
  open,
  onClose,
  result,
  previewUrl,
}: {
  open: boolean;
  onClose: () => void;
  result: RenderOk | null;
  previewUrl: string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setZoom(1);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto h-[92vh] w-[94vw] max-w-none rounded-2xl border-2 border-ink/20 bg-paper p-0 backdrop:bg-ink/60"
    >
      <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink/10 p-3">
          <p className="text-xl font-semibold">Así quedará</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
              className="min-h-14 min-w-14 rounded-xl border-2 border-ink/25 bg-white text-2xl font-bold"
              aria-label="Alejar"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, z + 0.5))}
              className="min-h-14 min-w-14 rounded-xl border-2 border-ink/25 bg-white text-2xl font-bold"
              aria-label="Acercar"
            >
              +
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-14 rounded-xl bg-ink px-5 text-lg font-semibold text-paper"
            >
              Cerrar
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-[#e9e4da] p-4">
          {result ? (
            <div className="mx-auto" style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? "min(100%, 80vh)" : "none" }}>
              {result.kind === "bitmap" && previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Simulación del grabado, ampliada"
                  className="block w-full"
                  style={{ imageRendering: zoom >= 2 ? "pixelated" : "auto" }}
                />
              ) : (
                <div style={{ aspectRatio: `${result.widthMm} / ${result.heightMm}` }}>
                  <VectorResult result={result} />
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
