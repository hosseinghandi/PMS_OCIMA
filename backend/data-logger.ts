import type { Row } from "./data-store.js";

export type TagKind = "counter" | "bool" | "alarm";

export type TrackedTag = {
  id: string;
  label: string;
  kind: TagKind;
  read: (row: Row) => number | null;
};

// The machine signals that are tracked, one history per signal (like the addresses of a data logger).
export const TRACKED_TAGS: TrackedTag[] = [
  { id: "pezzi", label: "Pezzi Totali", kind: "counter", read: (r) => r.p },
  { id: "plateau", label: "Pezzi Plateau", kind: "counter", read: (r) => r.l },
  { id: "stato", label: "Stato (RUN)", kind: "bool", read: (r) => r.s },
  { id: "deriva", label: "Stato Deriva", kind: "bool", read: (r) => r.d },
  { id: "allarme", label: "Allarme", kind: "alarm", read: (r) => r.a },
  { id: "inizio", label: "Inizio Ciclo", kind: "bool", read: (r) => r.i },
  { id: "fine", label: "Fine Ciclo", kind: "bool", read: (r) => r.f },
];

export type AddressGroup = { id: string; name: string; tagIds: string[] };

export const DEFAULT_GROUPS: AddressGroup[] = [
  { id: "macchina", name: "Macchina", tagIds: ["stato", "allarme", "deriva"] },
  { id: "produzione", name: "Produzione", tagIds: ["pezzi", "plateau"] },
  { id: "ciclo", name: "Ciclo", tagIds: ["inizio", "fine", "stato"] },
];

export type Sample = { id: number; t: number; timestamp: string; value: number; job: string };

export type LoggerEvent =
  | { type: "data-logger-value"; data: { id: string; sample: Sample } }
  | { type: "data-logger-tick"; data: { t: number } }
  | { type: "data-logger-reset"; data: Record<string, never> };

export const MAX_SAMPLES_PER_TAG = 5000;

export function findTag(id: string): TrackedTag | undefined {
  return TRACKED_TAGS.find((tag) => tag.id === id);
}

export function toSample(row: Row, value: number): Sample {
  return { id: row.t, t: row.t, timestamp: new Date(row.t).toISOString(), value, job: row.j ?? "" };
}

/** History of one signal: a sample is kept when its value or the Lavorazione changes. */
export function tagSamples(rows: Row[], tag: TrackedTag): Sample[] {
  const out: Sample[] = [];
  let previous: number | undefined;
  let previousJob = "";
  for (const row of rows) {
    const value = tag.read(row);
    if (value === null) continue;
    const job = row.j ?? "";
    if (previous === undefined || value !== previous || job !== previousJob) {
      out.push(toSample(row, value));
    }
    previous = value;
    previousJob = job;
  }
  return out.length > MAX_SAMPLES_PER_TAG ? out.slice(-MAX_SAMPLES_PER_TAG) : out;
}
