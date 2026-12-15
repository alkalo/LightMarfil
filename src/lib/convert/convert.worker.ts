/// <reference lib="webworker" />
import { convertImage, type LightMarfilImportImageResult } from "./convert-image";

export type ConvertRequest = {
  id: number;
  file: File;
  fields: Array<[string, string]>;
};

export type ConvertResponse = {
  id: number;
  result: LightMarfilImportImageResult;
};

self.onmessage = async (event: MessageEvent<ConvertRequest>) => {
  const { id, file, fields } = event.data;
  let result: LightMarfilImportImageResult;
  try {
    const fd = new FormData();
    for (const [k, v] of fields) fd.append(k, v);
    fd.set("file", file);
    result = await convertImage(fd);
  } catch (error) {
    console.error("LightMarfil convert", error);
    result = {
      ok: false,
      error: error instanceof Error ? error.message : "No se pudo convertir la imagen a SVG.",
    };
  }
  const response: ConvertResponse = { id, result };
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(response);
};
