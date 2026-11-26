import { useState } from "react";
import { ChevronDown, ChevronRight, ClipboardList, Gauge, Layers, LogOut } from "lucide-react";
import { useMachine } from "./hooks/useMachine";
import { useExcessCount } from "./hooks/useJobs";
import { machines, type JobTarget, type MachineId, type Tab } from "./machines";
import { MachineWorkspace } from "./MachineWorkspace";
import { StateMonitorWorkspace } from "./components/StateMonitorWorkspace";
import { StateMonitorConfigDialog } from "./components/StateMonitorConfigDialog";
import { OverallWorkspace } from "./components/OverallWorkspace";
import { useRole } from "./lib/auth";

const tabs = [
  { id: "control", label: "Controllo", icon: Gauge },
  { id: "jobs", label: "Lavorazioni", icon: ClipboardList },
] as const;

const [delta, qgrind, mikron] = machines;

export function App({ onLogout }: { onLogout: () => void }) {
  const role = useRole();
  // Both links stay alive in the background; the sidebar only chooses what is shown.
  const connections = {
    delta: useMachine(delta.api, delta.defaultIp, delta.defaultPort),
    qgrind: useMachine(qgrind.api, qgrind.defaultIp, qgrind.defaultPort),
  };
  const [active, setActive] = useState<MachineId>("delta");
  const [tab, setTab] = useState<Tab>("control");
  const [configOpen, setConfigOpen] = useState(false);
  const [overall, setOverall] = useState(false);
  const [overallMachine, setOverallMachine] = useState<MachineId | null>(null);
  const [overallJob, setOverallJob] = useState<JobTarget | null>(null);
  const [deltaOpen, setDeltaOpen] = useState(true);
  const [qgrindOpen, setQgrindOpen] = useState(false);
  const [mikronOpen, setMikronOpen] = useState(false);
  const excess: Record<"delta" | "qgrind", number> = {
    delta: useExcessCount(delta.dataApi),
    qgrind: useExcessCount(qgrind.dataApi),
  };

  const config = machines.find((item) => item.id === active) ?? delta;
  const machine = active === "mikron" ? null : connections[active];

  const linkLabel = !machine
    ? "StateMonitor"
    : machine.isConnected
    ? "Macchina collegata"
    : machine.reconnecting
      ? "Riconnessione..."
      : "Macchina scollegata";
  const linkDot = !machine
    ? "bg-slate-400"
    : machine.isConnected
    ? "bg-brand-500 animate-pulse"
    : machine.reconnecting
      ? "bg-amber-400 animate-pulse"
      : "bg-slate-500";

  const tabButtons = (id: MachineId) =>
    tabs.map(({ id: tabId, label, icon: Icon }) => (
      <button
        key={tabId}
        type="button"
        onClick={() => {
          setActive(id);
          setTab(tabId);
          setOverall(false);
        }}
        className={`flex items-center gap-3 px-3.5 py-3 rounded-lg text-sm font-semibold transition cursor-pointer ${
          !overall && active === id && (tab === tabId || (tabId === "jobs" && tab === "unassigned"))
            ? "bg-brand-500 text-white"
            : "text-white/70 hover:bg-sidebar-soft hover:text-white"
        }`}
      >
        <Icon size={18} /> {label}
        {id !== "mikron" && tabId === "jobs" && excess[id] > 0 && (
          <span
            title="Lavorazioni con produzione oltre il target"
            className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-yellow-400 text-slate-900 text-[11px] font-extrabold flex items-center justify-center animate-pulse"
          >
            {excess[id]}
          </span>
        )}
      </button>
    ));

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <aside className="w-68 shrink-0 bg-sidebar text-white flex flex-col sticky top-0 h-screen overflow-y-auto">
        <div className="px-8 pt-6 pb-5 border-b border-white/10">
          <img src="/ocima-logo.png" alt="OCIMA" 
          className="w-full h-full object-contain" />
        </div>

        <nav className="px-4 pt-6 flex flex-col gap-1.5">
          <button type="button" onClick={() => { setOverall(true); setOverallMachine(null); setOverallJob(null); }} className={`flex items-center gap-3 px-3.5 py-3 mb-4 rounded-lg text-sm font-semibold transition cursor-pointer ${overall ? "bg-brand-500 text-white" : "text-white/70 hover:bg-sidebar-soft hover:text-white"}`}>
            <Layers size={18} /> Overall
          </button>
          <button
            type="button"
            aria-expanded={deltaOpen}
            onClick={() => setDeltaOpen((open) => !open)}
            className="px-3 pb-1 flex items-start justify-between gap-2 text-left text-xs font-extrabold leading-snug tracking-wide text-white uppercase cursor-pointer"
          >
            <span>{delta.label}</span>
            <span className="mt-0.5 shrink-0">{deltaOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
          </button>
          {deltaOpen && tabButtons("delta")}

          <button
            type="button"
            onClick={() => setQgrindOpen((open) => !open)}
            className="mt-4 px-3 pb-1 flex items-start justify-between gap-2 text-left text-xs font-extrabold leading-snug tracking-wide text-white uppercase cursor-pointer"
          >
            <span>{qgrind.label}</span>
            <span className="mt-0.5 shrink-0">{qgrindOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
          </button>
          {qgrindOpen && tabButtons("qgrind")}
          <button
            type="button"
            aria-expanded={mikronOpen}
            onClick={() => setMikronOpen((open) => !open)}
            className="mt-4 px-3 pb-1 flex items-start justify-between gap-2 text-left text-xs font-extrabold leading-snug tracking-wide text-white uppercase cursor-pointer"
          >
            <span>{mikron.label}</span>
            <span className="mt-0.5 shrink-0">{mikronOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
          </button>
          {mikronOpen && tabButtons("mikron")}
        </nav>

        <div className="mt-auto m-4 mb-2 flex items-center justify-between gap-2 text-xs text-white/70">
          <span>{role === "admin" ? "Amministratore" : "Operatore"}</span>
          <button type="button" onClick={onLogout} className="inline-flex items-center gap-1 font-semibold hover:text-white cursor-pointer">
            <LogOut size={14} /> Esci
          </button>
        </div>
        {!overall && (machine || role !== "admin" ? (
          <div className="m-4 mt-0 p-4 rounded-lg bg-sidebar-soft border border-white/10">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span className={`w-2 h-2 rounded-full shrink-0 ${linkDot}`} />
              {linkLabel}
            </div>
            <p className="mt-1.5 text-xs font-mono text-white/60 truncate">
              {machine ? `${machine.ipAddress}:${machine.portNumber}` : "PostgreSQL / StateMonitor"}
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfigOpen(true)}
            title="Configura PostgreSQL / StateMonitor"
            className="m-4 mt-0 p-4 rounded-lg bg-sidebar-soft border border-white/10 text-left hover:border-brand-500/60 hover:bg-white/5 transition cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span className={`w-2 h-2 rounded-full shrink-0 ${linkDot}`} />
              {linkLabel}
            </div>
            <p className="mt-1.5 text-xs font-mono text-white/60 truncate">PostgreSQL / StateMonitor</p>
          </button>
        ))}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {overall ? <OverallWorkspace selectedMachine={overallMachine} onSelectMachine={setOverallMachine} selectedJob={overallJob} onSelectJob={setOverallJob} /> : machine
          ? <MachineWorkspace key={active} config={config} tab={tab} machine={machine} onOpenUnassigned={() => setTab("unassigned")} />
          : <StateMonitorWorkspace machineName={config.label} tab={tab} />}

        <footer className="border-t border-line bg-white px-4 py-1.5 text-center text-[11px] text-muted">
          Copyright © 2026 OCIMA. All rights reserved.
        </footer>
      </div>
      {configOpen && <StateMonitorConfigDialog onClose={() => setConfigOpen(false)} />}
    </div>
  );
}

export default App;
