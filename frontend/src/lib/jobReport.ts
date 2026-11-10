import { downloadPdf, type PdfSection } from "./pdf";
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
} as const;
const STATE_TEXT = { run: "RUN", stop: "OFF", alarm: "ERRORE" } as const;

// Every table has three columns with the same widths, so the tables line up.
const COLUMN_WIDTHS = [0.3, 0.45, 0.25];
const CYCLE_COLUMNS = ["Inizio", "Fine", "Durata"];
const ACTIVITY_COLUMNS = ["Data", "Evento", "Durata"];

export interface JobReportData {
  summary: JobSummary;
  cycles: JobCycle[];
  events: JobEvent[];
  states: StateSegment[];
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
      e.type === "cycle-start" || e.type === "cycle-end"
        ? [{ t: e.t, order: 1, text: EVENT_TEXT[e.type], duration: "" }]
        : [],
    ),
  ].sort((a, b) => b.t - a.t || b.order - a.order);

  return [
    {
      groupTitle,
      heading: "Cicli (inizio ciclo - stop macchina)",
      total: `${cycles.length} cicli`,
      columns: CYCLE_COLUMNS,
      rows: cycles.length
        ? cycles.map((c) => [dateTime(c.start), c.live ? "in corso" : clock(c.end), duration(c.durationMs)])
        : [["Nessun ciclo registrato", "", ""]],
    },
    {
      heading: "Attività e stato macchina",
      total: `${activity.length} voci`,
      columns: ACTIVITY_COLUMNS,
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
    if (detail) jobs.push({ summary: detail.summary, cycles: detail.cycles, events: detail.events, states });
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
      { label: "Macchina run time", value: duration(summary.workMs) },
      { label: "Macchina inattiva", value: duration(inactiveMs(data.states)) },
      { label: "Allarmi", value: String(summary.alarms) },
      { label: "Cicli", value: String(summary.cycles) },
      { label: "Ciclo medio", value: duration(summary.avgCycleMs) },
    ],
    columns: CYCLE_COLUMNS,
    numericColumns: [2],
    columnWidths: COLUMN_WIDTHS,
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
      { label: "Lavorazioni", value: String(jobs.length) },
      { label: "Macchina run time", value: duration(total((j) => j.summary.workMs)) },
      { label: "Macchina inattiva", value: duration(total((j) => inactiveMs(j.states))) },
      { label: "Allarmi", value: String(total((j) => j.summary.alarms)) },
      { label: "Cicli", value: String(total((j) => j.summary.cycles)) },
    ],
    columns: CYCLE_COLUMNS,
    numericColumns: [2],
    columnWidths: COLUMN_WIDTHS,
    sections: jobs.flatMap((job) => jobSections(job, `Lavorazione ${jobName(job.summary)}`)),
  });
}
