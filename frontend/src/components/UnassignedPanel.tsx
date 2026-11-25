import { useState } from "react";
import { Inbox } from "lucide-react";
import { useJobs } from "../hooks/useJobs";
import { PasswordDialog } from "./JobsPanel";
import { formatDuration } from "../lib/duration";

const fmtDate = (t: number) => new Date(t).toLocaleString("it-IT");

export function UnassignedPanel({ dataApi }: { dataApi: string }) {
  const { result, error, editJob, deleteJob, setPreparation } = useJobs(dataApi, "", null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string[] | null>(null);

  const items = (result?.jobs ?? []).filter((job) => job.unassigned);
  const targets = (result?.jobs ?? []).filter((job) => !job.unassigned);
  const names = items.filter((item) => picked.has(item.Lavorazione)).map((item) => item.Lavorazione);
  const trimmed = target.trim();
  const noneSelected = busy || names.length === 0;

  const toggle = (name: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  const toggleAll = () => setPicked(names.length === items.length ? new Set() : new Set(items.map((item) => item.Lavorazione)));

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      setPicked(new Set());
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Errore.");
    } finally {
      setBusy(false);
    }
  };

  const assign = async () => {
    const existing = targets.find((job) => job.Lavorazione === trimmed);
    // Merging keeps the target's commessa and quantity, which editJob would otherwise take from the source.
    const keep = existing ? { ordine: existing.ordine, qtaRichiesta: existing.qtaRichiesta } : {};
    for (const name of names) await editJob(name, { newLavorazione: trimmed, ...keep });
  };

  const button = "px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-40 disabled:cursor-default";

  return (
    <section className="flex flex-col gap-4">
      {deleting && (
        <PasswordDialog
          title="Elimina registrazioni"
          message={`${deleting.length} registrazioni senza commessa e tutti i loro dati verranno eliminati. Inserire la password.`}
          confirmLabel="Elimina"
          onClose={() => setDeleting(null)}
          onConfirm={async (password) => {
            for (const name of deleting) await deleteJob(name, password);
            setDeleting(null);
            setPicked(new Set());
          }}
        />
      )}
      <div>
        <h2 className="text-lg font-bold">Registrazioni senza commessa{result ? ` · ${items.length}` : ""}</h2>
        <p className="text-xs text-muted">
          Seleziona le registrazioni, poi assegnale a una Lavorazione, segnale come preparazione oppure eliminale.
        </p>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {!result ? (
        <p className="text-sm text-muted">Caricamento…</p>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border border-line p-8 text-center text-sm text-muted shadow-xs flex flex-col items-center gap-2">
          <Inbox size={28} />
          Nessuna registrazione senza commessa.
        </div>
      ) : (
        <>
          <div className="bg-white border border-line rounded-xl shadow-sm overflow-hidden">
            <label className="flex items-center gap-3 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted bg-canvas/50 border-b border-line cursor-pointer">
              <input type="checkbox" checked={names.length === items.length} onChange={toggleAll} />
              Seleziona tutto ({names.length}/{items.length})
            </label>
            <div className="flex flex-col divide-y divide-line">
              {items.map((item) => (
                <label key={item.Lavorazione} className="flex items-center gap-4 px-4 py-2.5 text-sm cursor-pointer hover:bg-brand-50">
                  <input type="checkbox" checked={picked.has(item.Lavorazione)} onChange={() => toggle(item.Lavorazione)} />
                  <span className="font-semibold">{fmtDate(item.firstSeen)}</span>
                  <span className="text-muted">{formatDuration(item.workMs)}</span>
                  <span className="text-muted">{item.cycles} cicli</span>
                  {item.live && item.running && <span className="text-xs font-bold text-brand-700">in corso</span>}
                  {item.preparationFor && (
                    <span className="ml-auto px-2 py-0.5 rounded bg-amber-100 text-amber-700 text-xs font-bold">
                      Preparazione · {item.preparationFor}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </div>
          <div className="bg-white border border-line rounded-xl shadow-sm p-4 flex flex-wrap items-center gap-2">
            <input
              list="unassigned-targets"
              aria-label="Lavorazione di destinazione"
              value={target}
              maxLength={64}
              onChange={(event) => setTarget(event.target.value)}
              placeholder="Lavorazione (esistente o nuova)"
              className="w-64 bg-white border border-line rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
            <datalist id="unassigned-targets">
              {targets.map((job) => (
                <option key={job.Lavorazione} value={job.Lavorazione} />
              ))}
            </datalist>
            <button
              type="button"
              disabled={noneSelected || !trimmed}
              onClick={() => void run(assign)}
              className={`${button} bg-brand-500 text-white border-brand-500 hover:bg-brand-600`}
            >
              Assegna a Lavorazione
            </button>
            <button
              type="button"
              disabled={noneSelected || !trimmed}
              onClick={() => void run(() => setPreparation(names, trimmed))}
              className={`${button} bg-white border-line text-ink hover:bg-canvas`}
            >
              Segna come preparazione
            </button>
            <button
              type="button"
              disabled={noneSelected || !names.some((name) => items.find((item) => item.Lavorazione === name)?.preparationFor)}
              onClick={() => void run(() => setPreparation(names, ""))}
              className={`${button} bg-white border-line text-muted hover:bg-canvas`}
            >
              Rimuovi preparazione
            </button>
            <button
              type="button"
              disabled={noneSelected}
              onClick={() => setDeleting(names)}
              className={`${button} bg-white border-red-300 text-red-700 hover:bg-red-50 ml-auto`}
            >
              Elimina
            </button>
            {actionError && <p className="w-full text-xs text-red-700">{actionError}</p>}
          </div>
        </>
      )}
    </section>
  );
}
