/**
 * Guarda el último trabajo en este navegador (IndexedDB) para poder seguir
 * después de cerrar la pestaña. La foto no sale del ordenador.
 */

import type { RenderOptions } from "@/lib/convert/job-types";
import type { ProductChoice } from "@/lib/products";

export type SavedJob = {
  product: ProductChoice;
  file: Blob;
  fileName: string;
  options: RenderOptions;
  /** Retoques hechos a mano en el editor (SVG), si los hay. */
  editedSvg: string | null;
  savedAt: number;
};

const DB = "lightmarfil";
const STORE = "jobs";
const KEY = "last";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Sin IndexedDB"));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveJob(job: SavedJob): Promise<void> {
  try {
    await withStore("readwrite", (s) => s.put(job, KEY));
  } catch {
    /* sin espacio o modo privado: no pasa nada */
  }
}

export async function loadJob(): Promise<SavedJob | null> {
  try {
    const job = await withStore<SavedJob | undefined>("readonly", (s) => s.get(KEY));
    return job && job.file instanceof Blob ? job : null;
  } catch {
    return null;
  }
}

export async function clearJob(): Promise<void> {
  try {
    await withStore("readwrite", (s) => s.delete(KEY));
  } catch {
    /* ignorar */
  }
}
