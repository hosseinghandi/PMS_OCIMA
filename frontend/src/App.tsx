import { useEffect, useState, type FormEvent } from "react";
import { BarChart3, ClipboardList, Gauge } from "lucide-react";
import { useMachine } from "./hooks/useMachine";
import { ConnectionPanel } from "./components/ConnectionPanel";
import { ErrorBanner } from "./components/ErrorBanner";
import { MachineStatusPanel } from "./components/MachineStatusPanel";
import { MesWritePanel } from "./components/MesWritePanel";
import { AnalysisPanel } from "./components/AnalysisPanel";
import { JobsPanel } from "./components/JobsPanel";

type Tab = "control" | "jobs" | "analysis";

const tabs = [
  { id: "control", label: "Controllo", icon: Gauge },
  { id: "jobs", label: "Commesse", icon: ClipboardList },
  { id: "analysis", label: "Analisi", icon: BarChart3 },
] as const;

const tabTitles: Record<Tab, string> = {
  control: "Controllo macchina",
  jobs: "Commesse",
  analysis: "Analisi dati",
};

export function App() {
  const {
    isConnected,
    ipAddress,
    setIpAddress,
    setPortNumber,
    portNumber,
    machineData,
    loading,
    error,
    reconnecting,
    backendOffline,
    statusError,
    connect,
    disconnect,
    writeJobData,
  } = useMachine();

  const bannerMessage = backendOffline
    ? "Servizio locale non raggiungibile. Avvia il backend (npm run backend) e riprova."
    : !isConnected && reconnecting
      ? `Macchina non raggiungibile${statusError ? `: ${statusError.split("\n")[0]}` : ""}. Nuovo tentativo in corso...`
      : (error ?? (!isConnected ? statusError : null));

  const [numeroOrdine, setNumeroOrdine] = useState("");
  const [commessa, setCommessa] = useState("");
  const [quantitaRichiesta, setQuantitaRichiesta] = useState("");
  const [writeStatus, setWriteStatus] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("control");

  useEffect(() => {
    if (!writeStatus) return;
    const timeoutId = window.setTimeout(() => setWriteStatus(null), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [writeStatus]);

  const handleWriteSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const result = await writeJobData({
      numeroOrdine,
      commessa,
      quantitaRichiesta,
    });

    setWriteStatus(
      result.success
        ? "Parametri inviati con successo!"
        : result.message || "Invio parametri fallito.",
    );
  };

  const linkLabel = isConnected
    ? "Macchina collegata"
    : reconnecting
      ? "Riconnessione..."
      : "Macchina scollegata";
  const linkDot = isConnected
    ? "bg-brand-500 animate-pulse"
    : reconnecting
      ? "bg-amber-400 animate-pulse"
      : "bg-slate-500";

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <aside className="w-60 shrink-0 bg-sidebar text-white flex flex-col sticky top-0 h-screen overflow-y-auto">
        <div className="px-8 pt-6 pb-5 border-b border-white/10">
          <img src="/ocima-logo.png" alt="OCIMA" className="w-full h-auto max-h-14 object-contain" />
        </div>

        <nav className="px-4 pt-6 flex flex-col gap-1.5">
          <p className="px-3 pb-3 text-[11px] font-bold tracking-widest text-white/50 uppercase">
            Delta Mini 15D
          </p>
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-3 px-3.5 py-3 rounded-lg text-sm font-semibold transition cursor-pointer ${
                tab === id
                  ? "bg-brand-500 text-white"
                  : "text-white/70 hover:bg-sidebar-soft hover:text-white"
              }`}
            >
              <Icon size={18} /> {label}
            </button>
          ))}
        </nav>

        <div className="mt-auto m-4 p-4 rounded-lg bg-sidebar-soft border border-white/10">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span className={`w-2 h-2 rounded-full shrink-0 ${linkDot}`} />
            {linkLabel}
          </div>
          <p className="mt-1.5 text-xs font-mono text-white/60 truncate">
            {ipAddress}:{portNumber}
          </p>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-line px-5 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <h1 className="text-base font-bold tracking-tight leading-tight">
              {tabTitles[tab]}
            </h1>
            <p className="text-[11px] text-muted">
              Interfaccia OPC UA ABB NextMove ESB2
            </p>
          </div>

          <ConnectionPanel
            isConnected={isConnected}
            reconnecting={reconnecting}
            ipAddress={ipAddress}
            portNumber={portNumber}
            loading={loading}
            onIpAddressChange={setIpAddress}
            onPortNumberChange={setPortNumber}
            onConnect={() => connect(ipAddress)}
            onDisconnect={disconnect}
          />
        </header>

        <main className="flex-1 p-4">
          <div className="max-w-6xl mx-auto">
            {bannerMessage && (
              <ErrorBanner
                message={bannerMessage}
                tone={!backendOffline && !error && reconnecting ? "warning" : "error"}
              />
            )}

            {tab === "jobs" ? (
              <JobsPanel />
            ) : tab === "analysis" ? (
              <AnalysisPanel />
            ) : (
              <div className="flex flex-col gap-4">
                <MachineStatusPanel
                  machineData={machineData}
                  isConnected={isConnected}
                />

                <MesWritePanel
                  isConnected={isConnected}
                  machineRunning={isConnected && Boolean(machineData?.stato)}
                  numeroOrdine={numeroOrdine}
                  commessa={commessa}
                  quantitaRichiesta={quantitaRichiesta}
                  writeStatus={writeStatus}
                  onNumeroOrdineChange={setNumeroOrdine}
                  onCommessaChange={setCommessa}
                  onQuantitaRichiestaChange={setQuantitaRichiesta}
                  onSubmit={handleWriteSubmit}
                />
              </div>
            )}
          </div>
        </main>

        <footer className="border-t border-line bg-white px-4 py-1.5 text-center text-[11px] text-muted">
          Copyright © 2026 OCIMA. All rights reserved.
        </footer>
      </div>
    </div>
  );
}

export default App;
