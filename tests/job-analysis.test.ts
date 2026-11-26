import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { test } from "node:test";
import { analyzeJobs, type JobMeta } from "../backend/job-analysis.js";
import { DataStore, type Row } from "../backend/data-store.js";
import { startServer } from "../backend/server.js";
import { stateBreakdownSlices, timelineAnalysisRows } from "../frontend/src/lib/machineStatePie.js";

function shortCycleRows(job = "JOB", offset = 0): Row[] {
  return [
    { t: offset, p: 0, l: 0, s: 0, d: 0, a: 0, i: 0, f: 0, j: job },
    { t: offset + 1_000, p: 0, l: 0, s: 1, d: 0, a: 0, i: 1, f: 0, j: job },
    { t: offset + 31_000, p: 0, l: 0, s: 0, d: 0, a: 0, i: 0, f: 0, j: job },
    { t: offset + 32_000, p: 0, l: 0, s: 0, d: 0, a: 0, i: 0, f: 1, j: job },
  ];
}

function cycleRows(durationMs: number, offset: number): Row[] {
  const rows = shortCycleRows("JOB", offset);
  rows[2].t = offset + 1_000 + durationMs;
  rows[3].t = offset + 2_000 + durationMs;
  return rows;
}

function analyze(meta: JobMeta, isProduction?: boolean) {
  return analyzeJobs(
    shortCycleRows(),
    meta,
    { Lavorazione: "JOB" },
    null,
    isProduction === undefined ? undefined : () => isProduction,
    "qgrind",
  );
}

test("per-job threshold classifies short uncounted cycles as preparation", () => {
  const result = analyze({
    JOB: { ordine: "", qta: "", lastSeen: 0, preparationThresholdMinutes: 1 },
  });

  assert.equal(result.detail?.summary.qtaProdotta, 0);
  assert.equal(result.detail?.summary.preparationMs, 30_000);
  assert.equal(result.detail?.cycles[0].isPreparation, true);
});

test("the enabled threshold takes precedence over a manual production choice", () => {
  const result = analyze({
    JOB: { ordine: "", qta: "", lastSeen: 0, preparationThresholdMinutes: 1 },
  }, true);

  assert.equal(result.detail?.summary.qtaProdotta, 0);
  assert.equal(result.detail?.summary.preparationMs, 30_000);
  assert.equal(result.detail?.cycles[0].isPreparation, true);
});

test("old job metadata without a threshold keeps the existing production default", () => {
  const result = analyze({
    JOB: { ordine: "", qta: "", lastSeen: 0 },
  });

  assert.equal(result.detail?.summary.qtaProdotta, 1);
  assert.equal(result.detail?.summary.preparationThresholdMinutes, 0);
  assert.equal(result.detail?.summary.preparationMs, 0);
});

test("each job uses its own preparation threshold", () => {
  const result = analyzeJobs(
    [...shortCycleRows("PREP", 0), ...shortCycleRows("PROD", 33_000)],
    {
      PREP: { ordine: "", qta: "", lastSeen: 0, preparationThresholdMinutes: 1 },
      PROD: { ordine: "", qta: "", lastSeen: 0 },
    },
    {},
    null,
    undefined,
    "qgrind",
  );
  const prepJob = result.jobs.find((job) => job.Lavorazione === "PREP");
  const productionJob = result.jobs.find((job) => job.Lavorazione === "PROD");

  assert.equal(prepJob?.qtaProdotta, 0);
  assert.equal(prepJob?.preparationMs, 30_000);
  assert.equal(productionJob?.qtaProdotta, 1);
  assert.equal(productionJob?.preparationMs, 0);
});

test("disabled condition preserves its threshold without applying it", () => {
  const result = analyze({
    JOB: { ordine: "", qta: "", lastSeen: 0, preparationThresholdMinutes: 1, preparationThresholdEnabled: false },
  });
  assert.equal(result.detail?.summary.preparationThresholdMinutes, 1);
  assert.equal(result.detail?.summary.preparationThresholdEnabled, false);
  assert.equal(result.detail?.summary.qtaProdotta, 1);
});

for (const mode of ["signal", "qgrind"] as const) {
  test(`${mode}: a yellow warning does not classify an incomplete cycle as preparation`, () => {
    const rows = shortCycleRows().slice(0, 3);
    const meta: JobMeta = { JOB: { ordine: "", qta: "", lastSeen: 1, preparationThresholdMinutes: 0 } };
    const result = analyzeJobs(rows, meta, { Lavorazione: "JOB" }, null, undefined, mode);
    assert.equal(result.detail?.cycles[0].suspect, true);
    assert.equal(result.detail?.cycles[0].isProduction, true);
    assert.equal(result.detail?.summary.qtaProdotta, 1);
    assert.equal(result.detail?.summary.preparationMs, 0);

    meta.JOB.preparationThresholdMinutes = 1;
    const below = analyzeJobs(rows, meta, { Lavorazione: "JOB" }, null, undefined, mode);
    assert.equal(below.detail?.cycles[0].isProduction, false);
    assert.equal(below.detail?.summary.preparationMs, 30_000);
    const manual = analyzeJobs(rows, meta, { Lavorazione: "JOB" }, null, () => true, mode);
    assert.equal(manual.detail?.cycles[0].isProduction, false);
  });
}

test("manual preparation choice wins even when condition is disabled", () => {
  const result = analyze({
    JOB: { ordine: "", qta: "", lastSeen: 0, preparationThresholdMinutes: 1, preparationThresholdEnabled: false },
  }, false);
  assert.equal(result.detail?.summary.qtaProdotta, 0);
  assert.equal(result.detail?.summary.preparationMs, 30_000);
});

test("a cycle exactly at the threshold remains production", () => {
  const result = analyze({
    JOB: { ordine: "", qta: "", lastSeen: 0, preparationThresholdMinutes: 0.5 },
  });
  assert.equal(result.detail?.summary.qtaProdotta, 1);
});

test("completed overdue cycle remains production despite its warning", () => {
  const rows = shortCycleRows();
  rows[3] = { ...rows[3], t: 6 * 60 * 60 * 1000 + 2_000 };
  const result = analyzeJobs(rows, {}, { Lavorazione: "JOB" }, null, undefined, "signal");
  assert.equal(result.detail?.cycles[0].suspect, true);
  assert.equal(result.detail?.cycles[0].isProduction, true);
  assert.equal(result.detail?.summary.qtaProdotta, 1);
});

test("job condition and its disabled value persist through restart and job edit", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-job-condition-"));
  const jobsPath = path.join(directory, "jobs.json");
  fs.writeFileSync(jobsPath, JSON.stringify({ JOB: { ordine: "123", qta: "5", lastSeen: 1 } }));
  t.after(() => {
    fs.unlinkSync(jobsPath);
    fs.rmdirSync(directory);
  });
  const store = new DataStore(directory);
  try {
    store.setPreparationThresholdMinutes("JOB", 2, true);
    store.setPreparationThresholdMinutes("JOB", 2, false);
    store.editJob("JOB", { ordine: "456" });
  } finally {
    store.close();
  }
  const reopened = new DataStore(directory);
  try {
    const job = reopened.jobs().jobs.find((item) => item.Lavorazione === "JOB");
    assert.equal(job?.preparationThresholdEnabled, false);
    assert.equal(job?.preparationThresholdMinutes, 2);
    assert.equal(job?.ordine, "456");
    assert.equal(job?.qtaRichiesta, "5");
    reopened.setPreparationThresholdMinutes("JOB", 2, true);
    assert.equal(reopened.jobs().jobs.find((item) => item.Lavorazione === "JOB")?.preparationThresholdEnabled, true);
  } finally {
    reopened.close();
  }
});

for (const mode of ["signal", "qgrind"] as const) {
  test(`${mode}: applying a condition clears only matching completed cycle choices`, (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-condition-reset-"));
    const samplesPath = path.join(directory, "samples.jsonl");
    const jobsPath = path.join(directory, "jobs.json");
    const overridesPath = path.join(directory, "cycle-production.json");
    const rows = [
      ...cycleRows(10_000, 0), ...cycleRows(20_000, 13_000),
      ...cycleRows(30_000, 36_000), ...cycleRows(40_000, 69_000),
    ];
    const samples = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    fs.writeFileSync(samplesPath, samples);
    fs.writeFileSync(jobsPath, JSON.stringify({ JOB: { ordine: "", qta: "", lastSeen: 1 } }));
    t.after(() => {
      for (const file of [samplesPath, jobsPath, overridesPath]) if (fs.existsSync(file)) fs.unlinkSync(file);
      fs.rmdirSync(directory);
    });

    let store = new DataStore(directory, null, "", mode);
    try {
      store.toggleCycleProduction("JOB", 1_000, true);
      store.toggleCycleProduction("JOB", 14_000, false);
      store.toggleCycleProduction("JOB", 37_000, false);
      store.toggleCycleProduction("JOB", 70_000, false);
      store.toggleCycleProduction("OTHER", 5_000, false);
      store.setPreparationThresholdMinutes("JOB", 0.5, true);
      assert.equal(store.getCycleProduction("JOB", 1_000), undefined);
      assert.equal(store.getCycleProduction("JOB", 14_000), undefined);
      assert.equal(store.getCycleProduction("JOB", 37_000), false);
      assert.equal(store.getCycleProduction("JOB", 70_000), false);
      assert.equal(store.getCycleProduction("OTHER", 5_000), false);
      assert.throws(() => store.toggleCycleProduction("JOB", 1_000, true), /condizione di preparazione/);
      assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.summary.qtaProdotta, 0);
      assert.equal(fs.readFileSync(samplesPath, "utf8"), samples);
      store.close();

      store = new DataStore(directory, null, "", mode);
      assert.equal(store.getCycleProduction("JOB", 14_000), undefined);
      assert.equal(store.getCycleProduction("JOB", 37_000), false);
      assert.equal(store.getCycleProduction("OTHER", 5_000), false);
      store.setPreparationThresholdMinutes("JOB", 0.5, false);
      assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.summary.qtaProdotta, 2);
      assert.equal(store.getCycleProduction("JOB", 14_000), undefined);
    } finally {
      store.close();
    }
  });
}

test("applying a condition clears choices beyond the visible cycle limit", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-condition-history-"));
  const samples = path.join(directory, "samples.jsonl");
  const jobs = path.join(directory, "jobs.json");
  const overrides = path.join(directory, "cycle-production.json");
  const rows = Array.from({ length: 1_002 }, (_, index) => shortCycleRows("JOB", index * 33_000)).flat();
  fs.writeFileSync(samples, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  fs.writeFileSync(jobs, JSON.stringify({ JOB: { ordine: "", qta: "", lastSeen: 1 } }));
  fs.writeFileSync(overrides, JSON.stringify({ JOB: { "1000": true, "34000": false } }));
  t.after(() => {
    for (const file of [samples, jobs, overrides]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(directory);
  });
  const store = new DataStore(directory, null, "", "qgrind");
  try {
    assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.cycles.length, 1_000);
    store.setPreparationThresholdMinutes("JOB", 1, true);
    assert.equal(store.getCycleProduction("JOB", 1_000), undefined);
    assert.equal(store.getCycleProduction("JOB", 34_000), undefined);
    assert.deepEqual(JSON.parse(fs.readFileSync(overrides, "utf8")), {});
  } finally {
    store.close();
  }
});

test("a failed condition save restores manual choices and leaves the condition unchanged", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-condition-failure-"));
  const samples = path.join(directory, "samples.jsonl");
  const jobs = path.join(directory, "jobs.json");
  const overrides = path.join(directory, "cycle-production.json");
  fs.writeFileSync(samples, shortCycleRows().map((row) => JSON.stringify(row)).join("\n") + "\n");
  fs.writeFileSync(jobs, JSON.stringify({ JOB: { ordine: "", qta: "", lastSeen: 1 } }));
  fs.writeFileSync(overrides, JSON.stringify({ JOB: { "1000": true } }));
  t.after(() => {
    for (const file of [samples, jobs, overrides]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(directory);
  });
  const store = new DataStore(directory, null, "", "signal");
  const rename = fs.renameSync;
  t.mock.method(fs, "renameSync", (source, target) => {
    if (target === jobs) throw new Error("simulated write failure");
    rename(source, target);
  });
  try {
    assert.throws(() => store.setPreparationThresholdMinutes("JOB", 1, true), /simulated write failure/);
    assert.equal(store.getCycleProduction("JOB", 1_000), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(overrides, "utf8")), { JOB: { "1000": true } });
    assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.summary.preparationThresholdEnabled, false);
  } finally {
    store.close();
  }
});

test("applying a condition preserves a live cycle choice until it can be evaluated", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-condition-live-"));
  const samples = path.join(directory, "samples.jsonl");
  const jobs = path.join(directory, "jobs.json");
  const overrides = path.join(directory, "cycle-production.json");
  fs.writeFileSync(jobs, JSON.stringify({ JOB: { ordine: "", qta: "", lastSeen: 1 } }));
  t.after(() => {
    for (const file of [samples, jobs, overrides]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(directory);
  });
  const store = new DataStore(directory, null, "", "signal");
  const start = Date.now() - 1_000;
  const snapshot = {
    pezziProdottiTot: 0, pezziPlateau: 0, stato: true, statoDeriva: false,
    allarme: 0, inizioCiclo: true, fineCiclo: false,
  };
  try {
    store.record(snapshot, start);
    store.toggleCycleProduction("JOB", start, true);
    store.setPreparationThresholdMinutes("JOB", 1, true);
    assert.equal(store.getCycleProduction("JOB", start), true);
    assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.cycles[0].live, true);
    store.record({ ...snapshot, stato: false, inizioCiclo: false, fineCiclo: true }, Date.now());
    assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.cycles[0].isPreparation, true);
    store.setPreparationThresholdMinutes("JOB", 1, true);
    assert.equal(store.getCycleProduction("JOB", start), undefined);
  } finally {
    store.close();
  }
});

for (const mode of ["signal", "qgrind"] as const) {
  test(`${mode}: timeline classifies whole cycles before clipping and keeps alarms separate`, (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-preparation-timeline-"));
    const samplesPath = path.join(directory, "samples.jsonl");
    const jobsPath = path.join(directory, "jobs.json");
    const overridesPath = path.join(directory, "cycle-production.json");
    const rows = shortCycleRows();
    rows.splice(2, 0,
      { ...rows[1], t: 11_000, a: 1, i: 0 },
      { ...rows[1], t: 16_000, i: 0 },
    );
    rows.push(...shortCycleRows("OTHER", 33_000));
    fs.writeFileSync(samplesPath, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
    fs.writeFileSync(jobsPath, JSON.stringify({
      JOB: { ordine: "A", qta: "", lastSeen: 32_000, preparationThresholdMinutes: 0.45 },
      OTHER: { ordine: "B", qta: "", lastSeen: 65_000 },
    }));
    t.after(() => {
      for (const file of [samplesPath, jobsPath, overridesPath]) if (fs.existsSync(file)) fs.unlinkSync(file);
      fs.rmdirSync(directory);
    });
    const store = new DataStore(directory, null, "", mode);
    try {
      const whole = store.timeline();
      const job = whole.jobs.find((item) => item.job === "JOB");
      const other = whole.jobs.find((item) => item.job === "OTHER");
      assert.equal(job?.runMs, 25_000);
      assert.equal(job?.preparationMs, 25_000);
      assert.equal(job?.productionMs, 0);
      assert.equal(job?.alarmMs, 5_000);
      assert.equal(other?.productionMs, 30_000);
      assert.equal(other?.preparationMs, 0);

      const clipped = store.timeline({ from: 6_000, to: 26_000 }).jobs[0];
      assert.equal(clipped.preparationMs, 15_000);
      assert.equal(clipped.productionMs, 0);
      assert.equal(clipped.alarmMs, 5_000);
      assert.equal(store.timeline({ from: 17_000, to: 19_000 }).jobs[0].preparationMs, 2_000);

      assert.throws(() => store.toggleCycleProduction("JOB", 1_000, true), /condizione di preparazione/);
      store.setPreparationThresholdMinutes("JOB", 0.45, false);
      store.toggleCycleProduction("JOB", 1_000, true);
      const manual = store.timeline({ from: 6_000, to: 26_000 }).jobs[0];
      assert.equal(manual.preparationMs, 0);
      assert.equal(manual.productionMs, 15_000);
      store.toggleCycleProduction("OTHER", 34_000, false);
      assert.equal(store.timeline().jobs.find((item) => item.job === "OTHER")?.preparationMs, 30_000);
    } finally {
      store.close();
    }
  });
}

test("timeline preparation includes cycles beyond the detail list limit", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-preparation-history-"));
  const samplesPath = path.join(directory, "samples.jsonl");
  const jobsPath = path.join(directory, "jobs.json");
  const rows = Array.from({ length: 2_010 }, (_, index) => shortCycleRows("JOB", index * 33_000)).flat();
  fs.writeFileSync(samplesPath, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  fs.writeFileSync(jobsPath, JSON.stringify({ JOB: { ordine: "", qta: "", lastSeen: 1, preparationThresholdMinutes: 1 } }));
  t.after(() => {
    fs.unlinkSync(samplesPath);
    fs.unlinkSync(jobsPath);
    fs.rmdirSync(directory);
  });
  const store = new DataStore(directory, null, "", "qgrind");
  try {
    assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.cycles.length, 1_000);
    const timeline = store.timeline();
    assert.equal(timeline.statesTruncated, true);
    const totals = timeline.jobs[0];
    assert.equal(totals.preparationMs, 2_010 * 30_000);
    assert.equal(totals.productionMs, 0);
  } finally {
    store.close();
  }
});

test("timeline separates preparation at job changes and excludes missing active intervals", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-preparation-interrupted-"));
  const samplesPath = path.join(directory, "samples.jsonl");
  const jobsPath = path.join(directory, "jobs.json");
  const rows = [
    ...shortCycleRows().slice(0, 2),
    { ...shortCycleRows("OTHER")[1], t: 16_000 },
    { ...shortCycleRows("OTHER")[2], t: 26_000 },
    { ...shortCycleRows("OTHER")[3], t: 27_000 },
    { ...shortCycleRows("OTHER")[1], t: 29_000 },
    { ...shortCycleRows("OTHER")[2], t: 129_001 },
    { ...shortCycleRows("OTHER")[3], t: 130_000 },
  ];
  fs.writeFileSync(samplesPath, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  fs.writeFileSync(jobsPath, JSON.stringify({
    JOB: { ordine: "", qta: "", lastSeen: 1, preparationThresholdMinutes: 1 },
    OTHER: { ordine: "", qta: "", lastSeen: 1 },
  }));
  t.after(() => {
    fs.unlinkSync(samplesPath);
    fs.unlinkSync(jobsPath);
    fs.rmdirSync(directory);
  });
  const store = new DataStore(directory, null, "", "signal");
  try {
    const timeline = store.timeline();
    assert.equal(timeline.jobs.find((job) => job.job === "JOB")?.preparationMs, 15_000);
    const other = timeline.jobs.find((job) => job.job === "OTHER");
    assert.equal(other?.productionMs, 10_000);
    assert.equal(other?.runMs, 10_000);
  } finally {
    store.close();
  }
});

test("analysis rows and pie split production and preparation without double counting", () => {
  const rows = timelineAnalysisRows([{
    job: "JOB", ordine: "A", runMs: 40_000, productionMs: 30_000, preparationMs: 10_000, stopMs: 0, alarmMs: 0,
  }]);
  assert.equal(rows[0].run, 30_000);
  assert.equal(rows[0].preparation, 10_000);
  const slices = stateBreakdownSlices(rows, String);
  assert.equal(slices.find((slice) => slice.id === "run")?.percentage, 75);
  assert.equal(slices.find((slice) => slice.id === "preparation")?.percentage, 25);
});

test("live cycles are preparation only after an explicit manual choice", () => {
  const rows = shortCycleRows().slice(0, 3);
  const meta: JobMeta = { JOB: { ordine: "", qta: "", lastSeen: 1, preparationThresholdMinutes: 1 } };
  const spans: [string, number, number][] = [];
  const observe = (job: string, start: number, end: number) => spans.push([job, start, end]);
  const pending = analyzeJobs(rows, meta, { Lavorazione: "JOB" }, "JOB", undefined, "signal", observe);
  assert.equal(pending.detail?.cycles[0].isPreparation, false);
  assert.deepEqual(spans, []);
  const manual = analyzeJobs(rows, meta, { Lavorazione: "JOB" }, "JOB", () => false, "signal", observe);
  assert.equal(manual.detail?.cycles[0].isPreparation, true);
  assert.equal(manual.detail?.summary.preparationMs, 30_000);
  assert.deepEqual(spans, [["JOB", 1_000, 31_000]]);
});

for (const mode of ["signal", "qgrind"] as const) {
  test(`${mode}: selected groups count as pieces without changing recorded RUN`, (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-cycle-merge-"));
    const samplesPath = path.join(directory, "samples.jsonl");
    const jobsPath = path.join(directory, "jobs.json");
    const overridesPath = path.join(directory, "cycle-production.json");
    const rows = Array.from({ length: 4 }, (_, index) => shortCycleRows("JOB", index * 33_000)).flat();
    const samples = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    fs.writeFileSync(samplesPath, samples);
    fs.writeFileSync(jobsPath, JSON.stringify({ JOB: { ordine: "A", qta: "3", lastSeen: 1 } }));
    t.after(() => {
      for (const file of [samplesPath, jobsPath, overridesPath]) if (fs.existsSync(file)) fs.unlinkSync(file);
      fs.rmdirSync(directory);
    });

    let store = new DataStore(directory, null, "", mode);
    try {
      assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.summary.qtaProdotta, 4);
      assert.throws(() => store.applyCycleMerges("JOB", [], [[1_000]]), /almeno due/);
      assert.throws(() => store.applyCycleMerges("JOB", [], [[1_000, 1_000]]), /almeno due/);
      assert.throws(() => store.applyCycleMerges("JOB", [], [[1_000, 999]]), /solo cicli/);

      store.applyCycleMerges("JOB", [], [[34_000, 1_000], [67_000, 100_000]]);
      let detail = store.jobs({ Lavorazione: "JOB" }).detail;
      assert.equal(detail?.summary.qtaProdotta, 2);
      assert.equal(detail?.summary.stato, "stopped");
      assert.equal(detail?.summary.queuePosition, 1);
      assert.deepEqual(detail?.cycleMerges.map((group) => group.durationMs), [60_000, 60_000]);
      assert.equal(detail?.cycles.find((cycle) => cycle.start === 1_000)?.mergeGroup, 1);
      assert.throws(() => store.applyCycleMerges("JOB", [], [[1_000, 67_000]]), /solo cicli/);
      const saved = fs.readFileSync(jobsPath, "utf8");
      assert.throws(() => store.applyCycleMerges("JOB", [[1_000, 34_000]], [[1_000, 999]]), /solo cicli/);
      assert.equal(fs.readFileSync(jobsPath, "utf8"), saved);
      store.applyCycleMerges("JOB", [[1_000, 34_000], [67_000, 100_000]], [[1_000, 34_000, 67_000]]);
      detail = store.jobs({ Lavorazione: "JOB" }).detail;
      assert.equal(detail?.summary.qtaProdotta, 2);
      assert.equal(detail?.cycleMerges[0].durationMs, 90_000);
      store.applyCycleMerges("JOB", [[1_000, 34_000, 67_000]], [[1_000, 34_000], [67_000, 100_000]]);
      assert.equal(store.timeline().jobs[0].productionMs, 120_000);
      assert.equal(fs.readFileSync(samplesPath, "utf8"), samples);

      store.toggleCycleProduction("JOB", 1_000, false);
      detail = store.jobs({ Lavorazione: "JOB" }).detail;
      assert.equal(detail?.summary.qtaProdotta, 2);
      assert.equal(detail?.cycleMerges[0].durationMs, 30_000);
      assert.equal(store.timeline().jobs[0].preparationMs, 30_000);
      store.toggleCycleProduction("JOB", 34_000, false);
      assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.summary.qtaProdotta, 1);
      store.toggleCycleProduction("JOB", 1_000, true);
      store.toggleCycleProduction("JOB", 34_000, true);
      store.close();

      store = new DataStore(directory, null, "", mode);
      assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.summary.qtaProdotta, 2);
      store.editJob("JOB", { Lavorazione: "RENAMED" });
      detail = store.jobs({ Lavorazione: "RENAMED" }).detail;
      assert.equal(detail?.cycleMerges.length, 2);
      assert.equal(detail?.summary.qtaProdotta, 2);
      store.applyCycleMerges("RENAMED", [[1_000, 34_000]], []);
      assert.equal(store.jobs({ Lavorazione: "RENAMED" }).detail?.summary.qtaProdotta, 3);
      assert.equal(store.jobs({ Lavorazione: "RENAMED" }).detail?.summary.stato, "finished");
      assert.throws(() => store.applyCycleMerges("RENAMED", [[1_000, 34_000]], []), /gruppi sono cambiati/);
      store.resetJob("RENAMED");
      assert.deepEqual(store.jobs({ Lavorazione: "RENAMED" }).detail?.cycleMerges, []);
    } finally {
      store.close();
    }
  });
}

test("merge rejects preparation and live cycles", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-cycle-merge-invalid-"));
  const samplesPath = path.join(directory, "samples.jsonl");
  const jobsPath = path.join(directory, "jobs.json");
  const rows = [...shortCycleRows(), ...shortCycleRows("JOB", 33_000)];
  fs.writeFileSync(samplesPath, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  fs.writeFileSync(jobsPath, JSON.stringify({ JOB: { ordine: "", qta: "", lastSeen: 1, preparationThresholdMinutes: 1 } }));
  t.after(() => {
    fs.unlinkSync(samplesPath);
    fs.unlinkSync(jobsPath);
    fs.rmdirSync(directory);
  });

  const store = new DataStore(directory, null, "", "qgrind");
  try {
    assert.throws(() => store.applyCycleMerges("JOB", [], [[1_000, 34_000]]), /solo cicli/);
    assert.deepEqual(store.jobs({ Lavorazione: "JOB" }).detail?.cycleMerges, []);
    store.setPreparationThresholdMinutes("JOB", 1, false);
    const start = Date.now() - 1_000;
    store.record({
      pezziProdottiTot: 0, pezziPlateau: 0, stato: true, statoDeriva: false,
      allarme: 0, inizioCiclo: true, fineCiclo: false,
    }, start);
    assert.equal(store.jobs({ Lavorazione: "JOB" }).detail?.cycles[0].live, true);
    assert.throws(() => store.applyCycleMerges("JOB", [], [[1_000, start]]), /solo cicli/);
  } finally {
    store.close();
  }
});

test("merged counts and RUN totals include cycles beyond the detail list", () => {
  const rows = Array.from({ length: 1_002 }, (_, index) => shortCycleRows("JOB", index * 33_000)).flat();
  const result = analyzeJobs(rows, {
    JOB: { ordine: "", qta: "", lastSeen: 1, cycleMerges: [[1_000, 34_000]] },
  }, { Lavorazione: "JOB" }, null, undefined, "signal");
  assert.equal(result.detail?.cycles.length, 1_000);
  assert.equal(result.detail?.summary.qtaProdotta, 1_001);
  assert.equal(result.detail?.cycleMerges[0].durationMs, 60_000);
});

test("editing a group preserves members older than the visible cycle list", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-merge-edit-history-"));
  const samples = path.join(directory, "samples.jsonl");
  const jobs = path.join(directory, "jobs.json");
  const rows = Array.from({ length: 1_002 }, (_, index) => shortCycleRows("JOB", index * 33_000)).flat();
  fs.writeFileSync(samples, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  fs.writeFileSync(jobs, JSON.stringify({ JOB: { ordine: "", qta: "", lastSeen: 1, cycleMerges: [[1_000, 34_000]] } }));
  t.after(() => {
    fs.unlinkSync(samples);
    fs.unlinkSync(jobs);
    fs.rmdirSync(directory);
  });
  const store = new DataStore(directory, null, "", "signal");
  try {
    const newStart = 1_001 * 33_000 + 1_000;
    store.applyCycleMerges("JOB", [[1_000, 34_000]], [[1_000, 34_000, newStart]]);
    const detail = store.jobs({ Lavorazione: "JOB" }).detail;
    assert.equal(detail?.summary.qtaProdotta, 1_000);
    assert.equal(detail?.cycleMerges[0].durationMs, 90_000);
  } finally {
    store.close();
  }
});

test("both machine APIs require the password before applying all group changes", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pms-merge-api-"));
  const machineDirs = ["delta", "qgrind"].map((name) => path.join(directory, name));
  const rows = [...shortCycleRows(), ...shortCycleRows("JOB", 33_000)];
  for (const dir of machineDirs) {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "samples.jsonl"), rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
    fs.writeFileSync(path.join(dir, "jobs.json"), JSON.stringify({ JOB: { ordine: "", qta: "", lastSeen: 1 } }));
    fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ ip: "127.0.0.1", port: 1, autoConnect: false }));
  }
  t.after(() => {
    for (const dir of machineDirs) {
      for (const name of ["samples.jsonl", "jobs.json", "settings.json"]) {
        const file = path.join(dir, name);
        if (fs.existsSync(file)) fs.unlinkSync(file);
      }
      fs.rmdirSync(dir);
    }
    const config = path.join(directory, "mikron", "statemonitor-config.json");
    if (fs.existsSync(config)) fs.unlinkSync(config);
    for (const name of ["mikron", "general"]) {
      const dir = path.join(directory, name);
      if (fs.existsSync(dir)) fs.rmdirSync(dir);
    }
    fs.rmdirSync(directory);
  });
  const listener = net.createServer();
  await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const address = listener.address();
  if (!address || typeof address === "string") throw new Error("Unable to allocate test port.");
  const port = address.port;
  await new Promise<void>((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));

  const previous = process.env.DELTA_DELETE_PASSWORD;
  process.env.DELTA_DELETE_PASSWORD = "temporary-test-password";
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    server = await startServer({ host: "127.0.0.1", port, dataDirectory: directory });
    const url = `http://127.0.0.1:${port}`;
    const login = await fetch(`${url}/api/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "admin", password: "temporary-test-password" }),
    });
    assert.equal(login.status, 200);
    const { token } = await login.json() as { token: string };
    for (const api of ["data", "qgrind-data"]) {
      const request = (password: string) => fetch(`${url}/api/${api}/apply-cycle-merges`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-auth-token": token },
        body: JSON.stringify({ Lavorazione: "JOB", removed: [], added: [[1_000, 34_000]], password }),
      });
      assert.equal((await request("wrong")).status, 403);
      const file = path.join(directory, api === "data" ? "delta" : "qgrind", "jobs.json");
      assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).JOB.cycleMerges, undefined);
      assert.equal((await request("temporary-test-password")).status, 200);
      assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).JOB.cycleMerges, [[1_000, 34_000]]);
    }
  } finally {
    if (server) await server.close();
    if (previous === undefined) delete process.env.DELTA_DELETE_PASSWORD;
    else process.env.DELTA_DELETE_PASSWORD = previous;
  }
});
