/**
 * Cliente del worker de conversión (lado de la página).
 * Guarda la última foto para poder recargarla si el worker se reinicia.
 */

import type { LaserPresetsMap } from "@/lib/laser-params";
import type {
  LoadResult,
  RenderOptions,
  RenderResult,
  WorkerRequest,
  WorkerResponse,
} from "./job-types";

const CRASH_MESSAGE =
  "El navegador se ha quedado sin memoria preparando la foto. Prueba con una foto más pequeña o con Chrome o Edge.";

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (r: WorkerResponse["result"]) => void>();
let lastFile: { file: Blob; name: string } | null = null;

function failAll() {
  for (const resolve of pending.values()) resolve({ ok: false, error: CRASH_MESSAGE });
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL("./convert.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const resolve = pending.get(event.data.id);
    if (resolve) {
      pending.delete(event.data.id);
      resolve(event.data.result);
    }
  };
  w.onerror = (event) => {
    console.error("LightMarfil worker", event);
    event.preventDefault();
    w.terminate();
    if (worker === w) worker = null;
    failAll();
  };
  worker = w;
  return w;
}

export function browserSupported(): boolean {
  return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
}

function send<T extends WorkerResponse["result"]>(req: WorkerRequest): Promise<T> {
  return new Promise((resolve) => {
    pending.set(req.id, resolve as (r: WorkerResponse["result"]) => void);
    try {
      getWorker().postMessage(req);
    } catch {
      pending.delete(req.id);
      resolve({ ok: false, error: CRASH_MESSAGE } as T);
    }
  });
}

export async function loadImageFile(file: Blob, name: string): Promise<LoadResult> {
  if (!browserSupported()) {
    return {
      ok: false,
      error: "Este navegador es demasiado antiguo. Abre LightMarfil con Chrome, Edge, Firefox o Safari actualizados.",
    };
  }
  const result = await send<LoadResult>({ id: nextId++, type: "load", file, name });
  // Solo se recuerda si se ha abierto bien: el trabajador conserva la foto anterior si falla.
  if (result.ok) lastFile = { file, name };
  return result;
}

export async function renderImage(
  options: RenderOptions,
  presets: LaserPresetsMap,
): Promise<RenderResult> {
  const result = await send<RenderResult>({ id: nextId++, type: "render", options, presets });
  if (!result.ok && result.notLoaded && lastFile) {
    const loaded = await send<LoadResult>({
      id: nextId++,
      type: "load",
      file: lastFile.file,
      name: lastFile.name,
    });
    if (!loaded.ok) return loaded;
    return send<RenderResult>({ id: nextId++, type: "render", options, presets });
  }
  return result;
}
