import { useEffectEvent, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { StateMonitorAdvancedFields, type StateMonitorAdvanced } from "./StateMonitorAdvancedFields";
import { WriteConfirmDialog } from "./WriteConfirmDialog";

export interface AddJobValues {
  numeroOrdine: string;
  Lavorazione: string;
  quantita: string;
  workstep?: string;
  batch?: string;
  batchQuantity?: string;
  itemName?: string;
  advanced?: StateMonitorAdvanced;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), summary';

export function AddJobDialog({
  onClose,
  onSubmit,
  stateMonitor = false,
  allowLegacyRetry = false,
}: {
  onClose: () => void;
  onSubmit: (values: AddJobValues) => Promise<{ success: boolean; message?: string }>;
  stateMonitor?: boolean;
  allowLegacyRetry?: boolean;
}) {
  const [numeroOrdine, setNumeroOrdine] = useState("");
  const [Lavorazione, setLavorazione] = useState("");
  const [quantita, setQuantita] = useState("");
  const [workstep, setWorkstep] = useState("");
  const [batch, setBatch] = useState("");
  const [batchQuantity, setBatchQuantity] = useState("");
  const [itemName, setItemName] = useState("");
  const [advanced, setAdvanced] = useState<StateMonitorAdvanced>({ priority: "", plannedStart: "", latestEnd: "", description: "" });
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLFormElement>(null);
  const busyRef = useRef(false);
  const titleId = useId();
  const dirty = Boolean(numeroOrdine || Lavorazione || quantita || workstep || batch || batchQuantity || itemName || Object.values(advanced).some(Boolean));

  const requestClose = () => {
    if (busyRef.current) return;
    if (dirty && !window.confirm("Scartare i dati inseriti?")) return;
    onClose();
  };
  const closeOnEscape = useEffectEvent(requestClose);

  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeOnEscape();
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

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    const name = Lavorazione.trim();
    const qty = quantita.trim();
    if (!name) return setError("Inserisci il nome della Lavorazione.");
    if (!/^A/i.test(name)) return setError("Il nome della Lavorazione deve iniziare con la lettera A.");
    if (qty && !/^[1-9]\d*$/.test(qty)) return setError("La quantità deve essere un numero intero maggiore di zero.");
    if (stateMonitor && ((!allowLegacyRetry && !itemName.trim()) || !workstep.trim() || !/^\d+$/.test(batch) || !/^[1-9]\d*$/.test(qty) || (batchQuantity && !/^[1-9]\d*$/.test(batchQuantity)))) {
      return setError("Inserisci commessa, fase, lotto e quantità valide.");
    }
    setError(null);
    setConfirming(true);
  };

  const send = async () => {
    const name = `A${Lavorazione.trim().slice(1)}`;
    const qty = quantita.trim();
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await onSubmit({ numeroOrdine: numeroOrdine.trim(), Lavorazione: name, quantita: qty,
        ...(stateMonitor ? { workstep: workstep.trim(), batch, batchQuantity, itemName: itemName.trim(), advanced } : {}) });
      if (!result.success) throw new Error(result.message || "Invio parametri fallito.");
      onClose();
    } catch (err) {
      busyRef.current = false;
      setBusy(false);
      setConfirming(false);
      setError(err instanceof Error ? err.message : "Errore.");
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
        onSubmit={submit}
        className="w-full max-w-sm max-h-[85vh] overflow-y-auto custom-scrollbar bg-white rounded-xl border border-line shadow-xl p-5 flex flex-col gap-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id={titleId} className="text-base font-bold">Aggiungi Lavorazione</h3>
            <p className="text-xs text-muted mt-1">{stateMonitor ? "Commessa, Lavorazione, fase, lotto e quantità sono obbligatori." : "La Lavorazione entra in coda."}</p>
          </div>
          <button type="button" aria-label="Chiudi" onClick={requestClose} disabled={busy} className="p-1.5 rounded-md text-muted hover:bg-canvas cursor-pointer">
            <X size={16} />
          </button>
        </div>
        <div>
          <label htmlFor="add-lavorazione" className={labelClass}>Lavorazione</label>
          <input id="add-lavorazione" value={Lavorazione} onChange={(e) => setLavorazione(e.target.value.replace(/\s/g, ""))} disabled={busy} placeholder="es. A-998" className={input} />
        </div>
        {!stateMonitor && <div>
          <label htmlFor="add-ordine" className={labelClass}>Numero Commessa</label>
          <input id="add-ordine" value={numeroOrdine} onChange={(e) => setNumeroOrdine(e.target.value)} disabled={busy} placeholder="es. ORD-2026-001" className={input} />
        </div>}
        <div>
          <label htmlFor="add-quantita" className={labelClass}>Quantità Produzione</label>
          <input id="add-quantita" inputMode="numeric" value={quantita} onChange={(e) => setQuantita(e.target.value)} disabled={busy} placeholder="es. 100" className={input} />
        </div>
        {stateMonitor && <>
          <label className={labelClass}>Fase di lavoro<input value={workstep} onChange={(e) => setWorkstep(e.target.value)} maxLength={50} disabled={busy} className={`${input} mt-1`} /></label>
          <label className={labelClass}>Lotto<input value={batch} onChange={(e) => setBatch(e.target.value)} inputMode="numeric" disabled={busy} className={`${input} mt-1`} /></label>
          <label className={labelClass}>Quantità lotto (opzionale)<input value={batchQuantity} onChange={(e) => setBatchQuantity(e.target.value)} inputMode="numeric" disabled={busy} className={`${input} mt-1`} /></label>
          <p className="text-xs text-muted">Se omessa, la quantità lotto sarà uguale al numero lotto.</p>
          <label className={labelClass}>Commessa<input value={itemName} onChange={(e) => setItemName(e.target.value)} maxLength={250} required={!allowLegacyRetry} disabled={busy} className={`${input} mt-1`} /></label>
          <StateMonitorAdvancedFields value={advanced} onChange={setAdvanced} disabled={busy} />
        </>}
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
      {confirming && (
        <WriteConfirmDialog
          lavorazione={`A${Lavorazione.trim().slice(1)}`}
          quantita={quantita.trim()}
          details={[
            ...(numeroOrdine.trim() ? [{ label: "Numero Commessa", value: numeroOrdine.trim() }] : []),
            ...(stateMonitor ? [{ label: "Commessa", value: itemName.trim() }, { label: "Fase", value: workstep.trim() }, { label: "Lotto", value: batch }] : []),
          ]}
          onClose={() => setConfirming(false)}
          onConfirm={send}
        />
      )}
    </div>,
    document.body,
  );
}
