import { DataStore, type MachineSnapshot } from "./data-store.js";
import { XMLParser } from "fast-xml-parser";

const POLL_MS = 1000;
const WAIT_LIMIT_MS = 5000;
const DEFAULT_IP = "192.168.200.10";
const DEFAULT_PORT = 5000;
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });

export type QgrindSnapshot = MachineSnapshot & {
  waiting: boolean;
  extra: { label: string; value: string }[];
};
type Item = { tag: string; text: string; attrs: Record<string, string> };

// Flattens the MTConnect document into its data items (Execution, Fault, PartCount, ...).
function collectItems(node: unknown, tag: string, out: Item[]): void {
  if (Array.isArray(node)) {
    for (const child of node) collectItems(child, tag, out);
    return;
  }
  if (node === null || typeof node !== "object") {
    if (tag && node !== undefined) out.push({ tag, text: String(node), attrs: {} });
    return;
  }
  const record = node as Record<string, unknown>;
  const attrs: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith("@_")) attrs[key.slice(2)] = String(value);
  }
  if (tag && ("#text" in record || attrs.dataItemId)) {
    out.push({ tag, text: String(record["#text"] ?? ""), attrs });
  }
  for (const [key, value] of Object.entries(record)) {
    if (!key.startsWith("@_") && key !== "#text") collectItems(value, key, out);
  }
}

/**
 * Q-Grind link through its MTConnect agent (HTTP /current). It exposes the same
 * methods as the Delta ConnectionManager, so the server and the UI treat both alike.
 * Only the essentials are kept: run/stop, errors and the part counter.
 */
export class QgrindManager {
  private port: number | null = DEFAULT_PORT;
  // Connects on its own at startup, even the very first time.
  private wanted = true;
  private connected = false;
  private lastError: string | null = null;
  private latest: QgrindSnapshot | null = null;
  private previousRun = false;
  private pendingWait: { since: number; snapshot: QgrindSnapshot } | null = null;
  // The machine cannot report the Lavorazione: it is typed by the operator, like on Delta.
  private job = { numeroOrdine: "", Lavorazione: "", quantitaRichiesta: "" };
  private ip: string | null = DEFAULT_IP;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(private readonly store: DataStore) {}

  start(): void {
    const saved = this.store.loadSettings();
    if (saved) {
      this.ip = saved.ip;
      this.port = saved.port;
    }
    this.schedule(0);
  }

  status() {
    return {
      connected: this.connected,
      reconnecting: this.wanted && !this.connected,
      ip: this.ip,
      port: this.port,
      lastError: this.lastError,
    };
  }

  async connect(ip: unknown, port: unknown) {
    if (typeof ip !== "string" || !ip.trim() || typeof port !== "number" || !(port > 0 && port < 65536)) {
      return { success: false, message: "Inserisci un indirizzo IP e una porta validi." };
    }
    this.ip = ip.trim();
    this.port = port;
    this.wanted = true;
    this.store.saveSettings({ ip: this.ip, port, autoConnect: true });
    await this.poll();
    return this.connected
      ? { success: true }
      : { success: false, message: this.lastError ?? "Connessione fallita." };
  }

  async disconnect() {
    this.flushWait();
    this.wanted = false;
    this.connected = false;
    this.latest = null;
    if (this.ip && this.port) this.store.saveSettings({ ip: this.ip, port: this.port, autoConnect: false });
    return { success: true };
  }

  read() {
    if (this.connected && this.latest) return { success: true, connected: true, data: this.latest };
    return {
      success: false,
      connected: this.connected,
      message: this.wanted ? "Riconnessione alla macchina..." : "Macchina non collegata.",
    };
  }

  // Nothing is sent to the machine: the job is only stored, so analysis can group the data by Lavorazione.
  write(data: unknown) {
    this.flushWait();
    const input = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const text = (value: unknown) =>
      typeof value === "string" || typeof value === "number" ? String(value) : "";
    this.job = {
      numeroOrdine: text(input.numeroOrdine),
      Lavorazione: text(input.Lavorazione),
      quantitaRichiesta: text(input.quantita),
    };
    this.store.setActiveJob(this.job, true);
    return Promise.resolve({ success: true });
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.flushWait();
  }

  private flushWait(stopped = false): void {
    if (!this.pendingWait) return;
    const { since, snapshot } = this.pendingWait;
    this.pendingWait = null;
    this.store.touch(Date.now());
    const run = !stopped;
    this.store.record({
      ...snapshot,
      stato: run,
      inizioCiclo: false,
      fineCiclo: !run && this.previousRun,
    }, since);
    this.previousRun = run;
  }

  private schedule(delay: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.poll().finally(() => this.schedule(POLL_MS));
    }, delay);
  }

  private async poll(): Promise<void> {
    if (!this.wanted || !this.ip || !this.port) return;
    try {
      const response = await fetch(`http://${this.ip}:${this.port}/current`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`L'agente MTConnect ha risposto HTTP ${response.status}`);
      const document = parser.parse(await response.text()) as { MTConnectStreams?: { Streams?: unknown } };
      if (!document.MTConnectStreams) throw new Error("La risposta non contiene dati MTConnect.");

      const items: Item[] = [];
      collectItems(document.MTConnectStreams.Streams, "", items);
      const find = (tag: string) =>
        items.find((item) => item.tag === tag && item.text && item.text !== "UNAVAILABLE")?.text ?? "-";

      const faults = items.filter((item) => item.tag === "Fault");
      const emergency = find("EmergencyStop") === "TRIGGERED";
      const execution = find("Execution");
      const waiting = /^(WAIT|WAITING)$/i.test(execution);
      const now = Date.now();
      const code = Number(faults[0]?.attrs.nativeCode);
      const alarm = faults.length || emergency ? (Number.isFinite(code) && code > 0 ? code : 1) : 0;
      if (this.pendingWait && now - this.pendingWait.since > WAIT_LIMIT_MS) {
        this.flushWait(true);
      }
      const shortWait = waiting && this.previousRun && alarm === 0;
      const run = execution === "ACTIVE" || shortWait;

      this.latest = {
        pezziProdottiTot: 0,
        pezziPlateau: 0,
        stato: run,
        statoDeriva: false,
        allarme: alarm,
        waiting,
        // A run period counts as one cycle: a pulse marks its start and its end.
        inizioCiclo: run && !this.previousRun,
        fineCiclo: !run && this.previousRun,
        extra: [
          { label: "Esecuzione", value: execution },
          { label: "Modo controllo", value: find("ControllerMode") },
          { label: "Emergenza", value: emergency ? "ATTIVA" : "OK" },
          ...(faults.length
            ? [{ label: "Errori", value: faults.map((fault) => fault.text || fault.attrs.nativeCode || "Fault").join(", ") }]
            : []),
        ],
      };
      this.connected = true;
      this.lastError = null;
      this.store.setActiveJob(this.job);
      if (shortWait) {
        if (!this.pendingWait) this.pendingWait = { since: now, snapshot: this.latest };
        this.store.touch(now, this.pendingWait.since);
      } else {
        this.flushWait();
        this.store.record(this.latest, now);
        this.previousRun = run;
      }
    } catch (error) {
      this.flushWait();
      this.connected = false;
      this.latest = null;
      this.lastError = error instanceof Error ? error.message : String(error);
    }
  }
}
