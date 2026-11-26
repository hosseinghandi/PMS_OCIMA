import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

type Queryable = {
  query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
};
type ImportJob = {
  externalId: string;
  number: string;
  workstep: string;
  batch: string;
  targetQuantity: number;
  batchQuantity: number;
  machineId: string;
  itemName: string;
  description: string | null;
  priority: string | null;
  plannedStart: string | null;
  latestEnd: string | null;
  mappingMode: "internal" | "external";
};

function text(value: unknown, label: string, max = 100): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new Error(`${label}: inserire un valore valido (massimo ${max} caratteri).`);
  }
  return value.trim();
}

function quantity(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0 || value > 2147483647) {
    throw new Error(`${label}: inserire un numero intero positivo.`);
  }
  return value;
}

function optionalText(value: unknown, label: string, max: number): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > max) {
    throw new Error(`${label}: inserire un valore valido (massimo ${max} caratteri).`);
  }
  return value.trim() || null;
}

function localDateTime(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error(`${label}: data e ora non valide.`);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`${label}: data e ora non valide.`);
  const [, y, m, d, h, min] = match;
  const year = Number(y), month = Number(m), day = Number(d);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1] || Number(h) > 23 || Number(min) > 59) {
    throw new Error(`${label}: data e ora non valide.`);
  }
  return value;
}

function machineId(value: unknown): string {
  const id = text(value, "ID macchina");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("ID macchina non valido.");
  }
  return id;
}

function batchNumber(value: unknown): string {
  const batch = text(value, "Lotto", 19);
  if (!/^\d+$/.test(batch) || BigInt(batch) > 9223372036854775807n) {
    throw new Error("Lotto: inserire un numero intero non negativo valido.");
  }
  return BigInt(batch).toString();
}

function mappingMode(value: unknown): "internal" | "external" {
  if (value !== "internal" && value !== "external") throw new Error("Selezionare la modalità di mapping macchina.");
  return value;
}

async function importMachineId(db: Queryable, id: string, mode: "internal" | "external"): Promise<string> {
  if (mode === "internal") return id;
  const result = await db.query(
    "SELECT external_id FROM public.job_import_machine_mapping_v2 WHERE id = $1",
    [id],
  );
  const externalId = result.rows[0]?.external_id;
  if (typeof externalId !== "string" || !externalId.trim()) {
    throw new Error("ID esterno macchina non configurato nella tabella di mapping StateMonitor.");
  }
  return externalId;
}

async function importIssue(db: Queryable): Promise<string | null> {
  const result = await db.query(
    "SELECT is_nullable, column_default, is_identity FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'job_import_v2' AND column_name = 'jobimport_id'",
  );
  const column = result.rows[0];
  if (!column) throw new Error("Colonna JOBIMPORT_ID non trovata in public.job_import_v2.");
  if (column.is_nullable === "NO" && column.column_default === null && column.is_identity !== "YES") {
    return "JOBIMPORT_ID è obbligatorio ma non ha un valore automatico. Confermare con HEIDENHAIN come deve essere assegnato prima di inviare job.";
  }
  return null;
}

export class StateMonitorService {
  private pool: pg.Pool | null = null;

  constructor(private readonly localDataDirectory: string, private readonly configDirectory = localDataDirectory) {
    this.ensureConfig();
  }

  private get configFile() {
    return path.join(this.configDirectory, "statemonitor-config.json");
  }

  // Like the other machines' data files, the config is created automatically with defaults when missing.
  private ensureConfig() {
    if (fs.existsSync(this.configFile)) return;
    fs.mkdirSync(this.configDirectory, { recursive: true });
    this.writeConfig({ host: "localhost", port: 28010, database: "statemonitor", user: "statemonitor", password: "", machineName: "TNC620" });
  }

  private writeConfig(values: Record<string, string | number>) {
    fs.writeFileSync(this.configFile, `${JSON.stringify(values, null, 2)}\n`, "utf8");
  }

  // All PostgreSQL settings live in <data>/mikron/statemonitor-config.json.
  private config(): Record<string, unknown> {
    this.ensureConfig();
    const parsed: unknown = JSON.parse(fs.readFileSync(this.configFile, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Configurazione StateMonitor non valida.");
    return parsed as Record<string, unknown>;
  }

  publicConfig() {
    const config = this.config();
    return {
      host: this.setting(config, "host") ?? "localhost",
      port: this.setting(config, "port") ?? "28010",
      database: this.setting(config, "database") ?? "statemonitor",
      user: this.setting(config, "user") ?? "statemonitor",
      machineName: this.setting(config, "machineName") ?? "TNC620",
      hasPassword: Boolean(this.setting(config, "password")),
    };
  }

  async saveConfig(input: Record<string, unknown>) {
    const current = this.config();
    const port = Number(input.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Porta non valida.");
    const password = typeof input.password === "string" && input.password ? input.password : this.setting(current, "password") ?? "";
    this.writeConfig({
      host: text(input.host, "Host", 255),
      port,
      database: text(input.database, "Database", 128),
      user: text(input.user, "Utente", 128),
      password,
      machineName: text(input.machineName, "Macchina", 128),
    });
    // The next request reconnects with the new settings.
    const old = this.pool;
    this.pool = null;
    await old?.end().catch(() => undefined);
  }

  private setting(config: Record<string, unknown>, key: string): string | undefined {
    const value = config[key];
    if (typeof value === "string" && value) return value;
    if (typeof value === "number") return String(value);
    return undefined;
  }

  private localCommissions(): Record<string, string> {
    let contents: string;
    try {
      contents = fs.readFileSync(path.join(this.localDataDirectory, "statemonitor-commissions.json"), "utf8");
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return {};
      throw error;
    }
    const parsed: unknown = JSON.parse(contents);
    if (!Array.isArray(parsed)) throw new Error("Il file delle commesse locali StateMonitor non è valido.");
    const entries = new Map<string, string>();
    for (const value of parsed) {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Commessa locale StateMonitor non valida.");
      const entry: Record<string, unknown> = value;
      const key = JSON.stringify([text(entry.number, "Lavorazione", 50), text(entry.workstep, "Fase", 50), batchNumber(entry.batch)]);
      if (entries.has(key)) throw new Error("Commessa locale StateMonitor duplicata.");
      entries.set(key, text(entry.commission, "Commessa", 250));
    }
    return Object.fromEntries(entries);
  }

  private db(): pg.Pool {
    if (!this.pool) {
      const config = this.config();
      const password = this.setting(config, "password");
      if (!password) throw new Error("Configurazione StateMonitor incompleta: password mancante.");
      const port = Number(this.setting(config, "port") ?? "28010");
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("La porta nella configurazione StateMonitor non è valida.");
      this.pool = new pg.Pool({
        host: this.setting(config, "host") ?? "localhost",
        port,
        database: this.setting(config, "database") ?? "statemonitor",
        user: this.setting(config, "user") ?? "statemonitor",
        password,
        connectionTimeoutMillis: 5000,
        max: 3,
      });
      this.pool.on("error", (error) => console.error("StateMonitor database connection error:", error.message));
    }
    return this.pool;
  }

  async machines() {
    const result = await this.db().query(
      "SELECT id, name FROM public.machine_v2 WHERE deleted IS DISTINCT FROM true ORDER BY name, id",
    );
    return result.rows;
  }

  async importIssue() {
    return importIssue(this.db());
  }

  private async tnc620() {
    const result = await this.db().query(
      "SELECT id FROM public.machine_v2 WHERE name = $1 AND deleted IS DISTINCT FROM true",
      [this.setting(this.config(), "machineName") ?? "TNC620"],
    );
    if (result.rows.length !== 1) {
      throw new Error("Macchina TNC620 non trovata o non univoca in StateMonitor.");
    }
    return machineId(result.rows[0].id);
  }

  async workspace() {
    const id = await this.tnc620();
    return { ...await this.read(id, "external"), importIssue: await this.importIssue(), localCommissions: this.localCommissions() };
  }

  async submitWorkspace(input: Record<string, unknown>) {
    return this.submit({ ...input, machineId: await this.tnc620(), mappingMode: "external" });
  }

  async read(idValue: unknown, modeValue: unknown) {
    const id = machineId(idValue);
    const mode = mappingMode(modeValue);
    const db = this.db();
    const queries = {
      state: "SELECT id, state, comment, timestamp FROM public.machine_state_history_v2 WHERE machine_id = $1 ORDER BY timestamp DESC NULLS LAST, id DESC LIMIT 5000",
      data: "SELECT DISTINCT ON (parameter_name) parameter_name, parameter_value, timestamp FROM public.machine_data_v2 WHERE machine_id = $1 ORDER BY parameter_name, timestamp DESC NULLS LAST, id DESC",
      alarms: "SELECT id, number, number_aux, description, timestamp, timestampcleared FROM public.machine_alarm_v2 WHERE machine_id = $1 ORDER BY timestamp DESC NULLS LAST, id DESC LIMIT 5000",
      imports: "SELECT external_id, number, workstep, batch, target_quantity, batch_quantity, item_name, provision_timestamp, import_timestamp, import_status, import_message, jobimport_id FROM public.job_import_v2 WHERE machine_id = $1 ORDER BY provision_timestamp DESC NULLS LAST, jobimport_id DESC LIMIT 5000",
      jobs: "SELECT id, external_id, number, workstep, batch, item_name, target_quantity, total_quantity, ok_quantity, scrap_quantity, rework_quantity, state, timestamp FROM public.job_v2 WHERE machine_id = $1 ORDER BY timestamp DESC NULLS LAST, id DESC LIMIT 5000",
      history: "SELECT h.id, h.job_id, j.external_id, j.number, j.workstep, j.batch, j.target_quantity, j.total_quantity AS job_total_quantity, j.ok_quantity AS job_ok_quantity, j.scrap_quantity AS job_scrap_quantity, j.rework_quantity AS job_rework_quantity, h.state, h.total_quantity, h.ok_quantity, h.scrap_quantity, h.rework_quantity, h.note, h.comment, h.timestamp FROM public.job_history_v2 h JOIN public.job_v2 j ON j.id = h.job_id WHERE j.machine_id = $1 ORDER BY h.timestamp DESC NULLS LAST, h.id DESC LIMIT 5000",
      programs: "SELECT id, program, program_start, program_end, program_state FROM public.program_history_v2 WHERE machine_id = $1 ORDER BY program_start DESC NULLS LAST, id DESC LIMIT 25",
    };
    const keys = Object.keys(queries) as (keyof typeof queries)[];
    const results = await Promise.allSettled(keys.map(async (key) => {
      const queryId = key === "imports" ? await importMachineId(db, id, mode) : id;
      return db.query(queries[key], [queryId]);
    }));
    const rows = {} as Record<keyof typeof queries, Record<string, unknown>[]>;
    const errors: { source: string; message: string }[] = [];
    for (const [index, result] of results.entries()) {
      const key = keys[index];
      if (result.status === "fulfilled") rows[key] = result.value.rows;
      else {
        rows[key] = [];
        errors.push({ source: key, message: result.reason instanceof Error ? result.reason.message : String(result.reason) });
      }
    }
    return { ...rows, errors };
  }

  async submit(input: Record<string, unknown>) {
    const externalId = text(input.externalId, "ID esterno");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(externalId)) {
      throw new Error("ID esterno non valido.");
    }
    const batch = batchNumber(input.batch);
    const batchQuantity = input.batchQuantity === undefined || input.batchQuantity === null || input.batchQuantity === ""
      ? quantity(Number(batch), "Quantità lotto predefinita dal numero lotto")
      : quantity(input.batchQuantity, "Quantità lotto");
    const job: ImportJob = {
      externalId,
      number: text(input.number, "Lavorazione", 50),
      workstep: text(input.workstep, "Fase di lavoro", 50),
      batch,
      targetQuantity: quantity(input.targetQuantity, "Quantità richiesta"),
      batchQuantity,
      machineId: machineId(input.machineId),
      itemName: optionalText(input.itemName, "Commessa", 250) ?? "",
      description: optionalText(input.description, "Descrizione", 250),
      priority: optionalText(input.priority, "Priorità", 50),
      plannedStart: localDateTime(input.plannedStart, "Inizio previsto"),
      latestEnd: localDateTime(input.latestEnd, "Fine massima"),
      mappingMode: mappingMode(input.mappingMode),
    };
    if (job.priority && !["EXTREM_HIGH", "HIGH", "NORMAL", "LOW", "EXTREM_LOW"].includes(job.priority)) {
      throw new Error("Priorità StateMonitor non valida.");
    }
    if (job.plannedStart && job.latestEnd && job.latestEnd < job.plannedStart) {
      throw new Error("La fine massima non può precedere l'inizio previsto.");
    }
    const client = await this.db().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [job.externalId]);
      const issue = await importIssue(client);
      if (issue) throw new Error(issue);
      const mappedMachineId = await importMachineId(client, job.machineId, job.mappingMode);
      const existing = await client.query(
        `SELECT external_id, number, workstep, batch, target_quantity, batch_quantity, machine_id, item_name,
          description, priority, to_char(planned_start_time, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS planned_start_time,
          to_char(latest_end_time, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS latest_end_time, import_status, import_message
         FROM public.job_import_v2 WHERE external_id = $1 ORDER BY provision_timestamp DESC LIMIT 1`,
        [job.externalId],
      );
      if (existing.rows.length) {
        const row = existing.rows[0];
        if (String(row.number) !== job.number || String(row.workstep) !== job.workstep ||
            String(row.batch) !== job.batch || Number(row.target_quantity) !== job.targetQuantity ||
            Number(row.batch_quantity) !== job.batchQuantity || String(row.machine_id) !== mappedMachineId ||
            String(row.item_name ?? "") !== job.itemName ||
            (row.description ?? null) !== job.description || (row.priority ?? null) !== job.priority ||
            (row.planned_start_time ?? null) !== (job.plannedStart ? `${job.plannedStart}:00.000000` : null) ||
            (row.latest_end_time ?? null) !== (job.latestEnd ? `${job.latestEnd}:00.000000` : null)) {
          throw new Error("ID esterno già utilizzato per dati diversi; verificare lo stato prima di un nuovo invio.");
        }
        await client.query("COMMIT");
        return { externalId: job.externalId, existing: true };
      }
      if (!job.itemName) throw new Error("Commessa: inserire un valore valido (massimo 250 caratteri).");
      const state = await client.query(
        "SELECT state, timestamp FROM public.machine_state_history_v2 WHERE machine_id = $1 AND timestamp = (SELECT MAX(timestamp) FROM public.machine_state_history_v2 WHERE machine_id = $1)",
        [job.machineId],
      );
      if (!state.rows.length || state.rows.some((row) => row.state !== "IDLE" || !row.timestamp)) {
        throw new Error("Invio bloccato: l'ultimo stato macchina riportato da StateMonitor non è IDLE o non è disponibile.");
      }
      await client.query(
        `INSERT INTO public.job_import_v2
          (external_id, provision_timestamp, provision_type, number, workstep, batch,
           target_quantity, batch_quantity, machine_id, item_name, description, priority, planned_start_time, latest_end_time)
         VALUES ($1, CURRENT_TIMESTAMP, 'import', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [job.externalId, job.number, job.workstep, job.batch, job.targetQuantity,
          job.batchQuantity, mappedMachineId, job.itemName || null, job.description, job.priority, job.plannedStart, job.latestEnd],
      );
      await client.query("COMMIT");
      return { externalId: job.externalId, existing: false };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("StateMonitor rollback failed:", rollbackError);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async close() {
    await this.pool?.end();
  }
}

export function newExternalId(): string {
  return randomUUID();
}
