import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ArrowRight, ClipboardCheck } from "lucide-react";
import { verifyPassword } from "../lib/auth";

/** Two-step consent before anything is written to a machine: review, then password. */
export function WriteConfirmDialog({
  lavorazione,
  quantita,
  details,
  onClose,
  onConfirm,
}: {
  lavorazione: string;
  quantita: string;
  details?: { label: string; value: string }[];
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await verifyPassword(password);
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore.");
      setBusy(false);
    }
  };

  const summary = (
    <div className="rounded-xl border border-brand-100 bg-brand-50 px-4 py-4 text-center">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Lavorazione</p>
      <p className="mt-1 break-all font-mono text-3xl font-extrabold leading-tight text-ink">{lavorazione}</p>
      <p className="mt-4 text-[11px] font-bold uppercase tracking-wide text-muted">Numero di pezzi</p>
      <p className="mt-1 font-mono text-4xl font-extrabold leading-tight text-brand-700">{quantita || "—"}</p>
      {details && details.length > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-brand-100 pt-3 text-left text-xs">
          {details.map((item) => (
            <div key={item.label} className="contents">
              <dt className="text-muted">{item.label}</dt>
              <dd className="text-right font-mono font-semibold text-ink">{item.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form
        role="dialog"
        aria-modal="true"
        onSubmit={(event) => void submit(event)}
        className="flex w-full max-w-md flex-col gap-4 rounded-xl border border-line bg-white p-6 shadow-xl"
      >
        <div className="flex items-center gap-3">
          <span className={`flex size-10 items-center justify-center rounded-lg ${step === 1 ? "bg-brand-50 text-brand-600" : "bg-red-50 text-red-600"}`}>
            {step === 1 ? <ClipboardCheck size={20} /> : <AlertTriangle size={20} />}
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Passo {step} di 2</p>
            <h3 className="text-base font-bold">{step === 1 ? "Conferma i dati da inviare" : "Scrittura sulla macchina"}</h3>
          </div>
        </div>

        {step === 1 ? (
          <>
            <p className="text-sm text-muted">Stai inviando la Lavorazione e il numero di pezzi qui sotto. Confermi?</p>
            {summary}
          </>
        ) : (
          <>
            {summary}
            <p className="text-sm font-semibold text-red-700">
              Sei sicuro di voler scrivere questi dati sulla macchina? Inserisci la password per procedere.
            </p>
            <input
              type="password"
              autoFocus
              aria-label="Password"
              placeholder="Password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
            {error && <p role="alert" className="text-xs font-semibold text-red-700">{error}</p>}
          </>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={step === 1 ? onClose : () => setStep(1)}
            className="cursor-pointer rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold text-muted hover:bg-canvas disabled:opacity-40"
          >
            {step === 1 ? "Annulla" : "Indietro"}
          </button>
          {step === 1 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="flex cursor-pointer items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
            >
              Conferma <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={busy || !password}
              className="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {busy ? "Invio..." : "Scrivi sulla macchina"}
            </button>
          )}
        </div>
      </form>
    </div>,
    document.body,
  );
}
