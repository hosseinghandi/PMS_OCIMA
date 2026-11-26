import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { MachineId } from "../machines";
import { PieChart } from "./PieChart";
import { stateColors, statePieSlices } from "../lib/machineStatePie";

const machineColors = ["#4f8fc0", "#e0a458", "#8b7fc7", "#5fb3a1", "#c97b9b", "#a3b565"];

export type AnalysisJobRow = {
  jobId: string;
  job: string;
  commission: string;
  machine?: string;
  machineId?: MachineId;
  stateMonitor?: boolean;
  run: number;
  stop: number;
  alarm: number | null;
  started?: number;
  preparation?: number;
};

const legend = [
  { label: "Run produzione", color: stateColors.run },
  { label: "Start", color: stateColors.started },
  { label: "Preparazione", color: stateColors.preparation },
  { label: "Errore", color: stateColors.alarm },
  { label: "Non in uso", color: stateColors.stop },
];

function GaugeRow<T extends AnalysisJobRow>({ item, formatDuration, onOpenJob }: {
  item: T;
  formatDuration: (ms: number) => string;
  onOpenJob?: (row: T) => void;
}) {
  const states = [
    { ...legend[0], value: item.run },
    ...(item.stateMonitor ? [{ ...legend[1], value: item.started ?? 0 }] : []),
    { ...legend[2], value: item.preparation ?? 0 },
    ...(!item.stateMonitor ? [{ ...legend[3], value: item.alarm ?? 0 }] : []),
    { ...legend[4], value: item.stop },
  ];
  const total = states.reduce((sum, state) => sum + state.value, 0);
  const invalid = !Number.isFinite(total) || states.some((state) => !Number.isFinite(state.value) || state.value < 0);
  const visible = states.filter((state) => state.value > 0);
  const content = <>
    <span className="min-w-0 break-words text-sm font-bold">{item.job}</span>
    <span className="min-w-0">
      {invalid ? <span className="text-sm text-red-700">Dati dei tempi non validi.</span> : total === 0
        ? <span className="text-sm text-muted">Nessun intervallo disponibile.</span>
        : <>
          <span aria-hidden="true" className="flex h-4 w-full overflow-hidden rounded-full bg-canvas">
            {visible.map((state) => <span key={state.label} style={{ width: `${state.value / total * 100}%`, backgroundColor: state.color }} />)}
          </span>
          <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {visible.map((state) => <span key={state.label} className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: state.color }} />
              <span className="sr-only">{state.label}: </span>{formatDuration(state.value)}
            </span>)}
          </span>
        </>}
    </span>
    {onOpenJob && <ArrowRight size={17} aria-hidden="true" className="text-muted group-hover:text-brand-700" />}
  </>;
  const layout = "grid w-full grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-4 py-4 text-left [&>span:nth-child(2)]:col-span-2 [&>span:nth-child(2)]:row-start-2 sm:[&>span:nth-child(2)]:col-span-1 sm:[&>span:nth-child(2)]:row-start-auto";
  return onOpenJob
    ? <button type="button" onClick={() => onOpenJob(item)} className={`${layout} group cursor-pointer transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600`}>{content}</button>
    : <div className={layout}>{content}</div>;
}

export function AnalysisJobsList<T extends AnalysisJobRow>({ rows, formatDuration, showMachine = false, searchable = false, machineUsage = false, onOpenJob }: {
  rows: T[];
  formatDuration: (ms: number) => string;
  showMachine?: boolean;
  searchable?: boolean;
  machineUsage?: boolean;
  onOpenJob?: (row: T) => void;
}) {
  const [commission, setCommission] = useState("");
  const [job, setJob] = useState("");
  const [showUsage, setShowUsage] = useState(false);
  const commissionQuery = commission.trim().toLocaleLowerCase("it");
  const jobQuery = job.trim().toLocaleLowerCase("it");
  const CommissionHeading = showMachine ? "h5" : "h4";
  const hasStateMonitor = rows.some((row) => row.stateMonitor);
  const hasOtherMachines = rows.some((row) => !row.stateMonitor);
  const visibleLegend = legend.filter((_, index) =>
    index === 0 || index === 2 || index === 4 || (index === 3 ? hasOtherMachines : hasStateMonitor));
  const groups = new Map<string, Map<string, T[]>>();
  const usage = new Map<string, number>();
  for (const row of rows) {
    if (!row.commission.toLocaleLowerCase("it").includes(commissionQuery) || !row.job.toLocaleLowerCase("it").includes(jobQuery)) continue;
    if (row.machine) usage.set(row.machine, (usage.get(row.machine) ?? 0) + row.run + (row.started ?? 0) + (row.preparation ?? 0));
    const machineName = showMachine ? row.machine ?? "" : "";
    const commissions = groups.get(machineName) ?? new Map<string, T[]>();
    const key = row.commission.trim();
    const group = commissions.get(key) ?? [];
    group.push(row);
    commissions.set(key, group);
    groups.set(machineName, commissions);
  }
  return <section className="bg-white border border-line rounded-xl p-4 shadow-sm">
    <h3 className="text-sm font-bold text-ink mb-4">Lavorazioni per commessa</h3>
    {searchable && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
      <label className="text-xs font-semibold text-muted">Commessa
        <input type="search" placeholder="Cerca commessa..." value={commission} onChange={(event) => setCommission(event.target.value)}
          className="block w-full mt-1 border border-line rounded-lg px-3 py-2 text-sm" />
      </label>
      <label className="text-xs font-semibold text-muted">Lavorazione
        <input type="search" placeholder="Cerca Lavorazione..." value={job} onChange={(event) => setJob(event.target.value)}
          className="block w-full mt-1 border border-line rounded-lg px-3 py-2 text-sm" />
      </label>
    </div>}
    {machineUsage && <div className="mb-4">
      <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
        <input type="checkbox" checked={showUsage} onChange={(event) => setShowUsage(event.target.checked)} className="h-4 w-4 accent-brand-600" />
        Utilizzo macchine
      </label>
      {showUsage && <div className="mt-3 rounded-xl border border-line p-4">
        <h4 className="text-xs font-bold uppercase tracking-wide text-muted mb-1">Utilizzo macchine{commissionQuery || jobQuery ? " · selezione corrente" : " · tutte le Lavorazioni"}</h4>
        <p className="text-xs text-muted mb-3">Percentuale del tempo di lavoro (run, start, preparazione) svolto da ciascuna macchina.</p>
        <PieChart compact label="Utilizzo macchine" slices={statePieSlices([...usage.entries()].filter(([, duration]) => duration > 0)
          .map(([label, duration], index) => ({ label, color: machineColors[index % machineColors.length], duration })), formatDuration)} />
      </div>}
    </div>}
    {!groups.size ? <p className="text-sm text-muted">{commissionQuery || jobQuery ? "Nessuna Lavorazione corrispondente." : "Nessuna Lavorazione nel periodo."}</p> : <>
      <div aria-label="Legenda stati" className="mb-5 flex flex-wrap gap-x-5 gap-y-2 rounded-lg bg-canvas px-4 py-3">
        {visibleLegend.map((state) => <span key={state.label} className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: state.color }} />{state.label}
        </span>)}
      </div>
      <div className="flex flex-col gap-6">{[...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "it")).map(([machineName, commissions]) =>
        <div key={machineName} className="min-w-0">
          {showMachine && <h4 className="text-base font-bold mb-3">{machineName}</h4>}
          <div className="flex flex-col gap-4">{[...commissions.entries()].sort(([a], [b]) => a.localeCompare(b, "it")).map(([commissionName, items]) =>
            <div key={commissionName}>
              <CommissionHeading className="text-sm font-semibold text-muted mb-2">{commissionName ? `Commessa ${commissionName}` : "Senza com."}</CommissionHeading>
              <div className="overflow-hidden rounded-xl border border-line divide-y divide-line">
                {items.map((item, index) => <GaugeRow key={`${item.jobId}-${index}`} item={item} formatDuration={formatDuration} onOpenJob={onOpenJob} />)}
              </div>
            </div>)}</div>
        </div>)}</div></>}
  </section>;
}
