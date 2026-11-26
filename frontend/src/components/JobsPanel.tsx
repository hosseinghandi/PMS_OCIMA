import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronDown, ChevronUp, ClipboardList, FileDown, Inbox, ListOrdered, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { AddJobDialog, type AddJobValues } from "./AddJobDialog";
import { QueueOrderDialog } from "./QueueOrderDialog";
import { downloadJobPdf } from "../lib/jobReport";
import { useJobs, isExcess } from "../hooks/useJobs";
import { useCanEdit } from "../lib/auth";
import { useTimeline } from "../hooks/useTimeline";
import { PieChart } from "./PieChart";
import { stateColors, statePieSlices } from "../lib/machineStatePie";
import { formatDuration } from "../lib/duration";
import type { CycleMerge, JobCycle, JobEvent, JobSummary } from "../types/types";

const NO_FILTER = { from: null, to: null };
const NO_JOB = "Senza Lavorazione";

const fmtNumber = (value: number) => value.toLocaleString("it-IT");
const fmtDate = (t: number) => new Date(t).toLocaleString("it-IT");
const fmtClock = (t: number) => new Date(t).toLocaleTimeString("it-IT");
const fmtActivityDate = (t: number) => new Date(t).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" });
const label = (job: JobSummary) => job.Lavorazione || NO_JOB;

const eventText: Record<JobEvent["type"], string> = {
  run: "Macchina in RUN",
  stop: "Macchina in STOP",
  wait: "Macchina in WAIT",
  "wait-end": "Fine WAIT",
  alarm: "Allarme",
  "alarm-clear": "Allarme rientrato",
  "cycle-start": "Inizio ciclo",
  "cycle-end": "Fine ciclo",
};
const eventTone: Record<JobEvent["type"], string> = {
  run: "bg-brand-500",
  stop: "bg-slate-400",
  wait: "bg-amber-500",
  "wait-end": "bg-amber-400",
  alarm: "bg-red-600",
  "alarm-clear": "bg-amber-400",
  "cycle-start": "bg-blue-500",
  "cycle-end": "bg-blue-500",
};

function ActivityList({ events, cycles }: { events: JobEvent[]; cycles: JobCycle[] }) {
  const preparation = new Set(cycles.filter((cycle) => cycle.isPreparation).map((cycle) => cycle.start));
  const groups: { cycleStart?: number; events: JobEvent[] }[] = [];
  for (const event of events) {
    const last = groups[groups.length - 1];
    if (event.cycleStart !== undefined && last?.cycleStart === event.cycleStart) {
      last.events.push(event);
    } else {
      groups.push({ cycleStart: event.cycleStart, events: [event] });
    }
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto text-sm pr-3 custom-scrollbar">
      {groups.map((group, index) => {
        const cycleTone =
          group.cycleStart === undefined
            ? ""
            : preparation.has(group.cycleStart)
              ? "bg-orange-500/10"
              : group.events.some((event) => event.type === "cycle-end")
                ? "bg-green-500/10"
                : "";
        return (
          <ul
            key={`${group.cycleStart ?? "event"}-${index}`}
            className={`${cycleTone} ${group.cycleStart !== undefined ? "border-1 border-gray-300 rounded-lg px-2 mb-2" : ""} divide-y divide-line`}
            aria-label={group.cycleStart !== undefined ? `Ciclo iniziato alle ${fmtClock(group.cycleStart)}` : undefined}
          >
            {group.events.map((event, eventIndex) => (
              <li key={`${event.t}-${event.type}-${eventIndex}`} className="flex items-center gap-2 py-2 px-1">
                <span className={`w-2 h-2 rounded-full shrink-0 ${eventTone[event.type]}`} />
                <span className="font-mono text-xs text-muted shrink-0">{fmtActivityDate(event.t)} {fmtClock(event.t)}</span>
                <span className="font-medium">{eventText[event.type]}{event.code ? ` #${event.code}` : ""}</span>
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}

function PreparationCondition({
  summary,
  canEdit,
  onSave,
}: {
  summary: JobSummary;
  canEdit: boolean;
  onSave: (name: string, minutes: number, enabled: boolean) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(summary.preparationThresholdEnabled);
  const [minutes, setMinutes] = useState(String(summary.preparationThresholdMinutes));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (value: number, nextEnabled: boolean) => {
    setBusy(true);
    setError("");
    try {
      await onSave(summary.Lavorazione, value, nextEnabled);
      setEnabled(nextEnabled);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Salvataggio non riuscito.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="shrink-0 flex flex-wrap items-center gap-2 mb-2 text-xs"
      onSubmit={(event) => {
        event.preventDefault();
        const value = Number(minutes);
        if (!minutes.trim() || !Number.isFinite(value) || value < 0 || value > 360) {
          setError("Inserisci una soglia tra 0 e 360 minuti.");
          return;
        }
        void save(value, enabled);
      }}
    >
      <label className="inline-flex items-center gap-1.5 font-semibold">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!canEdit || busy}
          onChange={(event) => void save(summary.preparationThresholdMinutes, event.target.checked)}
        />
        Usa condizione
      </label>
      <label htmlFor="preparation-threshold">Preparazione se RUN &lt;</label>
      <input
        id="preparation-threshold"
        type="number"
        min="0"
        max="360"
        step="any"
        value={minutes}
        onChange={(event) => setMinutes(event.target.value)}
        disabled={!canEdit || !enabled || busy}
        className="w-16 rounded border border-line px-1.5 py-1 text-right disabled:opacity-50"
      />
      <span>min</span>
      {canEdit && (
        <button
          type="submit"
          disabled={!enabled || busy}
          className="rounded border border-line px-2 py-1 font-semibold hover:bg-canvas disabled:opacity-50"
        >
          {busy ? "…" : "Salva"}
        </button>
      )}
      <span className="basis-full text-muted">I cicli terminati sotto soglia sono preparazione; le relative scelte manuali vengono azzerate.</span>
      {error && <span role="alert" className="text-red-700">{error}</span>}
    </form>
  );
}

function MergeCyclesDialog({ cycles, merges, onClose, onApply }: {
  cycles: JobCycle[];
  merges: CycleMerge[];
  onClose: () => void;
  onApply: (removed: number[][], added: number[][], password: string) => Promise<void>;
}) {
  const [initial] = useState(() => merges);
  const [available] = useState(() => cycles);
  const [draft, setDraft] = useState(() => merges);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<number | null>(null);
  const [review, setReview] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const panel = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const key = (merge: CycleMerge) => [...merge.starts].sort((a, b) => a - b).join(",");
  const initialKeys = new Set(initial.map(key));
  const draftKeys = new Set(draft.map(key));
  const removed = initial.filter((merge) => !draftKeys.has(key(merge)));
  const added = draft.filter((merge) => !initialKeys.has(key(merge)));
  const dirty = removed.length > 0 || added.length > 0;
  const groupFor = new Map<number, number>();
  draft.forEach((merge, index) => merge.starts.forEach((start) => groupFor.set(start, index)));
  const byStart = new Map(available.map((cycle) => [cycle.start, cycle]));
  const missing = editing === null ? [] : draft[editing].starts.filter((start) => !byStart.has(start));
  const requestClose = () => {
    if (busyRef.current) return;
    if ((dirty || picked.size > 0 || editing !== null) && !window.confirm("Scartare le modifiche non applicate?")) return;
    onClose();
  };
  const closeOnEscape = useEffectEvent(requestClose);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeOnEscape();
      } else if (event.key === "Tab" && panel.current) {
        const nodes = [...panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])')];
        if (!nodes.length) return;
        if (event.shiftKey && (document.activeElement === nodes[0] || document.activeElement === panel.current)) {
          event.preventDefault();
          nodes[nodes.length - 1].focus();
        } else if (!event.shiftKey && document.activeElement === nodes[nodes.length - 1]) {
          event.preventDefault();
          nodes[0].focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previous?.focus();
    };
  }, []);

  const stage = () => {
    const base = editing === null ? undefined : draft[editing];
    let productionCycles = base?.productionCycles ?? 0;
    let durationMs = base?.durationMs ?? 0;
    const before = new Set(base?.starts ?? []);
    for (const cycle of available) {
      if (cycle.isProduction === false || cycle.live) continue;
      if (before.has(cycle.start) && !picked.has(cycle.start)) {
        productionCycles--;
        durationMs -= cycle.durationMs;
      } else if (!before.has(cycle.start) && picked.has(cycle.start)) {
        productionCycles++;
        durationMs += cycle.durationMs;
      }
    }
    const group: CycleMerge = { starts: [...picked].sort((a, b) => a - b), productionCycles, durationMs, productionEnd: null };
    setDraft((current) => editing === null ? [...current, group] : current.map((item, index) => index === editing ? group : item));
    setPicked(new Set());
    setEditing(null);
  };

  const submit = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await onApply(removed.map((group) => group.starts), added.map((group) => group.starts), password);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Salvataggio non riuscito.");
      busyRef.current = false;
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
      <form ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}
        onSubmit={(event) => { event.preventDefault(); if (review && password && !busy) void submit(); }}
        className="w-full max-w-xl max-h-[85vh] bg-white rounded-xl border border-line shadow-xl flex flex-col outline-none">
        <div className="p-5 border-b border-line">
          <h3 id={titleId} className="text-base font-bold">Unisci cicli in un pezzo</h3>
          <p className="text-xs text-muted mt-1">
            Le modifiche restano in questa finestra fino alla conferma con password. Il conteggio può cambiare lo stato e la coda della Lavorazione.
          </p>
        </div>
        <div className="overflow-y-auto p-5 space-y-3">
          {review ? <>
            <h4 className="text-sm font-bold">Riepilogo modifiche</h4>
            {removed.map((merge) => <div key={`removed-${key(merge)}`} className="text-xs rounded-lg border border-line p-2">
              <strong>Gruppo da separare</strong> · {merge.starts.length} cicli · RUN produzione {formatDuration(merge.durationMs)}
              <p className="mt-1 break-words">{merge.starts.map(fmtDate).join(" · ")}</p>
            </div>)}
            {added.map((merge) => <div key={`added-${key(merge)}`} className="text-xs rounded-lg border border-line p-2">
              <strong>Gruppo da creare</strong> · {merge.starts.length} cicli · RUN produzione {formatDuration(merge.durationMs)}
              <p className="mt-1 break-words">{merge.starts.map(fmtDate).join(" · ")}</p>
            </div>)}
            <p className="text-xs text-muted">I tempi e la classificazione mostrati sono quelli all'apertura della finestra.</p>
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Password di conferma
              <input type="password" autoFocus autoComplete="current-password" value={password}
                onChange={(event) => { setPassword(event.target.value); setError(""); }}
                className="rounded border border-line px-3 py-2 text-sm" />
            </label>
          </> : <>
          {draft.map((merge, index) => (
            <div key={merge.starts[0]} className="flex items-center justify-between gap-2 rounded-lg border border-line p-2 text-xs">
              <span>
                <strong>Gruppo {index + 1}</strong> · {merge.productionCycles}/{merge.starts.length} cicli di produzione · RUN {formatDuration(merge.durationMs)}
              </span>
              <button type="button" disabled={editing !== null || picked.size > 0}
                onClick={() => { setEditing(index); setPicked(new Set(merge.starts)); }}
                className="shrink-0 rounded border border-line px-2 py-1 font-semibold hover:bg-canvas disabled:opacity-40">
                Modifica
              </button>
              <button type="button" disabled={editing !== null || picked.size > 0}
                onClick={() => setDraft((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                className="shrink-0 rounded border border-line px-2 py-1 font-semibold hover:bg-canvas disabled:opacity-40">
                Separa
              </button>
            </div>
          ))}
          {draft.length > 0 && <p className="text-xs text-muted">I cicli di preparazione nel gruppo non contano né aggiungono tempo RUN di produzione.</p>}
          <p className="text-xs text-muted">Sono mostrati al massimo gli ultimi 1000 cicli. Solo i cicli di produzione terminati possono essere aggiunti a un gruppo.</p>
          {editing !== null && <p className="text-xs font-semibold">Modifica gruppo {editing + 1}: seleziona o deseleziona i cicli.</p>}
          <div className="divide-y divide-line border border-line rounded-lg">
            {missing.map((start) => <label key={start} className="flex items-center gap-2 p-2 text-xs text-muted">
              <input type="checkbox" checked disabled /> <span>{fmtDate(start)} · ciclo non più visibile (mantenuto nel gruppo)</span>
            </label>)}
            {available.map((cycle) => {
              const group = groupFor.get(cycle.start);
              const inEditedGroup = editing !== null && group === editing;
              const disabled = group !== undefined && !inEditedGroup || !inEditedGroup && (cycle.live || cycle.isProduction === false);
              return <label key={cycle.start} className={`flex items-center gap-2 p-2 text-xs ${disabled ? "text-muted" : "cursor-pointer"}`}>
                <input type="checkbox" checked={picked.has(cycle.start)} disabled={disabled}
                  onChange={() => setPicked((current) => {
                    const next = new Set(current);
                    if (!next.delete(cycle.start)) next.add(cycle.start);
                    return next;
                  })} />
                <span className="flex-1">{fmtDate(cycle.start)} · RUN {formatDuration(cycle.durationMs)}</span>
                <span>{group !== undefined ? `Gruppo ${group + 1}${cycle.isPreparation ? " · Preparazione" : ""}` : cycle.live ? "In corso" : cycle.isPreparation ? "Preparazione" : "Produzione"}</span>
              </label>;
            })}
          </div>
          {picked.size > 0 && <p className="text-xs font-semibold">{picked.size} cicli selezionati</p>}
          <div className="flex gap-2">
            {(editing !== null || picked.size > 0) && <button type="button" onClick={() => { setEditing(null); setPicked(new Set()); }}
              className="rounded border border-line px-2 py-1 text-xs font-semibold hover:bg-canvas">Annulla selezione</button>}
            <button type="button" disabled={picked.size < 2} onClick={stage}
              className="rounded border border-line px-2 py-1 text-xs font-semibold hover:bg-canvas disabled:opacity-40">
              {editing === null ? "Unisci selezionati" : "Salva modifica gruppo"}
            </button>
          </div>
          </>}
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 p-4 border-t border-line">
          {review ? <>
            <button type="button" disabled={busy} onClick={() => { setReview(false); setPassword(""); setError(""); }}
              className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-line hover:bg-canvas disabled:opacity-40">Indietro</button>
            <button type="submit" disabled={busy || !password} className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-40">
              {busy ? "Salvataggio..." : "Conferma e applica"}
            </button>
          </> : <>
            <button type="button" disabled={busy} onClick={requestClose} className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-line hover:bg-canvas disabled:opacity-40">Chiudi</button>
            <button type="button" disabled={!dirty || picked.size > 0 || editing !== null} onClick={() => setReview(true)}
              className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-40">Applica</button>
          </>}
        </div>
      </form>
    </div>,
    document.body,
  );
}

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
        qtaRichiesta: qtaRichiesta !== String(job.qtaRichiesta) ? qtaRichiesta : undefined,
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
          Numero Commessa
          <input className={field} value={ordine} maxLength={64} onChange={(e) => setOrdine(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Quantità Richiesta
          <input className={field} type="number" min={0} value={qtaRichiesta} onChange={(e) => setQtaRichiesta(e.target.value)} />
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

export function PasswordDialog({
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

export function JobsPanel({
  dataApi,
  machineName,
  addJob,
  initialSelected = null,
  onBack,
  onOpenUnassigned,
}: {
  dataApi: string;
  machineName: string;
  initialSelected?: string | null;
  onBack?: () => void;
  onOpenUnassigned?: () => void;
  addJob?: {
    blockedReason: string | null;
    onAdd: (values: AddJobValues) => Promise<{ success: boolean; message?: string }>;
  };
}) {
  const [addOpen, setAddOpen] = useState(false);
  const canEdit = useCanEdit();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(initialSelected);
  const [chartOpen, setChartOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const {
    result,
    error,
    deleteJob,
    resetJob,
    editJob,
    toggleCycleProduction,
    setPreparationThreshold,
    applyCycleMerges,
    setQueueOrder,
    resetQueueOrder,
  } = useJobs(dataApi, search, selected);
  const assignedJobs = (result?.jobs ?? []).filter((job) => !job.unassigned);
  const unassignedCount = (result?.jobs ?? []).length - assignedJobs.length;
  const [queueOpen, setQueueOpen] = useState(false);
  const queueItems = (result?.jobs ?? [])
    .filter((j) => j.queuePosition > 0)
    .sort((a, b) => a.queuePosition - b.queuePosition)
    .map((j) => ({ name: j.Lavorazione, ordine: j.ordine, produced: j.qtaProdotta, target: String(j.qtaRichiesta || "") }));
  const hasManual = (result?.jobs ?? []).some((j) => j.manual && j.queuePosition > 0);
  const [editing, setEditing] = useState<JobSummary | null>(null);
  const [protectedAction, setProtectedAction] = useState<{ kind: "delete" | "reset"; job: JobSummary } | null>(null);
  const { timeline, error: timelineError } = useTimeline(dataApi, NO_FILTER);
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
    const jobTotals = timeline?.jobs.find((item) => item.job === selected);
    return (
      <section className="flex flex-col gap-4">
      {dialog}
        {timelineError && <p className="text-sm text-red-700">Errore dati di stato: {timelineError}</p>}
        <button
          type="button"
          onClick={() => {
            if (onBack) onBack();
            else setSelected(null);
            setChartOpen(false);
            setMergeOpen(false);
          }}
          className="self-start flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-brand-600 cursor-pointer pt-1"
        >
          <ArrowLeft size={16} /> {onBack ? "Torna all'analisi" : "Tutte le Lavorazioni"}
        </button>

        {error && <p className="text-sm text-red-700">{error}</p>}
        {!summary || !detail ? (
          <p className="text-sm text-muted">{error ? "Dati della Lavorazione non disponibili." : result ? "Lavorazione non disponibile." : "Caricamento…"}</p>
        ) : (
          <>
            {mergeOpen && <MergeCyclesDialog
              cycles={detail.cycles}
              merges={detail.cycleMerges}
              onClose={() => setMergeOpen(false)}
              onApply={(removed, added, password) => applyCycleMerges(summary.Lavorazione, removed, added, password)}
            />}
            {isExcess(summary) && (
              <div className="bg-red-50 border border-red-300 rounded-lg p-3 flex items-start gap-2">
                <span className="text-red-600 font-bold">⚠</span>
                <p className="text-sm font-semibold text-red-700">
                  Produzione oltre il richiesto: {summary.qtaProdotta} / {summary.qtaRichiesta}
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-3">
                  <h2 className="text-xl font-bold">{label(summary)}</h2>
                  <LiveBadge job={summary} />
                </div>
                <p className="text-sm text-muted mt-0.5">
                  {summary.ordine ? `Commessa ${summary.ordine} · ` : "Senza com. · "}
                  dal {fmtDate(summary.firstSeen)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void downloadJobPdf({ summary, cycles: detail.cycles, cycleMerges: detail.cycleMerges, events: detail.events, states: jobStates, totals: jobTotals ?? null, cycleTimeIsRun: true }, machineName)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer shadow-xs"
                >
                  <FileDown size={15} /> PDF
                </button>
                {canEdit && (<>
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
                </>)}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Stat highlight title="Produzione" value={`${summary.qtaProdotta}/${summary.qtaRichiesta || "—"}`} sub="prodotti / richiesti" />
              <Stat title="Preparazione" value={formatDuration(jobTotals?.preparationMs ?? null)} sub="tempo RUN di preparazione" />
              <Stat
                title="Allarmi"
                value={fmtNumber(summary.alarms)}
                sub={jobTotals?.alarmMs ? `in allarme per ${formatDuration(jobTotals.alarmMs)}` : ""}
                tone={summary.currentAlarm ? "alarm" : undefined}
              />
              <Stat title="RUN produzione" value={formatDuration(jobTotals?.productionMs ?? null)} />
              <Stat title="Tempo RUN totale" value={formatDuration(jobTotals?.runMs ?? null)} sub="produzione + preparazione" />
            </div>
            <div className="flex flex-col gap-3 pb-2">
            <div className={`grid grid-cols-2 gap-3 ${chartOpen ? "h-[calc(100vh-50rem)] min-h-[200px]" : "h-[calc(100vh-27rem)] min-h-[260px]"}`}>
              <div className="min-w-0 min-h-0 flex flex-col bg-white rounded-xl border border-line shadow-sm p-4">
                <h3 className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-muted mb-2">
                  Cicli (inizio ciclo → fine ciclo)
                </h3>
                <PreparationCondition
                  key={`${summary.Lavorazione}-${summary.preparationThresholdMinutes}-${summary.preparationThresholdEnabled}`}
                  summary={summary}
                  canEdit={canEdit}
                  onSave={setPreparationThreshold}
                />
                <button type="button" disabled={!canEdit} aria-haspopup="dialog" onClick={() => setMergeOpen(true)}
                  className="shrink-0 self-start rounded border border-line px-2 py-1 text-xs font-semibold mb-2 hover:bg-canvas disabled:opacity-40">
                  Apri finestra unione cicli
                </button>
                {detail.cycleMerges.map((merge, index) => (
                  <p key={merge.starts[0]} className="shrink-0 text-xs text-muted mb-1">
                    Gruppo {index + 1} · {merge.productionCycles}/{merge.starts.length} cicli produzione · RUN {formatDuration(merge.durationMs)}
                  </p>
                ))}
                {detail.cycles.length ? (
                  <div className="min-h-0 flex-1 overflow-auto pr-2 custom-scrollbar">
                  <table className="w-full text-sm font-mono">
                    <thead className="sticky top-0 bg-white shadow-xs">
                      <tr className="text-left text-[11px] text-muted">
                        <th className="py-2 px-1 font-semibold">Inizio</th>
                        <th className="py-2 px-1 font-semibold">Fine</th>
                        <th className="py-2 px-1 text-right font-semibold">Tempo RUN</th>
                        <th className="py-2 px-1 text-center font-semibold">Tipo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {detail.cycles.map((cycle) => {
                        const isProd = cycle.isProduction !== false;
                        const isPreparation = cycle.isPreparation === true;
                        const thresholdHit =
                          summary.preparationThresholdEnabled &&
                          cycle.durationMs < summary.preparationThresholdMinutes * 60_000;
                        const conditionLocks = !cycle.live && thresholdHit;
                        return (
                        <tr
                          key={cycle.start}
                          className={`hover:bg-brand-50/50 ${
                            isPreparation ? "bg-orange-500/10" : isProd ? "bg-green-500/5" : ""
                          } ${cycle.live ? "bg-brand-50" : ""}`}
                        >
                          <td className="py-2 px-1">{fmtDate(cycle.start)}{cycle.mergeGroup && <span className="ml-1 text-xs text-brand-700" title={`Gruppo ${cycle.mergeGroup}`}>G{cycle.mergeGroup}</span>}</td>
                          <td className="py-2 px-1">
                            {cycle.live ? (
                              <span className="inline-flex items-center gap-1.5 text-brand-700 font-sans font-bold text-xs">
                                <span className="w-2 h-2 rounded-full bg-brand-500 animate-pulse" /> in corso
                              </span>
                            ) : (
                              fmtClock(cycle.end)
                            )}
                          </td>
                          <td className="py-2 px-1 text-right font-bold">
                            {cycle.suspect && (
                              <span
                                title={`Ciclo sospetto: fine non confermata o oltre 6 ore dopo l'inizio. ${
                                  isPreparation
                                    ? `Preparazione; non conteggiata nella produzione.${thresholdHit ? ` RUN sotto la soglia di ${summary.preparationThresholdMinutes} min.` : ""}`
                                    : isProd
                                      ? cycle.live ? "Classificato come produzione; ciclo ancora in corso." : "Conteggiato come produzione."
                                      : "Non conteggiato come produzione."
                                } Tempo RUN: ${formatDuration(cycle.durationMs)}.`}
                                className="mr-2 inline-flex min-w-2.5 h-2.5 px-1 align-middle rounded-full bg-yellow-400 text-slate-900 text-[10px] font-extrabold items-center justify-center"
                              >
                              </span>
                            )}
                            {formatDuration(cycle.durationMs)}
                          </td>
                          <td className="py-2 px-1 text-center">
                            <button
                              type="button"
                              disabled={!canEdit || conditionLocks}
                              onClick={async (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                try {
                                  await toggleCycleProduction(summary.Lavorazione, cycle.start, !isProd);
                                } catch (err) {
                                  console.error("Toggle production failed:", err);
                                  alert(`Errore: ${err instanceof Error ? err.message : "Non riuscito a aggiornare"}`);
                                }
                              }}
                              className={`px-2 py-0.5 rounded text-xs font-semibold transition cursor-pointer border ${
                                isPreparation
                                  ? "bg-orange-100 text-orange-800 border-orange-300 hover:bg-orange-200"
                                  : isProd
                                  ? "bg-green-100 text-green-700 border-green-300 hover:bg-green-200"
                                  : "bg-red-100 text-red-700 border-red-300 hover:bg-red-200"
                              }`}
                              title={conditionLocks ? "Preparazione determinata dalla condizione" : isProd ? "Clicca per classificare come preparazione" : "Clicca per contare come produzione"}
                              aria-label={conditionLocks ? "Preparazione determinata dalla condizione" : isProd ? "Classifica come preparazione" : "Conta come produzione"}
                              aria-pressed={isProd}
                            >
                              {isPreparation ? "Prep." : isProd ? "✓" : "✗"}
                            </button>
                            {conditionLocks && <span className="ml-1 text-[10px] text-muted" title="Preparazione determinata dalla condizione">Cond.</span>}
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

              <div className="min-w-0 min-h-0 flex flex-col bg-white rounded-xl border border-line shadow-sm p-6">
                <h3 className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-muted mb-2">
                  Attività macchina (live)
                </h3>
                {detail.events.length ? (
                  <ActivityList events={detail.events} cycles={detail.cycles} />
                ) : (
                  <p className="text-sm text-muted">Nessuna attività registrata.</p>
                )}
              </div>
            </div>
            <div className="flex flex-col bg-white rounded-xl border border-line shadow-sm p-4">
              <button
                type="button"
                aria-expanded={chartOpen}
                onClick={() => setChartOpen((open) => !open)}
                className={`shrink-0 flex items-center justify-between gap-4 text-left cursor-pointer ${chartOpen ? "mb-2" : ""}`}
              >
                <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Lavoro per Lavorazione</span>
                {chartOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {chartOpen && <div>
                {jobTotals ? (
                  <PieChart compact label={`Stato macchina per ${selected}`} slices={statePieSlices([
                    { label: "RUN PRODUZIONE", color: stateColors.run, duration: jobTotals.productionMs },
                    { label: "PREPARAZIONE", color: stateColors.preparation, duration: jobTotals.preparationMs },
                    { label: "NON IN USO", color: stateColors.stop, duration: jobTotals.stopMs },
                    { label: "ERRORE", color: stateColors.alarm, duration: jobTotals.alarmMs },
                  ], formatDuration)} />
                ) : (
                  <p className="text-sm text-muted">Nessun dato di stato per questa Lavorazione.</p>
                )}
              </div>}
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
      {timelineError && <p className="text-sm text-red-700">Errore dati di stato: {timelineError}</p>}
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

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {addJob && canEdit && (
            <button
              type="button"
              disabled={!!addJob.blockedReason}
              title={addJob.blockedReason ?? undefined}
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold bg-brand-500 text-white hover:bg-brand-600 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
            >
              <Plus size={15} /> Aggiungi Lavorazione
            </button>
          )}
          <div className="relative w-full sm:w-72">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="search"
              aria-label="Cerca Lavorazione"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cerca Lavorazione o commessa..."
              className="w-full bg-white border border-line rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 shadow-xs"
            />
          </div>
        </div>
      </div>
      {addJob?.blockedReason && (
        <p className="text-xs text-muted">{addJob.blockedReason}</p>
      )}
      {addOpen && addJob && <AddJobDialog onClose={() => setAddOpen(false)} onSubmit={addJob.onAdd} />}

      {error && <p className="text-sm text-red-700">{error}</p>}
      {onOpenUnassigned && canEdit && unassignedCount > 0 && (
        <button
          type="button"
          onClick={onOpenUnassigned}
          className="flex items-center gap-3 w-full text-left bg-yellow-400/10 hover:bg-yellow-400/20 border border-yellow-400/50 rounded-xl px-4 py-3 transition-colors cursor-pointer"
        >
          <Inbox size={20} className="text-yellow-700 shrink-0" />
          <span className="flex-1 text-sm">
            <b>{unassignedCount}</b> {unassignedCount === 1 ? "registrazione" : "registrazioni"} senza commessa da gestire
          </span>
          <span className="text-xs font-semibold text-muted">Gestisci →</span>
        </button>
      )}
      {queueItems.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-line rounded-lg px-3 py-2 text-xs text-muted">
          <span className="inline-flex items-center gap-2">
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                hasManual ? "bg-amber-100 text-amber-700" : "bg-brand-100 text-brand-700"
              }`}
            >
              {hasManual ? "Ordine manuale" : "Ordine automatico"}
            </span>
            {hasManual ? "Coda impostata da te." : "La Lavorazione più vecchia da finire è la prima."}
          </span>
          {canEdit && <button
            type="button"
            disabled={!!search}
            title={search ? "Svuota la ricerca per modificare l'ordine" : undefined}
            onClick={() => setQueueOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-line bg-white text-ink font-semibold hover:bg-canvas cursor-pointer disabled:opacity-40 disabled:cursor-default"
          >
            <ListOrdered size={13} /> Gestisci ordine
          </button>}
        </div>
      )}
      {queueOpen && (
        <QueueOrderDialog
          items={queueItems}
          hasManual={hasManual}
          onClose={() => setQueueOpen(false)}
          onSave={setQueueOrder}
          onReset={resetQueueOrder}
        />
      )}
      {(result?.jobs ?? []).filter(isExcess).length > 0 && (
        <div className="bg-red-50 border border-red-300 rounded-lg p-3 flex flex-col gap-2">
          <p className="text-sm font-bold text-red-700">⚠ Attenzione</p>
          {(result?.jobs ?? []).filter(isExcess).map((job) => (
            <div key={job.Lavorazione} className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-red-700">
                La Lavorazione <b>{label(job)}</b> ha superato la produzione richiesta ({job.qtaProdotta}/{job.qtaRichiesta}).
              </p>
              <button
                type="button"
                onClick={() => setSelected(job.Lavorazione)}
                className="px-3 py-1 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
              >
                Vai alla Lavorazione
              </button>
            </div>
          ))}
        </div>
      )}
      {!result ? (
        <p className="text-sm text-muted">Caricamento…</p>
      ) : assignedJobs.length === 0 ? (
        <div className="bg-white rounded-xl border border-line p-8 text-center text-sm text-muted shadow-xs">
          {search
            ? "Nessuna Lavorazione corrisponde alla ricerca."
            : "Nessun dato registrato. Le Lavorazioni compaiono qui appena la macchina lavora."}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-line shadow-sm overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted border-b border-line bg-canvas/50">
                <th className="px-2 py-3 w-10 text-center font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Lavorazione</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Numero Commessa</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Produzione</th>
                <th className="px-3 py-3 font-semibold">Stato</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">RUN produzione</th>
                <th className="px-3 py-3 font-semibold whitespace-nowrap">Ultima registrazione</th>
                <th className="px-2 py-3 w-20" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {assignedJobs.map((job) => {
                const inQueue = job.queuePosition > 0;
                const rowColor = job.unassigned
                  ? "bg-yellow-400/10 hover:bg-yellow-400/20"
                  : job.live && job.running
                    ? "bg-green-500/10 hover:bg-green-500/20"
                    : "hover:bg-brand-50/60";
                return (
                <tr
                  key={job.Lavorazione}
                  onClick={() => setSelected(job.Lavorazione)}
                  className={`${rowColor} cursor-pointer transition-colors`}
                >
                  <td className="px-2 py-3">
                    {inQueue ? (
                      <span
                        title={job.manual ? "Posizione scelta a mano" : "Ordine automatico (la più vecchia prima)"}
                        className={`mx-auto w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center ${
                          job.queuePosition === 1
                            ? "bg-brand-500 text-white"
                            : job.manual
                              ? "bg-amber-100 text-amber-700 border border-amber-300"
                              : "bg-canvas text-muted border border-line"
                        }`}
                      >
                        {job.queuePosition}
                      </span>
                    ) : (
                      <span className="block text-center text-muted">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-bold text-ink min-w-48">
                    <span className="break-all">{label(job)}</span>
                    {job.live && job.running && <span className="sr-only"> · Macchina in RUN</span>}
                  </td>
                  <td className="px-3 py-3 font-mono max-w-48 break-all">{job.ordine || "Senza com."}</td>
                  <td className="px-3 py-3 font-mono font-bold whitespace-nowrap tabular-nums">
                    <span className="text-brand-700">{job.qtaProdotta}</span>
                    <span className="text-muted">/</span>
                    <span>{job.qtaRichiesta || "—"}</span>
                  </td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ${
                      job.currentAlarm
                        ? "bg-red-100 text-red-700"
                        : job.stato === "in corso"
                        ? "bg-blue-100 text-blue-700"
                        : job.stato === "finished"
                        ? "bg-green-100 text-green-700"
                        : "bg-red-100 text-red-700"
                    }`}>
                      {isExcess(job) && <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />}
                      {job.currentAlarm ? `Allarme #${job.currentAlarm}` : job.stato === "in corso" ? "In corso" : job.stato === "finished" ? "Finito" : "Fermo"}
                    </span>
                  </td>
                  <td className="px-3 py-3 font-mono font-bold text-brand-700 whitespace-nowrap tabular-nums">
                    {formatDuration(timeline?.jobs.find((item) => item.job === job.Lavorazione)?.productionMs ?? null)}
                  </td>
                  <td className="px-3 py-3 text-muted whitespace-nowrap">{fmtDate(job.lastSeen)}</td>
                  <td className="px-2 py-3 text-right whitespace-nowrap">
                    {canEdit && (<>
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
                    </>)}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-green-500/30" /> Macchina in RUN</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-yellow-400/40" /> Senza Lavorazione</span>
          </div>
        </div>
      )}
    </section>
  );
}
