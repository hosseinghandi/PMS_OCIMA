import { formatDuration } from "./duration";

export type SMValue = string | number | boolean | null;
export type SMRow = Record<string, SMValue>;
export type SMSnapshot = {
  state: SMRow[];
  data: SMRow[];
  alarms: SMRow[];
  imports: SMRow[];
  jobs: SMRow[];
  history: SMRow[];
  programs: SMRow[];
  errors: { source: string; message: string }[];
  importIssue: string | null;
  localCommissions?: Record<string, string>;
};

export type SMJob = {
  key: string;
  number: string;
  workstep: string;
  batch: string;
  itemName: string;
  target: SMValue;
  ok: SMValue;
  total: SMValue;
  scrap: SMValue;
  rework: SMValue;
  state: string;
  timestamp: number | null;
  importStatus: SMValue;
  importMessage: string;
  importTimestamp: number | null;
};

export type SMStateSegment = {
  from: number;
  to: number;
  state: "run" | "stop" | "unknown";
  job: string;
  jobKey: string | null;
  jobState: string | null;
  code: number;
};

export type SMJobEvent = {
  key: string;
  time: number;
  state: string;
  target: SMValue;
  total: SMValue;
  ok: SMValue;
  scrap: SMValue;
  rework: SMValue;
  note: SMValue;
  comment: SMValue;
};

export const showSM = (value: SMValue | undefined) =>
  value === null || value === undefined || value === "" ? "—" : String(value);

export const formatSMDuration = formatDuration;

export function smTime(value: SMValue | undefined): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function identity(row: SMRow): string | null {
  if (row.number == null || !String(row.number).trim() || row.workstep == null || row.batch == null) return null;
  return JSON.stringify([String(row.number), String(row.workstep), String(row.batch)]);
}

export function jobLabel(job: Pick<SMJob, "number" | "workstep" | "batch">): string {
  return `${job.number} · fase ${job.workstep} · lotto ${job.batch}`;
}

export function buildSMJobEvents(snapshot: SMSnapshot): SMJobEvent[] {
  const events: SMJobEvent[] = [];
  const reported = new Set<string>();
  const add = (row: SMRow, history: boolean) => {
    const key = identity(row);
    const time = smTime(row.timestamp);
    if (!key || time === null || typeof row.state !== "string" || !row.state) return;
    const snapshotId = history ? row.job_id : row.id;
    const signature = snapshotId == null ? null : JSON.stringify([String(snapshotId), row.state]);
    if (!history && signature && reported.has(signature)) return;
    if (history && signature) reported.add(signature);
    events.push({
      key, time, state: row.state,
      target: row.target_quantity ?? null,
      total: row.total_quantity ?? (history ? row.job_total_quantity : null) ?? null,
      ok: row.ok_quantity ?? (history ? row.job_ok_quantity : null) ?? null,
      scrap: row.scrap_quantity ?? (history ? row.job_scrap_quantity : null) ?? null,
      rework: row.rework_quantity ?? (history ? row.job_rework_quantity : null) ?? null,
      note: row.note ?? null,
      comment: row.comment ?? null,
    });
  };
  for (const row of snapshot.history) add(row, true);
  for (const row of snapshot.jobs) add(row, false);
  events.sort((a, b) => a.time - b.time);
  const lastState = new Map<string, string>();
  const transitions: SMJobEvent[] = [];
  for (let i = 0; i < events.length;) {
    const time = events[i].time;
    const changes = new Map<string, SMJobEvent[]>();
    while (i < events.length && events[i].time === time) {
      const event = events[i++];
      const list = changes.get(event.key) ?? [];
      if (!list.some((item) => item.state === event.state)) list.push(event);
      changes.set(event.key, list);
    }
    for (const [key, list] of changes) {
      if (list.length > 1) {
        transitions.push(...list);
        lastState.delete(key);
      } else if (lastState.get(key) !== list[0].state) {
        transitions.push(list[0]);
        lastState.set(key, list[0].state);
      }
    }
  }
  return transitions;
}

export type SMJobDurations = { started: number; preparation: number; production: number; total: number };

export function jobStateDurations(snapshot: SMSnapshot, events: SMJobEvent[], period?: { from: number; to: number }, now = Date.now()): Map<string, SMJobDurations> {
  const times = new Map<string, SMJobDurations>();
  if (snapshot.errors.some((error) => error.source === "jobs" || error.source === "history")) return times;
  const byJob = new Map<string, SMJobEvent[]>();
  for (const event of events) {
    const list = byJob.get(event.key) ?? [];
    list.push(event);
    byJob.set(event.key, list);
  }
  for (const [key, list] of byJob) {
    const ordered = [...list].sort((a, b) => a.time - b.time);
    for (let i = 0; i < ordered.length;) {
      const time = ordered[i].time;
      const states = new Set<string>();
      while (i < ordered.length && ordered[i].time === time) states.add(ordered[i++].state);
      if (states.size !== 1) continue;
      const state = states.values().next().value;
      const field = state === "STARTED" ? "started" : state === "MOUNT" ? "preparation" : state === "IN_PROGRESS" ? "production" : null;
      if (!field) continue;
      // An open (latest) state keeps counting up to now.
      const end = i < ordered.length ? ordered[i].time : now;
      const elapsed = Math.max(0, Math.min(end, period?.to ?? Infinity) - Math.max(time, period?.from ?? -Infinity));
      if (!elapsed) continue;
      const totals = times.get(key) ?? { started: 0, preparation: 0, production: 0, total: 0 };
      totals[field] += elapsed;
      totals.total += elapsed;
      times.set(key, totals);
    }
  }
  return times;
}

export function buildSMJobs(snapshot: SMSnapshot, events = buildSMJobEvents(snapshot)): SMJob[] {
  const jobs = new Map<string, SMJob>();
  const ensure = (row: SMRow): SMJob | null => {
    const key = identity(row);
    if (!key) return null;
    let job = jobs.get(key);
    if (!job) {
      job = { key, number: String(row.number), workstep: String(row.workstep), batch: String(row.batch),
        itemName: "", target: null, ok: null, total: null, scrap: null, rework: null,
        state: "", timestamp: null, importStatus: null, importMessage: "", importTimestamp: null };
      jobs.set(key, job);
    }
    return job;
  };
  const quantities = new Map<string, Map<"total" | "ok" | "scrap" | "rework", number>>();
  const updateQuantities = (job: SMJob, row: SMRow) => {
    const time = smTime(row.timestamp) ?? -Infinity;
    let updated = quantities.get(job.key);
    if (!updated) {
      updated = new Map();
      quantities.set(job.key, updated);
    }
    for (const [field, column] of [
      ["total", "total_quantity"], ["ok", "ok_quantity"],
      ["scrap", "scrap_quantity"], ["rework", "rework_quantity"],
    ] as const) {
      if (row[column] != null && (!updated.has(field) || time > (updated.get(field) ?? -Infinity))) {
        job[field] = row[column];
        updated.set(field, time);
      }
    }
    if (Number.isFinite(time) && (job.timestamp === null || time > job.timestamp)) job.timestamp = time;
  };
  // Queries return newest first. Job snapshots describe one status change, not separate jobs.
  const metadataSeen = new Set<string>();
  for (const row of snapshot.jobs) {
    const job = ensure(row);
    if (!job) continue;
    if (!metadataSeen.has(job.key)) {
      metadataSeen.add(job.key);
      job.itemName = row.item_name == null ? "" : String(row.item_name);
      job.target = row.target_quantity ?? null;
    }
    updateQuantities(job, row);
  }
  for (const row of snapshot.history) {
    const job = ensure(row);
    if (job) updateQuantities(job, row);
  }
  const stateTimes = new Map<string, number>();
  for (const event of events) {
    const job = jobs.get(event.key);
    if (!job) continue;
    const previous = stateTimes.get(event.key);
    if (previous === event.time && job.state !== event.state) job.state = "—";
    else if (previous === undefined || event.time > previous) job.state = event.state;
    stateTimes.set(event.key, event.time);
  }
  const importSeen = new Set<string>();
  for (const row of snapshot.imports) {
    const job = ensure(row);
    if (!job || importSeen.has(job.key)) continue;
    importSeen.add(job.key);
    job.importStatus = row.import_status ?? null;
    job.importMessage = row.import_message == null ? "" : String(row.import_message);
    job.importTimestamp = smTime(row.provision_timestamp);
    if (job.target === null) job.target = row.target_quantity ?? null;
    if (!job.itemName && row.item_name != null) job.itemName = String(row.item_name);
  }
  for (const job of jobs.values()) {
    if (!job.itemName && snapshot.localCommissions?.[job.key]) job.itemName = snapshot.localCommissions[job.key];
  }
  return [...jobs.values()].sort((a, b) => (b.timestamp ?? b.importTimestamp ?? 0) - (a.timestamp ?? a.importTimestamp ?? 0));
}

const activeStates = new Set(["STARTED", "MOUNT", "IN_PROGRESS"]);
const inactiveStates = new Set(["CREATED", "ASSIGNED", "RETURNED", "STOPPED", "FINISHED"]);

export function activeSMJob(jobs: SMJob[]): SMJob | null | undefined {
  if (jobs.some((job) => job.state === "—")) return undefined;
  const reported = jobs.filter((job) => job.state);
  if (reported.some((job) => !activeStates.has(job.state) && !inactiveStates.has(job.state))) return undefined;
  const active = reported.filter((job) => activeStates.has(job.state));
  return active.length > 1 ? undefined : active[0] ?? null;
}

export function smSegments(snapshot: SMSnapshot, jobs: SMJob[], jobEvents = buildSMJobEvents(snapshot), now = Date.now()): SMStateSegment[] {
  if (snapshot.errors.some((error) => ["state", "jobs", "history"].includes(error.source))) return [];
  type Event = { time: number; kind: "state" | "job"; state: string; key?: string };
  const events: Event[] = [];
  for (const row of [...snapshot.state].reverse()) {
    const time = smTime(row.timestamp);
    if (time !== null) events.push({ time, kind: "state", state: String(row.state ?? "") });
  }
  for (const event of jobEvents) events.push({ time: event.time, kind: "job", state: event.state, key: event.key });
  events.sort((a, b) => a.time - b.time);
  const active = new Map<string, string>();
  const uncertain = new Set<string>();
  const labels = new Map(jobs.map((job) => [job.key, jobLabel(job)]));
  const segments: SMStateSegment[] = [];
  let machineState = "";
  let jobEvidence = false;
  const truncated = snapshot.jobs.length === 5000 || snapshot.history.length === 5000;
  for (let i = 0; i < events.length;) {
    const time = events[i].time;
    const changes = new Map<string, Set<string>>();
    const machineStates = new Set<string>();
    while (i < events.length && events[i].time === time) {
      const event = events[i++];
      if (event.kind === "state") machineStates.add(event.state);
      else if (event.key) {
        const states = changes.get(event.key) ?? new Set<string>();
        states.add(event.state);
        changes.set(event.key, states);
      }
    }
    if (machineStates.size) machineState = machineStates.size === 1 ? machineStates.values().next().value ?? "" : "UNKNOWN";
    for (const [key, states] of changes) {
      active.delete(key);
      uncertain.delete(key);
      const state = states.size === 1 ? states.values().next().value : undefined;
      if (state && activeStates.has(state)) active.set(key, state);
      else if (!state || !inactiveStates.has(state)) uncertain.add(key);
      jobEvidence = true;
    }
    // The last state is still ongoing (no later event yet): count it up to now.
    const next = events[i]?.time ?? (now > time ? now : undefined);
    if (!machineState || next === undefined || next <= time) continue;
    const jobKey = !truncated && jobEvidence && uncertain.size === 0 && active.size === 1 ? active.keys().next().value ?? null : null;
    const jobState = jobKey ? active.get(jobKey) ?? null : null;
    const job = truncated || !jobEvidence || uncertain.size > 0 || active.size > 1
      ? "Associazione non verificabile" : jobKey ? labels.get(jobKey) ?? "Associazione non verificabile" : "";
    const state = machineState === "PRODUCTIVE" || machineState === "PRODUCTIVE_MIN"
      ? "run" : machineState === "IDLE" ? "stop" : "unknown";
    const last = segments[segments.length - 1];
    if (last && last.to === time && last.state === state && last.jobKey === jobKey && last.job === job && last.jobState === jobState) last.to = next;
    else segments.push({ from: time, to: next, state, job, jobKey, jobState, code: 0 });
  }
  return segments;
}
