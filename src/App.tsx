import { LightMarfilApp } from "@/components/lightmarfil-app";
import { LightMarfilErrorBoundary } from "@/components/lightmarfil-error-boundary";
import {
  LASER_MODES,
  defaultLaserParams,
  type LightMarfilModeDefaults,
} from "@/lib/laser-params";
import { LASER_PRESETS } from "@/lib/presets";

const modeDefaults = Object.fromEntries(
  LASER_MODES.map((mode) => {
    const p = defaultLaserParams(mode, LASER_PRESETS);
    return [
      mode,
      {
        sizeMm: p.sizeMm,
        speedMmS: p.speedMmS,
        powerPercent: p.powerPercent,
        passes: p.passes,
        material: p.material,
        bitmapMode: p.bitmapMode,
        linesPerCm: p.linesPerCm,
        greyscale: p.greyscale,
        invert: p.invert,
        bidirectional: p.bidirectional,
        contrast: p.contrast,
        brightness: p.brightness,
        notes: p.notes,
      },
    ];
  }),
) as LightMarfilModeDefaults;

export function App() {
  return (
    <div className="grain min-h-screen text-ink">
      <header className="border-b border-line px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="font-display text-3xl font-semibold text-ink">LightMarfil</h1>
          <p className="text-sm text-ink-soft">El Rincón de Marfil · xTool S1</p>
        </div>
      </header>
      <main className="overflow-x-hidden px-3 py-4 sm:px-4">
        <p className="mb-3 px-1 text-base text-ink-soft">
          Sube una foto o un dibujo: se prepara solo (foto → grabado de baldosa; dibujo → corte). Ajusta el
          tamaño y descarga el SVG para abrirlo en XCS. Los ajustes técnicos están en «Avanzado».
        </p>
        <LightMarfilErrorBoundary>
          <LightMarfilApp initialSvgUrl={null} modeDefaults={modeDefaults} />
        </LightMarfilErrorBoundary>
      </main>
      <footer className="px-4 pb-6 pt-2 text-center text-sm text-ink-soft sm:px-6">
        Todo se hace en este ordenador: las fotos no se suben a ningún sitio.
      </footer>
    </div>
  );
}
