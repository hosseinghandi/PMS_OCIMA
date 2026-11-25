import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowLeft, ArrowUpRight } from "lucide-react";
import { useTimeline, type TimeSelection } from "../hooks/useTimeline";
import { attributedStateMonitorSegments, stateMonitorAnalysisRows, timelineAnalysisRows } from "../lib/machineStatePie";
import { buildSMJobEvents, buildSMJobs, formatSMDuration, smSegments, type SMSnapshot } from "../lib/stateMonitor";
import { machines, type JobTarget, type MachineId } from "../machines";
import { AnalysisPanel } from "./AnalysisPanel";
import { AnalysisJobsList } from "./AnalysisJobsList";
import { ErrorBanner } from "./ErrorBanner";
import { JobsPanel } from "./JobsPanel";
import { StateMonitorWorkspace } from "./StateMonitorWorkspace";

const allTime: TimeSelection = { from: null, to: null };
const [delta, qgrind, mikron] = machines;
const cardNames: Record<MachineId, string> = { delta: "Delta Mini", qgrind: "Qgrind U-600", mikron: "Mikron" };

export function OverallWorkspace({ selectedMachine, onSelectMachine, selectedJob, onSelectJob }: {
  selectedMachine: MachineId | null;
  onSelectMachine: (machine: MachineId | null) => void;
  selectedJob: JobTarget | null;
  onSelectJob: (job: JobTarget | null) => void;
}) {
  const deltaData = useTimeline(delta.dataApi, allTime);
  const qgrindData = useTimeline(qgrind.dataApi, allTime);
  const [snapshot, setSnapshot] = useState<SMSnapshot | null>(null);
  const [mikronError, setMikronError] = useState<string | null>(null);
  const [mikronLoading, setMikronLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const response = await fetch("/api/statemonitor/workspace", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
        });
        const result = await response.json() as SMSnapshot & { message?: string };
        if (!response.ok) throw new Error(result.message || "Lettura StateMonitor fallita.");
        if (!cancelled) { setSnapshot(result); setMikronError(null); }
      } catch (error) {
        if (!cancelled) {
          setSnapshot(null);
          setMikronError(error instanceof Error ? error.message : "Lettura StateMonitor fallita.");
        }
      } finally {
        if (!cancelled) { setMikronLoading(false); timer = setTimeout(refresh, 10000); }
      }
    };
    void refresh();
    return () => { cancelled = true; clearTimeout(timer); };
  }, []);

  const mikronRows = useMemo(() => {
    if (!snapshot) return [];
    const events = buildSMJobEvents(snapshot);
    const jobs = buildSMJobs(snapshot, events);
    return stateMonitorAnalysisRows(jobs, attributedStateMonitorSegments(smSegments(snapshot, jobs, events)));
  }, [snapshot]);
  const rows = [
    ...timelineAnalysisRows(deltaData.error ? [] : deltaData.timeline?.jobs ?? []).map((row) => ({ ...row, machine: delta.label, machineId: delta.id })),
    ...timelineAnalysisRows(qgrindData.error ? [] : qgrindData.timeline?.jobs ?? []).map((row) => ({ ...row, machine: qgrind.label, machineId: qgrind.id })),
    ...mikronRows.map((row) => ({ ...row, machine: mikron.label, machineId: mikron.id })),
  ];
  const truncated = snapshot && (snapshot.state.length === 5000 || snapshot.jobs.length === 5000 || snapshot.history.length === 5000 || snapshot.imports.length === 5000);
  const selectedConfig = machines.find((machine) => machine.id === selectedMachine);
  const jobConfig = selectedJob && machines.find((machine) => machine.id === selectedJob.machineId);

  return <>
    <header className="bg-white border-b border-line px-5 py-2.5">
      <h1 className="text-base font-bold">{jobConfig ? jobConfig.label : selectedConfig ? selectedConfig.label : "Overall"}</h1>
      <p className="text-[11px] text-muted">{jobConfig ? "Lavorazione" : selectedConfig ? "Analisi dati" : "Lavorazioni per commessa · tutte le macchine"}</p>
    </header>
    <main className="flex-1 p-4"><div className="max-w-6xl mx-auto flex flex-col gap-3">
      {selectedJob && jobConfig && (jobConfig.id === "mikron"
        ? <StateMonitorWorkspace key={selectedJob.jobId} machineName={jobConfig.label} tab="jobs" embedded initialSelected={selectedJob.jobId} onBack={() => onSelectJob(null)} />
        : <JobsPanel key={`${jobConfig.id}:${selectedJob.jobId}`} dataApi={jobConfig.dataApi} machineName={jobConfig.label} initialSelected={selectedJob.jobId} onBack={() => onSelectJob(null)} />)}
      <div hidden={!!selectedJob}>
      {selectedConfig && <section aria-label={`Analisi ${selectedConfig.label}`} className="flex flex-col gap-4">
          <button type="button" onClick={() => onSelectMachine(null)} className="self-start flex items-center gap-2 text-sm font-semibold text-muted hover:text-brand-700 cursor-pointer">
            <ArrowLeft size={16} /> Torna a Overall
          </button>
          {selectedConfig.id === "mikron"
            ? <StateMonitorWorkspace key={selectedConfig.id} machineName={selectedConfig.label} tab="analysis" embedded onOpenJob={(jobId) => onSelectJob({ machineId: selectedConfig.id, jobId })} />
            : <AnalysisPanel key={selectedConfig.id} dataApi={selectedConfig.dataApi} machineName={selectedConfig.label} onOpenJob={(jobId) => onSelectJob({ machineId: selectedConfig.id, jobId })} />}
        </section>}
      <div hidden={!!selectedConfig}>
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-bold text-ink">Lavorazioni per macchina</h2>
            <p className="mt-1 text-sm text-muted">Seleziona la macchina da analizzare.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {machines.map((machine) => <button key={machine.id} type="button" aria-label={`Apri analisi ${machine.label}`}
              onClick={() => onSelectMachine(machine.id)}
              className="group relative min-w-0 flex items-center gap-3 rounded-xl border border-line bg-white p-4 text-left shadow-sm cursor-pointer transition duration-200 hover:z-10 hover:border-brand-100 hover:shadow-md motion-safe:hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Activity size={21} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold leading-snug text-ink">{cardNames[machine.id]}</span>
                <span className="block mt-0.5 text-xs text-muted">Apri analisi</span>
              </span>
              <ArrowUpRight size={18} aria-hidden="true" className="shrink-0 text-muted transition-colors group-hover:text-brand-600" />
            </button>)}
          </div>
          {deltaData.error && <ErrorBanner message={`${delta.label}: ${deltaData.error}`} />}
          {qgrindData.error && <ErrorBanner message={`${qgrind.label}: ${qgrindData.error}`} />}
          {mikronError && <ErrorBanner message={`${mikron.label}: ${mikronError}`} />}
          {snapshot?.errors.map((error) => <ErrorBanner key={error.source} message={`${mikron.label} · ${error.source}: ${error.message}`} />)}
          {truncated && <ErrorBanner tone="warning" message="Mikron: storico limitato alle ultime 5000 registrazioni per tabella; le associazioni potrebbero non essere disponibili." />}
          {((deltaData.loading && !deltaData.error) || (qgrindData.loading && !qgrindData.error) || mikronLoading) && <p className="text-sm text-muted">Caricamento dati macchine…</p>}
          <AnalysisJobsList rows={rows} formatDuration={formatSMDuration} showMachine searchable machineUsage
            onOpenJob={(row) => onSelectJob({ machineId: row.machineId, jobId: row.jobId })} />
        </div>
        </div>
      </div>
    </div></main>
  </>;
}
