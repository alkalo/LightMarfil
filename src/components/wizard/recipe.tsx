/**
 * «Receta para XCS»: qué poner en XCS para esta pieza. XCS no lee los ajustes
 * del archivo, así que tienen que estar aquí, a la vista, para copiarlos o imprimirlos.
 */

import { useState } from "react";
import type { RenderOk } from "@/lib/convert/job-types";
import { formatNumber, isCeramic, sizeLabelCm } from "@/lib/products";

type Row = [string, string];

function rows(r: RenderOk): Row[] {
  const p = r.params;
  const common: Row[] = [
    ["Potencia", `${formatNumber(p.powerPercent)} %`],
    ["Velocidad", `${formatNumber(p.speedMmS)} mm/s`],
    ["Pasadas", String(p.passes)],
  ];
  if (r.operation === "cut") return [["Proceso", "Cortar"], ...common];
  if (r.operation === "engrave-vector") return [["Proceso", "Grabar (relleno)"], ...common];
  return [
    ["Proceso", "Grabar"],
    ...common,
    ["Modo de imagen", p.bitmapMode === "Grayscale" ? "Escala de grises" : p.bitmapMode],
    ["Líneas por cm", String(p.linesPerCm)],
    ["Escala de grises", p.greyscale ? "Sí" : "No"],
    ["Invertir", p.invert ? "Sí" : "No"],
    ["Bidireccional", p.bidirectional ? "Sí" : "No"],
  ];
}

function checklist(r: RenderOk): string[] {
  if (r.operation === "cut") {
    return [
      "Madera bien plana y sujeta (3 mm).",
      "Enfoca el láser a la altura de la madera.",
      "Haz el encuadre (Framing) para ver dónde caerá.",
      "Cierra la tapa y no te vayas mientras corta.",
    ];
  }
  const material = isCeramic(r.mode)
    ? "Baldosa limpia, del lado oscuro hacia arriba."
    : "Pieza de madera limpia y bien colocada.";
  return [
    material,
    "Enfoca el láser a la altura de la pieza.",
    "Haz el encuadre (Framing) para ver dónde caerá.",
    "Cierra la tapa antes de empezar.",
  ];
}

export function recipeText(r: RenderOk, filename: string): string {
  const lines = [
    `Receta para XCS — ${filename}`,
    `Tamaño: ${sizeLabelCm(r.widthMm, r.heightMm)}`,
    "",
    "1. En XCS, importa el archivo (o arrástralo a la mesa).",
    "2. Si pregunta por el tamaño, elige el tamaño original.",
    `3. Comprueba que mide ${sizeLabelCm(r.widthMm, r.heightMm)}.`,
    "4. Selecciona la pieza y pon:",
    ...rows(r).map(([k, v]) => `   ${k}: ${v}`),
    "",
    "Antes de empezar:",
    ...checklist(r).map((c) => `   - ${c}`),
  ];
  return lines.join("\n");
}

export function Recipe({ result, filename }: { result: RenderOk; filename: string }) {
  const [copied, setCopied] = useState(false);
  const size = sizeLabelCm(result.widthMm, result.heightMm);

  function print() {
    document.documentElement.classList.add("lm-print-recipe");
    const done = () => {
      document.documentElement.classList.remove("lm-print-recipe");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
    setTimeout(done, 1500);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(recipeText(result, filename));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section
      aria-labelledby="receta-titulo"
      className="lm-recipe rounded-2xl border-2 border-ink/20 bg-white p-5 text-lg text-ink"
    >
      <h2 id="receta-titulo" className="font-display text-3xl font-semibold">
        Receta para XCS
      </h2>
      <p className="mt-1 text-base text-ink-soft">
        XCS no lee estos valores del archivo: ponlos tú al abrirlo.
      </p>
      <ol className="mt-4 list-decimal space-y-2 pl-6">
        <li>En XCS, importa el archivo (o arrástralo a la mesa).</li>
        <li>
          Si pregunta por el tamaño, elige el <strong>tamaño original</strong>.
        </li>
        <li>
          Comprueba que mide <strong>{size}</strong>.
        </li>
        <li>Selecciona la pieza y pon:</li>
      </ol>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 rounded-xl bg-paper-deep/50 px-4 py-3">
        {rows(result).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-soft">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-5 text-xl font-semibold">Antes de empezar</h3>
      <ul className="mt-2 space-y-1">
        {checklist(result).map((c) => (
          <li key={c} className="flex gap-2">
            <span aria-hidden="true">☐</span>
            {c}
          </li>
        ))}
      </ul>
      <div className="lm-no-print mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={print}
          className="min-h-14 rounded-xl border-2 border-ink/25 bg-white px-5 text-lg font-semibold hover:border-ink/50"
        >
          Imprimir receta
        </button>
        <button
          type="button"
          onClick={() => void copy()}
          className="min-h-14 rounded-xl border-2 border-ink/25 bg-white px-5 text-lg font-semibold hover:border-ink/50"
        >
          {copied ? "✓ Copiada" : "Copiar receta"}
        </button>
      </div>
    </section>
  );
}
