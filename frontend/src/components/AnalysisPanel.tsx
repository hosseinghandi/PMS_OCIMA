import { useMemo, useState } from "react";
import { BarChart3, ChevronDown, ChevronUp, Database, FileDown, RotateCcw } from "lucide-react";
import { downloadPeriodReport } from "../lib/jobReport";
import { MachineStateChart } from "./HistoryChart";
import { useTimeline, type TimeSelection } from "../hooks/useTimeline";
import type { MachineState, Timeline } from "../types/types";

const STATE_COLOR: Record<MachineState, string> = { run: "#00a352", stop: "#cbd5e1", alarm: "#dc2626" };
const STATE_LABEL: Record<MachineState, string> = { run: "RUN", stop: "OFF", alarm: "ERRORE" };

const fmtMb = (bytes: number) => (bytes / 1024 / 1024).toFixed(2);

function fmtDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d) return `${d} g ${h} h`;
  if (h) return `${h} h ${String(m).padStart(2, "0")} min`;
  if (m) return `${m} min ${String(s).padStart(2, "0")} s`;
  return `${s} s`;
}

const card = "bg-white rounded-xl border border-line shadow-sm";
const NO_FILTER: TimeSelection = { from: null, to: null };

const pad = (n: number) => String(n).padStart(2, "0");
function toInput(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Time filter used only to build the PDF of the Lavorazioni worked on in that period.
function PdfExport({ dataApi, machineName, oldest, newest }: { dataApi: string; machineName: string; oldest: number; newest: number }) {
  const [from, setFrom] = useState(toInput(oldest));
  const [to, setTo] = useState(toInput(newest));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const presets = [
    { label: "Ultime 24 h", ms: 86_400_000 },
    { label: "Ultimi 7 giorni", ms: 7 * 86_400_000 },
  ];
  const field = "bg-white border border-line rounded-md px-2 py-1.5 font-mono text-xs text-ink focus:outline-none focus:border-brand-500";

  const submit = async () => {
    const start = new Date(from).getTime();
    // The end minute is included in full.
    const end = new Date(to).getTime() + 59_999;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      setMessage("Intervallo non valido.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const count = await downloadPeriodReport(dataApi, { from: start, to: end }, machineName);
      setMessage(count ? `PDF creato (${count} Lavorazioni).` : "Nessuna Lavorazione nel periodo scelto.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Errore.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 pt-3 border-t border-line">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-muted">PDF Lavorazioni del periodo</h4>
        <div className="flex gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setFrom(toInput(Math.max(oldest, newest - preset.ms)));
                setTo(toInput(newest));
              }}
              className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-line bg-white text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setFrom(toInput(oldest));
              setTo(toInput(newest));
            }}
            className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-line bg-white text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer"
          >
            Tutto
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-muted">
          Dal
          <input type="datetime-local" value={from} min={toInput(oldest)} max={toInput(newest)} onChange={(e) => setFrom(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-muted">
          Al
          <input type="datetime-local" value={to} min={toInput(oldest)} max={toInput(newest)} onChange={(e) => setTo(e.target.value)} className={field} />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-60 cursor-pointer"
        >
          <FileDown size={15} /> {busy ? "Creazione…" : "Crea PDF"}
        </button>
        {message && <span className="text-xs text-muted pb-2">{message}</span>}
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg bg-canvas px-3 py-2 min-w-0">
      <div className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</div>
      <div className="text-sm font-bold text-ink truncate">{value}</div>
      {hint && <div className="text-[11px] text-muted truncate">{hint}</div>}
    </div>
  );
}

const fullDate = (t: number) =>
  new Date(t).toLocaleString("it-IT", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// Shows what is stored (period, samples, Lavorazioni, disk use) and lets the user export a period.
function AvailableData({ dataApi, machineName, timeline }: { dataApi: string; machineName: string; timeline: Timeline }) {
  const [expanded, setExpanded] = useState(false);
  const { storage, jobs } = timeline;
  const { oldest, newest } = storage;
  const usedPercent = Math.min(100, (storage.usedBytes / storage.maxBytes) * 100);
  const hasData = oldest !== null && newest !== null && newest > oldest;

  return (
    <div className={`${card} p-4 flex flex-col gap-3`}>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
        className="flex w-full items-center gap-2 text-left cursor-pointer"
      >
        <Database size={15} className="text-brand-600" />
        <span className="flex-1 text-xs font-bold uppercase tracking-wide text-muted">Dati disponibili</span>
        {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {hasData ? (
        <>
          {expanded && (
            <>
              <p className="text-base font-bold text-ink">
                Dal <span className="text-brand-700">{fullDate(oldest)}</span> al <span className="text-brand-700">{fullDate(newest)}</span>
              </p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <Stat label="Intervallo" value={fmtDuration(newest - oldest)} />
                <Stat label="Campioni" value={storage.totalSamples.toLocaleString("it-IT")} />
                <Stat label="Lavorazioni" value={String(jobs.filter((j) => j.job).length)} />
                <Stat label="Archivio" value={`${fmtMb(storage.usedBytes)} / ${fmtMb(storage.maxBytes)} MB`} hint="oltre il limite i dati più vecchi vengono eliminati" />
              </div>
              <div className="h-1.5 rounded-full bg-canvas overflow-hidden">
                <div className="h-full bg-brand-500" style={{ width: `${Math.max(usedPercent, 1)}%` }} />
              </div>
            </>
          )}
          <PdfExport dataApi={dataApi} machineName={machineName} oldest={oldest} newest={newest} />
        </>
      ) : (
        <p className="text-sm text-muted">Nessun dato registrato.</p>
      )}
    </div>
  );
}


export function AnalysisPanel({ dataApi, machineName }: { dataApi: string; machineName: string }) {
  const { timeline, error, clear } = useTimeline(dataApi, NO_FILTER);

  const oldest = timeline?.storage.oldest ?? null;
  const newest = timeline?.storage.newest ?? null;
  const hasData = oldest !== null && newest !== null && newest > oldest;

  const totals = useMemo(() => {
    const sum = { run: 0, stop: 0, alarm: 0 };
    for (const s of timeline?.states ?? []) sum[s.state] += s.to - s.from;
    return sum;
  }, [timeline]);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center">
            <BarChart3 size={17} />
          </div>
          <div>
            <h2 className="text-base font-bold leading-tight">Storico macchina</h2>
            <p className="text-xs text-muted">Stato della macchina · live</p>
          </div>
        </div>
        <button
          onClick={() => {
            if (window.confirm("Azzerare tutti i dati registrati?")) void clear();
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:text-red-600 hover:bg-red-50 cursor-pointer"
        >
          <RotateCcw size={15} /> Azzera dati
        </button>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}

      {timeline && hasData && <AvailableData dataApi={dataApi} machineName={machineName} timeline={timeline} />}

      {!hasData ? (
        <div className={`${card} p-8 text-center text-sm text-muted`}>
          Nessun dato registrato. I grafici compaiono appena la macchina è collegata.
        </div>
      ) : (
        <>
          <div className={`${card} p-4 shrink-0 h-[clamp(220px,34vh,320px)] flex flex-col`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0">
              <h3 className="text-xs font-bold uppercase tracking-wide text-muted">Stato macchina</h3>
              <div className="flex items-center gap-4 text-xs">
                {(["run", "alarm", "stop"] as const).map((state) => (
                  <span key={state} className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ background: STATE_COLOR[state] }} />
                    <span className="font-semibold">{STATE_LABEL[state]}</span>
                    <span className="font-mono text-muted">{fmtDuration(totals[state])}</span>
                  </span>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1"><MachineStateChart states={timeline?.states ?? []} /></div>
          </div>

        </>
      )}
    </section>
  );
}
