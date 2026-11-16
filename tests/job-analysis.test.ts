import assert from "node:assert/strict";
import test from "node:test";
import { analyzeJobs, type JobMeta } from "../backend/job-analysis.js";
import type { Row } from "../backend/data-store.js";

test("job summaries identify unassigned jobs from metadata and legacy empty names", () => {
  const rows: Row[] = [{ t: 1, p: null, l: null, s: 0, d: 0, a: 0, i: 0, f: 0, j: "" }];
  const meta: JobMeta = {
    "Senza Lavorazione 1": { ordine: "", qta: "", lastSeen: 2, unassigned: true },
    "Senza Lavorazione 2": { ordine: "", qta: "", lastSeen: 3 },
    "Lavorazione assegnata": { ordine: "", qta: "", lastSeen: 4 },
  };
  const jobs = analyzeJobs(rows, meta, {}).jobs;
  const unassigned = (name: string) => jobs.find((job) => job.Lavorazione === name)?.unassigned;

  assert.equal(unassigned(""), true);
  assert.equal(unassigned("Senza Lavorazione 1"), true);
  assert.equal(unassigned("Senza Lavorazione 2"), false);
  assert.equal(unassigned("Lavorazione assegnata"), false);
});
