import { useState } from "react";
import { ArrowLeft, ClipboardList, Pencil, RotateCcw, Search, Trash2 } from "lucide-react";
import { useJobs } from "../hooks/useJobs";
import { useTimeline } from "../hooks/useTimeline";
import { RangePicker, StateLineChart } from "./AnalysisPanel";
import type { JobEvent, JobSummary } from "../types/types";

const NO_JOB = "Senza commessa";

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
const label = (job: JobSummary) => job.commessa || NO_JOB;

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
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold ${
        job.currentAlarm ? "bg-red-100 text-red-700" : job.running ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600"
      }`}
    >
      <span
        className={`w-2 h-2 rounded-full ${
          job.currentAlarm ? "bg-red-600" : job.running ? "bg-brand-500" : "bg-slate-400"
        } ${job.running ? "animate-pulse" : ""}`}
      />
      {job.currentAlarm ? `ALLARME #${job.currentAlarm}` : job.running ? "IN LAVORO" : "FERMA"}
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
  onSave: (changes: { newCommessa: string; ordine: string; qta: string }) => Promise<void>;
}) {
  const [name, setName] = useState(job.commessa);
  const [ordine, setOrdine] = useState(job.ordine);
  const [qta, setQta] = useState(job.qtaRichiesta);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();
  const merges = trimmed !== job.commessa && existing.includes(trimmed);
  const field = "w-full bg-white border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-canvas disabled:text-muted";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmed) return setError("Il nome della commessa non può essere vuoto.");
    if (merges && !window.confirm(`La commessa "${trimmed}" esiste già: i dati verranno uniti. Continuare?`)) return;
    setBusy(true);
    try {
      await onSave({ newCommessa: trimmed, ordine, qta });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form
        onSubmit={(event) => void submit(event)}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md bg-white rounded-xl border border-line shadow-xl p-5 flex flex-col gap-3"
      >
        <h3 className="text-base font-bold">Modifica commessa</h3>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Commessa
          <input className={field} value={name} maxLength={64} disabled={job.live} onChange={(e) => setName(e.target.value)} />
          {job.live && <span className="font-normal">Caricata sulla macchina: il nome non è modificabile.</span>}
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Ordine
          <input className={field} value={ordine} maxLength={64} onChange={(e) => setOrdine(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Quantità richiesta
          <input className={field} value={qta} maxLength={32} onChange={(e) => setQta(e.target.value)} />
        </label>
        {merges && <p className="text-xs text-amber-700">Esiste già una commessa con questo nome: i dati saranno uniti.</p>}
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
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

export function JobsPanel() {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const { result, error, deleteJob, resetJob, editJob } = useJobs(search, selected);
  const [editing, setEditing] = useState<JobSummary | null>(null);
  const [protectedAction, setProtectedAction] = useState<{ kind: "delete" | "reset"; job: JobSummary } | null>(null);
  const [range, setRange] = useState<{ from: number | null; to: number | null }>({ from: null, to: null });
  const { timeline } = useTimeline({ from: null, to: null });

  const passwordDialog = protectedAction && (
    <PasswordDialog
      key={`${protectedAction.kind}-${protectedAction.job.commessa}`}
      title={protectedAction.kind === "delete" ? "Elimina commessa" : "Azzera valori"}
      message={
        protectedAction.kind === "delete"
          ? `La commessa "${label(protectedAction.job)}" e tutti i suoi dati verranno eliminati. Inserire la password.`
          : `I valori registrati per "${label(protectedAction.job)}" verranno azzerati; la commessa resta. Inserire la password.`
      }
      confirmLabel={protectedAction.kind === "delete" ? "Elimina" : "Azzera"}
      onClose={() => setProtectedAction(null)}
      onConfirm={async (password) => {
        const { kind, job } = protectedAction;
        if (kind === "delete") {
          await deleteJob(job.commessa, password);
          if (selected === job.commessa) setSelected(null);
        } else {
          await resetJob(job.commessa, password);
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
          key={editing.commessa}
          job={editing}
          existing={(result?.jobs ?? []).map((job) => job.commessa)}
          onClose={() => setEditing(null)}
          onSave={async (changes) => {
            await editJob(editing.commessa, changes);
            if (selected === editing.commessa) setSelected(changes.newCommessa);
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
    const jobSpan = jobStates.length
      ? { min: jobStates[0].from, max: Math.max(jobStates[jobStates.length - 1].to, jobStates[0].from + 60_000) }
      : null;
    const jobStart = jobSpan ? Math.max(jobSpan.min, range.from ?? jobSpan.min) : 0;
    const jobEnd = jobSpan ? Math.min(jobSpan.max, range.to ?? jobSpan.max) : 0;
    const visibleStates = jobStates
      .filter((seg) => seg.to > jobStart && seg.from < jobEnd)
      .map((seg) => ({ ...seg, from: Math.max(seg.from, jobStart), to: Math.min(seg.to, jobEnd) }));
    return (
      <section className="flex flex-col gap-3">
      {dialog}
        <button
          type="button"
          onClick={() => {
            setSelected(null);
            setRange({ from: null, to: null });
          }}
          className="self-start flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-brand-600 cursor-pointer"
        >
          <ArrowLeft size={16} /> Tutte le commesse
        </button>

        {error && <p className="text-sm text-red-700">{error}</p>}
        {!summary || !detail ? (
          <p className="text-sm text-muted">Caricamento…</p>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-3">
                  <h2 className="text-xl font-bold">{label(summary)}</h2>
                  <LiveBadge job={summary} />
                </div>
                <p className="text-sm text-muted">
                  {summary.ordine ? `Ordine ${summary.ordine} · ` : ""}
                  {summary.qtaRichiesta ? `Quantità richiesta ${summary.qtaRichiesta} · ` : ""}
                  dal {fmtDate(summary.firstSeen)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(summary)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer"
                >
                  <Pencil size={15} /> Modifica
                </button>
                <button
                  type="button"
                  onClick={() => setProtectedAction({ kind: "reset", job: summary })}
                  title="Azzera i valori registrati (la commessa resta)"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <RotateCcw size={15} /> Azzera
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Stat highlight title="Tempo macchina attiva" value={formatDuration(summary.workMs)} />
              <Stat
                title="Allarmi"
                value={fmtNumber(summary.alarms)}
                sub={summary.alarmMs ? `in allarme per ${formatDuration(summary.alarmMs)}` : "nessun tempo in allarme"}
                tone={summary.currentAlarm ? "alarm" : undefined}
              />
              <Stat title="Cicli completati" value={fmtNumber(summary.cycles)} />
              <Stat title="Ciclo medio" value={formatDuration(summary.avgCycleMs)} />
            </div>
            <div className="flex flex-col gap-3 h-[calc(100vh-27rem)] min-h-[240px]">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 flex-[3] min-h-0">
              <div className="lg:col-span-3 min-h-0 flex flex-col bg-white rounded-xl border border-line shadow-sm p-3">
                <h3 className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-muted mb-1.5">
                  Cicli (inizio ciclo → fine ciclo)
                </h3>
                {detail.cycles.length ? (
                  <div className="min-h-0 flex-1 overflow-y-auto">
                  <table className="w-full text-sm font-mono">
                    <thead className="sticky top-0 bg-white">
                      <tr className="text-left text-[11px] text-muted">
                        <th className="py-1 font-semibold">Inizio</th>
                        <th className="py-1 font-semibold">Fine</th>
                        <th className="py-1 text-right font-semibold">Durata</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.cycles.map((cycle) => (
                        <tr
                          key={cycle.start}
                          className={`border-t border-line ${cycle.live ? "bg-brand-50" : ""}`}
                        >
                          <td className="py-1.5">{fmtDate(cycle.start)}</td>
                          <td>
                            {cycle.live ? (
                              <span className="inline-flex items-center gap-1.5 text-brand-700 font-sans font-bold text-xs">
                                <span className="w-2 h-2 rounded-full bg-brand-500 animate-pulse" /> in corso
                              </span>
                            ) : (
                              fmtClock(cycle.end)
                            )}
                          </td>
                          <td className="text-right font-bold">{formatDuration(cycle.durationMs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                ) : (
                  <p className="text-sm text-muted">Nessun ciclo registrato per questa commessa.</p>
                )}
              </div>

              <div className="lg:col-span-2 min-h-0 flex flex-col bg-white rounded-xl border border-line shadow-sm p-3">
                <h3 className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-muted mb-1.5">
                  Attività macchina (live)
                </h3>
                {detail.events.length ? (
                  <ul className="min-h-0 flex-1 overflow-y-auto text-sm divide-y divide-line">
                    {detail.events.map((event) => (
                      <li key={`${event.t}-${event.type}`} className="flex items-center gap-2 py-1.5">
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
            <div className="flex-[2] min-h-0 flex flex-col bg-white rounded-xl border border-line shadow-sm p-3">
              <div className="shrink-0 flex items-center gap-4 mb-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wide text-muted whitespace-nowrap">
                  Lavoro per commessa
                </h3>
                {jobSpan && (
                  <RangePicker
                    min={jobSpan.min}
                    max={jobSpan.max}
                    start={jobStart}
                    end={jobEnd}
                    live={summary.live && range.to === null}
                    onStart={(v) => setRange((r) => ({ ...r, from: Math.min(v, jobEnd - 5000) }))}
                    onEnd={(v) => setRange((r) => ({ ...r, to: v >= jobSpan.max - 2000 ? null : Math.max(v, jobStart + 5000) }))}
                    onReset={range.from !== null || range.to !== null ? () => setRange({ from: null, to: null }) : undefined}
                  />
                )}
              </div>
              <div className="min-h-0 flex-1">
                {jobSpan ? (
                  <StateLineChart states={visibleStates} start={jobStart} end={jobEnd} />
                ) : (
                  <p className="text-sm text-muted">Nessun dato di stato per questa commessa.</p>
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
    <section className="flex flex-col gap-3">
      {dialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center">
            <ClipboardList size={18} />
          </span>
          <div>
            <h2 className="text-base font-bold leading-tight">Commesse</h2>
            <p className="text-xs text-muted">
              Tempo macchina attiva e cicli per commessa
              {result ? ` · ${result.totalJobs} totali` : ""}
            </p>
          </div>
        </div>

        <div className="relative w-full sm:w-80">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            aria-label="Cerca commessa"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cerca commessa o ordine..."
            className="w-full bg-white border border-line rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
          />
        </div>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {!result ? (
        <p className="text-sm text-muted">Caricamento…</p>
      ) : result.jobs.length === 0 ? (
        <div className="bg-white rounded-xl border border-line p-8 text-center text-sm text-muted">
          {search
            ? "Nessuna commessa corrisponde alla ricerca."
            : "Nessun dato registrato. Le commesse compaiono qui appena la macchina lavora."}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-line shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted border-b border-line">
                <th className="px-4 py-2 font-semibold">Commessa</th>
                <th className="px-3 py-2 font-semibold">Ordine</th>
                <th className="px-3 py-2 text-right font-semibold">Cicli</th>
                <th className="px-3 py-2 text-right font-semibold">Tempo attivo</th>
                <th className="px-3 py-2 text-right font-semibold">Ciclo medio</th>
                <th className="px-3 py-2 text-right font-semibold">Ultima attività</th>
                <th className="px-2 py-2 w-20" />
              </tr>
            </thead>
            <tbody>
              {result.jobs.map((job) => (
                <tr
                  key={job.commessa}
                  onClick={() => setSelected(job.commessa)}
                  className="border-b border-line last:border-0 hover:bg-brand-50 cursor-pointer"
                >
                  <td className="px-4 py-2 font-bold text-ink">
                    <span className="inline-flex items-center gap-2">
                      {label(job)}
                      <LiveBadge job={job} />
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono">{job.ordine || "—"}</td>
                  <td className="px-3 py-2 text-right font-mono">{fmtNumber(job.cycles)}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-brand-700">
                    {formatDuration(job.workMs)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{formatDuration(job.avgCycleMs)}</td>
                  <td className="px-3 py-2 text-right text-muted">{fmtDate(job.lastSeen)}</td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      title="Modifica commessa"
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
                      title="Elimina commessa"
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
