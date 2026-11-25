export type MachineId = "delta" | "qgrind" | "mikron";
export type JobTarget = { machineId: MachineId; jobId: string };
export type Tab = "control" | "jobs" | "unassigned" | "analysis";

export const tabTitles: Record<Tab, string> = {
  control: "Controllo macchina",
  jobs: "Lavorazioni",
  unassigned: "Senza commessa",
  analysis: "Analisi dati",
};

// Everything that differs between machines; the screens themselves are shared.
export type MachineConfig = {
  id: MachineId;
  label: string;
  subtitle: string;
  // Backend API groups: live connection ("/api/<api>/...") and stored data ("/api/<dataApi>/...").
  api: string;
  dataApi: string;
  defaultIp: string;
  defaultPort: number;
  portLabel: string;
  writeChannel: string;
  hasCycleSignals: boolean;
  // Delta blocks writing while running because the values go to the PLC; Q-Grind only stores them.
  lockWhileRunning: boolean;
};

export const machines: MachineConfig[] = [
  {
    id: "delta",
    label: "Rettificatrice tangenziale Delta Mini 15 Diastep",
    subtitle: "",
    api: "machine",
    dataApi: "data",
    defaultIp: "192.168.1.91",
    defaultPort: 48010,
    portLabel: "",
    writeChannel: "",
    hasCycleSignals: true,
    lockWhileRunning: true,
  },
  {
    id: "qgrind",
    label: "Rettificatrice cilindrica universale Qgrind U-600",
    subtitle: "",
    api: "qgrind",
    dataApi: "qgrind-data",
    defaultIp: "192.168.200.10",
    defaultPort: 5000,
    portLabel: "",
    writeChannel: "",
    hasCycleSignals: false,
    lockWhileRunning: true,
  },
  {
    id: "mikron",
    label: "Mikron VCE 1200 Pro",
    subtitle: "StateMonitor",
    api: "statemonitor",
    dataApi: "statemonitor-tcn620",
    defaultIp: "localhost",
    defaultPort: 28010,
    portLabel: "",
    writeChannel: "StateMonitor",
    hasCycleSignals: false,
    lockWhileRunning: true,
  },
];
