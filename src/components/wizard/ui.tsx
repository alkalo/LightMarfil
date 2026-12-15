/** Piezas de interfaz grandes y claras (texto ≥ 18 px, botones ≥ 56 px). */

import { useEffect, useRef, type ReactNode } from "react";

type BtnProps = {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "quiet" | "danger";
  size?: "md" | "lg";
  className?: string;
  type?: "button" | "submit";
  ariaPressed?: boolean;
  title?: string;
};

export function Btn({
  children,
  onClick,
  disabled,
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  ariaPressed,
  title,
}: BtnProps) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45";
  const sizes = size === "lg" ? "min-h-16 px-7 text-xl" : "min-h-14 px-5 text-lg";
  const variants = {
    primary: "bg-ink text-paper shadow-sm hover:bg-ink/90",
    secondary: "border-2 border-ink/25 bg-white text-ink hover:border-ink/50 hover:bg-paper-deep/40",
    quiet: "text-ink underline decoration-2 underline-offset-4 hover:bg-paper-deep/40",
    danger: "border-2 border-red-700/40 bg-white text-red-800 hover:bg-red-50",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={ariaPressed}
      title={title}
      className={`${base} ${sizes} ${variants} ${className}`}
    >
      {children}
    </button>
  );
}

/** Botones de elección única (como pestañas grandes). */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="mb-2 text-lg font-semibold text-ink">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={String(o.value)}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(o.value)}
              className={`min-h-14 rounded-xl border-2 px-4 text-lg font-semibold transition-colors disabled:opacity-45 ${
                on
                  ? "border-ink bg-ink text-paper"
                  : "border-ink/25 bg-white text-ink hover:border-ink/50"
              }`}
            >
              {on ? "✓ " : ""}
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Interruptor grande Sí/No. */
export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-white px-4 py-3 ${
        disabled ? "opacity-45" : "hover:border-ink/40"
      }`}
    >
      <input
        type="checkbox"
        className="mt-1 h-7 w-7 shrink-0 accent-[#2a221c]"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="block text-lg font-semibold text-ink">{label}</span>
        {hint ? <span className="block text-base text-ink-soft">{hint}</span> : null}
      </span>
    </label>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "warn" | "error" | "ok";
  children: ReactNode;
}) {
  const styles = {
    info: "border-wood-deep/40 bg-paper-deep/60 text-ink",
    warn: "border-amber-600/50 bg-amber-50 text-amber-950",
    error: "border-red-600/50 bg-red-50 text-red-950",
    ok: "border-emerald-700/40 bg-emerald-50 text-emerald-950",
  }[tone];
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={`rounded-xl border-2 px-4 py-3 text-lg ${styles}`}
    >
      {children}
    </div>
  );
}

/** Pregunta con dos respuestas claras (no se cierra sola). */
export function ConfirmDialog({
  open,
  title,
  body,
  yes,
  no,
  onYes,
  onNo,
}: {
  open: boolean;
  title: string;
  body?: ReactNode;
  yes: string;
  no: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onNo();
      }}
      className="m-auto w-[min(92vw,34rem)] rounded-2xl border-2 border-ink/20 bg-paper p-0 text-ink backdrop:bg-ink/50"
    >
      <div className="p-6">
        <h2 className="font-display text-3xl font-semibold">{title}</h2>
        {body ? <div className="mt-3 text-lg">{body}</div> : null}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse">
          <Btn variant="primary" onClick={onYes}>
            {yes}
          </Btn>
          <Btn onClick={onNo}>{no}</Btn>
        </div>
      </div>
    </dialog>
  );
}

/** Pasos del asistente: «Paso 2 de 3». */
export function Steps({ step }: { step: 1 | 2 | 3 }) {
  const names = ["Qué vas a hacer", "La foto", "Revisar y descargar"];
  return (
    <nav aria-label="Pasos" className="mb-5">
      <p className="sr-only">
        Paso {step} de 3: {names[step - 1]}
      </p>
      <ol className="flex flex-wrap gap-x-2 gap-y-1 text-base" aria-hidden="true">
        {names.map((n, i) => {
          const k = i + 1;
          const on = k === step;
          const done = k < step;
          return (
            <li key={n} className="flex items-center gap-2">
              <span
                className={`inline-flex h-9 w-9 items-center justify-center rounded-full border-2 text-lg font-bold ${
                  on
                    ? "border-ink bg-ink text-paper"
                    : done
                      ? "border-ink/50 bg-paper-deep text-ink"
                      : "border-ink/25 text-ink-soft"
                }`}
              >
                {done ? "✓" : k}
              </span>
              <span className={on ? "font-semibold text-ink" : "text-ink-soft"}>{n}</span>
              {k < 3 ? <span className="px-1 text-ink-soft">›</span> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function BackLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-3 inline-flex min-h-12 items-center gap-2 rounded-lg px-1 text-lg font-semibold text-ink underline decoration-2 underline-offset-4"
    >
      <span aria-hidden="true">←</span> {children}
    </button>
  );
}
