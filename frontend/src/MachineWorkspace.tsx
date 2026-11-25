import { useEffect, useState, type FormEvent } from "react";
import type { useMachine } from "./hooks/useMachine";
import { tabTitles, type MachineConfig, type Tab } from "./machines";
import { ConnectionPanel } from "./components/ConnectionPanel";
import { ErrorBanner } from "./components/ErrorBanner";
import { MachineStatusPanel } from "./components/MachineStatusPanel";
import { MesWritePanel } from "./components/MesWritePanel";
import { JobsPanel } from "./components/JobsPanel";
import { UnassignedPanel } from "./components/UnassignedPanel";
import { useCanEdit } from "./lib/auth";

type Props = {
  config: MachineConfig;
  tab: Tab;
  machine: ReturnType<typeof useMachine>;
  onOpenUnassigned?: () => void;
};

function ControlTab({ config, machine }: Omit<Props, "tab">) {
  const canEdit = useCanEdit();
  const [numeroOrdine, setNumeroOrdine] = useState("");
  const [Lavorazione, setLavorazione] = useState("");
  const [quantita, setQuantita] = useState("");
  const [writeStatus, setWriteStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!writeStatus) return;
    const timeoutId = window.setTimeout(() => setWriteStatus(null), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [writeStatus]);

  const handleWriteSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = await machine.writeJobData({ numeroOrdine, Lavorazione, quantita });
    if (result.success) {
      setNumeroOrdine("");
      setLavorazione("");
      setQuantita("");
    }
    setWriteStatus(
      result.success ? result.message || "Parametri inviati con successo!" : result.message || "Invio parametri fallito.",
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <MachineStatusPanel
        machineData={machine.machineData}
        isConnected={machine.isConnected}
        showCycleSignals={config.hasCycleSignals}
      />
      {canEdit && <MesWritePanel
        isConnected={machine.isConnected}
        machineRunning={
          config.lockWhileRunning && machine.isConnected && Boolean(machine.machineData?.stato)
        }
        numeroOrdine={numeroOrdine}
        Lavorazione={Lavorazione}
        quantita={quantita}
        writeStatus={writeStatus}
        onNumeroOrdineChange={setNumeroOrdine}
        onLavorazioneChange={setLavorazione}
        onQuantitaChange={setQuantita}
        onSubmit={handleWriteSubmit}
        channel={config.writeChannel}
        queueMode={config.id === "delta"}
      />}
    </div>
  );
}

/** Header and content of one machine: identical for every machine, only the config differs. */
export function MachineWorkspace({ config, tab, machine, onOpenUnassigned }: Props) {
  const canEdit = useCanEdit();
  const { isConnected, reconnecting, backendOffline, statusError, error, unassignedRunning, syncError } = machine;

  const bannerMessage = backendOffline
    ? "Servizio locale non raggiungibile. Avvia il backend (npm run backend) e riprova."
    : !isConnected && reconnecting
      ? `Macchina non raggiungibile${statusError ? `: ${statusError.split("\n")[0]}` : ""}. Nuovo tentativo in corso...`
      : (error ?? (!isConnected ? statusError : null));

  return (
    <>
      <header className="bg-white border-b border-line px-5 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          <h1 className="text-base font-bold tracking-tight leading-tight">{tabTitles[tab]}</h1>
          <p className="text-[11px] text-muted">{config.label} · {config.subtitle}</p>
        </div>

        {canEdit && <ConnectionPanel
          isConnected={isConnected}
          reconnecting={reconnecting}
          ipAddress={machine.ipAddress}
          portNumber={machine.portNumber}
          loading={machine.loading}
          onIpAddressChange={machine.setIpAddress}
          onPortNumberChange={machine.setPortNumber}
          onConnect={() => machine.connect(machine.ipAddress)}
          onDisconnect={machine.disconnect}
          portLabel={config.portLabel}
        />}
      </header>

      <main className="flex-1 p-4">
        <div className="max-w-6xl mx-auto">
          {bannerMessage && (
            <ErrorBanner
              message={bannerMessage}
              tone={!backendOffline && !error && reconnecting ? "warning" : "error"}
            />
          )}
          {syncError && <ErrorBanner message={`Sincronizzazione display PLC fallita: ${syncError} Nuovo tentativo in corso.`} />}
          {unassignedRunning && (
            <ErrorBanner
              message="La macchina è in RUN senza una Lavorazione assegnata. I dati sono registrati come Senza Lavorazione e possono essere rinominati."
              tone="warning"
            />
          )}

          {tab === "jobs" ? (
            <JobsPanel
              dataApi={config.dataApi}
              machineName={config.label}
              onOpenUnassigned={onOpenUnassigned}
              addJob={{
                blockedReason: !isConnected
                  ? "Collega la macchina per aggiungere una Lavorazione."
                  : config.lockWhileRunning && Boolean(machine.machineData?.stato)
                    ? "Macchina in RUN: la scrittura dei parametri è bloccata finché non si ferma."
                    : null,
                onAdd: machine.writeJobData,
              }}
            />
          ) : tab === "unassigned" ? (
            <UnassignedPanel dataApi={config.dataApi} />
          ) : (
            <ControlTab config={config} machine={machine} />
          )}
        </div>
      </main>
    </>
  );
}
