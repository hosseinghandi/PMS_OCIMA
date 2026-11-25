import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Activity, ArrowLeft, BarChart3, ChevronDown, ChevronUp, ClipboardList, Database, FileDown, Plus } from "lucide-react";
import { tabTitles, type Tab } from "../machines";
import { activeSMJob, buildSMJobEvents, buildSMJobs, formatSMDuration, jobLabel, jobStateDurations, showSM, smSegments, smTime, type SMJob, type SMJobDurations, type SMJobEvent, type SMSnapshot } from "../lib/stateMonitor";
import { downloadPdf } from "../lib/pdf";
import { AddJobDialog, type AddJobValues } from "./AddJobDialog";
import { ErrorBanner } from "./ErrorBanner";
import { useCanEdit } from "../lib/auth";
import { PieChart } from "./PieChart";
import { AnalysisPeriodFilter } from "./AnalysisPeriodFilter";
import { AnalysisJobsList } from "./AnalysisJobsList";
import type { TimeSelection } from "../hooks/useTimeline";
import { attributedStateMonitorSegments, stateColors, stateMonitorAnalysisRows, stateMonitorDurations, stateBreakdownSlices, statePieSlices, type BreakdownState } from "../lib/machineStatePie";
import { MesWritePanel } from "./MesWritePanel";
import { StatusRow } from "./StatusRow";
import type { StateMonitorAdvanced } from "./StateMonitorAdvancedFields";

async function call<T>(endpoint: string, body: object = {}): Promise<T> {
  const response = await fetch(`/api/statemonitor/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json() as T & { message?: string };
  if (!response.ok) throw new Error(result.message || "Richiesta StateMonitor fallita.");
  return result;
}

const card = "bg-white border border-line rounded-xl p-4 shadow-sm";
const emptyAdvanced: StateMonitorAdvanced = { priority: "", plannedStart: "", latestEnd: "", description: "" };
const pendingIdKey = "pms-statemonitor-pending-id";
const date = (value: number | null) => value === null ? "—" : new Date(value).toLocaleString("it-IT");
const duration = formatSMDuration;
const observedDuration = (value: number | undefined) => value !== undefined && value > 0 ? duration(value) : "—";
const importText = (job: SMJob) => job.importTimestamp === null ? "—"
  : job.importStatus === true ? "Accettata" : job.importStatus === false ? "Rifiutata" : "In attesa";
const stateText = (state: string) => ({
  CREATED: "Creata", ASSIGNED: "Assegnata", STARTED: "Avviata", MOUNT: "Preparazione",
  IN_PROGRESS: "Produzione", STOPPED: "Interrotta", FINISHED: "Finita", RETURNED: "Restituita", EDIT: "In modifica",
} as Record<string, string>)[state] ?? (state || "Stato non segnalato");

function JobState({ state }: { state: string }) {
  const color = ({
    ASSIGNED: "bg-[#5f5f5f]", STOPPED: "bg-[#5f5f5f]", STARTED: "bg-[#b7dbef]",
    MOUNT: "bg-[#fed891]", IN_PROGRESS: "bg-[#d2761d]",
  } as Record<string, string>)[state] ?? "bg-slate-300";
  return <span className="inline-flex items-center gap-2 whitespace-nowrap font-semibold">
    <span aria-hidden="true" className={`h-4 w-2.5 shrink-0 rounded-sm ${color}`} />{stateText(state)}
  </span>;
}

function formatRunTime(times: Map<string, SMJobDurations>, key: string): string {
  return observedDuration(times.get(key)?.production);
}

async function report(machineName: string, jobs: SMJob[], times: Map<string, SMJobDurations>, jobEvents: SMJobEvent[]) {
  await downloadPdf({
    machineName,
    filename: `statemonitor-${new Date().toISOString().slice(0, 10)}.pdf`,
    title: jobs.length === 1 ? `Lavorazione ${jobs[0].number}` : "Analisi Lavorazioni",
    subtitle: "Dati riportati da StateMonitor; RUN indica gli intervalli IN_PROGRESS conclusi disponibili.",
    summary: [{ label: "Lavorazioni", value: String(jobs.length) }],
    columns: ["Lavorazione", "Fase", "Lotto", "Stato", "Buoni", "Richiesti", "RUN documentato"],
    sections: [{
      heading: "Lavorazioni",
      total: `${jobs.length}`,
      rows: jobs.map((job) => [job.number, job.workstep, job.batch, stateText(job.state), showSM(job.ok), showSM(job.target), formatRunTime(times, job.key)]),
    }, ...jobs.map((job) => ({
      groupTitle: jobLabel(job),
      heading: "Stati della Lavorazione",
      total: "Quantità riportate da StateMonitor per ciascuno stato",
      columns: ["Data", "Stato", "Richiesti", "Buoni", "Totale", "Scarti", "Rilavorazione"],
      rows: jobEvents.filter((event) => event.key === job.key).slice().reverse().map((event) => [
        date(event.time), stateText(event.state), showSM(event.target), showSM(event.ok), showSM(event.total), showSM(event.scrap), showSM(event.rework),
      ]),
    }))],
  });
}

export function StateMonitorWorkspace({ machineName, tab, embedded = false, initialSelected = null, onBack, onOpenJob }: {
  machineName: string; tab: Tab; embedded?: boolean; initialSelected?: string | null;
  onBack?: () => void; onOpenJob?: (jobId: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<SMSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<{ text: string } | null>(null);
  const [analysisExpanded, setAnalysisExpanded] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const canEdit = useCanEdit();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(initialSelected);
  const [chartOpen, setChartOpen] = useState(false);
  const [selection, setSelection] = useState<TimeSelection>({ from: null, to: null });
  const [refreshKey, setRefreshKey] = useState(0);
  const [number, setNumber] = useState("");
  const [quantity, setQuantity] = useState("");
  const [workstep, setWorkstep] = useState("");
  const [batch, setBatch] = useState("");
  const [batchQuantity, setBatchQuantity] = useState("");
  const [itemName, setItemName] = useState("");
  const [advanced, setAdvanced] = useState(emptyAdvanced);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const externalId = useRef<string | null>(localStorage.getItem(pendingIdKey));
  const [uncertainSend, setUncertainSend] = useState(() => Boolean(localStorage.getItem(pendingIdKey)));

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const result = await call<SMSnapshot>("workspace");
        if (!cancelled) { setSnapshot(result); setError(null); }
      } catch (err) {
        if (!cancelled) {
          setSnapshot(null);
          setError(err instanceof Error ? err.message : "Lettura StateMonitor fallita.");
        }
      } finally {
        if (!cancelled) timer = setTimeout(refresh, 10000);
      }
    };
    void refresh();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [refreshKey]);

  useEffect(() => {
    if (!successMessage) return;
    const timer = setTimeout(() => setSuccessMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [successMessage]);

  const jobEvents = useMemo(() => snapshot ? buildSMJobEvents(snapshot) : [], [snapshot]);
  const jobs = useMemo(() => snapshot ? buildSMJobs(snapshot, jobEvents) : [], [snapshot, jobEvents]);
  const segments = useMemo(() => snapshot ? smSegments(snapshot, jobs, jobEvents) : [], [snapshot, jobs, jobEvents]);
  const attributedSegments = useMemo(() => attributedStateMonitorSegments(segments), [segments]);
  const analysisSegments = useMemo(() => attributedSegments
    .filter((segment) => segment.from < (selection.to ?? Infinity) && segment.to > (selection.from ?? -Infinity))
    .map((segment) => ({ ...segment, from: Math.max(segment.from, selection.from ?? -Infinity), to: Math.min(segment.to, selection.to ?? Infinity) })), [attributedSegments, selection]);
  const stateTotals = useMemo(() => stateMonitorDurations(analysisSegments), [analysisSegments]);
  const analysisRows = useMemo(() => stateMonitorAnalysisRows(jobs, analysisSegments), [jobs, analysisSegments]);
  const times = useMemo(() => snapshot ? jobStateDurations(snapshot, jobEvents) : new Map<string, SMJobDurations>(), [snapshot, jobEvents]);
  const runTime = (item: SMJob) => formatRunTime(times, item.key);
  const job = jobs.find((item) => item.key === selected);
  const incompleteJobs = !snapshot || snapshot.jobs.length === 5000 || snapshot.history.length === 5000 || snapshot.errors.some((item) => item.source === "jobs" || item.source === "history");
  const active = incompleteJobs ? undefined : activeSMJob(jobs);
  const latestState = snapshot?.state[0];
  const productive = latestState?.state === "PRODUCTIVE" || latestState?.state === "PRODUCTIVE_MIN";
  const latestStateTime = smTime(latestState?.timestamp);
  const stateAvailable = !!snapshot && !snapshot.errors.some((item) => item.source === "state") && latestStateTime !== null &&
    !snapshot.state.some((row) => smTime(row.timestamp) === latestStateTime && row.state !== latestState?.state);
  const blockedReason = stateAvailable && latestState?.state === "IDLE" ? null
    : "Invio bloccato: l'ultimo stato macchina riportato da StateMonitor non è IDLE o non è disponibile.";
  const connection = snapshot?.data.find((row) => String(row.parameter_name).toLowerCase() === "connected");
  const connectionValue = String(connection?.parameter_value ?? "").toLowerCase();
  const connectionReported = connectionValue === "true" || connectionValue === "false";
  const machineEvents = useMemo(() => {
    if (!snapshot) return [];
    return [
      ...snapshot.state.map((row) => ({
        key: `state-${showSM(row.id)}`, time: smTime(row.timestamp),
        text: `Stato macchina: ${showSM(row.state)}${row.comment ? ` · ${showSM(row.comment)}` : ""}`,
      })),
      ...snapshot.alarms.map((row) => ({
        key: `message-${showSM(row.id)}`, time: smTime(row.timestamp),
        text: `Messaggio macchina #${showSM(row.number)} · ${showSM(row.description)}`,
      })),
    ].sort((a, b) => (b.time ?? -Infinity) - (a.time ?? -Infinity));
  }, [snapshot]);
  const truncated = snapshot && (snapshot.state.length === 5000 || snapshot.jobs.length === 5000 || snapshot.history.length === 5000 || snapshot.imports.length === 5000);
  const filtered = jobs.filter((item) => `${item.number} ${item.workstep} ${item.batch} ${item.itemName}`.toLowerCase().includes(search.toLowerCase()));

  const submit = async (values: AddJobValues) => {
    if (blockedReason) return { success: false, message: blockedReason };
    if (!snapshot || snapshot.importIssue) return { success: false, message: snapshot?.importIssue ?? "Database StateMonitor non disponibile." };
    const positive = (value: string | undefined) => Boolean(value && /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647);
    if (!values.Lavorazione.trim() || values.Lavorazione.trim().length > 50 ||
        !values.workstep?.trim() || values.workstep.trim().length > 50 ||
        !values.batch || !/^\d{1,19}$/.test(values.batch) || BigInt(values.batch) > 9223372036854775807n ||
        !positive(values.quantita) || (!uncertainSend && !values.itemName?.trim()) || (values.itemName?.trim().length ?? 0) > 250) {
      return { success: false, message: "Inserisci commessa (massimo 250 caratteri), Lavorazione e fase (massimo 50 caratteri), lotto e quantità produzione valida." };
    }
    if (values.batchQuantity ? !positive(values.batchQuantity) : !positive(String(BigInt(values.batch)))) {
      return { success: false, message: "Inserisci una quantità lotto intera positiva (massimo 2147483647). Se omessa, il numero lotto deve rientrare nello stesso intervallo." };
    }
    if (values.advanced?.plannedStart && values.advanced.latestEnd && values.advanced.latestEnd < values.advanced.plannedStart) {
      return { success: false, message: "La fine massima non può precedere l'inizio previsto." };
    }
    if (!window.confirm("Inviare questa Lavorazione al database reale di StateMonitor?")) {
      return { success: false, message: "Invio annullato." };
    }
    try {
      if (!externalId.current) {
        externalId.current = (await call<{ externalId: string }>("new-id")).externalId;
        localStorage.setItem(pendingIdKey, externalId.current);
      }
      await call("submit-workspace", {
        externalId: externalId.current, number: values.Lavorazione, workstep: values.workstep,
        batch: values.batch, targetQuantity: Number(values.quantita),
        batchQuantity: values.batchQuantity ? Number(values.batchQuantity) : undefined,
        itemName: values.itemName,
        ...values.advanced,
      });
      localStorage.removeItem(pendingIdKey);
      externalId.current = null;
      setUncertainSend(false);
      setSuccessMessage({ text: "Lavorazione inviata al database. L'esito di StateMonitor è visibile nelle Lavorazioni." });
      setRefreshKey((key) => key + 1);
      return { success: true };
    } catch (err) {
      setUncertainSend(Boolean(externalId.current));
      return { success: false, message: `${err instanceof Error ? err.message : "Invio fallito."} Se l'esito è incerto, controlla le importazioni e riprova con gli stessi dati.` };
    }
  };

  const exportReport = async (items: SMJob[]) => {
    try { await report(machineName, items, times, jobEvents); }
    catch (err) { setError(err instanceof Error ? err.message : "Creazione PDF fallita."); }
  };
  const submitControl = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await submit({ numeroOrdine: "", Lavorazione: number, quantita: quantity, workstep, batch, batchQuantity, itemName, advanced });
      if (result.success) {
        setNumber(""); setQuantity(""); setWorkstep(""); setBatch(""); setBatchQuantity(""); setItemName(""); setAdvanced(emptyAdvanced);
      } else {
        setError(result.message ?? "Invio fallito.");
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const exportPeriod = async () => {
    const start = selection.from ?? attributedSegments[0]?.from;
    const end = selection.to ?? attributedSegments[attributedSegments.length - 1]?.to;
    if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new Error("Seleziona un intervallo valido con dati disponibili.");
    }
    const keys = new Set(analysisSegments.map((segment) => segment.jobKey));
    const items = jobs.filter((item) => keys.has(item.key));
    if (!items.length) throw new Error("Nessuna Lavorazione attribuibile nel periodo selezionato.");
    if (!snapshot) throw new Error("Dati StateMonitor non disponibili.");
    await report(machineName, items, jobStateDurations(snapshot, jobEvents, { from: start, to: end }), jobEvents.filter((event) => event.time >= start && event.time < end));
  };

  const Container = embedded ? "div" : "main";

  return (
    <>
      {!embedded && <header className="bg-white border-b border-line px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-base font-bold">{tabTitles[tab]}</h1><p className="text-[11px] text-muted">{machineName} · StateMonitor</p></div>
        <span className="text-xs font-semibold text-muted">{snapshot ? "DATABASE COLLEGATO" : "DATABASE NON DISPONIBILE"}</span>
      </header>}
      <Container className={embedded ? "" : "flex-1 p-4"}><div className={embedded ? "flex flex-col gap-4" : "max-w-6xl mx-auto flex flex-col gap-4"}>
        {error && <ErrorBanner message={error} />}
        {snapshot?.errors.map((item) => <ErrorBanner key={item.source} message={`Lettura ${item.source}: ${item.message}`} />)}
        {snapshot?.importIssue && <ErrorBanner message={snapshot.importIssue} />}
        {stateAvailable && productive && active === null && <ErrorBanner tone="warning" message="StateMonitor segnala la macchina produttiva senza una Lavorazione attiva." />}
        {stateAvailable && productive && active === undefined && <ErrorBanner tone="warning" message="Macchina produttiva: la Lavorazione attiva non è verificabile nei dati StateMonitor." />}
        {truncated && <ErrorBanner tone="warning" message="Storico limitato alle ultime 5000 registrazioni per tabella; i tempi precedenti non sono inclusi." />}
        {successMessage && <p role="status" className="text-sm text-brand-700 bg-brand-50 border border-brand-100 rounded-lg p-3">{successMessage.text}</p>}
        {uncertainSend && <div className="text-xs bg-amber-50 border border-amber-200 rounded-lg p-3">
          Esito dell'ultimo invio potenzialmente incerto. Controlla l'elenco prima di cambiare i dati o iniziare un nuovo invio.
          Per riprovare un vecchio invio senza commessa, lascia il campo vuoto; una nuova Lavorazione richiede sempre la commessa.
          <button type="button" className="ml-2 underline" onClick={() => {
            if (window.confirm("Hai verificato l'esito in StateMonitor? Un nuovo ID potrebbe creare un duplicato.")) {
              localStorage.removeItem(pendingIdKey); externalId.current = null; setUncertainSend(false);
            }
          }}>Inizia un nuovo invio</button>
        </div>}
        {addOpen && <AddJobDialog stateMonitor allowLegacyRetry={uncertainSend} onClose={() => setAddOpen(false)} onSubmit={submit} />}

        {tab === "control" && <>
          <section className={`${card} p-6`}>
            <div className="flex items-center gap-2.5 mb-3">
              <span className="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center"><Activity size={16} /></span>
              <div><h2 className="text-sm font-bold">Dati per MES</h2>
                <p className="text-[11px] text-muted">Ultimi valori riportati da StateMonitor, non necessariamente in tempo reale.</p></div>
            </div>
            <div className="grid sm:grid-cols-2 gap-1.5">
              <StatusRow label="Stato (ultimo segnalato)" value="" active={stateAvailable && (latestState?.state === "IDLE" || productive)} activeText={showSM(latestState?.state)} inactiveText={stateAvailable ? showSM(latestState?.state) : "Non disponibile"} />
              <StatusRow label="Connessione macchina (ultima segnalata)" value="" active={connectionReported && connectionValue === "true"} activeText="Collegata" inactiveText={connectionReported ? "Non collegata" : "Non disponibile"} />
              <StatusRow label="Lavorazione attiva" value={active === undefined ? "Non verificabile" : active ? jobLabel(active) : "Nessuna segnalata"} />
            </div>
            <p className="text-xs text-muted mt-3">Stato registrato: {date(smTime(latestState?.timestamp))} · Connessione registrata: {date(smTime(connection?.timestamp))}.</p>
          </section>
          {canEdit && <MesWritePanel isConnected={!!snapshot && !snapshot.importIssue} machineRunning={false} blockedReason={blockedReason}
            numeroOrdine="" onNumeroOrdineChange={() => {}} Lavorazione={number} onLavorazioneChange={setNumber}
            quantita={quantity} onQuantitaChange={setQuantity} writeStatus={null} onSubmit={(event) => void submitControl(event)}
            channel="StateMonitor" busy={busy}
            stateMonitor={{ workstep, batch, batchQuantity, itemName, allowLegacyRetry: uncertainSend, advanced, onWorkstepChange: setWorkstep, onBatchChange: setBatch, onBatchQuantityChange: setBatchQuantity, onItemNameChange: setItemName, onAdvancedChange: setAdvanced }} />}
          <section className={`${card} min-w-0`}>
            <h2 className="text-sm font-bold">Stati e messaggi macchina</h2>
            <p className="text-xs text-muted mt-1 mb-3">Registrazioni riportate da StateMonitor; i messaggi non indicano necessariamente allarmi attivi.</p>
            {machineEvents.length ? <div className="max-h-[min(22vh,10rem)] overflow-auto pr-3 custom-scrollbar">
              <ul className="divide-y divide-line text-sm">
                {machineEvents.map((event) => <li key={event.key} className="flex items-start gap-2 py-2 px-1">
                  <span aria-hidden="true" className="mt-1.5 w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                  <span className="font-mono text-xs text-muted shrink-0">{date(event.time)}</span>
                  <span className="font-medium break-words min-w-0">{event.text}</span>
                </li>)}
              </ul>
            </div> : <p className="text-sm text-muted">Nessuna registrazione disponibile.</p>}
          </section>
        </>}

        {tab === "jobs" && (selected !== null ? (
          <section className="flex flex-col gap-4">
            <button type="button" onClick={() => { if (onBack) onBack(); else setSelected(null); setChartOpen(false); }} className="self-start flex items-center gap-1.5 text-sm font-semibold text-muted"><ArrowLeft size={16} /> {onBack ? "Torna all'analisi" : "Tutte le Lavorazioni"}</button>
            {!job ? <p className="text-sm text-muted">{snapshot ? "Lavorazione non disponibile." : error ? "Dati della Lavorazione non disponibili." : "Caricamento…"}</p> : <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-3"><h2 className="text-xl font-bold">{job.number}</h2><span className="text-xs"><JobState state={job.state} /></span></div>
                  <p className="text-sm text-muted mt-0.5">{job.itemName ? `Commessa ${job.itemName}` : "Senza com."} · Fase {job.workstep} · Lotto {job.batch}</p>
                </div>
                <button type="button" onClick={() => void exportReport([job])} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer shadow-xs"><FileDown size={15} /> PDF</button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <div className="px-3 py-2 rounded-xl border border-brand-500 bg-brand-500 text-white shadow-sm">
                  <p className="text-[11px] uppercase tracking-wide font-semibold text-white/80">Pezzi</p>
                  <p className="mt-0.5 text-base font-extrabold font-mono leading-tight">{showSM(job.ok)} / {showSM(job.target)}</p>
                  <p className="text-xs mt-0.5 text-white/80">buoni / richiesti</p>
                </div>
                {[
                  ["Esito importazione", importText(job), job.importMessage],
                  ["Avviata", observedDuration(times.get(job.key)?.started), ""],
                  ["Preparazione", observedDuration(times.get(job.key)?.preparation), ""],
                  ["Run time · produzione", runTime(job), ""],
                  ["Durata totale", observedDuration(times.get(job.key)?.total), ""],
                ].map(([label, value, detail]) => <div key={label} className="min-w-0 px-3 py-2 rounded-xl border border-line bg-white shadow-sm">
                  <p className="text-[11px] uppercase tracking-wide font-semibold text-muted">{label}</p>
                  <p className="mt-0.5 text-base font-extrabold font-mono leading-tight break-words">{value}</p>
                  {detail && <p className="text-xs mt-0.5 text-muted break-words">{detail}</p>}
                </div>)}
              </div>
              <p className="text-xs text-muted">Tempi dalle transizioni concluse StateMonitor; — indica nessun intervallo concluso disponibile. La durata totale comprende avviata, preparazione e produzione disponibili.</p>
              <div className={`${card} min-w-0`}>
                <h3 className="text-xs font-bold uppercase text-muted mb-2">Stati della Lavorazione</h3>
                <p className="text-xs text-muted mb-2">Transizioni e quantità riportate da StateMonitor per ogni stato.</p>
                {jobEvents.some((event) => event.key === job.key) ? <div className={`${chartOpen ? "max-h-[min(30vh,18rem)]" : "max-h-[min(60vh,36rem)]"} overflow-auto pr-2 custom-scrollbar`}>
                  <table className="w-full min-w-[760px] text-sm text-left">
                    <thead className="sticky top-0 bg-white shadow-xs text-xs text-muted"><tr>{["Stato", "Data", "Richiesti", "Buoni", "Totale", "Scarti", "Rilavorazione", "Nota", "Commento"].map((heading) => <th key={heading} className="px-2 py-2">{heading}</th>)}</tr></thead>
                    <tbody className="divide-y divide-line">{jobEvents.filter((event) => event.key === job.key).slice().reverse().map((event, index) => <tr key={`${event.time}-${index}`} className="hover:bg-canvas/50">
                      <td className="px-2 py-2"><JobState state={event.state} /></td><td className="px-2 whitespace-nowrap">{date(event.time)}</td>
                      <td className="px-2">{showSM(event.target)}</td><td className="px-2">{showSM(event.ok)}</td><td className="px-2">{showSM(event.total)}</td>
                      <td className="px-2">{showSM(event.scrap)}</td><td className="px-2">{showSM(event.rework)}</td><td className="px-2">{showSM(event.note)}</td><td className="px-2">{showSM(event.comment)}</td>
                    </tr>)}</tbody>
                  </table>
                </div> : <p className="text-sm text-muted">Nessuno stato della Lavorazione disponibile.</p>}
              </div>
              <div className={card}>
                <button type="button" aria-expanded={chartOpen} onClick={() => setChartOpen((open) => !open)}
                  className={`flex w-full items-center justify-between gap-4 text-left cursor-pointer ${chartOpen ? "mb-2" : ""}`}>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Lavoro per Lavorazione</span>
                  {chartOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {chartOpen && <PieChart compact label={`Stati della Lavorazione ${jobLabel(job)}`} slices={statePieSlices((() => {
                  const totals = times.get(job.key);
                  return [
                    { label: "AVVIATA", color: stateColors.started, duration: totals?.started ?? 0 },
                    { label: "PREPARAZIONE", color: stateColors.preparation, duration: totals?.preparation ?? 0 },
                    { label: "PRODUZIONE", color: stateColors.run, duration: totals?.production ?? 0 },
                  ].filter((state) => state.duration > 0);
                })(), duration)} />}
              </div>
            </>}
          </section>
        ) : (
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><ClipboardList className="text-brand-600" size={20} /><div><h2 className="text-base font-bold">Lavorazioni</h2><p className="text-xs text-muted">Dati e risposte StateMonitor · {jobs.length} totali</p></div></div>
              <div className="flex gap-2">{canEdit && <button type="button" disabled={!snapshot || !!snapshot.importIssue || !!blockedReason} title={blockedReason ?? snapshot?.importIssue ?? undefined} onClick={() => setAddOpen(true)} className="flex items-center gap-1 bg-brand-500 text-white px-3 py-2 rounded-lg text-sm font-semibold disabled:opacity-40"><Plus size={15} /> Aggiungi Lavorazione</button>}
                <input type="search" aria-label="Cerca Lavorazione" placeholder="Cerca Lavorazione..." value={search} onChange={(event) => setSearch(event.target.value)} className="border border-line bg-white rounded-lg px-3 py-2 text-sm" /></div></div>
            {blockedReason && <p className="text-xs font-semibold text-amber-900">{blockedReason}</p>}
            <p className="text-xs text-muted">Modifica, eliminazione, azzeramento e riordino non sono disponibili qui: gestiscili in StateMonitor.</p>
            {!snapshot ? <p className="text-sm text-muted">Dati non disponibili.</p> : !filtered.length ? <div className={`${card} text-center text-sm text-muted`}>Nessuna Lavorazione disponibile.</div> :
              <div className="bg-white border border-line rounded-xl overflow-x-auto"><table className="w-full min-w-[800px] text-sm text-left"><thead className="bg-canvas/50 text-xs uppercase text-muted"><tr>{["Lavorazione", "Fase", "Lotto", "Produzione", "Stato", "Importazione", "Run time", "Ultima registrazione"].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">{filtered.map((item) => <tr key={item.key} onClick={() => setSelected(item.key)} className="cursor-pointer hover:bg-brand-50/60">
                  <td className="px-3 py-3 font-bold">{item.number}</td><td className="px-3">{item.workstep}</td><td className="px-3">{item.batch}</td>
                  <td className="px-3">{showSM(item.ok)} / {showSM(item.target)}</td><td className="px-3"><JobState state={item.state} /></td>
                  <td className="px-3" title={item.importMessage}>{importText(item)}{item.importMessage && ` · ${item.importMessage}`}</td><td className="px-3">{runTime(item)}</td><td className="px-3">{date(item.timestamp ?? item.importTimestamp)}</td>
                </tr>)}</tbody></table></div>}
          </section>
        ))}

        {tab === "analysis" && <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between"><div className="flex items-center gap-2"><BarChart3 size={18} className="text-brand-600" /><div><h2 className="font-bold">Storico macchina</h2><p className="text-xs text-muted">Stati riportati da StateMonitor</p></div></div></div>
          <p className="text-xs text-muted">Lo storico si ferma all'ultima registrazione disponibile. Sono esclusi gli intervalli senza Lavorazione verificabile e gli stati macchina non riconosciuti, salvo STARTED o MOUNT verificati. L'azzeramento dei dati è gestito da StateMonitor.</p>
          <div className={`${card} flex flex-col gap-3`}>
            <button type="button" aria-expanded={analysisExpanded} onClick={() => setAnalysisExpanded((value) => !value)} className="flex items-center gap-2 text-left">
              <Database size={15} className="text-brand-600" /><span className="flex-1 text-xs font-bold uppercase tracking-wide text-muted">Dati disponibili</span>
              {analysisExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {analysisExpanded && (attributedSegments.length ? <>
              <p className="text-sm font-bold">Dal {date(attributedSegments[0].from)} al {date(attributedSegments[attributedSegments.length - 1].to)}</p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {[["Intervallo selezionato riconosciuto", observedDuration(stateTotals.run + stateTotals.stop + stateTotals.started + stateTotals.preparation)], ["Stati macchina", String(snapshot?.state.length ?? 0)], ["Lavorazioni", String(jobs.length)]].map(([label, value]) =>
                  <div key={label} className="rounded-lg bg-canvas px-3 py-2"><p className="text-[10px] font-bold uppercase text-muted">{label}</p><p className="text-sm font-bold">{value}</p></div>)}
              </div>
            </> : <p className="text-sm text-muted">Storico insufficiente o non disponibile.</p>)}
            <AnalysisPeriodFilter oldest={attributedSegments[0]?.from ?? null} newest={attributedSegments[attributedSegments.length - 1]?.to ?? null} selection={selection} onChange={setSelection} onExport={exportPeriod} />
          </div>
          <div className={card}>
            <h3 className="text-xs font-bold uppercase tracking-wide text-muted mb-3">Stato macchina · periodo selezionato</h3>
            <PieChart breakdown compact label={`Stato macchina ${machineName}`} slices={stateBreakdownSlices(analysisRows, duration, ([
              { id: "run", label: "PRODUZIONE", color: stateColors.run },
              { id: "started", label: "START", color: stateColors.started },
              { id: "preparation", label: "PREPARAZIONE", color: stateColors.preparation },
              { id: "stop", label: "NON IN USO", color: stateColors.stop },
            ] as (BreakdownState & { id: keyof typeof stateTotals })[]).filter((state) => stateTotals[state.id] > 0))} />
            <p className="text-xs text-muted mt-3">STARTED e MOUNT verificati indicano start e preparazione; IDLE indica macchina non in uso, non necessariamente spenta.</p>
          </div>
          <AnalysisJobsList searchable rows={analysisRows} formatDuration={duration} onOpenJob={onOpenJob ? (item) => onOpenJob(item.jobId) : undefined} />
          <p className="text-xs text-muted">Le commesse precedenti possono contenere nomi pezzo o essere vuote.</p>
        </section>}
      </div></Container>
    </>
  );
}
