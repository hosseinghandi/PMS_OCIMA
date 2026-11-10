import type { Row } from "./data-store.js";

const MAX_GAP_MS = 90_000;
const MAX_CYCLE_MS = 6 * 60 * 60 * 1000;
const MAX_CYCLES_LISTED = 1000;
const MAX_EVENTS_LISTED = 500;

export type JobInfo = { Lavorazione: string; numeroOrdine: string; quantitaRichiesta: string };
export type JobMeta = Record<string, { ordine: string; qta: string; lastSeen: number }>;

export type JobCycle = { start: number; end: number; durationMs: number; live?: boolean; isProduction?: boolean };

export type JobEvent = {
  t: number;
  type: "run" | "stop" | "alarm" | "alarm-clear" | "cycle-start" | "cycle-end";
  code?: number;
};

export type JobSummary = {
  Lavorazione: string;
  ordine: string;
  qtaRichiesta: string;
  firstSeen: number;
  lastSeen: number;
  workMs: number;
  alarmMs: number;
  cycles: number;
  avgCycleMs: number | null;
  minCycleMs: number | null;
  maxCycleMs: number | null;
  alarms: number;
  samples: number;
  // True while this is the job currently loaded on a connected machine.
  live: boolean;
  running: boolean;
  currentAlarm: number;
};

export type JobsResult = {
  jobs: JobSummary[];
  totalJobs: number;
  detail: { summary: JobSummary; cycles: JobCycle[]; events: JobEvent[] } | null;
};

type Group = {
  summary: JobSummary;
  cycleMsTotal: number;
  cycleCount: number;
  cycleList: JobCycle[];
  cycleStart: number | null;
  events: JobEvent[];
};

/**
 * `rows` may end with a synthetic row at "now" (see DataStore): it extends the time
 * of the job still running, so the figures grow in real time instead of at the next change.
 * `liveJob` is the job on the machine right now, or null when the machine is not reporting.
 * `getCycleProduction` is an optional callback to get production state for a cycle.
 */
export function analyzeJobs(
  rows: Row[],
  meta: JobMeta,
  query: { search?: string; Lavorazione?: string },
  liveJob: string | null = null,
  getCycleProduction?: (Lavorazione: string, cycleStart: number) => boolean,
): JobsResult {
  const groups = new Map<string, Group>();

  const group = (row: Row): Group => {
    const key = row.j ?? "";
    let g = groups.get(key);
    if (!g) {
      g = {
        summary: {
          Lavorazione: key,
          ordine: meta[key]?.ordine ?? "",
          qtaRichiesta: meta[key]?.qta ?? "",
          firstSeen: row.t,
          lastSeen: row.t,
          workMs: 0,
          alarmMs: 0,
          cycles: 0,
          avgCycleMs: null,
          minCycleMs: null,
          maxCycleMs: null,
          alarms: 0,
          samples: 0,
          live: false,
          running: false,
          currentAlarm: 0,
        },
        cycleMsTotal: 0,
        cycleCount: 0,
        cycleList: [],
        cycleStart: null,
        events: [],
      };
      groups.set(key, g);
    }
    return g;
  };

  const pushEvent = (g: Group, event: JobEvent) => {
    g.events.push(event);
    if (g.events.length > MAX_EVENTS_LISTED) g.events.shift();
  };

  for (let i = 0; i < rows.length; i++) {
    const cur = rows[i];
    const g = group(cur);
    g.summary.samples++;
    g.summary.lastSeen = Math.max(g.summary.lastSeen, cur.t);
    g.summary.firstSeen = Math.min(g.summary.firstSeen, cur.t);
    const prev = rows[i - 1];
    const entering = !prev || (prev.j ?? "") !== (cur.j ?? "");

    if (prev) {
      const dt = cur.t - prev.t;
      // Time between two samples belongs to the job active at the earlier one.
      if (dt > 0 && dt <= MAX_GAP_MS) {
        const owner = group(prev).summary;
        if (prev.s) owner.workMs += dt;
        if (prev.a !== 0) owner.alarmMs += dt;
      }
    }

    // First sample of this job: report the state the machine was already in, since no
    // transition will be seen for something that was already happening.
    if (entering) {
      if (prev?.s && !cur.s) pushEvent(group(prev), { t: cur.t, type: "stop" });
      if (cur.s) pushEvent(g, { t: cur.t, type: "run" });
      if (cur.a !== 0) {
        g.summary.alarms++;
        pushEvent(g, { t: cur.t, type: "alarm", code: cur.a });
      }
      if (cur.i || cur.s) {
        g.cycleStart = cur.t;
        pushEvent(g, { t: cur.t, type: "cycle-start" });
      }
      continue;
    }

    if (cur.a !== 0 && cur.a !== prev.a) g.summary.alarms++;

    if (prev.s !== cur.s) pushEvent(g, { t: cur.t, type: cur.s ? "run" : "stop" });
    if (cur.a !== prev.a) {
      if (cur.a !== 0) pushEvent(g, { t: cur.t, type: "alarm", code: cur.a });
      else pushEvent(g, { t: cur.t, type: "alarm-clear", code: prev.a });
    }

    // A cycle runs from the rising edge of "inizio ciclo" (or the machine starting, when the
    // machine gives no start signal) to the machine stopping. "Fine ciclo" is only logged as a
    // machine-state event; it does not end a cycle.
    if (!prev.f && cur.f) pushEvent(g, { t: cur.t, type: "cycle-end" });
    if (prev.s && !cur.s && g.cycleStart !== null) {
      g.summary.cycles++;
      const durationMs = cur.t - g.cycleStart;
      if (durationMs > 0 && durationMs <= MAX_CYCLE_MS) {
        g.cycleMsTotal += durationMs;
        g.cycleCount++;
        g.summary.minCycleMs =
          g.summary.minCycleMs === null ? durationMs : Math.min(g.summary.minCycleMs, durationMs);
        g.summary.maxCycleMs =
          g.summary.maxCycleMs === null ? durationMs : Math.max(g.summary.maxCycleMs, durationMs);
        const cycleKey = cur.j ?? "";
        const isProduction = getCycleProduction ? getCycleProduction(cycleKey, g.cycleStart) : true;
        console.log(`[JobAnalysis] Cycle ${g.cycleStart}: isProduction=${isProduction}`);
        g.cycleList.push({ start: g.cycleStart, end: cur.t, durationMs, isProduction });
        if (g.cycleList.length > MAX_CYCLES_LISTED) g.cycleList.shift();
      }
      g.cycleStart = null;
    }
    const started = !prev.s && cur.s;
    const stale = g.cycleStart !== null && cur.t - g.cycleStart > MAX_CYCLE_MS;
    if ((!prev.i && cur.i) || (started && (g.cycleStart === null || stale))) {
      g.cycleStart = cur.t;
      pushEvent(g, { t: cur.t, type: "cycle-start" });
    }
  }
  const last = rows[rows.length - 1];
  // A Lavorazione with saved details but no samples (e.g. just reset) still exists, with zeroed values.
  for (const [key, info] of Object.entries(meta)) {
    if (!groups.has(key)) group({ t: info.lastSeen, j: key } as Row);
  }
  const endT = last?.t ?? 0;
  const liveGroup = liveJob !== null && last ? groups.get(last.j ?? "") : undefined;
  if (liveGroup && last && (last.j ?? "") === liveJob) {
    liveGroup.summary.live = true;
    liveGroup.summary.running = last.s === 1;
    liveGroup.summary.currentAlarm = last.a;
  }

  for (const g of groups.values()) {
    const s = g.summary;
    s.avgCycleMs = g.cycleCount ? g.cycleMsTotal / g.cycleCount : null;
  }

  const needle = query.search?.trim().toLowerCase();
  const all = [...groups.values()].map((g) => g.summary);
  const jobs = all
    .filter(
      (s) =>
        !needle ||
        s.Lavorazione.toLowerCase().includes(needle) ||
        s.ordine.toLowerCase().includes(needle),
    )
    .sort((a, b) => Number(b.live) - Number(a.live) || b.lastSeen - a.lastSeen)
    .slice(0, 200);

  let detail: JobsResult["detail"] = null;
  if (query.Lavorazione !== undefined) {
    const g = groups.get(query.Lavorazione);
    if (g) {
      const cycles = [...g.cycleList].reverse();
      // The cycle in progress is shown right away, with its duration growing live.
      if (g.summary.live && g.summary.running && g.cycleStart !== null && endT - g.cycleStart <= MAX_CYCLE_MS) {
        const isProduction = getCycleProduction ? getCycleProduction(query.Lavorazione, g.cycleStart) : true;
        console.log(`[JobAnalysis] Live cycle ${g.cycleStart}: isProduction=${isProduction}`);
        cycles.unshift({
          start: g.cycleStart,
          end: endT,
          durationMs: Math.max(0, endT - g.cycleStart),
          live: true,
          isProduction,
        });
      }
      detail = { summary: g.summary, cycles, events: [...g.events].reverse() };
    }
  }
  return { jobs, totalJobs: all.length, detail };
}
