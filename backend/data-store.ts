import fs from "node:fs";
import path from "node:path";
import {
  analyzeJobs,
  type JobInfo,
  type JobMeta,
  type JobsResult,
} from "./job-analysis.js";

export const MAX_STORAGE_BYTES = 20 * 1024 * 1024;
// Settings and temp files share the same 20 MB budget as the samples.
const SAMPLES_LIMIT_BYTES = MAX_STORAGE_BYTES - 512 * 1024;
const TRIM_TARGET_BYTES = Math.floor(SAMPLES_LIMIT_BYTES * 0.8);
const FLUSH_INTERVAL_MS = 5000;
const HEARTBEAT_MS = 30_000;

export type MachineSnapshot = {
  pezziProdottiTot: string | number;
  pezziPlateau: string | number;
  stato: boolean;
  statoDeriva: boolean;
  allarme: number;
  inizioCiclo: boolean;
  fineCiclo: boolean;
};

// Compact row: t=time(ms) p=total l=plateau s=run d=drift a=alarm i=cycle start f=cycle end j=Lavorazione
export type Row = {
  t: number;
  p: number | null;
  l: number | null;
  s: 0 | 1;
  d: 0 | 1;
  a: number;
  i: 0 | 1;
  f: 0 | 1;
  j?: string;
};

export type ConnectionSettings = {
  ip: string;
  port: number;
  autoConnect: boolean;
};

export type TimelineQuery = { from?: number; to?: number };
export type MachineState = "run" | "stop" | "alarm";
export type StateSegment = { from: number; to: number; state: MachineState; job: string; code: number };
export type Timeline = {
  storage: { usedBytes: number; maxBytes: number; totalSamples: number; oldest: number | null; newest: number | null };
  states: StateSegment[];
  jobs: { job: string; runMs: number; alarmMs: number; stopMs: number }[];
};

const MAX_SEGMENTS = 4000;
const MAX_GAP_MS = 90_000;

function toNumber(value: string | number): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function toRow(data: MachineSnapshot, t: number, job: string): Row {
  return {
    t,
    p: toNumber(data.pezziProdottiTot),
    l: toNumber(data.pezziPlateau),
    s: data.stato ? 1 : 0,
    d: data.statoDeriva ? 1 : 0,
    a: data.allarme,
    i: data.inizioCiclo ? 1 : 0,
    f: data.fineCiclo ? 1 : 0,
    j: job || undefined,
  };
}

// The machine counts as working while it runs, is in alarm or signals a cycle edge.
function isActive(row: Row): boolean {
  return row.s === 1 || row.a !== 0 || row.i === 1 || row.f === 1;
}

function sameValues(a: Row, b: Row): boolean {
  return (
    a.p === b.p && a.l === b.l && a.s === b.s && a.d === b.d &&
    a.a === b.a && a.i === b.i && a.f === b.f && a.j === b.j
  );
}

/**
 * Stores machine samples as JSON lines in a single file that never grows past
 * the 20 MB budget: when the limit is hit the oldest samples are dropped.
 * Samples are only written when a value changes (plus a periodic heartbeat),
 * which keeps the history long without losing any transition.
 */
export class DataStore {
  private directory: string;
  private samplesPath = "";
  private settingsPath = "";
  private jobsPath = "";
  private jobMeta: JobMeta = {};
  private cycleProductionPath = "";
  // Tracks which cycles are marked as production: { Lavorazione: { [startTimeStr]: boolean } }
  private cycleProduction: Record<string, Record<string, boolean>> = {};
  // The machine always works on a Lavorazione: the last one it reported stays current.
  private activeJob = "";
  private lastReported: string | null = null;
  private headCache: { at: number; name: string } = { at: 0, name: "" };
  // Machine report of a Lavorazione the user deleted; it is ignored until the machine reports another.
  private dismissed: string | null = null;
  private pending: Row[] = [];
  private lastRow: Row | null = null;
  // Time of the latest poll, even when nothing changed and no row was written.
  private lastTick = 0;
  // Parsed rows are kept in memory so live views do not re-read the file every second.
  private rowsCache: Row[] | null = null;
  private sampleBytes = 0;
  private timer: NodeJS.Timeout | null = null;
  private readonly pointerPath: string;

  // baseDirectory is the fixed default; location.json inside it remembers a custom folder.
  constructor(private readonly baseDirectory: string) {
    fs.mkdirSync(baseDirectory, { recursive: true });
    this.pointerPath = path.join(baseDirectory, "location.json");
    this.directory = baseDirectory;
    const custom = this.readPointer();
    if (custom) {
      try {
        this.assertWritable(custom);
        this.directory = custom;
      } catch (error) {
        console.warn("Saved data folder is unavailable, using the default:", error);
      }
    }
    this.useDirectory(this.directory);
    this.timer = setInterval(() => this.flush(), FLUSH_INTERVAL_MS);
    this.timer.unref();
  }

  location(): { directory: string; defaultDirectory: string; isDefault: boolean } {
    return {
      directory: this.directory,
      defaultDirectory: this.baseDirectory,
      isDefault: path.resolve(this.directory) === path.resolve(this.baseDirectory),
    };
  }

  /** Moves the stored data to another folder and uses it from now on. */
  setLocation(target: string): void {
    if (typeof target !== "string" || !target.trim() || !path.isAbsolute(target.trim())) {
      throw new Error("Enter the full path of the folder (e.g. D:\\DeltaData).");
    }
    const next = path.resolve(target.trim());
    if (next === path.resolve(this.directory)) return;
    this.assertWritable(next);
    this.flush();

    // Never overwrite files already present in the destination: those are adopted as-is.
    for (const name of ["samples.jsonl", "settings.json", "jobs.json", "cycle-production.json"]) {
      const from = path.join(this.directory, name);
      const to = path.join(next, name);
      if (fs.existsSync(from) && !fs.existsSync(to)) {
        fs.copyFileSync(from, to);
        fs.rmSync(from, { force: true });
      }
    }

    this.directory = next;
    this.useDirectory(next);
    this.lastRow = null;
    this.rowsCache = null;
    const isDefault = next === path.resolve(this.baseDirectory);
    if (isDefault) fs.rmSync(this.pointerPath, { force: true });
    else fs.writeFileSync(this.pointerPath, JSON.stringify({ directory: next }), "utf8");
  }

  private useDirectory(directory: string): void {
    fs.mkdirSync(directory, { recursive: true });
    this.samplesPath = path.join(directory, "samples.jsonl");
    this.settingsPath = path.join(directory, "settings.json");
    this.jobsPath = path.join(directory, "jobs.json");
    this.cycleProductionPath = path.join(directory, "cycle-production.json");
    this.jobMeta = this.readJobMeta();
    this.cycleProduction = this.readCycleProduction();
    this.lastReported = null;
    // After a restart, carry on with the Lavorazione that was current before.
    this.activeJob =
      Object.keys(this.jobMeta).sort((a, b) => this.jobMeta[b].lastSeen - this.jobMeta[a].lastSeen)[0] ?? "";
    this.sampleBytes = fs.existsSync(this.samplesPath)
      ? fs.statSync(this.samplesPath).size
      : 0;
  }

  private readJobMeta(): JobMeta {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.jobsPath, "utf8"));
      return parsed && typeof parsed === "object" ? (parsed as JobMeta) : {};
    } catch {
      return {};
    }
  }

  private readCycleProduction(): Record<string, Record<string, boolean>> {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cycleProductionPath, "utf8"));
      return parsed && typeof parsed === "object" ? (parsed as Record<string, Record<string, boolean>>) : {};
    } catch {
      return {};
    }
  }

  private saveCycleProduction(): void {
    this.headCache.at = 0;
    try {
      fs.writeFileSync(this.cycleProductionPath, JSON.stringify(this.cycleProduction), "utf8");
    } catch (error) {
      console.error("Could not save cycle production state:", error);
    }
  }

  /**
   * Records which Lavorazione the machine has loaded; later samples are tagged with it.
   * An empty value keeps the previous Lavorazione, so samples are never left without one.
   */
  setActiveJob(job: JobInfo | null): void {
    const Lavorazione = job?.Lavorazione.trim().slice(0, 64) ?? "";
    if (!job || !Lavorazione) return;
    const ordine = job.numeroOrdine.trim().slice(0, 64);
    const qta = job.quantitaRichiesta.trim().slice(0, 32);
    const key = `${Lavorazione}\u0000${ordine}\u0000${qta}`;
    if (key === this.lastReported) return;
    const first = this.lastReported === null;
    this.lastReported = key;
    if (key === this.dismissed) return;
    this.dismissed = null;
    // After a restart the stored details win: they may have been edited by the user.
    if (first && Lavorazione === this.activeJob && this.jobMeta[Lavorazione]) return;
    this.activeJob = Lavorazione;
    const known = this.jobMeta[Lavorazione];
    this.jobMeta[Lavorazione] = {
      ...known,
      ordine: ordine || known?.ordine || "",
      qta: qta || known?.qta || "",
      lastSeen: Date.now(),
      addedAt: known?.addedAt ?? Date.now(),
    };
    const keys = Object.keys(this.jobMeta);
    if (keys.length > 1000) {
      keys
        .filter((name) => name !== Lavorazione)
        .sort((a, b) => this.jobMeta[a].lastSeen - this.jobMeta[b].lastSeen)
        .slice(0, keys.length - 1000)
        .forEach((name) => delete this.jobMeta[name]);
    }
    this.saveJobMeta();
  }

  private saveJobMeta(): void {
    this.headCache.at = 0;
    try {
      fs.writeFileSync(this.jobsPath, JSON.stringify(this.jobMeta), "utf8");
    } catch (error) {
      console.error("Could not save job details:", error);
    }
  }

  jobs(query: { search?: string; Lavorazione?: string; from?: number; to?: number } = {}): JobsResult {
    const { rows, live } = this.liveRows();
    const lo = query.from ?? -Infinity;
    const hi = query.to ?? Infinity;
    const inRange = lo === -Infinity && hi === Infinity ? rows : rows.filter((row) => row.t >= lo && row.t <= hi);
    const liveJob = live && inRange.length && inRange[inRange.length - 1] === rows[rows.length - 1] ? (rows[rows.length - 1].j ?? "") : null;
    return analyzeJobs(inRange, this.jobMeta, query, liveJob, (lavorazione, cycleStart) => this.getCycleProduction(lavorazione, cycleStart));
  }

  private rewriteRows(kept: Row[]): void {
    const text = kept.map((row) => JSON.stringify(row)).join("\n") + (kept.length ? "\n" : "");
    const tmp = `${this.samplesPath}.tmp`;
    fs.writeFileSync(tmp, text, "utf8");
    fs.renameSync(tmp, this.samplesPath);
    this.sampleBytes = Buffer.byteLength(text);
    this.rowsCache = kept;
  }

  /** Removes a Lavorazione completely: its samples and its saved details. */
  deleteJob(Lavorazione: string): number {
    const removed = this.removeSamples(Lavorazione);
    if (Lavorazione in this.jobMeta) {
      delete this.jobMeta[Lavorazione];
      this.saveJobMeta();
    }
    if (Lavorazione === this.activeJob) {
      // The machine may still report this Lavorazione: ignore it until a different one is loaded.
      this.dismissed = this.lastReported;
      this.activeJob = "";
    }
    return removed;
  }

  /** Clears the recorded values of a Lavorazione but keeps the Lavorazione itself. */
  resetJob(Lavorazione: string): number {
    const removed = this.removeSamples(Lavorazione);
    const known = this.jobMeta[Lavorazione];
    if (known) {
      known.lastSeen = Date.now();
      this.saveJobMeta();
    }
    return removed;
  }

  private removeSamples(Lavorazione: string): number {
    this.flush();
    const rows = this.readRows();
    const kept = rows.filter((row) => (row.j ?? "") !== Lavorazione);
    const removed = rows.length - kept.length;
    if (removed) this.rewriteRows(kept);
    // The next poll writes a fresh row so the live view carries on from here.
    this.lastRow = null;
    return removed;
  }

  /**
   * Changes the details of a Lavorazione. Renaming moves its samples under the new name;
   * if that name already exists the two are merged. The Lavorazione loaded on the machine can
   * be renamed too: later samples are tagged with the new name.
   */
  editJob(Lavorazione: string, changes: { Lavorazione?: string; ordine?: string; qta?: string }): void {
    const name = (changes.Lavorazione ?? Lavorazione).trim().slice(0, 64);
    if (!name) throw new Error("Il nome della Lavorazione non può essere vuoto.");
    const old = this.jobMeta[Lavorazione];
    const target = this.jobMeta[name];
    const ordine = (changes.ordine ?? old?.ordine ?? "").trim().slice(0, 64);
    const qta = (changes.qta ?? old?.qta ?? "").trim().slice(0, 32);
    const renamed = name !== Lavorazione;
    if (renamed) {
      this.flush();
      const rows = this.readRows();
      if (!rows.some((row) => row.j === Lavorazione) && !old) throw new Error("Lavorazione non trovata.");
      this.rewriteRows(rows.map((row) => (row.j === Lavorazione ? { ...row, j: name } : row)));
      delete this.jobMeta[Lavorazione];
      const moved = this.cycleProduction[Lavorazione];
      if (moved) {
        this.cycleProduction[name] = { ...moved, ...(this.cycleProduction[name] ?? {}) };
        delete this.cycleProduction[Lavorazione];
        this.saveCycleProduction();
      }
      this.lastRow = null;
      // New samples of the loaded Lavorazione carry on under the new name.
      if (Lavorazione === this.activeJob) this.activeJob = name;
    }
    const addedAt = Math.min(old?.addedAt ?? Infinity, target?.addedAt ?? Infinity);
    this.jobMeta[name] = {
      ordine,
      qta,
      lastSeen: Math.max(old?.lastSeen ?? 0, target?.lastSeen ?? 0, 1),
      ...(Number.isFinite(addedAt) ? { addedAt } : {}),
      ...(old?.manualOrder !== undefined || target?.manualOrder !== undefined
        ? { manualOrder: old?.manualOrder ?? target?.manualOrder }
        : {}),
    };
    this.saveJobMeta();
  }

  /** Saves the queue order chosen by the user; jobs not listed go back to the automatic order. */
  setQueueOrder(names: string[]): void {
    for (const key of Object.keys(this.jobMeta)) delete this.jobMeta[key].manualOrder;
    names.forEach((name, index) => {
      if (this.jobMeta[name]) this.jobMeta[name].manualOrder = index;
    });
    this.saveJobMeta();
  }

  /** Back to the automatic order: the oldest Lavorazione first. */
  resetQueueOrder(): void {
    this.setQueueOrder([]);
  }

  /**
   * Toggles whether a specific cycle of a Lavorazione is counted as production.
   */
  toggleCycleProduction(Lavorazione: string, cycleStart: number, isProduction: boolean): void {
    if (!this.cycleProduction[Lavorazione]) {
      this.cycleProduction[Lavorazione] = {};
    }
    const key = String(cycleStart);
    this.cycleProduction[Lavorazione][key] = isProduction;
    this.saveCycleProduction();
  }

  /**
   * Manual choice for a cycle, or undefined when the user never decided (the automatic rule applies).
   */
  getCycleProduction(Lavorazione: string, cycleStart: number): boolean | undefined {
    return this.cycleProduction[Lavorazione]?.[String(cycleStart)];
  }

  /**
   * Rows plus a synthetic one at "now" while the machine is being polled: unchanged values
   * are not written (only a heartbeat), so without it live figures would lag behind.
   */
  private liveRows(): { rows: Row[]; live: boolean } {
    const rows = this.readRows();
    const last = rows[rows.length - 1];
    const now = Date.now();
    const fresh = now - this.lastTick < 5000;
    if (!last || !this.lastRow || !fresh || this.lastTick <= last.t) {
      return { rows, live: Boolean(last && this.lastRow && fresh) };
    }
    return { rows: [...rows, { ...last, t: now }], live: true };
  }

  private readPointer(): string | null {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.pointerPath, "utf8"));
      return typeof parsed.directory === "string" && path.isAbsolute(parsed.directory)
        ? parsed.directory
        : null;
    } catch {
      return null;
    }
  }

  private assertWritable(directory: string): void {
    try {
      fs.mkdirSync(directory, { recursive: true });
      const probe = path.join(directory, `.write-test-${process.pid}`);
      fs.writeFileSync(probe, "ok");
      fs.rmSync(probe, { force: true });
    } catch (error) {
      throw new Error(
        `Cannot write to this folder: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  loadSettings(): ConnectionSettings | null {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
      if (
        typeof parsed.ip === "string" && parsed.ip &&
        Number.isInteger(parsed.port) && parsed.port >= 1 && parsed.port <= 65535
      ) {
        return { ip: parsed.ip, port: parsed.port, autoConnect: parsed.autoConnect !== false };
      }
    } catch {
      // Missing or corrupt settings simply mean there is no saved connection.
    }
    return null;
  }

  saveSettings(settings: ConnectionSettings): void {
    const tmp = `${this.settingsPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), "utf8");
    fs.renameSync(tmp, this.settingsPath);
  }

  /** The Lavorazione first in the work queue: samples are attributed to it, not to the newest one. */
  private queueHead(now: number): string {
    if (now - this.headCache.at < 2000) return this.headCache.name;
    let name = "";
    try {
      const result = this.jobs();
      name = result.jobs.find((job) => job.queuePosition === 1)?.Lavorazione ?? "";
    } catch {
      name = "";
    }
    this.headCache = { at: now, name };
    return name;
  }

  record(data: MachineSnapshot, now = Date.now()): void {
    this.lastTick = now;
    // Without a known Lavorazione a sample cannot be attributed to anything.
    if (!this.activeJob) return;
    const row = toRow(data, now, this.queueHead(now) || this.activeJob);

    if (!isActive(row)) {
      // Machine off: nothing is saved, except the single row that closes the work period
      // (or marks a new Lavorazione) so the end of the activity is never lost.
      let last = this.lastRow;
      if (!last) {
        const rows = this.readRows();
        last = rows[rows.length - 1] ?? null;
      }
      if (!last) return;
      if (!isActive(last) && last.j === row.j) {
        this.lastRow = last;
        return;
      }
    } else if (
      this.lastRow &&
      sameValues(this.lastRow, row) &&
      now - this.lastRow.t < HEARTBEAT_MS
    ) {
      return;
    }
    this.lastRow = row;
    this.pending.push(row);
    if (this.pending.length >= 100) this.flush();
  }

  flush(): void {
    if (!this.pending.length) return;
    const rows = this.pending;
    const chunk = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    this.pending = [];
    try {
      fs.appendFileSync(this.samplesPath, chunk, "utf8");
      this.rowsCache?.push(...rows);
      this.sampleBytes += Buffer.byteLength(chunk);
      if (this.sampleBytes > SAMPLES_LIMIT_BYTES) this.trim();
    } catch (error) {
      console.error("Could not write samples:", error);
    }
  }

  private trim(): void {
    const buffer = fs.readFileSync(this.samplesPath);
    let start = Math.max(0, buffer.length - TRIM_TARGET_BYTES);
    // Start at a line boundary so no partial row is kept.
    const newline = buffer.indexOf(0x0a, start);
    start = newline === -1 ? buffer.length : newline + 1;
    const kept = buffer.subarray(start);
    const tmp = `${this.samplesPath}.tmp`;
    fs.writeFileSync(tmp, kept);
    fs.renameSync(tmp, this.samplesPath);
    this.sampleBytes = kept.length;
    this.rowsCache = null;
  }

  clear(): void {
    this.pending = [];
    this.lastRow = null;
    this.rowsCache = null;
    fs.rmSync(this.samplesPath, { force: true });
    fs.rmSync(this.jobsPath, { force: true });
    this.jobMeta = {};
    this.lastReported = null;
    this.sampleBytes = 0;
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.flush();
  }

  private readRows(): Row[] {
    this.flush();
    if (this.rowsCache) return this.rowsCache;
    let text: string;
    try {
      text = fs.readFileSync(this.samplesPath, "utf8");
    } catch {
      return [];
    }
    const rows: Row[] = [];
    for (const line of text.split("\n")) {
      if (!line) continue;
      try {
        rows.push(JSON.parse(line) as Row);
      } catch {
        // Skip a damaged line (e.g. after an unclean shutdown).
      }
    }
    // Older recordings left samples without a Lavorazione while the machine was stopped:
    // they belong to the Lavorazione that was current at that moment.
    let current: string | undefined;
    for (const row of rows) {
      if (row.j) current = row.j;
      else if (current) row.j = current;
    }
    const firstJob = rows.find((row) => row.j)?.j;
    const normalized = firstJob
      ? rows.map((row) => (row.j ? row : { ...row, j: firstJob }))
      : [];
    this.rowsCache = normalized;
    return normalized;
  }

  /**
   * Machine state and Lavorazione timelines for a time range (null edge = open).
   * Time between two samples gets the state of the earlier one; gaps (app closed,
   * machine unreachable) are left blank.
   */
  timeline(query: TimelineQuery = {}): Timeline {
    const { rows: all, live } = this.liveRows();
    const real = this.readRows();
    const from = query.from ?? null;
    const to = query.to ?? null;
    const lo = from ?? -Infinity;
    const hi = to ?? Infinity;

    const states: StateSegment[] = [];
    const jobTotals = new Map<string, { runMs: number; alarmMs: number; stopMs: number }>();
    for (let i = 1; i < all.length; i++) {
      const prev = all[i - 1];
      const cur = all[i];
      // After a "machine off" row the silence is the machine being off, however long it lasts.
      if ((cur.t - prev.t > MAX_GAP_MS && isActive(prev)) || cur.t <= lo || prev.t >= hi) continue;
      const start = Math.max(prev.t, lo);
      const end = Math.min(cur.t, hi);
      if (end <= start) continue;
      const state: MachineState = prev.a !== 0 ? "alarm" : prev.s ? "run" : "stop";
      const job = prev.j ?? "";
      const last = states[states.length - 1];
      if (last && last.state === state && last.job === job && last.code === prev.a && start - last.to < 1) {
        last.to = end;
      } else {
        states.push({ from: start, to: end, state, job, code: prev.a });
      }
      const totals = jobTotals.get(job) ?? { runMs: 0, alarmMs: 0, stopMs: 0 };
      totals[state === "run" ? "runMs" : state === "alarm" ? "alarmMs" : "stopMs"] += end - start;
      jobTotals.set(job, totals);
    }

    return {
      storage: {
        usedBytes: this.sampleBytes,
        maxBytes: MAX_STORAGE_BYTES,
        totalSamples: real.length,
        oldest: real[0]?.t ?? null,
        // While live the charts extend up to "now".
        newest: live ? (all[all.length - 1]?.t ?? null) : (real[real.length - 1]?.t ?? null),
      },
      states: states.length > MAX_SEGMENTS ? states.slice(-MAX_SEGMENTS) : states,
      jobs: [...jobTotals.entries()].map(([job, totals]) => ({ job, ...totals })),
    };
  }
}
