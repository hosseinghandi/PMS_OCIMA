import { downloadPdf, type PdfSection } from "./pdf";
import { formatDuration } from "./duration";
import type { CycleMerge, JobCycle, JobEvent, JobsResult, JobSummary, StateSegment, Timeline } from "../types/types";

const NO_JOB = "Senza Lavorazione";
const dateTime = (t: number) => new Date(t).toLocaleString("it-IT");
const clock = (t: number) => new Date(t).toLocaleTimeString("it-IT");

const duration = formatDuration;

const EVENT_TEXT = {
  "cycle-start": "Inizio ciclo",
  "cycle-end": "Fine ciclo",
  wait: "Macchina in WAIT",
  "wait-end": "Fine WAIT",
} as const;
const STATE_TEXT = { run: "RUN", stop: "NON IN USO", alarm: "ERRORE" } as const;

// Both tables are printed two rows side by side: 4 columns for cycles (8 printed), 3 for activity (6 printed).
const COLUMN_WIDTHS = [0.32, 0.4, 0.28];
const CYCLE_COLUMNS = ["Inizio", "Fine", "Durata", "Tipo"];
const CYCLE_WIDTHS = [0.34, 0.2, 0.28, 0.18];
const ACTIVITY_COLUMNS = ["Data", "Evento", "Durata"];

const cycleMark = (c: JobCycle) => `${c.isPreparation ? "Prep." : c.live ? "in corso" : "Prod."}${c.mergeGroup ? ` G${c.mergeGroup}` : ""}`;

export interface JobReportData {
  summary: JobSummary;
  cycles: JobCycle[];
  cycleMerges: CycleMerge[];
  events: JobEvent[];
  states: StateSegment[];
  totals: Timeline["jobs"][number] | null;
  cycleTimeIsRun?: boolean;
}

const jobName = (summary: JobSummary) => summary.Lavorazione || NO_JOB;
function jobSections(data: JobReportData, groupTitle?: string): PdfSection[] {
  const { cycles, events, states } = data;

  // One chronological list (latest first): state periods with their duration, plus the cycle signals.
  const activity = [
    ...states.map((s) => ({
      t: s.from,
      order: 0,
      text: `Macchina ${STATE_TEXT[s.state]}${s.state === "alarm" ? ` #${s.code}` : ""}`,
      duration: duration(s.to - s.from),
    })),
    ...events.flatMap((e) =>
      e.type === "cycle-start" || e.type === "cycle-end" || e.type === "wait" || e.type === "wait-end"
        ? [{ t: e.t, order: 1, text: EVENT_TEXT[e.type], duration: "" }]
        : [],
    ),
  ].sort((a, b) => b.t - a.t || b.order - a.order);

  const produced = cycles.filter((c) => !c.live && c.isProduction !== false).length;

  return [
    {
      groupTitle,
      heading: "Cicli (inizio ciclo - fine ciclo)",
      total: `${produced} cicli produzione / ${cycles.length} cicli`,
      columns: data.cycleTimeIsRun ? ["Inizio", "Fine", "Tempo RUN", "Tipo"] : CYCLE_COLUMNS,
      columnWidths: CYCLE_WIDTHS,
      numericColumns: [2],
      paired: true,
      rows: cycles.length
        ? cycles.map((c) => [
            dateTime(c.start),
            c.live ? "in corso" : clock(c.end),
            duration(c.durationMs),
            cycleMark(c),
          ])
        : [["Nessun ciclo registrato", "", "", ""]],
    },
    ...(data.cycleMerges.length ? [{
      heading: "Gruppi di cicli (RUN intero gruppo)",
      total: `${data.cycleMerges.length} gruppi`,
      columns: ["Gruppo", "Cicli produzione", "Tempo RUN"],
      columnWidths: COLUMN_WIDTHS,
      numericColumns: [1, 2],
      rows: data.cycleMerges.map((merge, index) => [
        `G${index + 1}`,
        `${merge.productionCycles}/${merge.starts.length}`,
        duration(merge.durationMs),
      ]),
    }] : []),
    {
      heading: "Attività e stato macchina",
      total: `${activity.length} voci`,
      columns: ACTIVITY_COLUMNS,
      columnWidths: COLUMN_WIDTHS,
      numericColumns: [2],
      paired: true,
      rows: activity.length
        ? activity.map((r) => [dateTime(r.t), r.text, r.duration])
        : [["Nessuna attività registrata", "", ""]],
    },
  ];
}

const fileDate = () => new Date().toISOString().slice(0, 10);

async function post<T>(dataApi: string, endpoint: string, body: object): Promise<T> {
  const response = await fetch(`/api/${dataApi}/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = (await response.json()) as T & { message?: string };
  if (!response.ok) throw new Error(result.message || "Richiesta non riuscita.");
  return result;
}

// Loads every Lavorazione worked on in the period, with its cycles, events and machine states.
export async function downloadPeriodReport(dataApi: string, period: { from: number; to: number }, machineName: string): Promise<number> {
  const timeline = await post<Timeline>(dataApi, "timeline", period);
  const jobs: JobReportData[] = [];
  for (const totals of timeline.jobs) {
    const states = timeline.states.filter((s) => s.job === totals.job);
    const detail = (await post<JobsResult>(dataApi, "jobs", { Lavorazione: totals.job })).detail;
    if (!detail) throw new Error(`Lavorazione non disponibile: ${totals.job || NO_JOB}`);
    const cycles = detail.cycles.filter((cycle) => cycle.start < period.to && cycle.end >= period.from);
    const events = detail.events.filter((event) => event.t >= period.from && event.t <= period.to);
    jobs.push({ summary: detail.summary, cycles, cycleMerges: detail.cycleMerges, events, states, totals, cycleTimeIsRun: true });
  }
  if (jobs.length) await downloadPeriodPdf(period, jobs, machineName, timeline);
  return jobs.length;
}

export async function downloadJobPdf(data: JobReportData, machineName: string): Promise<void> {
  const { summary } = data;
  const name = jobName(summary);
  await downloadPdf({
    machineName,
    filename: `Lavorazione-${name.replace(/[^\w-]+/g, "_")}-${fileDate()}.pdf`,
    title: `Lavorazione ${name}`,
    subtitle: `${summary.ordine ? `Commessa ${summary.ordine}` : "Senza com."} · dal ${dateTime(summary.firstSeen)} al ${dateTime(summary.lastSeen)}`,
    summary: [
      {
        label: "Produzione",
        value: `${summary.qtaProdotta}/${summary.qtaRichiesta || "-"}`,
        note: "Pezzi prodotti sul richiesto; i gruppi contano come un pezzo.",
      },
      { label: "RUN produzione", value: data.totals ? duration(data.totals.productionMs) : "—", note: "Tempo RUN esclusa la preparazione." },
      { label: "Preparazione", value: data.totals ? duration(data.totals.preparationMs) : "—", note: "Tempo RUN dei cicli di preparazione." },
      { label: "Tempo RUN totale", value: data.totals ? duration(data.totals.runMs) : "—", note: "Produzione e preparazione." },
      { label: "Macchina non in uso", value: data.totals ? duration(data.totals.stopMs) : "—", note: "Tempo con macchina ferma." },
      { label: "Allarmi", value: String(summary.alarms), note: data.totals ? `In allarme per ${duration(data.totals.alarmMs)}.` : "Durata non disponibile." },
      {
        label: "Stato",
        value: summary.stato === "finished" ? "Finita" : summary.stato === "in corso" ? "In corso" : "Ferma",
        note: "Finita quando la produzione raggiunge la quantità richiesta.",
      },
    ],
    columns: CYCLE_COLUMNS,
    numericColumns: [2],
    columnWidths: CYCLE_WIDTHS,
    sections: jobSections(data),
  });
}

// One report for the whole analysis period: a pair of tables for every Lavorazione.
export async function downloadPeriodPdf(period: { from: number; to: number }, jobs: JobReportData[], machineName: string, timeline: Timeline): Promise<void> {
  const totalTime = (pick: (j: Timeline["jobs"][number]) => number) => timeline.jobs.reduce((a, j) => a + pick(j), 0);
  const listedProduction = jobs.reduce((sum, job) => {
    const singles = job.cycles.filter((cycle) => !cycle.live && cycle.isProduction !== false &&
      cycle.mergeGroup === undefined && cycle.end >= period.from && cycle.end <= period.to).length;
    const visibleGroups = new Set(job.cycles.map((cycle) => cycle.mergeGroup));
    const groups = job.cycleMerges.filter((merge, index) => visibleGroups.has(index + 1) &&
      merge.productionEnd !== null && merge.productionEnd >= period.from && merge.productionEnd <= period.to).length;
    return sum + singles + groups;
  }, 0);
  await downloadPdf({
    machineName,
    filename: `analisi-Lavorazioni-${fileDate()}.pdf`,
    title: "Analisi Lavorazioni",
    subtitle: `Dal ${dateTime(period.from)} al ${dateTime(period.to)} · Dettaglio limitato agli ultimi 1000 cicli e 500 eventi per Lavorazione${timeline.statesTruncated ? " e alle ultime 4000 transizioni di stato" : ""}.`,
    summary: [
      { label: "Lavorazioni", value: String(jobs.length), note: "Lavorate nel periodo scelto." },
      { label: "Produzione (dettaglio)", value: String(listedProduction), note: "Pezzi dei cicli elencati; gruppi contati alla fine dell'ultimo ciclo." },
      { label: "RUN produzione", value: duration(totalTime((j) => j.productionMs)), note: "Tempo RUN esclusa la preparazione." },
      { label: "Preparazione", value: duration(totalTime((j) => j.preparationMs)), note: "Tempo RUN dei cicli di preparazione." },
      { label: "Tempo RUN totale", value: duration(totalTime((j) => j.runMs)), note: "Produzione e preparazione." },
      { label: "Macchina non in uso", value: duration(totalTime((j) => j.stopMs)), note: "Tempo con macchina ferma." },
      { label: "Tempo errore", value: duration(totalTime((j) => j.alarmMs)), note: "Tempo macchina in allarme." },
    ],
    columns: CYCLE_COLUMNS,
    numericColumns: [2],
    columnWidths: CYCLE_WIDTHS,
    sections: jobs.flatMap((job) => jobSections(job, `Lavorazione ${jobName(job.summary)}`)),
  });
}
