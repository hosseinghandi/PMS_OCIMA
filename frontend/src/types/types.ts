export interface MESDataFromMachine {
  pezziProdottiTot: string | number;
  pezziPlateau: string | number;
  stato: boolean;
  statoDeriva: boolean;
  allarme: number;
  inizioCiclo: boolean;
  fineCiclo: boolean;
  waiting?: boolean;
  // Machine-specific rows shown under the common ones (e.g. Q-Grind execution, errors).
  extra?: { label: string; value: string }[];
}

export interface MESDataToMachine {
  numeroOrdine: string;
  Lavorazione: string;
  quantita: string | number;
}

export type MachineState = "run" | "stop" | "alarm";

export interface StateSegment {
  from: number;
  to: number;
  state: MachineState;
  job: string;
  code: number;
}

export interface Timeline {
  storage: {
    usedBytes: number;
    maxBytes: number;
    totalSamples: number;
    oldest: number | null;
    newest: number | null;
  };
  states: StateSegment[];
  statesTruncated: boolean;
  jobs: { job: string; ordine: string; runMs: number; productionMs: number; preparationMs: number; alarmMs: number; stopMs: number }[];
}

export interface JobSummary {
  Lavorazione: string;
  unassigned: boolean;
  preparationFor?: string;
  ordine: string;
  qtaRichiesta: string | number;
  qtaProdotta: number;
  preparationThresholdMinutes: number;
  preparationThresholdEnabled: boolean;
  preparationMs: number;
  queuePosition: number;
  manual: boolean;
  addedAt: number;
  suspectCycles: number;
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
  live: boolean;
  running: boolean;
  currentAlarm: number;
}

export interface JobCycle {
  start: number;
  end: number;
  durationMs: number;
  live?: boolean;
  isProduction?: boolean;
  isPreparation?: boolean;
  mergeGroup?: number;
  suspect?: boolean;
  stops?: number;
  complete?: boolean;
}

export interface JobEvent {
  t: number;
  type: "run" | "stop" | "wait" | "wait-end" | "alarm" | "alarm-clear" | "cycle-start" | "cycle-end";
  code?: number;
  cycleStart?: number;
}

export interface CycleMerge {
  starts: number[];
  productionCycles: number;
  durationMs: number;
  productionEnd: number | null;
}

export interface JobsResult {
  jobs: JobSummary[];
  totalJobs: number;
  detail: { summary: JobSummary; cycles: JobCycle[]; cycleMerges: CycleMerge[]; events: JobEvent[] } | null;
}
