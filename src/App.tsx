import { LightMarfilErrorBoundary } from "@/components/lightmarfil-error-boundary";
import { Wizard } from "@/components/wizard/wizard";

const SOURCE_URL = "https://github.com/alkalo/LightMarfil";

export function App() {
  return (
    <div className="grain flex min-h-screen flex-col text-ink">
      <header className="lm-no-print border-b-2 border-ink/10 bg-paper/70 px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <a href="./" className="flex items-center gap-3 no-underline">
            <img src="./icon.png" alt="" className="h-12 w-12 rounded-full" />
            <span>
              <span className="block font-display text-4xl font-semibold leading-none text-ink">LightMarfil</span>
              <span className="block text-lg text-ink-soft">Prepara tus piezas para el láser</span>
            </span>
          </a>
          <p className="text-lg text-ink-soft">El Rincón de Marfil · xTool S1</p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
        <LightMarfilErrorBoundary>
          <Wizard />
        </LightMarfilErrorBoundary>
      </main>
      <footer className="lm-no-print border-t-2 border-ink/10 px-4 py-6 text-center text-lg text-ink-soft sm:px-8">
        <p>🔒 Todo se hace en este ordenador: tus fotos no se suben a ningún sitio.</p>
        <p className="mt-1 text-base">
          LightMarfil es software libre (GPL) ·{" "}
          <a href={SOURCE_URL} className="underline decoration-2 underline-offset-4" rel="noreferrer">
            código fuente
          </a>
        </p>
      </footer>
    </div>
  );
}
