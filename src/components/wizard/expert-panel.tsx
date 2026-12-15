/** «Opciones para expertos»: plegado, nunca obligatorio. */

import { useEffect, useRef, useState } from "react";
import type { LaserOverride, RenderOk, RenderOptions } from "@/lib/convert/job-types";
import {
  type BitmapMode,
  LASER_MODE_LABELS,
  MAX_SPEED_MM_S,
  recipeSourceMode,
} from "@/lib/laser-params";
import {
  exportPresetsJson,
  importPresetsJson,
  loadSavedPresets,
  saveModePreset,
} from "@/lib/preset-store";
import { isCeramic } from "@/lib/products";
import { Btn, Choice, Notice, Toggle } from "./ui";

const BITMAP_MODES: BitmapMode[] = ["Stucki", "Jarvis", "Floyd", "Atkinson", "Sierra", "Bayer", "Grayscale"];

type Draft = Required<LaserOverride>;

function draftFrom(r: RenderOk): Draft {
  const p = r.params;
  return {
    powerPercent: p.powerPercent,
    speedMmS: p.speedMmS,
    passes: p.passes,
    linesPerCm: p.linesPerCm,
    bitmapMode: p.bitmapMode,
    greyscale: p.greyscale,
    invert: p.invert,
    bidirectional: p.bidirectional,
  };
}

function NumberInput({
  label,
  unit,
  value,
  min,
  max,
  step,
  onCommit,
}: {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (n: number, note: string | null) => void;
}) {
  const [text, setText] = useState(String(value).replace(".", ","));
  useEffect(() => setText(String(value).replace(".", ",")), [value]);
  function commit() {
    const n = Number(text.replace(",", ".").trim());
    if (!Number.isFinite(n)) {
      setText(String(value).replace(".", ","));
      onCommit(value, `«${label}» tiene que ser un número.`);
      return;
    }
    const c = Math.min(max, Math.max(min, Math.round(n / step) * step));
    const rounded = Math.round(c * 100) / 100;
    let note: string | null = null;
    if (n > max) note = `${label}: como máximo ${String(max).replace(".", ",")} ${unit}. Lo he dejado en ${String(max).replace(".", ",")}.`;
    else if (n < min) note = `${label}: como mínimo ${String(min).replace(".", ",")} ${unit}. Lo he dejado en ${String(min).replace(".", ",")}.`;
    setText(String(rounded).replace(".", ","));
    onCommit(rounded, note);
  }
  return (
    <label className="flex flex-col gap-1">
      <span className="text-lg font-semibold">
        {label} <span className="font-normal text-ink-soft">({unit})</span>
      </span>
      <input
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
        className="min-h-14 w-36 rounded-xl border-2 border-ink/25 bg-white px-3 text-xl"
      />
    </label>
  );
}

export function ExpertPanel({
  result,
  options,
  onOptions,
  editorOpen,
  onToggleEditor,
  onDownloadDxf,
  onDownloadPng,
  onPresetsChanged,
  hasEdits,
}: {
  result: RenderOk;
  options: RenderOptions;
  onOptions: (patch: Partial<RenderOptions>) => void;
  editorOpen: boolean;
  onToggleEditor: () => void;
  onDownloadDxf: () => void;
  onDownloadPng: () => void;
  onPresetsChanged: () => void;
  hasEdits: boolean;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(result));
  const [notes, setNotes] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photo = result.kind === "bitmap";
  const source = recipeSourceMode(result.mode, result.kind);

  // Al cambiar de pieza o de tipo, el borrador vuelve a los valores reales.
  const resultKey = `${result.mode}|${result.kind}|${JSON.stringify(result.params)}`;
  useEffect(() => {
    setDraft(draftFrom(result));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey]);

  function field<K extends keyof Draft>(k: K, v: Draft[K], note: string | null = null) {
    setDraft((d) => ({ ...d, [k]: v }));
    setNotes((n) => [...n.filter((x) => !x.startsWith(String(k))), ...(note ? [note] : [])]);
  }

  function apply() {
    const o: LaserOverride = photo
      ? draft
      : { powerPercent: draft.powerPercent, speedMmS: draft.speedMmS, passes: draft.passes };
    onOptions({ laser: o });
    setMsg({ tone: "ok", text: "Aplicado a esta pieza." });
  }

  function saveForNext() {
    const fields = photo
      ? draft
      : { powerPercent: draft.powerPercent, speedMmS: draft.speedMmS, passes: draft.passes };
    saveModePreset(source, fields);
    onOptions({ laser: null });
    onPresetsChanged();
    setMsg({
      tone: "ok",
      text: `Guardado en este ordenador para «${LASER_MODE_LABELS[source]}». Se usará en las próximas piezas.`,
    });
  }

  function exportPresets() {
    const blob = new Blob([exportPresetsJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lightmarfil-ajustes.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importPresets(file: File | null) {
    if (!file) return;
    const res = importPresetsJson(await file.text());
    if (res.ok) {
      onPresetsChanged();
      setMsg({ tone: "ok", text: `Cargados los ajustes de ${res.count} productos.` });
    } else {
      setMsg({ tone: "error", text: res.error });
    }
  }

  function resetAll() {
    localStorage.removeItem("lightmarfil.presets.v1");
    onOptions({ laser: null });
    onPresetsChanged();
    setMsg({ tone: "ok", text: "Vuelven a usarse los valores de fábrica." });
  }

  const savedCount = Object.keys(loadSavedPresets()).length;

  return (
    <details className="lm-no-print group rounded-2xl border-2 border-ink/20 bg-white" data-lm-outside>
      <summary className="flex min-h-16 cursor-pointer items-center justify-between gap-3 px-5 text-xl font-semibold">
        Opciones para expertos
        <span className="text-base font-normal text-ink-soft group-open:hidden">(no hace falta tocarlas)</span>
      </summary>
      <div className="space-y-8 border-t-2 border-ink/10 p-5">
        {msg ? <Notice tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</Notice> : null}

        <section className="space-y-3">
          <h3 className="text-xl font-semibold">Retocar a mano</h3>
          <p className="text-lg text-ink-soft">
            Mover, girar o borrar piezas sueltas del dibujo. Lo que cambies aquí es lo que se descarga.
          </p>
          <Btn onClick={onToggleEditor} disabled={false}>
            {editorOpen ? "Cerrar el editor" : hasEdits ? "Abrir el editor (con tus retoques)" : "Abrir el editor"}
          </Btn>
        </section>

        <section className="space-y-3">
          <h3 className="text-xl font-semibold">Valores del láser para esta pieza</h3>
          <div className="flex flex-wrap gap-4">
            <NumberInput label="Potencia" unit="%" value={draft.powerPercent} min={1} max={100} step={1} onCommit={(n, note) => field("powerPercent", n, note)} />
            <NumberInput label="Velocidad" unit="mm/s" value={draft.speedMmS} min={0.5} max={MAX_SPEED_MM_S} step={0.1} onCommit={(n, note) => field("speedMmS", n, note)} />
            <NumberInput label="Pasadas" unit="veces" value={draft.passes} min={1} max={10} step={1} onCommit={(n, note) => field("passes", n, note)} />
            {photo ? (
              <NumberInput label="Líneas por cm" unit="líneas" value={draft.linesPerCm} min={10} max={300} step={1} onCommit={(n, note) => field("linesPerCm", n, note)} />
            ) : null}
          </div>
          {photo ? (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-lg font-semibold">Modo de imagen en XCS</span>
                <select
                  value={draft.bitmapMode}
                  onChange={(e) => field("bitmapMode", e.target.value as BitmapMode)}
                  className="min-h-14 w-60 rounded-xl border-2 border-ink/25 bg-white px-3 text-xl"
                >
                  {BITMAP_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m === "Grayscale" ? "Escala de grises" : m}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-2 sm:grid-cols-3">
                <Toggle label="Escala de grises" checked={draft.greyscale} onChange={(v) => field("greyscale", v)} />
                <Toggle label="Invertir" checked={draft.invert} onChange={(v) => field("invert", v)} />
                <Toggle label="Bidireccional" checked={draft.bidirectional} onChange={(v) => field("bidirectional", v)} />
              </div>
            </>
          ) : null}
          {notes.length ? (
            <Notice tone="warn">
              {notes.map((n) => (
                <p key={n}>{n}</p>
              ))}
            </Notice>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Btn variant="primary" onClick={apply}>
              Aplicar a esta pieza
            </Btn>
            <Btn onClick={saveForNext}>Guardar para las próximas</Btn>
            {options.laser ? (
              <Btn variant="quiet" onClick={() => onOptions({ laser: null })}>
                Quitar mis cambios
              </Btn>
            ) : null}
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-xl font-semibold">Cómo se prepara</h3>
          <Choice
            label="Tipo de archivo"
            value={options.kind}
            onChange={(v) => onOptions({ kind: v })}
            options={[
              { value: "auto", label: "Automático" },
              { value: "bitmap", label: "Grabar como foto" },
              { value: "vector", label: "Silueta (vectores)" },
            ]}
          />
          {result.mode === "llavero" && result.kind === "vector" ? (
            <Choice
              label="Tamaño del agujero de la anilla"
              value={options.keyring.holeMm}
              onChange={(v) => onOptions({ keyring: { ...options.keyring, holeMm: v } })}
              options={[3, 4, 5, 6].map((n) => ({ value: n, label: `${n} mm` }))}
            />
          ) : null}
          {photo && !isCeramic(result.mode) ? (
            <Choice
              label="Color de la madera en la vista previa"
              value={options.materialTone === "auto" ? result.materialTone : options.materialTone}
              onChange={(v) => onOptions({ materialTone: v })}
              options={[
                { value: "light", label: "Madera clara" },
                { value: "dark", label: "Oscura o pintada" },
              ]}
            />
          ) : null}
        </section>

        <section className="space-y-3">
          <h3 className="text-xl font-semibold">Otros archivos</h3>
          <div className="flex flex-wrap gap-3">
            {result.kind === "vector" ? (
              <Btn onClick={onDownloadDxf}>Descargar DXF</Btn>
            ) : (
              <Btn onClick={onDownloadPng}>Descargar como imagen PNG</Btn>
            )}
          </div>
          {result.kind === "bitmap" ? (
            <p className="text-base text-ink-soft">
              La imagen PNG lleva {result.pixelW} × {result.pixelH} píxeles. En XCS, ponle el tamaño a mano.
            </p>
          ) : null}
        </section>

        <section className="space-y-3">
          <h3 className="text-xl font-semibold">Ajustes guardados en este ordenador</h3>
          <p className="text-lg text-ink-soft">
            {savedCount
              ? `Hay ajustes propios para ${savedCount} ${savedCount === 1 ? "producto" : "productos"}.`
              : "Se usan los valores de fábrica."}
          </p>
          <div className="flex flex-wrap gap-3">
            <Btn onClick={exportPresets} disabled={!savedCount}>
              Guardar copia de los ajustes
            </Btn>
            <Btn onClick={() => fileRef.current?.click()}>Cargar ajustes de un archivo</Btn>
            {savedCount ? (
              <Btn variant="danger" onClick={resetAll}>
                Volver a los de fábrica
              </Btn>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                void importPresets(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </div>
        </section>
      </div>
    </details>
  );
}
