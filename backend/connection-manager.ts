import { DataStore, type MachineSnapshot } from "./data-store.js";
import { OPCUAMachineService } from "./machine-service.js";

// Fast polling so short "inizio/fine ciclo" pulses are not missed; unchanged samples are not stored.
const DEFAULT_IP = "192.168.1.91";
const DEFAULT_PORT = 48010;
const POLL_MS = 250;
const RETRY_MS = 5000;
const MAX_READ_FAILURES = 3;

export type ConnectionStatus = {
  connected: boolean;
  reconnecting: boolean;
  ip: string | null;
  port: number | null;
  lastError: string | null;
};

/**
 * Owns the machine connection for the whole backend. It remembers the last
 * IP/port, reconnects automatically on startup and after link loss, and logs
 * every polled sample, so data is collected even when no UI is open.
 */
export class ConnectionManager {
  private ip: string | null = DEFAULT_IP;
  private port: number | null = DEFAULT_PORT;
  // Connects on its own at startup, even the very first time.
  private wanted = true;
  private lastError: string | null = null;
  private latest: MachineSnapshot | null = null;
  private failures = 0;
  private nextAttempt = 0;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly machine: OPCUAMachineService,
    private readonly store: DataStore,
  ) {}

  start(): void {
    const saved = this.store.loadSettings();
    if (saved) {
      this.ip = saved.ip;
      this.port = saved.port;
    }
    this.schedule(0);
  }

  status(): ConnectionStatus {
    return {
      connected: this.machine.isConnected,
      reconnecting: this.wanted && !this.machine.isConnected,
      ip: this.ip,
      port: this.port,
      lastError: this.lastError,
    };
  }

  async connect(ip: unknown, port: unknown) {
    // Serialized with the poll loop so two connection attempts never overlap.
    return this.exclusive(async () => {
      const result = await this.machine.connect(ip, port);
      if (typeof ip === "string" && ip.trim() && typeof port === "number") {
        this.ip = ip.trim();
        this.port = port;
      }
      if (result.success) {
        this.wanted = true;
        this.failures = 0;
        this.lastError = null;
        this.persist();
      } else {
        this.lastError = result.message ?? "Connection failed";
        // Remember the target for next time, but only keep auto-retrying
        // if the link was already being maintained.
        if (this.ip && this.port) {
          this.nextAttempt = Date.now() + RETRY_MS;
          this.persist();
        }
      }
      return result;
    });
  }

  async disconnect() {
    return this.exclusive(async () => {
      this.wanted = false;
      this.latest = null;
      this.persist();
      await this.machine.disconnect();
      return { success: true };
    });
  }

  read() {
    if (this.machine.isConnected && this.latest) {
      return { success: true, connected: true, data: this.latest };
    }
    return {
      success: false,
      connected: this.machine.isConnected,
      message: this.wanted
        ? `Reconnecting to the machine${this.lastError ? ` (${this.lastError})` : ""}...`
        : "Not connected to the machine.",
    };
  }

  async write(data: unknown) {
    // Changing the job while the machine is running would corrupt the running production.
    if (this.machine.isConnected && this.latest?.stato) {
      return {
        success: false,
        message: "La macchina è in RUN: la scrittura dei parametri non è consentita.",
      };
    }
    const result = await this.machine.writeData(data);
    if (result.success) {
      // The quantity has no PLC tag: it is kept with the Lavorazione details on the PC.
      const input = data as Record<string, unknown>;
      const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");
      this.store.setActiveJob({
        Lavorazione: text(input.Lavorazione),
        numeroOrdine: text(input.numeroOrdine),
        quantitaRichiesta: text(input.quantita),
      }, true);
    }
    return result;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await this.queue.catch(() => undefined);
    await this.machine.disconnect();
  }

  private persist(): void {
    if (!this.ip || !this.port) return;
    try {
      this.store.saveSettings({ ip: this.ip, port: this.port, autoConnect: this.wanted });
    } catch (error) {
      console.error("Could not save connection settings:", error);
    }
  }

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private schedule(delay: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.exclusive(() => this.tick())
        .catch((error) => console.error("Connection loop error:", error))
        .finally(() => this.schedule(POLL_MS));
    }, delay);
  }

  private async tick(): Promise<void> {
    if (!this.wanted || !this.ip || !this.port) return;

    if (!this.machine.isConnected) {
      if (Date.now() < this.nextAttempt) return;
      const result = await this.machine.connect(this.ip, this.port);
      if (result.success) {
        this.failures = 0;
        this.lastError = null;
      } else {
        this.lastError = result.message ?? "Connection failed";
        this.nextAttempt = Date.now() + RETRY_MS;
      }
      return;
    }

    const result = await this.machine.readData();
    if (result.success && result.data) {
      this.failures = 0;
      this.lastError = null;
      this.latest = result.data;
      // The job tags are optional: a failed read keeps the previous job instead of breaking logging.
      const job = await this.machine.readJob();
      if (job) this.store.setActiveJob(job);
      this.store.record(result.data);
      return;
    }

    this.lastError = result.message ?? "Machine read failed";
    if (++this.failures >= MAX_READ_FAILURES) {
      // Drop the dead session; the next ticks rebuild it from the saved IP.
      this.failures = 0;
      this.latest = null;
      this.nextAttempt = Date.now() + RETRY_MS;
      await this.machine.disconnect().catch(() => undefined);
    }
  }
}
