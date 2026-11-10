import { useState } from "react";
import { ArrowLeft, ClipboardList, FileDown, Pencil, RotateCcw, Search, Trash2 } from "lucide-react";
import { downloadJobPdf } from "../lib/jobReport";
import { useJobs } from "../hooks/useJobs";
import { useTimeline } from "../hooks/useTimeline";
import { MachineStateChart } from "./HistoryChart";
import type { JobEvent, JobSummary } from "../types/types";

const NO_FILTER = { from: null, to: null };
const NO_JOB = "Senza Lavorazione";

function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h} h ${String(m).padStart(2, "0")} min ${String(s).padStart(2, "0")} s`;
  if (m) return `${m} min ${String(s).padStart(2, "0")} s`;
  return `${s} s`;
}

const fmtNumber = (value: number) => value.toLocaleString("it-IT");
const fmtDate = (t: number) => new Date(t).toLocaleString("it-IT");
const fmtClock = (t: number) => new Date(t).toLocaleTimeString("it-IT");
const label = (job: JobSummary) => job.Lavorazione || NO_JOB;

const eventText: Record<JobEvent["type"], string> = {
  run: "Macchina in RUN",
  stop: "Macchina in STOP",
  alarm: "Allarme",
  "alarm-clear": "Allarme rientrato",
  "cycle-start": "Inizio ciclo",
  "cycle-end": "Fine ciclo",
};
const eventTone: Record<JobEvent["type"], string> = {
  run: "bg-brand-500",
  stop: "bg-slate-400",
  alarm: "bg-red-600",
  "alarm-clear": "bg-amber-400",
  "cycle-start": "bg-blue-500",
  "cycle-end": "bg-blue-500",
};

function LiveBadge({ job }: { job: JobSummary }) {
  if (!job.live) return null;
  
  const statoColor = job.stato === "in corso" 
    ? "bg-brand-100 text-brand-700"
    : job.stato === "finished"
    ? "bg-green-100 text-green-700"
    : "bg-red-100 text-red-700";
    
  const statoText = job.stato === "in corso"
    ? "IN CORSO"
    : job.stato === "finished"
    ? "COMPLETATO"
    : "FERMO";
  
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statoColor}`}>
      <span
        className={`w-2 h-2 rounded-full ${
          job.currentAlarm ? "bg-red-600" : job.running ? "bg-brand-500" : "bg-slate-400"
        } ${job.running ? "animate-pulse" : ""}`}
      />
      {job.currentAlarm ? `ALLARME #${job.currentAlarm}` : statoText}
    </span>
  );
}

function Stat({
  title,
  value,
  sub,
  highlight = false,
  tone,
}: {
  title: string;
  value: string;
  sub?: string;
  highlight?: boolean;
  tone?: "alarm";
}) {
  return (
    <div
      className={`px-4 py-3 rounded-xl border shadow-sm ${
        highlight
          ? "bg-brand-500 border-brand-500 text-white"
          : tone === "alarm"
            ? "bg-red-50 border-red-200"
            : "bg-white border-line"
      }`}
    >
      <p className={`text-[11px] uppercase tracking-wide font-semibold ${highlight ? "text-white/80" : "text-muted"}`}>
        {title}
      </p>
      <p className="mt-0.5 text-xl font-extrabold font-mono leading-tight">{value}</p>
      {sub && <p className={`text-xs mt-0.5 ${highlight ? "text-white/80" : "text-muted"}`}>{sub}</p>}
    </div>
  );
}

function EditJobDialog({
  job,
  existing,
  onClose,
  onSave,
}: {
  job: JobSummary;
  existing: string[];
  onClose: () => void;
  onSave: (changes: { newLavorazione?: string; ordine?: string; qtaRichiesta?: string | number; stato?: "in corso" | "finished" | "stopped" }) => Promise<void>;
}) {
  const [name, setName] = useState(job.Lavorazione);
  const [ordine, setOrdine] = useState(job.ordine);
  const [qtaRichiesta, setQtaRichiesta] = useState(String(job.qtaRichiesta));
  const [stato, setStato] = useState<"in corso" | "finished" | "stopped">(job.stato);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();
  const merges = trimmed !== job.Lavorazione && existing.includes(trimmed);
  const field = "w-full bg-white border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-canvas disabled:text-muted";
  
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmed) return setError("Il nome della Lavorazione non può essere vuoto.");
    if (merges && !window.confirm(`La Lavorazione "${trimmed}" esiste già: i dati verranno uniti. Continuare?`)) return;
    setBusy(true);
    try {
      await onSave({ 
        newLavorazione: trimmed !== job.Lavorazione ? trimmed : undefined,
        ordine: ordine !== job.ordine ? ordine : undefined,
        qtaRichiesta: qtaRichiesta !== String(job.qtaRichiesta) ? Number(qtaRichiesta) || qtaRichiesta : undefined,
        stato: stato !== job.stato ? stato : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs" onClick={onClose}>
      <form
        onSubmit={(event) => void submit(event)}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md bg-white rounded-xl border border-line shadow-xl p-5 flex flex-col gap-3"
      >
        <h3 className="text-base font-bold">Modifica Lavorazione</h3>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Lavorazione
          <input className={field} value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Numero Ordine
          <input className={field} value={ordine} maxLength={64} onChange={(e) => setOrdine(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Quantità Richiesta
          <input className={field} type="number" value={qtaRichiesta} onChange={(e) => setQtaRichiesta(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Stato
          <select className={field} value={stato} onChange={(e) => setStato(e.target.value as "in corso" | "finished" | "stopped")}>
            <option value="in corso">In Corso</option>
            <option value="finished">Completato</option>
            <option value="stopped">Fermo</option>
          </select>
        </label>
        {merges && <p className="text-xs text-amber-700">Esiste già una Lavorazione con questo nome: i dati saranno uniti.</p>}
        {error && <p className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:bg-canvas cursor-pointer">
            Annulla
          </button>
          <button type="submit" disabled={busy} className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-60 cursor-pointer">
            Salva
          </button>
        </div>
      </form>
    </div>
  );
}

function PasswordDialog({
  title,
  message,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await onConfirm(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs" onClick={onClose}>
      <form
        onSubmit={(event) => void submit(event)}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm bg-white rounded-xl border border-line shadow-xl p-5 flex flex-col gap-3"
      >
        <h3 className="text-base font-bold">{title}</h3>
        <p className="text-sm text-muted">{message}</p>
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
          className="w-full bg-white border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
        />
        {error && <p className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:bg-canvas cursor-pointer">
            Annulla
          </button>
          <button type="submit" disabled={busy || !password} className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer">
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

export function JobsPanel({ dataApi, machineName }: { dataApi: string; machineName: string }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const { result, error, deleteJob, resetJob, editJob, toggleCycleProduction } = useJobs(dataApi, search, selected);
  const [editing, setEditing] = useState<JobSummary | null>(null);
  const [protectedAction, setProtectedAction] = useState<{ kind: "delete" | "reset"; job: JobSummary } | null>(null);
  const { timeline } = useTimeline(dataApi, NO_FILTER);
  console.log(result)
  const passwordDialog = protectedAction && (
    <PasswordDialog
      key={`${protectedAction.kind}-${protectedAction.job.Lavorazione}`}
      title={protectedAction.kind === "delete" ? "Elimina Lavorazione" : "Azzera valori"}
      message={
        protectedAction.kind === "delete"
          ? `La Lavorazione "${label(protectedAction.job)}" e tutti i suoi dati verranno eliminati. Inserire la password.`
          : `I valori registrati per "${label(protectedAction.job)}" verranno azzerati; la Lavorazione resta. Inserire la password.`
      }
      confirmLabel={protectedAction.kind === "delete" ? "Elimina" : "Azzera"}
      onClose={() => setProtectedAction(null)}
      onConfirm={async (password) => {
        const { kind, job } = protectedAction;
        if (kind === "delete") {
          await deleteJob(job.Lavorazione, password);
          if (selected === job.Lavorazione) setSelected(null);
        } else {
          await resetJob(job.Lavorazione, password);
        }
        setProtectedAction(null);
      }}
    />
  );

  const dialog = (
    <>
      {passwordDialog}
      {editing && (
        <EditJobDialog
          key={editing.Lavorazione}
          job={editing}
          existing={(result?.jobs ?? []).map((job) => job.Lavorazione)}
          onClose={() => setEditing(null)}
          onSave={async (changes) => {
            await editJob(editing.Lavorazione, changes);
            if (changes.newLavorazione && selected === editing.Lavorazione) setSelected(changes.newLavorazione);
            setEditing(null);
          }}
        />
      )}
    </>
  );

  if (selected !== null) {
    const detail = result?.detail;
    const summary = detail?.summary;
    const jobStates = (timeline?.states ?? []).filter((seg) => seg.job === selected);
    console.log("Cycles from API:", detail?.cycles);
    return (
      <section className="flex flex-col gap-4">
      {dialog}
        <button
          type="button"
          onClick={() => setSelected(null)}
          className="self-start flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-brand-600 cursor-pointer pt-1"
        >
          <ArrowLeft size={16} /> Tutte le Lavorazioni
        </button>

        {error && <p className="text-sm text-red-700">{error}</p>}
        {!summary || !detail ? (
          <p className="text-sm text-muted">Caricamento…</p>
        ) : (
          <>
            {(() => {
              const prodCount = detail.cycles.filter(c => c.isProduction !== false).length;
              const target = typeof summary.qtaRichiesta === "string" ? parseInt(summary.qtaRichiesta) : summary.qtaRichiesta;
              return prodCount > target && target > 0 ? (
                <div className="bg-red-50 border border-red-300 rounded-lg p-3 flex items-start gap-2">
                  <span className="text-red-600 font-bold">⚠</span>
                  <div>
                    <p className="text-sm font-semibold text-red-700">Produzione eccede il target</p>
                    <p className="text-xs text-red-600">{prodCount} cicli _ {target} richiesti</p>
                  </div>
                </div>
              ) : null;
            })()}
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-3">
                  <h2 className="text-xl font-bold">{label(summary)}</h2>
                  <LiveBadge job={summary} />
                </div>
                <p className="text-sm text-muted mt-0.5">
                  {summary.ordine ? `Ordine ${summary.ordine} · ` : ""}
                  dal {fmtDate(summary.firstSeen)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void downloadJobPdf({ summary, cycles: detail.cycles, events: detail.events, states: jobStates }, machineName)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer shadow-xs"
                >
                  <FileDown size={15} /> PDF
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(summary)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer shadow-xs"
                >
                  <Pencil size={15} /> Modifica
                </button>
                <button
                  type="button"
                  onClick={() => setProtectedAction({ kind: "reset", job: summary })}
                  title="Azzera i valori registrati (la Lavorazione resta)"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:text-red-600 hover:bg-red-50 cursor-pointer shadow-xs"
                >
                  <RotateCcw size={15} /> Azzera
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {(() => {
                const prodCount = detail.cycles.filter(c => c.isProduction !== false).length;
                const target = typeof summary.qtaRichiesta === "string" ? parseInt(summary.qtaRichiesta) : summary.qtaRichiesta;
                return <Stat highlight title="Produzione" value={`${prodCount}/${target}`} sub="prodotti / richiesti" />;
              })()}
              <Stat
                title="Allarmi"
                value={fmtNumber(summary.alarms)}
                sub={summary.alarmMs ? `in allarme per ${formatDuration(summary.alarmMs)}` : ""}
                tone={summary.currentAlarm ? "alarm" : undefined}
              />
              <Stat title="Cicli completati" value={fmtNumber(summary.cycles)} />
              <Stat title="Ciclo medio" value={formatDuration(summary.avgCycleMs)} />
            </div>
            <div className="flex flex-col gap-3 h-[calc(100vh-27rem)] min-h-[260px] pb-2">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 flex-[3] min-h-0">
              <div className="lg:col-span-3 min-h-0 flex flex-col bg-white rounded-xl border border-line shadow-sm p-6">
                <h3 className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-muted mb-2">
                  Cicli (inizio ciclo → stop macchina)
                </h3>
                {detail.cycles.length ? (
                  <div className="min-h-0 flex-1 overflow-y-auto pr-3 custom-scrollbar">
                  <table className="w-full text-sm font-mono">
                    <thead className="sticky top-0 bg-white shadow-xs">
                      <tr className="text-left text-[11px] text-muted">
                        <th className="py-2 px-1 font-semibold">Inizio</th>
                        <th className="py-2 px-1 font-semibold">Fine</th>
                        <th className="py-2 px-1 text-right font-semibold">Durata</th>
                        <th className="py-2 px-1 text-center font-semibold">Produzione</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {detail.cycles.map((cycle) => {
                        console.log("Cycle object:", cycle);
                        const isProd = cycle.isProduction !== false;
                        return (
                        <tr
                          key={cycle.start}
                          className={`hover:bg-brand-50/50 ${cycle.live ? "bg-brand-50" : ""}`}
                        >
                          <td className="py-2 px-1">{fmtDate(cycle.start)}</td>
                          <td className="py-2 px-1">
                            {cycle.live ? (
                              <span className="inline-flex items-center gap-1.5 text-brand-700 font-sans font-bold text-xs">
                                <span className="w-2 h-2 rounded-full bg-brand-500 animate-pulse" /> in corso
                              </span>
                            ) : (
                              fmtClock(cycle.end)
                            )}
                          </td>
                          <td className="py-2 px-1 text-right font-bold">{formatDuration(cycle.durationMs)}</td>
                          <td className="py-2 px-1 text-center">
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                console.log("Button clicked for cycle:", { Lavorazione: summary.Lavorazione, cycleStart: cycle.start, currentIsProduction: isProd, willSend: !isProd });
                                try {
                                  await toggleCycleProduction(summary.Lavorazione, cycle.start, !isProd);
                                } catch (err) {
                                  console.error("Toggle production failed:", err);
                                  alert(`Errore: ${err instanceof Error ? err.message : "Non riuscito a aggiornare"}`);
                                }
                              }}
                              className={`px-2 py-0.5 rounded text-xs font-semibold transition cursor-pointer border ${
                                isProd
                                  ? "bg-green-100 text-green-700 border-green-300 hover:bg-green-200"
                                  : "bg-red-100 text-red-700 border-red-300 hover:bg-red-200"
                              }`}
                              title={isProd ? "Clicca per escludere dalla produzione" : "Clicca per includere nella produzione"}
                            >
                              {isProd ? "✓ Produzione" : "✗ No Prod"}
                            </button>
                          </td>
                        </tr>
                      );
                      })}
                    </tbody>
                  </table>
                  </div>
                ) : (
                  <p className="text-sm text-muted">Nessun ciclo registrato per questa Lavorazione.</p>
                )}
              </div>

              <div className="lg:col-span-2 min-h-0 flex flex-col bg-white rounded-xl border border-line shadow-sm p-6">
                <h3 className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-muted mb-2">
                  Attività macchina (live)
                </h3>
                {detail.events.length ? (
                  <ul className="min-h-0 flex-1 overflow-y-auto text-sm divide-y divide-line pr-3 custom-scrollbar">
                    {detail.events.map((event) => (
                      <li key={`${event.t}-${event.type}`} className="flex items-center gap-2 py-2 px-1">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${eventTone[event.type]}`} />
                        <span className="font-mono text-xs text-muted shrink-0">{fmtClock(event.t)}</span>
                        <span className="font-medium">
                          {eventText[event.type]}
                          {event.code ? ` #${event.code}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">Nessuna attività registrata.</p>
                )}
              </div>
            </div>
            <div className="flex-[2] min-h-0 flex flex-col bg-white rounded-xl border border-line shadow-sm p-4">
              <div className="shrink-0 flex items-center gap-4 mb-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wide text-muted whitespace-nowrap">
                  Lavoro per Lavorazione
                </h3>
              </div>
              <div className="min-h-0 flex-1">
                {jobStates.length ? (
                  <MachineStateChart states={jobStates} />
                ) : (
                  <p className="text-sm text-muted">Nessun dato di stato per questa Lavorazione.</p>
                )}
              </div>
            </div>
            </div>
          </>
        )}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      {dialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center shadow-xs">
            <ClipboardList size={18} />
          </span>
          <div>
            <h2 className="text-base font-bold leading-tight">Lavorazioni</h2>
            <p className="text-xs text-muted">
              Tempo macchina attiva e cicli per Lavorazione
              {result ? ` · ${result.totalJobs} totali` : ""}
            </p>
          </div>
        </div>

        <div className="relative w-full sm:w-80">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            aria-label="Cerca Lavorazione"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cerca Lavorazione o ordine..."
            className="w-full bg-white border border-line rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 shadow-xs"
          />
        </div>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {!result ? (
        <p className="text-sm text-muted">Caricamento…</p>
      ) : result.jobs.length === 0 ? (
        <div className="bg-white rounded-xl border border-line p-8 text-center text-sm text-muted shadow-xs">
          {search
            ? "Nessuna Lavorazione corrisponde alla ricerca."
            : "Nessun dato registrato. Le Lavorazioni compaiono qui appena la macchina lavora."}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-line shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted border-b border-line bg-canvas/50">
                <th className="px-4 py-3 font-semibold">Lavorazione</th>
                <th className="px-3 py-3 font-semibold">Ordine</th>
                <th className="px-3 py-3 text-right font-semibold">Produzione</th>
                <th className="px-3 py-3 text-center font-semibold">Stato</th>
                <th className="px-3 py-3 text-right font-semibold">Tempo attivo</th>
                <th className="px-3 py-3 text-right font-semibold">Ultima attività</th>
                <th className="px-2 py-3 w-20" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.jobs.map((job) => (
                <tr
                  key={job.Lavorazione}
                  onClick={() => setSelected(job.Lavorazione)}
                  className="hover:bg-brand-50/60 cursor-pointer transition-colors"
                >
                  <td className="px-4 py-3 font-bold text-ink">
                    <span className="inline-flex items-center gap-2">
                      {label(job)}
                      <LiveBadge job={job} />
                    </span>
                  </td>
                  <td className="px-3 py-3 font-mono">{job.ordine || "—"}</td>
                  <td className="px-3 py-3 text-right font-mono font-bold">
                    <span className="text-brand-700">{job.qtaProdotta || job.cycles || 0}</span>
                    <span className="text-muted">/</span>
                    <span>{job.qtaRichiesta || job.cycles || 0}</span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ${
                      job.stato === "in corso"
                        ? "bg-blue-100 text-blue-700"
                        : job.stato === "finished"
                        ? "bg-green-100 text-green-700"
                        : "bg-red-100 text-red-700"
                    }`}>
                      {parseInt(String(job.qtaRichiesta), 10) > 0 && job.cycles > parseInt(String(job.qtaRichiesta), 10) && <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />}
                      {job.stato === "in corso" ? "📌 In Corso" : job.stato === "finished" ? "✓ Finito" : "⏹ Fermo"}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right font-mono font-bold text-brand-700">
                    {formatDuration(job.workMs)}
                  </td>
                  <td className="px-3 py-3 text-right text-muted">{fmtDate(job.lastSeen)}</td>
                  <td className="px-2 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      title="Modifica Lavorazione"
                      aria-label={`Modifica ${label(job)}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setEditing(job);
                      }}
                      className="p-1.5 rounded-md text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      title="Elimina Lavorazione"
                      aria-label={`Elimina ${label(job)}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setProtectedAction({ kind: "delete", job });
                      }}
                      className="p-1.5 rounded-md text-muted hover:text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}