/**
 * Ajustes del láser del taller guardados en este navegador (sin tocar el código).
 * Orden: valores de fábrica (laser-params.ts) → presets.ts → lo guardado aquí.
 */

import {
  type BitmapMode,
  type LaserMode,
  type LaserPresetFields,
  type LaserPresetsMap,
  LASER_MODES,
  MAX_SPEED_MM_S,
} from "@/lib/laser-params";
import { LASER_PRESETS } from "@/lib/presets";

const KEY = "lightmarfil.presets.v1";

const BITMAP_MODES: BitmapMode[] = ["Grayscale", "Stucki", "Jarvis", "Floyd", "Atkinson", "Sierra", "Bayer"];

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

/** Limpia lo que venga de fuera: solo modos y campos conocidos, números en rango. */
export function sanitizePresets(raw: unknown): LaserPresetsMap {
  const out: LaserPresetsMap = {};
  if (!raw || typeof raw !== "object") return out;
  for (const mode of LASER_MODES) {
    const v = (raw as Record<string, unknown>)[mode];
    if (!v || typeof v !== "object") continue;
    const src = v as Record<string, unknown>;
    const p: Partial<LaserPresetFields> = {};
    const num = (k: string) => (typeof src[k] === "number" && Number.isFinite(src[k]) ? (src[k] as number) : null);
    const size = num("sizeMm");
    if (size != null) p.sizeMm = clamp(Math.round(size * 2) / 2, 10, 490);
    const speed = num("speedMmS");
    if (speed != null) p.speedMmS = clamp(Math.round(speed * 10) / 10, 0.5, MAX_SPEED_MM_S);
    const power = num("powerPercent");
    if (power != null) p.powerPercent = clamp(Math.round(power), 1, 100);
    const passes = num("passes");
    if (passes != null) p.passes = clamp(Math.round(passes), 1, 10);
    const lines = num("linesPerCm");
    if (lines != null) p.linesPerCm = clamp(Math.round(lines), 10, 300);
    if (typeof src.bitmapMode === "string" && BITMAP_MODES.includes(src.bitmapMode as BitmapMode)) {
      p.bitmapMode = src.bitmapMode as BitmapMode;
    }
    for (const k of ["greyscale", "invert", "bidirectional"] as const) {
      if (typeof src[k] === "boolean") p[k] = src[k] as boolean;
    }
    if (typeof src.material === "string") p.material = src.material.slice(0, 80);
    if (Object.keys(p).length) out[mode] = p;
  }
  return out;
}

/** Solo lo guardado en este navegador. */
export function loadSavedPresets(): LaserPresetsMap {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitizePresets(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

/** Lo que usa la web: presets.ts + lo guardado en este navegador. */
export function loadPresets(): LaserPresetsMap {
  const saved = loadSavedPresets();
  const merged: LaserPresetsMap = {};
  for (const mode of LASER_MODES) {
    const a = LASER_PRESETS[mode];
    const b = saved[mode];
    if (a || b) merged[mode] = { ...(a || {}), ...(b || {}) };
  }
  return merged;
}

export function saveModePreset(mode: LaserMode, fields: Partial<LaserPresetFields>) {
  const saved = loadSavedPresets();
  saved[mode] = { ...(saved[mode] || {}), ...fields };
  localStorage.setItem(KEY, JSON.stringify(sanitizePresets(saved)));
}

export function resetModePreset(mode: LaserMode) {
  const saved = loadSavedPresets();
  delete saved[mode];
  localStorage.setItem(KEY, JSON.stringify(saved));
}

export function exportPresetsJson(): string {
  return JSON.stringify(loadSavedPresets(), null, 2);
}

export function importPresetsJson(text: string): { ok: true; count: number } | { ok: false; error: string } {
  try {
    const clean = sanitizePresets(JSON.parse(text));
    const count = Object.keys(clean).length;
    if (!count) return { ok: false, error: "El archivo no tiene ajustes de LightMarfil." };
    localStorage.setItem(KEY, JSON.stringify(clean));
    return { ok: true, count };
  } catch {
    return { ok: false, error: "No se ha podido leer el archivo de ajustes." };
  }
}
