import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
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
const BACKUP_INTERVAL_MS = 10 * 60 * 1000;
const HEARTBEAT_MS = 30_000;
export const DATA_FILES = ["samples.jsonl", "settings.json", "jobs.json", "cycle-production.json", "unassigned-sequence.json"] as const;
const GENERAL_FILES = ["backup-location.json", "statemonitor-commissions.json"] as const;

export type MachineSnapshot = {
  pezziProdottiTot: string | number;
  pezziPlateau: string | number;
  stato: boolean;
  statoDeriva: boolean;
  allarme: number;
  inizioCiclo: boolean;
  fineCiclo: boolean;
  waiting?: boolean;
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
  w?: 1;
  h?: 1;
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
  statesTruncated: boolean;
  jobs: { job: string; ordine: string; runMs: number; productionMs: number; preparationMs: number; alarmMs: number; stopMs: number }[];
};

export class BackupManager {
  private directory: string | null;
  private readonly pointerPath: string;

  constructor(
    private readonly baseDirectory: string,
    private readonly generalDirectory = baseDirectory,
  ) {
    fs.mkdirSync(baseDirectory, { recursive: true });
    fs.mkdirSync(generalDirectory, { recursive: true });
    this.pointerPath = path.join(generalDirectory, "backup-location.json");
    this.directory = this.readPointer();
  }

  location(): { directory: string | null; isConfigured: boolean } {
    return { directory: this.directory, isConfigured: Boolean(this.directory) };
  }

  setLocation(target: string): void {
    if (!target.trim() || !path.isAbsolute(target.trim())) {
      throw new Error("Enter the full path of the backup folder (e.g. D:\\DeltaBackup).");
    }
    const next = path.resolve(target.trim());
    fs.mkdirSync(next, { recursive: true });
    const probe = path.join(next, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe, { force: true });
    this.directory = next;
    fs.writeFileSync(this.pointerPath, JSON.stringify({ directory: next }), "utf8");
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

  sync(sourceDirectory: string, subdirectory = ""): void {
    if (!this.directory) return;
    const targetDirectory = path.join(this.directory, subdirectory);
    fs.mkdirSync(targetDirectory, { recursive: true });
    for (const name of DATA_FILES) {
      const source = path.join(sourceDirectory, name);
      const target = path.join(targetDirectory, name);
      if (fs.existsSync(source)) fs.copyFileSync(source, target);
      else fs.rmSync(target, { force: true });
    }
    const targetGeneral = path.join(this.directory, "general");
    fs.mkdirSync(targetGeneral, { recursive: true });
    for (const name of GENERAL_FILES) {
      const source = path.join(this.generalDirectory, name);
      const target = path.join(targetGeneral, name);
      if (fs.existsSync(source)) fs.copyFileSync(source, target);
    }
  }
}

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
    w: data.waiting ? 1 : undefined,
  };
}

// The machine counts as working while it runs, is in alarm or signals a cycle edge.
function isActive(row: Row): boolean {
  return row.s === 1 || row.a !== 0 || row.i === 1 || row.f === 1;
}

function sameValues(a: Row, b: Row): boolean {
  return (
    a.p === b.p && a.l === b.l && a.s === b.s && a.d === b.d &&
    a.a === b.a && a.i === b.i && a.f === b.f && a.j === b.j && a.w === b.w && a.h === b.h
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
  private unassignedRunning = false;
  private unassignedJob: string | null = null;
  private previousSnapshot: MachineSnapshot | null = null;
  private pendingWaitSince: number | null = null;
  // Parsed rows are kept in memory so live views do not re-read the file every second.
  private rowsCache: Row[] | null = null;
  private sampleBytes = 0;
  private timer: NodeJS.Timeout | null = null;
  private backupTimer: NodeJS.Timeout | null = null;
  constructor(
    private readonly baseDirectory: string,
    private readonly backup: BackupManager | null = null,
    private readonly backupSubdirectory = "",
    private readonly cycleMode: "signal" | "qgrind" | "legacy" = "legacy",
  ) {
    fs.mkdirSync(baseDirectory, { recursive: true });
    this.directory = baseDirectory;
    this.useDirectory(this.directory);
    this.timer = setInterval(() => {
      try {
        this.flush();
      } catch (error) {
        console.error("Could not write samples:", error);
      }
    }, FLUSH_INTERVAL_MS);
    this.timer.unref();
    this.backupTimer = setInterval(() => {
      try {
        this.syncBackup();
      } catch (error) {
        console.error("Could not update backup:", error);
      }
    }, BACKUP_INTERVAL_MS);
    this.backupTimer.unref();
  }

  location(): { directory: string; defaultDirectory: string; isDefault: boolean } {
    return {
      directory: this.directory,
      defaultDirectory: this.baseDirectory,
      isDefault: path.resolve(this.directory) === path.resolve(this.baseDirectory),
    };
  }

  backupLocation(): { directory: string | null; isConfigured: boolean } {
    return this.backup?.location() ?? { directory: null, isConfigured: false };
  }

  setBackupLocation(target: string): void {
    if (!this.backup) throw new Error("Backup is not available.");
    const next = path.resolve(target.trim());
    if (this.isSameOrInside(next, this.directory) || this.isSameOrInside(this.directory, next)) {
      throw new Error("The backup folder must be separate from the main data folder.");
    }
    this.flush();
    this.backup.setLocation(target);
    this.syncBackup();
  }

  syncBackup(): void {
    this.backup?.sync(this.directory, this.backupSubdirectory);
  }

  private isSameOrInside(candidate: string, parent: string): boolean {
    const relative = path.relative(path.resolve(parent), path.resolve(candidate));
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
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
      Object.keys(this.jobMeta).filter((name) => !this.jobMeta[name].unassigned)
        .sort((a, b) => this.jobMeta[b].lastSeen - this.jobMeta[a].lastSeen)[0] ?? "";
    const rows = this.readRows();
    const last = rows[rows.length - 1];
    if (last) {
      this.previousSnapshot = {
        pezziProdottiTot: last.p ?? 0,
        pezziPlateau: last.l ?? 0,
        stato: last.s === 1,
        statoDeriva: last.d === 1,
        allarme: last.a,
        inizioCiclo: last.i === 1,
        fineCiclo: last.f === 1 || last.h === 1,
        waiting: last.w === 1,
      };
    }
    if (last?.j && this.jobMeta[last.j]?.unassigned) {
      this.activeJob = "";
      const detail = analyzeJobs(rows, this.jobMeta, { Lavorazione: last.j }, last.j, undefined, this.cycleMode).detail;
      if (detail?.cycles.some((cycle) => cycle.live)) this.unassignedJob = last.j;
    }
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
  setActiveJob(job: JobInfo | null, explicit = false): void {
    const Lavorazione = job?.Lavorazione.trim().slice(0, 64) ?? "";
    if (!job || !Lavorazione) return;
    const ordine = job.numeroOrdine.trim().slice(0, 64);
    const qta = job.quantitaRichiesta.trim().slice(0, 32);
    const key = `${Lavorazione}\u0000${ordine}\u0000${qta}`;
    if (!explicit && key === this.lastReported) return;
    const first = this.lastReported === null;
    this.lastReported = key;
    if (!explicit && key === this.dismissed) return;
    this.dismissed = null;
    // After a restart the stored details win: they may have been edited by the user.
    if (first && !explicit && Lavorazione === this.activeJob && this.jobMeta[Lavorazione]) return;
    this.activeJob = Lavorazione;
    const known = this.jobMeta[Lavorazione];
    this.jobMeta[Lavorazione] = {
      ...known,
      ordine: explicit ? ordine : ordine || known?.ordine || "",
      qta: explicit ? qta : qta || known?.qta || "",
      lastSeen: Date.now(),
      addedAt: known?.addedAt ?? Date.now(),
      unassigned: false,
    };
    const keys = Object.keys(this.jobMeta).filter((name) => !this.jobMeta[name].unassigned);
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
    fs.writeFileSync(this.jobsPath, JSON.stringify(this.jobMeta), "utf8");
  }

  private analysisRows(): { rows: Row[]; live: boolean } {
    const { rows: liveRows, live } = this.liveRows();
    let rows = liveRows;
    const pendingWaitSince = this.pendingWaitSince;
    if (live && pendingWaitSince !== null) {
      const last = liveRows[liveRows.length - 1];
      if (last && pendingWaitSince <= last.t) {
        const before = liveRows.filter((row) => row.t < pendingWaitSince);
        const source = before[before.length - 1] ?? last;
        const wait = { ...source, t: pendingWaitSince, w: 1 as const, i: 0 as const, f: 0 as const };
        rows = [...before, wait, ...(last.t > wait.t ? [{ ...wait, t: last.t }] : [])];
      }
    }
    return { rows, live };
  }

  jobs(query: { search?: string; Lavorazione?: string; from?: number; to?: number } = {}): JobsResult {
    const { rows, live } = this.analysisRows();
    const lo = query.from ?? -Infinity;
    const hi = query.to ?? Infinity;
    const inRange = lo === -Infinity && hi === Infinity ? rows : rows.filter((row) => row.t >= lo && row.t <= hi);
    const liveJob = live && inRange.length && inRange[inRange.length - 1] === rows[rows.length - 1] ? (rows[rows.length - 1].j ?? "") : null;
    return analyzeJobs(inRange, this.jobMeta, query, liveJob, (lavorazione, cycleStart) => this.getCycleProduction(lavorazione, cycleStart), this.cycleMode);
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
    if (Lavorazione === this.unassignedJob) this.unassignedJob = null;
    return removed;
  }

  /** Clears the recorded values of a Lavorazione but keeps the Lavorazione itself. */
  resetJob(Lavorazione: string): number {
    const removed = this.removeSamples(Lavorazione);
    const known = this.jobMeta[Lavorazione];
    if (known) {
      known.lastSeen = Date.now();
      delete known.cycleMerges;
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
    this.headCache.at = 0;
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
    const cycleMerges = renamed
      ? [...(target?.cycleMerges ?? []), ...(old?.cycleMerges ?? [])]
      : old?.cycleMerges ?? [];
    if (renamed) {
      const starts = cycleMerges.flat();
      if (new Set(starts).size !== starts.length) {
        throw new Error("Impossibile unire le Lavorazioni: i gruppi di cicli hanno inizi coincidenti.");
      }
    }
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
      if (Lavorazione === this.unassignedJob) {
        this.unassignedJob = null;
        this.activeJob = name;
      }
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
      ...(!renamed && old?.unassigned ? { unassigned: true } : {}),
      ...(!renamed && old?.preparationFor ? { preparationFor: old.preparationFor } : {}),
      ...(old?.preparationThresholdMinutes !== undefined || target?.preparationThresholdMinutes !== undefined
        ? { preparationThresholdMinutes: old?.preparationThresholdMinutes ?? target?.preparationThresholdMinutes }
        : {}),
      ...(old?.preparationThresholdEnabled !== undefined || target?.preparationThresholdEnabled !== undefined
        ? { preparationThresholdEnabled: old?.preparationThresholdEnabled ?? target?.preparationThresholdEnabled }
        : {}),
      ...(cycleMerges.length ? { cycleMerges } : {}),
    };
    this.saveJobMeta();
  }

  /** Marks registrations without Lavorazione as setup time of `target`; an empty target clears the mark. */
  setPreparation(names: string[], target: string): void {
    const clean = target.trim().slice(0, 64);
    for (const name of names) {
      const meta = this.jobMeta[name];
      if (!meta?.unassigned) continue;
      if (clean) meta.preparationFor = clean;
      else delete meta.preparationFor;
    }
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
    const meta = this.jobMeta[Lavorazione];
    if (meta?.preparationThresholdEnabled ?? (meta?.preparationThresholdMinutes ?? 0) > 0) {
      const cycle = this.jobs({ Lavorazione }).detail?.cycles.find((item) => item.start === cycleStart);
      if (!cycle) throw new Error("Ciclo non disponibile. Aggiorna la Lavorazione.");
      if (!cycle.live && cycle.durationMs < (meta?.preparationThresholdMinutes ?? 0) * 60_000) {
        throw new Error("Il ciclo è classificato dalla condizione di preparazione.");
      }
    }
    if (!this.cycleProduction[Lavorazione]) {
      this.cycleProduction[Lavorazione] = {};
    }
    const key = String(cycleStart);
    this.cycleProduction[Lavorazione][key] = isProduction;
    this.saveCycleProduction();
  }

  private saveCycleMerges(Lavorazione: string, meta: JobMeta[string], cycleMerges: number[][]): void {
    const updated: JobMeta[string] = { ...meta, cycleMerges };
    if (!cycleMerges.length) delete updated.cycleMerges;
    const next = { ...this.jobMeta, [Lavorazione]: updated };
    const tmp = `${this.jobsPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next), "utf8");
    fs.renameSync(tmp, this.jobsPath);
    this.jobMeta = next;
    this.headCache.at = 0;
  }

  applyCycleMerges(Lavorazione: string, removed: number[][], added: number[][]): void {
    const validGroup = (group: number[]) =>
      group.length >= 2 && group.every(Number.isSafeInteger) && new Set(group).size === group.length;
    if (![...removed, ...added].every(validGroup)) throw new Error("Seleziona almeno due cicli diversi per gruppo.");
    const detail = this.jobs({ Lavorazione }).detail;
    if (!detail) throw new Error("Lavorazione non trovata.");
    const current = this.jobMeta[Lavorazione]?.cycleMerges ?? [];
    const key = (group: number[]) => [...group].sort((a, b) => a - b).join(",");
    const removedKeys = new Set(removed.map(key));
    if (removedKeys.size !== removed.length || removed.some((group) => !current.some((item) => key(item) === key(group)))) {
      throw new Error("I gruppi sono cambiati. Chiudi e riapri la finestra per aggiornarli.");
    }
    const remaining = current.filter((group) => !removedKeys.has(key(group)));
    const occupied = new Set(remaining.flat());
    const previouslyGrouped = new Set(removed.flat());
    const available = new Map(detail.cycles.map((cycle) => [cycle.start, cycle]));
    for (const group of added) {
      for (const start of group) {
        const cycle = available.get(start);
        if (occupied.has(start) || (!previouslyGrouped.has(start) && (!cycle || cycle.live || cycle.isProduction === false))) {
          throw new Error("Sono disponibili solo cicli di produzione terminati e non già uniti. Aggiorna la finestra e riprova.");
        }
        occupied.add(start);
      }
    }
    const meta = this.jobMeta[Lavorazione] ?? {
      ordine: detail.summary.ordine,
      qta: detail.summary.qtaRichiesta,
      lastSeen: detail.summary.lastSeen,
    };
    this.saveCycleMerges(Lavorazione, meta, [...remaining, ...added.map((group) => [...group].sort((a, b) => a - b))]);
  }

  setPreparationThresholdMinutes(Lavorazione: string, minutes: number, enabled: boolean): void {
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 360) {
      throw new Error("La soglia di preparazione deve essere compresa tra 0 e 360 minuti.");
    }
    const name = Lavorazione.trim().slice(0, 64);
    if (!name) throw new Error("Lavorazione non valida.");
    let meta = this.jobMeta[name];
    if (!meta) {
      const lastSeen = this.readRows().reduce(
        (latest, row) => row.j === name ? Math.max(latest, row.t) : latest,
        0,
      );
      if (!lastSeen) throw new Error("Lavorazione non trovata.");
      meta = { ordine: "", qta: "", lastSeen };
    }
    const nextMeta = {
      ...this.jobMeta,
      [name]: { ...meta, preparationThresholdMinutes: minutes, preparationThresholdEnabled: enabled },
    };
    const choices = { ...this.cycleProduction[name] };
    let changed = false;
    if (enabled && minutes > 0 && Object.keys(choices).length) {
      const { rows, live } = this.analysisRows();
      const liveJob = live && rows.length ? rows[rows.length - 1].j ?? "" : null;
      analyzeJobs(rows, this.jobMeta, {}, liveJob, undefined, this.cycleMode, undefined, (job, start, durationMs) => {
        if (job === name && durationMs < minutes * 60_000 && String(start) in choices) {
          delete choices[String(start)];
          changed = true;
        }
      });
    }
    const nextProduction = { ...this.cycleProduction };
    if (changed) {
      if (Object.keys(choices).length) nextProduction[name] = choices;
      else delete nextProduction[name];
    }

    const suffix = `.tmp-${randomUUID()}`;
    const jobTemp = this.jobsPath + suffix;
    const productionTemp = this.cycleProductionPath + suffix;
    const rollbackTemp = this.cycleProductionPath + suffix + ".backup";
    let replacedProduction = false;
    let hadProductionFile = false;
    let preserveRollback = false;
    try {
      fs.writeFileSync(jobTemp, JSON.stringify(nextMeta), { encoding: "utf8", flag: "wx" });
      if (changed) {
        fs.writeFileSync(productionTemp, JSON.stringify(nextProduction), { encoding: "utf8", flag: "wx" });
        hadProductionFile = fs.existsSync(this.cycleProductionPath);
        if (hadProductionFile) fs.copyFileSync(this.cycleProductionPath, rollbackTemp, fs.constants.COPYFILE_EXCL);
        fs.renameSync(productionTemp, this.cycleProductionPath);
        replacedProduction = true;
      }
      fs.renameSync(jobTemp, this.jobsPath);
      this.jobMeta = nextMeta;
      this.cycleProduction = nextProduction;
      this.headCache.at = 0;
    } catch (error) {
      if (replacedProduction) {
        try {
          if (hadProductionFile) fs.renameSync(rollbackTemp, this.cycleProductionPath);
          else fs.unlinkSync(this.cycleProductionPath);
        } catch (rollbackError) {
          preserveRollback = hadProductionFile;
          const message = hadProductionFile
            ? `Impossibile ripristinare le scelte manuali. Copia di recupero: ${rollbackTemp}`
            : "Impossibile ripristinare le scelte manuali.";
          throw new AggregateError([error, rollbackError], message, { cause: rollbackError });
        }
      }
      throw error;
    } finally {
      for (const file of [jobTemp, productionTemp, rollbackTemp]) {
        if (file === rollbackTemp && preserveRollback) continue;
        try {
          if (fs.existsSync(file)) fs.unlinkSync(file);
        } catch (error) {
          console.error("Could not remove temporary condition file:", file, error);
        }
      }
    }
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
    const result = this.jobs();
    const name = result.jobs.find((job) => job.queuePosition === 1)?.Lavorazione ?? "";
    this.headCache = { at: now, name };
    return name;
  }

  displayJob(): { Lavorazione: string; numeroOrdine: string; quantita: string } {
    const name = this.queueHead(Date.now()) || this.unassignedJob || "";
    const meta = this.jobMeta[name];
    return { Lavorazione: name, numeroOrdine: meta?.ordine ?? "", quantita: meta?.qta ?? "" };
  }

  hasUnassignedRunningData(): boolean {
    return this.unassignedRunning;
  }

  private createUnassignedJob(now: number): string {
    const sequencePath = path.join(this.directory, "unassigned-sequence.json");
    let sequence = 0;
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(sequencePath, "utf8"));
      if (typeof parsed !== "number" || !Number.isSafeInteger(parsed) || parsed < 0) {
        throw new Error("Invalid unassigned job sequence.");
      }
      sequence = parsed;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    const occupied = new Set([
      ...Object.keys(this.jobMeta),
      ...this.readRows().flatMap((row) => row.j ? [row.j] : []),
    ].map((name) => name.toLowerCase()));
    let name: string;
    do {
      sequence++;
      name = `Senza Lavorazione ${sequence}`;
    } while (occupied.has(name.toLowerCase()));
    const temp = `${sequencePath}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(sequence), "utf8");
    fs.renameSync(temp, sequencePath);
    this.jobMeta[name] = { ordine: "", qta: "", lastSeen: now, addedAt: now, unassigned: true };
    try {
      this.saveJobMeta();
    } catch (error) {
      delete this.jobMeta[name];
      throw error;
    }
    return name;
  }

  touch(now = Date.now(), waitSince: number | null = null): void {
    this.lastTick = now;
    this.pendingWaitSince = waitSince;
  }

  record(data: MachineSnapshot, now = Date.now()): void {
    this.lastTick = now;
    const previous = this.previousSnapshot;
    let job = this.queueHead(now);
    if (job && this.unassignedJob) this.unassignedJob = null;
    if (!job) {
      if (!this.unassignedJob) {
        const newActivity = data.stato ||
          (data.inizioCiclo && !previous?.inizioCiclo) ||
          data.waiting ||
          data.allarme !== 0 ||
          (!this.lastRow && (data.stato || data.inizioCiclo || data.waiting || data.allarme !== 0));
        if (newActivity) this.unassignedJob = this.createUnassignedJob(now);
      }
      job = this.unassignedJob ?? "";
    }
    this.previousSnapshot = data;
    this.unassignedRunning = !!this.jobMeta[job]?.unassigned && data.stato;
    if (!job) return;
    const row = toRow(data, now, job);
    if (previous?.fineCiclo && data.fineCiclo &&
      (!this.lastRow || this.lastRow.j !== job || this.lastRow.f === 0)) {
      row.f = 0;
      // Remember the held signal without treating it as a new job's finish edge.
      row.h = 1;
    }

    if (!isActive(row) && !row.w) {
      // Machine off: nothing is saved, except the single row that closes the work period
      // (or marks a new Lavorazione) so the end of the activity is never lost.
      let last = this.lastRow;
      if (!last) {
        const rows = this.readRows();
        last = rows[rows.length - 1] ?? null;
      }
      if (!last) return;
      if (!isActive(last) && last.j === row.j && last.w === row.w) {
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
    if (data.fineCiclo && !previous?.fineCiclo) {
      this.headCache.at = 0;
      if (job === this.unassignedJob) {
        this.unassignedJob = null;
      } else if ((data.stato || data.waiting || data.allarme !== 0) && this.queueHead(now) !== job) {
        // Attribute activity after the finishing edge to the next job at the same timestamp.
        this.record(data, now);
      }
    }
    if (this.pending.length >= 100) this.flush();
  }

  flush(): void {
    if (!this.pending.length) return;
    const rows = this.pending;
    const chunk = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    fs.appendFileSync(this.samplesPath, chunk, "utf8");
    this.pending = [];
    this.rowsCache?.push(...rows);
    this.sampleBytes += Buffer.byteLength(chunk);
    if (this.sampleBytes > SAMPLES_LIMIT_BYTES) {
      try {
        this.trim();
      } catch (error) {
        console.error("Could not trim samples:", error);
      }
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
    this.activeJob = "";
    this.dismissed = null;
    this.headCache = { at: 0, name: "" };
    this.unassignedRunning = false;
    this.unassignedJob = null;
    this.previousSnapshot = null;
    this.sampleBytes = 0;
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.backupTimer) clearInterval(this.backupTimer);
    this.backupTimer = null;
    this.flush();
    try {
      this.syncBackup();
    } catch (error) {
      console.error("Could not update backup on close:", error);
    }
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

    const preparationCycles: { job: string; from: number; to: number }[] = [];
    analyzeJobs(
      all,
      this.jobMeta,
      {},
      live && all.length ? all[all.length - 1].j ?? "" : null,
      (job, start) => this.getCycleProduction(job, start),
      this.cycleMode,
      (job, start, end) => preparationCycles.push({ job, from: start, to: end }),
    );
    preparationCycles.sort((a, b) => a.from - b.from);
    let preparationIndex = 0;
    const states: StateSegment[] = [];
    const jobTotals = new Map<string, { runMs: number; preparationMs: number; alarmMs: number; stopMs: number }>();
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
      const totals = jobTotals.get(job) ?? { runMs: 0, preparationMs: 0, alarmMs: 0, stopMs: 0 };
      totals[state === "run" ? "runMs" : state === "alarm" ? "alarmMs" : "stopMs"] += end - start;
      if (state === "run") {
        while (preparationIndex < preparationCycles.length && preparationCycles[preparationIndex].to <= start) preparationIndex++;
        let coveredUntil = start;
        for (let j = preparationIndex; j < preparationCycles.length && preparationCycles[j].from < end; j++) {
          const cycle = preparationCycles[j];
          if (cycle.job !== job) continue;
          const overlapStart = Math.max(start, cycle.from, coveredUntil);
          const overlapEnd = Math.min(end, cycle.to);
          if (overlapEnd > overlapStart) {
            totals.preparationMs += overlapEnd - overlapStart;
            coveredUntil = overlapEnd;
          }
        }
      }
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
      statesTruncated: states.length > MAX_SEGMENTS,
      jobs: [...jobTotals.entries()].map(([job, totals]) => ({
        job,
        ordine: this.jobMeta[job]?.ordine ?? "",
        ...totals,
        productionMs: totals.runMs - totals.preparationMs,
      })),
    };
  }
}
