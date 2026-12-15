/**
 * Sustituto en el navegador de la acción de servidor `importLightMarfilImageAction`.
 * Misma firma: recibe el FormData del editor y devuelve el SVG.
 * La conversión corre en un Web Worker para no congelar la página.
 */

import type { LightMarfilImportImageResult } from "./convert-image";
import type { ConvertRequest, ConvertResponse } from "./convert.worker";

export type { LightMarfilImportImageResult };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (r: LightMarfilImportImageResult) => void>();

function failAll(message: string) {
  for (const resolve of pending.values()) resolve({ ok: false, error: message });
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL("./convert.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (event: MessageEvent<ConvertResponse>) => {
    const { id, result } = event.data;
    const resolve = pending.get(id);
    if (resolve) {
      pending.delete(id);
      resolve(result);
    }
  };
  w.onerror = (event) => {
    console.error("LightMarfil worker", event);
    event.preventDefault();
    w.terminate();
    if (worker === w) worker = null;
    failAll(
      "El navegador se quedó sin memoria o falló al convertir. Prueba con una imagen más pequeña o con otro navegador (Chrome o Edge).",
    );
  };
  worker = w;
  return w;
}

export async function importLightMarfilImageAction(
  formData: FormData,
): Promise<LightMarfilImportImageResult> {
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: "Falta el archivo de imagen." };
  }
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") {
    return {
      ok: false,
      error: "Este navegador es demasiado antiguo. Abre LightMarfil con Chrome, Edge, Firefox o Safari actualizados.",
    };
  }
  const fields: Array<[string, string]> = [];
  formData.forEach((value, key) => {
    if (key !== "file" && typeof value === "string") fields.push([key, value]);
  });
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    const request: ConvertRequest = { id, file, fields };
    try {
      getWorker().postMessage(request);
    } catch (error) {
      pending.delete(id);
      resolve({
        ok: false,
        error: error instanceof Error ? error.message : "No se pudo iniciar la conversión.",
      });
    }
  });
}
