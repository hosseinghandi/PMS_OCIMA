import { useMemo, useState } from "react";
import { BarChart3, ChevronDown, ChevronUp, Database, RotateCcw } from "lucide-react";
import { downloadPeriodReport } from "../lib/jobReport";
import { PieChart } from "./PieChart";
import { AnalysisPeriodFilter } from "./AnalysisPeriodFilter";
import { AnalysisJobsList } from "./AnalysisJobsList";
import { stateColors, statePieSlices, timelineAnalysisRows, timelineStateDurations } from "../lib/machineStatePie";
import { formatDuration as fmtDuration } from "../lib/duration";
import { useTimeline, type TimeSelection } from "../hooks/useTimeline";
import type { Timeline } from "../types/types";

const fmtMb = (bytes: number) => (bytes / 1024 / 1024).toFixed(2);

const card = "bg-white rounded-xl border border-line shadow-sm";
const NO_FILTER: TimeSelection = { from: null, to: null };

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
function AvailableData({ dataApi, machineName, timeline, selection, onChange }: { dataApi: string; machineName: string; timeline: Timeline; selection: TimeSelection; onChange: (selection: TimeSelection) => void }) {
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
                <Stat label="Lavorazioni nel periodo" value={String(jobs.filter((j) => j.job).length)} />
                <Stat label="Archivio" value={`${fmtMb(storage.usedBytes)} / ${fmtMb(storage.maxBytes)} MB`} hint="oltre il limite i dati più vecchi vengono eliminati" />
              </div>
              <div className="h-1.5 rounded-full bg-canvas overflow-hidden">
                <div className="h-full bg-brand-500" style={{ width: `${Math.max(usedPercent, 1)}%` }} />
              </div>
            </>
          )}
          <AnalysisPeriodFilter oldest={oldest} newest={newest} selection={selection} onChange={onChange} onExport={async () => {
            const count = await downloadPeriodReport(dataApi, { from: selection.from ?? oldest, to: selection.to ?? newest }, machineName);
            if (!count) throw new Error("Nessuna Lavorazione nel periodo scelto.");
          }} />
        </>
      ) : (
        <p className="text-sm text-muted">Nessun dato registrato.</p>
      )}
    </div>
  );
}


export function AnalysisPanel({ dataApi, machineName, onOpenJob }: { dataApi: string; machineName: string; onOpenJob?: (jobId: string) => void }) {
  const [selection, setSelection] = useState<TimeSelection>(NO_FILTER);
  const { timeline, error, clear, loading } = useTimeline(dataApi, selection);

  const oldest = timeline?.storage.oldest ?? null;
  const newest = timeline?.storage.newest ?? null;
  const hasData = oldest !== null && newest !== null && newest > oldest;

  const totals = useMemo(() => timelineStateDurations(timeline?.jobs ?? []), [timeline]);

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

      {timeline && hasData && <AvailableData dataApi={dataApi} machineName={machineName} timeline={timeline} selection={selection} onChange={setSelection} />}

      {loading ? <p className="text-sm text-muted">{error ? "Dati del periodo non disponibili." : "Caricamento periodo…"}</p> : !hasData ? (
        <div className={`${card} p-8 text-center text-sm text-muted`}>
          Nessun dato registrato. I grafici compaiono appena la macchina è collegata.
        </div>
      ) : (
        <div className={`${card} p-4`}>
          <h3 className="text-xs font-bold uppercase tracking-wide text-muted mb-3">Stato macchina · periodo selezionato</h3>
          <PieChart compact label={`Stato macchina ${machineName}`} slices={statePieSlices([
            { label: "RUN", color: stateColors.run, duration: totals.run },
            { label: "NON IN USO", color: stateColors.stop, duration: totals.stop },
            { label: "ERRORE", color: stateColors.alarm, duration: totals.alarm },
          ], fmtDuration)} />
          <p className="text-xs text-muted mt-3">Percentuali sul tempo registrato; gli intervalli senza dati non sono inclusi.</p>
        </div>
      )}
      {hasData && !loading && <AnalysisJobsList formatDuration={fmtDuration} rows={timelineAnalysisRows(timeline?.jobs ?? [])} onOpenJob={onOpenJob ? (item) => onOpenJob(item.jobId) : undefined} />}
    </section>
  );
}
