export type MachineId = "delta" | "qgrind";
export type Tab = "control" | "jobs" | "analysis";

export const tabTitles: Record<Tab, string> = {
  control: "Controllo macchina",
  jobs: "Lavorazioni",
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
    subtitle: "Interfaccia OPC UA ABB NextMove ESB2",
    api: "machine",
    dataApi: "data",
    defaultIp: "192.168.1.91",
    defaultPort: 48010,
    portLabel: "Porta OPC UA",
    writeChannel: "Canale Scrittura OPC UA",
    hasCycleSignals: true,
    lockWhileRunning: true,
  },
  {
    id: "qgrind",
    label: "Rettificatrice cilindrica universale Qgrind U-600",
    subtitle: "Interfaccia MTConnect Qgrind U-600",
    api: "qgrind",
    dataApi: "qgrind-data",
    defaultIp: "192.168.200.10",
    defaultPort: 5000,
    portLabel: "Porta agente MTConnect",
    writeChannel: "Lavorazione salvata sul PC (sola lettura dalla macchina)",
    hasCycleSignals: false,
    lockWhileRunning: false,
  },
];
