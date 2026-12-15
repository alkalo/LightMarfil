/// <reference lib="webworker" />
import { loadImage, renderJob } from "./job";
import type { WorkerRequest, WorkerResponse } from "./job-types";

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  let response: WorkerResponse;
  if (req.type === "load") {
    try {
      response = { id: req.id, type: "load", result: await loadImage(req.file, req.name) };
    } catch (error) {
      console.error("LightMarfil load", error);
      response = {
        id: req.id,
        type: "load",
        result: { ok: false, error: "No hemos podido abrir esta foto. Prueba con una foto .jpg o .png." },
      };
    }
  } else {
    try {
      response = { id: req.id, type: "render", result: await renderJob(req.options, req.presets) };
    } catch (error) {
      console.error("LightMarfil render", error);
      response = {
        id: req.id,
        type: "render",
        result: {
          ok: false,
          error: "No se ha podido preparar el archivo. Prueba con otra foto o recarga la página.",
        },
      };
    }
  }
  const transfer: Transferable[] = [];
  scope.postMessage(response, transfer);
};
