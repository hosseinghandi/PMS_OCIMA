import type { PieSlice } from "../components/PieChart";
import type { Timeline } from "../types/types";
import { jobLabel, type SMJob, type SMStateSegment } from "./stateMonitor";

type StateDuration = { label: string; color: string; duration: number };

export const stateColors = { run: "#72bc91", stop: "#b1bac1", alarm: "#d98686", preparation: "#e7bb78", started: "#9bc5db" } as const;

export function timelineStateDurations(jobs: Timeline["jobs"]): { run: number; stop: number; alarm: number } {
  return jobs.reduce((sum, job) => ({
    run: sum.run + job.runMs,
    stop: sum.stop + job.stopMs,
    alarm: sum.alarm + job.alarmMs,
  }), { run: 0, stop: 0, alarm: 0 });
}

export function timelineAnalysisRows(jobs: Timeline["jobs"]) {
  return jobs.map((item) => ({
    jobId: item.job, job: item.job || "Senza Lavorazione", commission: item.ordine,
    run: item.productionMs, preparation: item.preparationMs, stop: item.stopMs, alarm: item.alarmMs,
  }));
}

export type SMAnalysisDurations = { run: number; stop: number; started: number; preparation: number };

function stateMonitorCategory(segment: SMStateSegment): keyof SMAnalysisDurations | null {
  if (segment.jobState === "STARTED") return "started";
  if (segment.jobState === "MOUNT") return "preparation";
  return segment.state === "unknown" ? null : segment.state;
}

export function attributedStateMonitorSegments(segments: SMStateSegment[]): SMStateSegment[] {
  return segments.filter((segment) => segment.jobKey !== null && stateMonitorCategory(segment) !== null);
}

export function stateMonitorDurations(segments: SMStateSegment[]): SMAnalysisDurations {
  const totals = { run: 0, stop: 0, started: 0, preparation: 0 };
  for (const segment of segments) {
    const category = stateMonitorCategory(segment);
    if (category) totals[category] += segment.to - segment.from;
  }
  return totals;
}

export function stateMonitorAnalysisRows(jobs: SMJob[], segments: SMStateSegment[]) {
  const jobsByKey = new Map(jobs.map((job) => [job.key, job]));
  const rows = new Map<string, { jobId: string; job: string; commission: string; alarm: null; stateMonitor: true } & SMAnalysisDurations>();
  for (const segment of segments) {
    const job = segment.jobKey ? jobsByKey.get(segment.jobKey) : undefined;
    const category = stateMonitorCategory(segment);
    if (!job || !category) continue;
    const row = rows.get(job.key) ?? {
      jobId: job.key, job: jobLabel(job), commission: job.itemName, alarm: null, stateMonitor: true as const,
      run: 0, stop: 0, started: 0, preparation: 0,
    };
    row[category] += segment.to - segment.from;
    rows.set(job.key, row);
  }
  return [...rows.values()];
}

export function statePieSlices(states: StateDuration[], formatDuration: (ms: number) => string): PieSlice[] {
  const total = states.reduce((sum, state) => sum + state.duration, 0);
  const invalid = states.some((state) => !Number.isFinite(state.duration) || state.duration < 0) || !Number.isFinite(total);
  return states.map((state) => ({
    label: state.label,
    color: state.color,
    percentage: invalid ? NaN : total === 0 ? 0 : state.duration / total * 100,
    detail: formatDuration(state.duration),
  }));
}

const breakdownPalette = ["#4f8fc0", "#e0a458", "#8b7fc7", "#5fb3a1", "#c97b9b", "#a3b565", "#d1705f", "#6f8ea8"];
// Beyond the base palette, spread hues so every slice stays distinguishable.
const breakdownColor = (index: number) => index < breakdownPalette.length ? breakdownPalette[index] : `hsl(${Math.round(index * 137.5) % 360} 45% ${index % 2 ? 58 : 48}%)`;

type BreakdownKey = "run" | "stop" | "alarm" | "started" | "preparation";
type BreakdownRow = { job: string; commission: string } & Partial<Record<BreakdownKey, number | null>>;
export type BreakdownState = { id: BreakdownKey; label: string; color: string };

export const timelineBreakdownStates: BreakdownState[] = [
  { id: "run", label: "RUN PRODUZIONE", color: stateColors.run },
  { id: "preparation", label: "PREPARAZIONE", color: stateColors.preparation },
  { id: "stop", label: "NON IN USO", color: stateColors.stop },
  { id: "alarm", label: "ERRORE", color: stateColors.alarm },
];

// One slice per state, each carrying its split by Lavorazione and by Commessa; the first state is selected by default in PieChart.
export function stateBreakdownSlices(rows: BreakdownRow[], formatDuration: (ms: number) => string, states: BreakdownState[] = timelineBreakdownStates): PieSlice[] {
  const split = (id: BreakdownKey, by: "job" | "commission") => {
    const groups = new Map<string, number>();
    for (const row of rows) {
      const key = by === "job" ? row.job || "Senza Lavorazione" : row.commission.trim() || "Senza com.";
      groups.set(key, (groups.get(key) ?? 0) + (row[id] ?? 0));
    }
    const entries = [...groups.entries()].filter(([, duration]) => duration > 0).sort((a, b) => b[1] - a[1]);
    return statePieSlices(entries.map(([label, duration], index) => ({ label, color: breakdownColor(index), duration })), formatDuration);
  };
  const totals = states.map((state) => rows.reduce((sum, row) => sum + (row[state.id] ?? 0), 0));
  return statePieSlices(states.map((state, index) => ({ label: state.label, color: state.color, duration: totals[index] })), formatDuration)
    .map((slice, index) => ({
      ...slice, id: states[index].id,
      breakdowns: [{ key: "job", title: "Per Lavorazione", slices: split(states[index].id, "job") }, { key: "commission", title: "Per Commessa", slices: split(states[index].id, "commission") }],
    }));
}