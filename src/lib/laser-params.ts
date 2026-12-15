/**
 * Parámetros de grabado para xTool S1 / XCS.
 * Baldosa fotográfica: importar SVG/PNG como bitmap (Stucki + grises + invertir).
 * Velocidad en mm/s (como en la UI de XCS).
 */

export type LaserMode =
  | "baldosa"
  | "iman"
  | "iman-nevera"
  | "corte"
  | "marco"
  | "portabotellas"
  | "libreta"
  | "llavero";

export type BitmapMode =
  | "Grayscale"
  | "Stucki"
  | "Jarvis"
  | "Floyd"
  | "Atkinson"
  | "Sierra"
  | "Bayer";

export type LaserParams = {
  /** Tamaño del grabado en mm (lado del SVG). */
  sizeMm: number;
  /**
   * Velocidad en mm/s (UI XCS).
   * Compat: si llega un valor antiguo muy alto (>500) se interpreta como mm/min y se convierte.
   */
  speedMmS: number;
  /** Potencia 0–100 % (diodo S1). */
  powerPercent: number;
  /** Multiplicador de contraste al regenerar (1 = neutro). */
  contrast: number;
  /** Brillo relativo −30…30 (offset). */
  brightness: number;
  /** Pasadas de grabado. */
  passes: number;
  material: string;
  /** Modo bitmap XCS (baldosa fotográfica). */
  bitmapMode: BitmapMode;
  /** Líneas por cm (XCS). */
  linesPerCm: number;
  /** Escala de grises en XCS. */
  greyscale: boolean;
  /** Invertir en XCS (baldosa oscura). */
  invert: boolean;
  /** Grabado bidireccional. */
  bidirectional: boolean;
  /** Texto corto para el taller. */
  notes: string;
  suggestedBy: "photo-analysis" | "manual" | "defaults";
};

export type PhotoQualityHints = {
  mean?: number;
  stdev?: number;
  warnings?: string[];
};

export const LASER_MODES: LaserMode[] = [
  "baldosa",
  "iman",
  "iman-nevera",
  "corte",
  "marco",
  "portabotellas",
  "libreta",
  "llavero",
];

export const LASER_MODE_LABELS: Record<LaserMode, string> = {
  baldosa: "Baldosa",
  iman: "Imán",
  "iman-nevera": "Imán nevera (7.5 cm)",
  corte: "Corte / silueta",
  marco: "Marco",
  portabotellas: "Portabotellas",
  libreta: "Libreta",
  llavero: "Llavero",
};

export type LaserPresetFields = Pick<
  LaserParams,
  | "sizeMm"
  | "speedMmS"
  | "powerPercent"
  | "passes"
  | "material"
  | "bitmapMode"
  | "linesPerCm"
  | "greyscale"
  | "invert"
  | "bidirectional"
>;

/** Defaults de UI LightMarfil (preset + contraste/brillo/notas). */
export type LightMarfilModeDefaultFields = LaserPresetFields &
  Pick<LaserParams, "contrast" | "brightness" | "notes">;

export type LightMarfilModeDefaults = Partial<
  Record<LaserMode, LightMarfilModeDefaultFields>
>;

export type LaserPresetsMap = Partial<Record<LaserMode, Partial<LaserPresetFields>>>;

/** Presets calibrados con baldosa real del taller (Stucki, 20%, 150 mm/s). */
const MODE_DEFAULTS: Record<LaserMode, LaserPresetFields> = {
  baldosa: {
    sizeMm: 100,
    speedMmS: 150,
    powerPercent: 20,
    passes: 1,
    material: "Baldosa cerámica oscura (placa base)",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  iman: {
    sizeMm: 45,
    speedMmS: 3,
    powerPercent: 55,
    passes: 1,
    material: "Madera fina / imán (corte)",
    bitmapMode: "Grayscale",
    linesPerCm: 100,
    greyscale: false,
    invert: false,
    bidirectional: true,
  },
  "iman-nevera": {
    sizeMm: 75,
    speedMmS: 150,
    powerPercent: 20,
    passes: 1,
    material: "Imán cerámico / baldosa 7.5×7.5 cm",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  corte: {
    sizeMm: 50,
    speedMmS: 3.5,
    powerPercent: 85,
    passes: 1,
    material: "Corte silueta madera",
    bitmapMode: "Grayscale",
    linesPerCm: 100,
    greyscale: false,
    invert: false,
    bidirectional: false,
  },
  marco: {
    sizeMm: 80,
    speedMmS: 150,
    powerPercent: 25,
    passes: 1,
    material: "Marco madera",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  portabotellas: {
    sizeMm: 55,
    speedMmS: 150,
    powerPercent: 28,
    passes: 1,
    material: "Placa madera portabotellas",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  libreta: {
    sizeMm: 50,
    speedMmS: 150,
    powerPercent: 25,
    passes: 1,
    material: "Placa madera libreta",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  llavero: {
    sizeMm: 40,
    speedMmS: 150,
    powerPercent: 28,
    passes: 1,
    material: "Silueta madera mascota (~40–50 mm)",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
};

export function builtInLaserPresets(): Record<LaserMode, LaserPresetFields> {
  return { ...MODE_DEFAULTS };
}

export function parseLaserPresets(raw: string | null | undefined): LaserPresetsMap {
  if (!raw?.trim() || raw.trim() === "{}") return {};
  try {
    return JSON.parse(raw) as LaserPresetsMap;
  } catch {
    return {};
  }
}

export function serializeLaserPresets(presets: LaserPresetsMap): string {
  return JSON.stringify(presets);
}

/** Normaliza velocidad: valores antiguos en mm/min (>500) → mm/s. */
export function normalizeSpeedMmS(raw: number | undefined, fallback: number) {
  if (!Number.isFinite(raw as number)) return fallback;
  const n = Number(raw);
  // Legacy: guardábamos ~140–220 como mm/min.
  if (n > 500) return Math.round((n / 60) * 10) / 10;
  return n;
}

export function resolveModePreset(
  mode: LaserMode,
  stored?: LaserPresetsMap | null,
): LaserPresetFields {
  const builtIn = MODE_DEFAULTS[mode] || MODE_DEFAULTS.baldosa;
  const override = stored?.[mode] as Partial<LaserPresetFields & { speedMmMin?: number }> | undefined;
  if (!override) return { ...builtIn };

  const speedRaw =
    override.speedMmS ??
    (override as { speedMmMin?: number }).speedMmMin ??
    builtIn.speedMmS;

  return {
    sizeMm: override.sizeMm ?? builtIn.sizeMm,
    speedMmS: normalizeSpeedMmS(speedRaw, builtIn.speedMmS),
    powerPercent: override.powerPercent ?? builtIn.powerPercent,
    passes: override.passes ?? builtIn.passes,
    material: override.material ?? builtIn.material,
    bitmapMode: override.bitmapMode ?? builtIn.bitmapMode,
    linesPerCm: override.linesPerCm ?? builtIn.linesPerCm,
    greyscale: override.greyscale ?? builtIn.greyscale,
    invert: override.invert ?? builtIn.invert,
    bidirectional: override.bidirectional ?? builtIn.bidirectional,
  };
}

export function defaultLaserParams(
  mode: LaserMode = "baldosa",
  storedPresets?: LaserPresetsMap | null,
): LaserParams {
  const base = resolveModePreset(mode, storedPresets);
  return {
    ...base,
    contrast: 1,
    brightness: 0,
    notes:
      mode === "baldosa"
        ? "XCS: Bitmap Stucki · Escala de grises ON · Invertir ON · Bidireccional."
        : "Valores del preset de material.",
    suggestedBy: "defaults",
  };
}

/**
 * Analiza la foto (media/contraste) y sugiere ajustes suaves.
 * Parte del preset calibrado (baldosa: 20% / 150 mm/s).
 */
export function suggestLaserParams(
  mode: LaserMode,
  quality?: PhotoQualityHints | null,
  storedPresets?: LaserPresetsMap | null,
): LaserParams {
  const base = defaultLaserParams(mode, storedPresets);
  const mean = quality?.mean ?? 128;
  const stdev = quality?.stdev ?? 50;
  const notes: string[] = [
    mode === "baldosa"
      ? "XCS: Stucki + grises + invertir (como baldosa Thor)."
      : "Preset de material.",
  ];

  let { speedMmS, powerPercent, contrast, brightness } = base;

  if (mode === "baldosa") {
    // Ajustes finos alrededor del preset real del taller (20% / 150).
    if (mean < 55) {
      powerPercent = Math.min(28, powerPercent + 4);
      brightness = 8;
      notes.push("Foto oscura: +potencia suave.");
    } else if (mean < 90) {
      powerPercent = Math.min(24, powerPercent + 2);
      brightness = 4;
      notes.push("Foto algo oscura: toque de potencia.");
    } else if (mean > 200) {
      powerPercent = Math.max(16, powerPercent - 3);
      brightness = -4;
      notes.push("Foto muy clara: menos potencia.");
    }
    if (stdev < 28) {
      contrast = 1.06;
      notes.push("Poco contraste: +6%.");
    }
  } else {
    if (mean < 55) {
      powerPercent = Math.min(92, powerPercent + 10);
      speedMmS = Math.max(2, speedMmS * 0.9);
      brightness = 12;
      notes.push("Foto oscura: más potencia.");
    } else if (mean > 200) {
      powerPercent = Math.max(45, powerPercent - 8);
      brightness = -6;
      notes.push("Foto muy clara: menos potencia.");
    }
    if (stdev < 28) contrast = 1.08;
  }

  return {
    ...base,
    speedMmS: Math.round(speedMmS * 10) / 10,
    powerPercent: Math.round(powerPercent),
    contrast: Math.round(contrast * 100) / 100,
    brightness: Math.round(brightness),
    notes: notes.join(" "),
    suggestedBy: "photo-analysis",
  };
}

export function parseLaserParams(
  raw: string | null | undefined,
  mode: LaserMode = "baldosa",
  storedPresets?: LaserPresetsMap | null,
): LaserParams {
  const fallback = defaultLaserParams(mode, storedPresets);
  if (!raw?.trim()) return fallback;
  try {
    const data = JSON.parse(raw) as Partial<LaserParams> & { speedMmMin?: number };
    const speedMmS = normalizeSpeedMmS(
      data.speedMmS ?? data.speedMmMin,
      fallback.speedMmS,
    );
    return clampLaserParams({
      ...fallback,
      ...data,
      speedMmS,
      suggestedBy: data.suggestedBy || "manual",
    });
  } catch {
    return fallback;
  }
}

export function serializeLaserParams(params: LaserParams): string {
  return JSON.stringify(clampLaserParams(params));
}

export function clampLaserParams(params: LaserParams): LaserParams {
  const bitmapModes: BitmapMode[] = [
    "Grayscale",
    "Stucki",
    "Jarvis",
    "Floyd",
    "Atkinson",
    "Sierra",
    "Bayer",
  ];
  const bitmapMode = bitmapModes.includes(params.bitmapMode as BitmapMode)
    ? (params.bitmapMode as BitmapMode)
    : "Stucki";

  return {
    sizeMm: clamp(Math.round(params.sizeMm), 20, 300),
    speedMmS: clamp(Number(params.speedMmS) || 150, 0.5, 400),
    powerPercent: clamp(Math.round(params.powerPercent), 5, 100),
    contrast: clamp(Number(params.contrast) || 1, 0.85, 1.35),
    brightness: clamp(Math.round(params.brightness), -30, 30),
    passes: clamp(Math.round(params.passes) || 1, 1, 4),
    material: String(params.material || "Baldosa").slice(0, 80),
    bitmapMode,
    linesPerCm: clamp(Math.round(params.linesPerCm) || 100, 20, 300),
    greyscale: Boolean(params.greyscale),
    invert: Boolean(params.invert),
    bidirectional: Boolean(params.bidirectional),
    notes: String(params.notes || "").slice(0, 400),
    suggestedBy: params.suggestedBy || "manual",
  };
}

export function laserParamsFromForm(
  form: FormData,
  mode: LaserMode = "baldosa",
  storedPresets?: LaserPresetsMap | null,
  opts?: { /** Leer checkboxes XCS aunque el modo no sea bitmap (LightMarfil Avanzado). */ readCheckboxes?: boolean },
): LaserParams {
  const base = defaultLaserParams(mode, storedPresets);
  const speedRaw = Number(form.get("speedMmS") || form.get("speedMmMin") || base.speedMmS);
  const bitmapModes: BitmapMode[] = [
    "Grayscale",
    "Stucki",
    "Jarvis",
    "Floyd",
    "Atkinson",
    "Sierra",
    "Bayer",
  ];
  const rawBitmapMode = String(form.get("bitmapMode") || base.bitmapMode);
  const bitmapMode = bitmapModes.includes(rawBitmapMode as BitmapMode)
    ? (rawBitmapMode as BitmapMode)
    : base.bitmapMode;

  const bitmapUi = opts?.readCheckboxes === true || usesBitmapEngrave(mode);

  return clampLaserParams({
    sizeMm: Number(form.get("sizeMm") || base.sizeMm),
    speedMmS: normalizeSpeedMmS(speedRaw, base.speedMmS),
    powerPercent: Number(form.get("powerPercent") || base.powerPercent),
    contrast: Number(form.get("contrast") || base.contrast),
    brightness: Number(
      form.has("brightness") ? form.get("brightness") : base.brightness,
    ),
    passes: Number(form.get("passes") || base.passes),
    material: String(form.get("material") || base.material),
    bitmapMode,
    linesPerCm: form.has("linesPerCm")
      ? Number(form.get("linesPerCm") || base.linesPerCm)
      : base.linesPerCm,
    // Checkboxes desmarcados no viajan en FormData: ausencia = false si UI bitmap/avanzado.
    greyscale: bitmapUi ? form.get("greyscale") === "on" : base.greyscale,
    invert: bitmapUi ? form.get("invert") === "on" : base.invert,
    bidirectional: bitmapUi ? form.get("bidirectional") === "on" : base.bidirectional,
    notes: String(form.get("notes") || ""),
    suggestedBy: "manual",
  });
}

/** Comentario embebido en el SVG para leer al abrir en XCS. */
export function svgLaserComment(params: LaserParams): string {
  return [
    "El Rincon de Marfil · xTool S1 / XCS",
    `Tamaño: ${params.sizeMm} mm`,
    `Velocidad: ${params.speedMmS} mm/s`,
    `Potencia: ${params.powerPercent}%`,
    `Pasadas: ${params.passes}`,
    `Bitmap: ${params.bitmapMode}`,
    `Líneas/cm: ${params.linesPerCm}`,
    `Grises: ${params.greyscale ? "ON" : "OFF"}`,
    `Invertir: ${params.invert ? "ON" : "OFF"}`,
    `Bidireccional: ${params.bidirectional ? "ON" : "OFF"}`,
    `Material: ${params.material}`,
    params.notes ? `Nota: ${params.notes}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** true = grabado fotográfico (embeber PNG en SVG estilo XCS). */
export function usesBitmapEngrave(mode: LaserMode) {
  return (
    mode === "baldosa" ||
    mode === "iman-nevera" ||
    mode === "libreta" ||
    mode === "marco" ||
    mode === "portabotellas" ||
    mode === "llavero"
  );
}

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
