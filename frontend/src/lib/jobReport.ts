import { downloadPdf, PDF_CROSS, PDF_TICK, type PdfSection } from "./pdf";
import type { JobCycle, JobEvent, JobsResult, JobSummary, StateSegment, Timeline } from "../types/types";

const NO_JOB = "Senza Lavorazione";
const dateTime = (t: number) => new Date(t).toLocaleString("it-IT");
const clock = (t: number) => new Date(t).toLocaleTimeString("it-IT");

function duration(ms: number | null): string {
  if (ms === null) return "-";
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h} h ${String(m).padStart(2, "0")} min ${String(s).padStart(2, "0")} s`;
  if (m) return `${m} min ${String(s).padStart(2, "0")} s`;
  return `${s} s`;
}

const EVENT_TEXT = {
  "cycle-start": "Inizio ciclo",
  "cycle-end": "Fine ciclo",
  wait: "Macchina in WAIT",
  "wait-end": "Fine WAIT",
} as const;
const STATE_TEXT = { run: "RUN", stop: "OFF", alarm: "ERRORE" } as const;

// Both tables are printed two rows side by side: 4 columns for cycles (8 printed), 3 for activity (6 printed).
const COLUMN_WIDTHS = [0.32, 0.4, 0.28];
const CYCLE_COLUMNS = ["Inizio", "Fine", "Durata", "Produzione"];
const CYCLE_WIDTHS = [0.34, 0.2, 0.28, 0.18];
const ACTIVITY_COLUMNS = ["Data", "Evento", "Durata"];

const cycleMark = (c: JobCycle) => (c.live ? "in corso" : c.isProduction !== false ? PDF_TICK : PDF_CROSS);

export interface JobReportData {
  summary: JobSummary;
  cycles: JobCycle[];
  events: JobEvent[];
  states: StateSegment[];
  cycleTimeIsRun?: boolean;
}

const jobName = (summary: JobSummary) => summary.Lavorazione || NO_JOB;
const inactiveMs = (states: StateSegment[]) =>
  states.filter((s) => s.state === "stop").reduce((a, s) => a + s.to - s.from, 0);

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
      total: `${produced} produzione / ${cycles.length} cicli`,
      columns: data.cycleTimeIsRun ? ["Inizio", "Fine", "Tempo RUN", "Produzione"] : CYCLE_COLUMNS,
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
  const [list, timeline] = await Promise.all([
    post<JobsResult>(dataApi, "jobs", period),
    post<Timeline>(dataApi, "timeline", period),
  ]);
  const jobs: JobReportData[] = [];
  for (const job of list.jobs) {
    const states = timeline.states.filter((s) => s.job === job.Lavorazione);
    if (!states.length) continue;
    const detail = (await post<JobsResult>(dataApi, "jobs", { ...period, Lavorazione: job.Lavorazione })).detail;
    if (detail) jobs.push({ summary: detail.summary, cycles: detail.cycles, events: detail.events, states, cycleTimeIsRun: true });
  }
  if (jobs.length) await downloadPeriodPdf(period, jobs, machineName);
  return jobs.length;
}

export async function downloadJobPdf(data: JobReportData, machineName: string): Promise<void> {
  const { summary } = data;
  const name = jobName(summary);
  await downloadPdf({
    machineName,
    filename: `Lavorazione-${name.replace(/[^\w-]+/g, "_")}-${fileDate()}.pdf`,
    title: `Lavorazione ${name}`,
    subtitle: `${summary.ordine ? `Ordine ${summary.ordine} · ` : ""}dal ${dateTime(summary.firstSeen)} al ${dateTime(summary.lastSeen)}`,
    summary: [
      {
        label: "Produzione",
        value: `${summary.qtaProdotta}/${summary.qtaRichiesta || "-"}`,
        note: "Pezzi prodotti sul richiesto (cicli esclusi non contati).",
      },
      { label: "Cicli totali", value: String(summary.cycles), note: "Tutti i cicli registrati, anche non produzione." },
      {
        label: "Non produzione",
        value: String(summary.cycles - summary.qtaProdotta),
        note: "Cicli esclusi dalla produzione (X).",
      },
      { label: data.cycleTimeIsRun ? "Tempo RUN medio" : "Ciclo medio", value: duration(summary.avgCycleMs), note: data.cycleTimeIsRun ? "Tempo medio in RUN per ciclo." : "Durata media da inizio a fine ciclo." },
      { label: "Macchina run time", value: duration(summary.workMs), note: "Tempo con macchina in RUN." },
      { label: "Macchina inattiva", value: duration(inactiveMs(data.states)), note: "Tempo con macchina ferma (OFF)." },
      { label: "Allarmi", value: String(summary.alarms), note: `In allarme per ${duration(summary.alarmMs)}.` },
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
export async function downloadPeriodPdf(period: { from: number; to: number }, jobs: JobReportData[], machineName: string): Promise<void> {
  const total = (pick: (j: JobReportData) => number) => jobs.reduce((a, j) => a + pick(j), 0);
  await downloadPdf({
    machineName,
    filename: `analisi-Lavorazioni-${fileDate()}.pdf`,
    title: "Analisi Lavorazioni",
    subtitle: `Dal ${dateTime(period.from)} al ${dateTime(period.to)}`,
    summary: [
      { label: "Lavorazioni", value: String(jobs.length), note: "Lavorate nel periodo scelto." },
      { label: "Produzione", value: String(total((j) => j.summary.qtaProdotta)), note: "Pezzi prodotti, cicli esclusi non contati." },
      { label: "Cicli totali", value: String(total((j) => j.summary.cycles)), note: "Tutti i cicli, anche non produzione." },
      {
        label: "Non produzione",
        value: String(total((j) => j.summary.cycles - j.summary.qtaProdotta)),
        note: "Cicli esclusi dalla produzione (X).",
      },
      { label: "Macchina run time", value: duration(total((j) => j.summary.workMs)), note: "Tempo con macchina in RUN." },
      { label: "Macchina inattiva", value: duration(total((j) => inactiveMs(j.states))), note: "Tempo con macchina ferma (OFF)." },
      { label: "Allarmi", value: String(total((j) => j.summary.alarms)), note: "Allarmi registrati nel periodo." },
      {
        label: "Lavorazioni finite",
        value: String(jobs.filter((j) => j.summary.stato === "finished").length),
        note: "Quantità richiesta raggiunta.",
      },
    ],
    columns: CYCLE_COLUMNS,
    numericColumns: [2],
    columnWidths: CYCLE_WIDTHS,
    sections: jobs.flatMap((job) => jobSections(job, `Lavorazione ${jobName(job.summary)}`)),
  });
}
