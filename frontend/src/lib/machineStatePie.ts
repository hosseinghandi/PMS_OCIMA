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
    run: item.runMs, stop: item.stopMs, alarm: item.alarmMs,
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
