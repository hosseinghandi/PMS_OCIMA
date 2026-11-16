import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export interface AddJobValues {
  numeroOrdine: string;
  Lavorazione: string;
  quantita: string;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled])';

export function AddJobDialog({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (values: AddJobValues) => Promise<{ success: boolean; message?: string }>;
}) {
  const [numeroOrdine, setNumeroOrdine] = useState("");
  const [Lavorazione, setLavorazione] = useState("");
  const [quantita, setQuantita] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLFormElement>(null);
  const busyRef = useRef(false);
  const titleId = useId();
  const dirty = Boolean(numeroOrdine || Lavorazione || quantita);

  const requestClose = () => {
    if (busyRef.current) return;
    if (dirty && !window.confirm("Scartare i dati inseriti?")) return;
    onClose();
  };
  const closeRef = useRef(requestClose);
  closeRef.current = requestClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const nodes = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    const name = Lavorazione.trim();
    const qty = quantita.trim();
    if (!name) return setError("Inserisci il nome della Lavorazione.");
    if (qty && !/^[1-9]\d*$/.test(qty)) return setError("La quantità deve essere un numero intero maggiore di zero.");
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await onSubmit({ numeroOrdine: numeroOrdine.trim(), Lavorazione: name, quantita: qty });
      if (!result.success) throw new Error(result.message || "Invio parametri fallito.");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore.");
      busyRef.current = false;
      setBusy(false);
    }
  };

  const input =
    "w-full bg-white border border-line rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:opacity-50";
  const labelClass = "block text-xs font-semibold text-muted mb-1 uppercase tracking-wide";

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <form
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(event) => void submit(event)}
        className="w-full max-w-sm bg-white rounded-xl border border-line shadow-xl p-5 flex flex-col gap-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id={titleId} className="text-base font-bold">Aggiungi Lavorazione</h3>
            <p className="text-xs text-muted mt-1">I dati vengono inviati alla macchina e la Lavorazione entra in coda.</p>
          </div>
          <button type="button" aria-label="Chiudi" onClick={requestClose} disabled={busy} className="p-1.5 rounded-md text-muted hover:bg-canvas cursor-pointer">
            <X size={16} />
          </button>
        </div>
        <div>
          <label htmlFor="add-lavorazione" className={labelClass}>Lavorazione</label>
          <input id="add-lavorazione" autoFocus value={Lavorazione} onChange={(e) => setLavorazione(e.target.value)} disabled={busy} placeholder="es. CMMS-998" className={input} />
        </div>
        <div>
          <label htmlFor="add-ordine" className={labelClass}>Numero Commessa</label>
          <input id="add-ordine" value={numeroOrdine} onChange={(e) => setNumeroOrdine(e.target.value)} disabled={busy} placeholder="es. ORD-2026-001" className={input} />
        </div>
        <div>
          <label htmlFor="add-quantita" className={labelClass}>Quantità Produzione</label>
          <input id="add-quantita" inputMode="numeric" value={quantita} onChange={(e) => setQuantita(e.target.value)} disabled={busy} placeholder="es. 100" className={input} />
        </div>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" disabled={busy} onClick={requestClose} className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:bg-canvas cursor-pointer disabled:opacity-40">
            Annulla
          </button>
          <button type="submit" disabled={busy} className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-brand-500 text-white hover:bg-brand-600 cursor-pointer disabled:opacity-40">
            {busy ? "Invio..." : "Aggiungi"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
