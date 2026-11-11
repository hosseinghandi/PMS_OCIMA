import type { Row } from "./data-store.js";

const MAX_GAP_MS = 90_000;
const MAX_CYCLE_MS = 6 * 60 * 60 * 1000;
const MAX_CYCLES_LISTED = 1000;
const MAX_EVENTS_LISTED = 500;
// A stop followed by a new "inizio ciclo" after more than this, with no "fine ciclo", is suspect.
const SUSPECT_GAP_MS = 60_000;

export type JobInfo = { Lavorazione: string; numeroOrdine: string; quantitaRichiesta: string };
export type JobMeta = Record<
  string,
  { ordine: string; qta: string; lastSeen: number; addedAt?: number; manualOrder?: number }
>;

export type JobCycle = {
  start: number;
  end: number;
  durationMs: number;
  live?: boolean;
  isProduction?: boolean;
  // Machine stopped and the next cycle started with no "fine ciclo": the user must check it.
  suspect?: boolean;
  // Number of machine stops seen in the cycle.
  stops?: number;
  // Complete inizio → run → stop → fine sequence.
  complete?: boolean;
};

export type JobEvent = {
  t: number;
  type: "run" | "stop" | "wait" | "wait-end" | "alarm" | "alarm-clear" | "cycle-start" | "cycle-end";
  code?: number;
};

export type JobSummary = {
  Lavorazione: string;
  ordine: string;
  qtaRichiesta: string;
  qtaProdotta: number;
  suspectCycles: number;
  // Position in the work queue (1 = next to work on); 0 for finished jobs.
  queuePosition: number;
  // True when the user has placed this job by hand; otherwise the oldest job comes first.
  manual: boolean;
  addedAt: number;
  stato: "in corso" | "finished" | "stopped";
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

type OpenCycle = { start: number; end: number | null; stops: number; fine: boolean; inizio: boolean };

type Group = {
  summary: JobSummary;
  cycleMsTotal: number;
  cycleCount: number;
  cycleList: JobCycle[];
  open: OpenCycle | null;
  // True once the machine has given "inizio ciclo" / "fine ciclo" signals for this job.
  signals: boolean;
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
  getCycleProduction?: (Lavorazione: string, cycleStart: number) => boolean | undefined,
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
          qtaProdotta: 0,
          suspectCycles: 0,
          queuePosition: 0,
          manual: meta[key]?.manualOrder !== undefined,
          addedAt: meta[key]?.addedAt ?? row.t,
          stato: "stopped",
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
        open: null,
        signals: false,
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

  // Closes the open cycle at time `t`. Only the complete sequence (inizio → run → stop → fine)
  // counts as production by default; everything else is recorded with its real timing and the
  // user decides. Machines with no cycle signals keep counting every run as production.
  const finalize = (g: Group, t: number) => {
    const c = g.open;
    if (!c) return;
    g.open = null;
    const end = c.end ?? t;
    const complete = c.fine && c.end !== null;
    const suspect = g.signals && !complete && c.end !== null && t - c.end > SUSPECT_GAP_MS;
    const override = getCycleProduction?.(g.summary.Lavorazione, c.start);
    const isProduction = override ?? (complete || !g.signals);
    g.summary.cycles++;
    if (isProduction) g.summary.qtaProdotta++;
    if (suspect) g.summary.suspectCycles++;
    const durationMs = end - c.start;
    if (durationMs > 0 && durationMs <= MAX_CYCLE_MS) {
      g.cycleMsTotal += durationMs;
      g.cycleCount++;
      g.summary.minCycleMs =
        g.summary.minCycleMs === null ? durationMs : Math.min(g.summary.minCycleMs, durationMs);
      g.summary.maxCycleMs =
        g.summary.maxCycleMs === null ? durationMs : Math.max(g.summary.maxCycleMs, durationMs);
      g.cycleList.push({ start: c.start, end, durationMs, isProduction, suspect, stops: c.stops, complete });
      if (g.cycleList.length > MAX_CYCLES_LISTED) g.cycleList.shift();
    }
  };

  for (let i = 0; i < rows.length; i++) {
    const cur = rows[i];
    const g = group(cur);
    g.summary.samples++;
    g.summary.lastSeen = Math.max(g.summary.lastSeen, cur.t);
    g.summary.firstSeen = Math.min(g.summary.firstSeen, cur.t);
    if (cur.i || cur.f) g.signals = true;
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
      if (prev) finalize(group(prev), cur.t);
      if (prev?.s && !cur.s) pushEvent(group(prev), { t: cur.t, type: "stop" });
      if (cur.s) pushEvent(g, { t: cur.t, type: "run" });
      if (cur.w) pushEvent(g, { t: cur.t, type: "wait" });
      if (cur.a !== 0) {
        g.summary.alarms++;
        pushEvent(g, { t: cur.t, type: "alarm", code: cur.a });
      }
      if (cur.i || cur.s) {
        g.open = { start: cur.t, end: null, stops: 0, fine: Boolean(cur.f), inizio: Boolean(cur.i) };
        pushEvent(g, { t: cur.t, type: "cycle-start" });
      }
      continue;
    }

    if (cur.a !== 0 && cur.a !== prev.a) g.summary.alarms++;

    if (prev.s !== cur.s) pushEvent(g, { t: cur.t, type: cur.s ? "run" : "stop" });
    if (cur.w && !prev.w) pushEvent(g, { t: cur.t, type: "wait" });
    if (!cur.w && prev.w) pushEvent(g, { t: cur.t, type: "wait-end" });
    if (cur.a !== prev.a) {
      if (cur.a !== 0) pushEvent(g, { t: cur.t, type: "alarm", code: cur.a });
      else pushEvent(g, { t: cur.t, type: "alarm-clear", code: prev.a });
    }

    const started = !prev.s && cur.s;
    const stopped = prev.s && !cur.s;
    const fine = !prev.f && cur.f;

    if (fine) pushEvent(g, { t: cur.t, type: "cycle-end" });
    // A new "inizio ciclo" closes whatever was still open (no "fine ciclo" arrived for it),
    // unless the machine had just started running and this is that same cycle's inizio signal.
    if (!prev.i && cur.i) {
      if (g.open && !g.open.inizio && g.open.end === null && g.open.stops === 0 && !g.open.fine) {
        g.open.inizio = true;
      } else {
        finalize(g, cur.t);
        g.open = { start: cur.t, end: null, stops: 0, fine: false, inizio: true };
        pushEvent(g, { t: cur.t, type: "cycle-start" });
      }
    } else if (started) {
      if (!g.open) {
        g.open = { start: cur.t, end: null, stops: 0, fine: false, inizio: false };
        pushEvent(g, { t: cur.t, type: "cycle-start" });
      } else if (!g.open.fine) {
        // Machine restarted inside the same cycle: it carries on.
        g.open.end = null;
      }
    }
    if (g.open) {
      if (fine) g.open.fine = true;
      if (stopped) {
        g.open.end = cur.t;
        g.open.stops++;
      }
      if (g.open.end !== null && (g.open.fine || !g.signals)) finalize(g, cur.t);
    }
  }
  // Cycles already stopped but still waiting for "fine ciclo" are listed with what is known now.
  const last = rows[rows.length - 1];
  for (const g of groups.values()) {
    if (g.open && g.open.end !== null) finalize(g, last?.t ?? 0);
  }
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
    const target = parseInt(s.qtaRichiesta, 10);
    s.stato = target > 0 && s.qtaProdotta >= target ? "finished" : s.live && s.running ? "in corso" : "stopped";
  }

  // Work queue: jobs placed by hand come first in the order chosen; the rest follow oldest first,
  // so a new Lavorazione waits behind those still to finish. Finished jobs follow the queue.
  const rank = (s: JobSummary) => (s.Lavorazione === "" ? 2 : s.stato === "finished" ? 1 : 0);
  const queue = [...groups.values()]
    .map((g) => g.summary)
    .filter((s) => rank(s) === 0)
    .sort(
      (a, b) =>
        Number(b.manual) - Number(a.manual) ||
        (meta[a.Lavorazione]?.manualOrder ?? 0) - (meta[b.Lavorazione]?.manualOrder ?? 0) ||
        a.addedAt - b.addedAt,
    );
  queue.forEach((s, index) => (s.queuePosition = index + 1));

  const needle = query.search?.trim().toLowerCase();
  const all = [...groups.values()].map((g) => g.summary);
  const jobs = all
    .filter(
      (s) =>
        !needle ||
        s.Lavorazione.toLowerCase().includes(needle) ||
        s.ordine.toLowerCase().includes(needle),
    )
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 0) return a.queuePosition - b.queuePosition;
      return b.lastSeen - a.lastSeen;
    })
    .slice(0, 200);

  let detail: JobsResult["detail"] = null;
  if (query.Lavorazione !== undefined) {
    const g = groups.get(query.Lavorazione);
    if (g) {
      const cycles = [...g.cycleList].reverse();
      // The cycle in progress is shown right away, with its duration growing live.
      if (g.summary.live && g.summary.running && g.open !== null && endT - g.open.start <= MAX_CYCLE_MS) {
        const isProduction = getCycleProduction?.(query.Lavorazione, g.open.start) ?? false;
        cycles.unshift({
          start: g.open.start,
          end: endT,
          durationMs: Math.max(0, endT - g.open.start),
          live: true,
          isProduction,
          stops: g.open.stops,
        });
      }
      detail = { summary: g.summary, cycles, events: [...g.events].reverse() };
    }
  }
  return { jobs, totalJobs: all.length, detail };
}
