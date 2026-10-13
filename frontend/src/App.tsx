import { useEffect, useState, type FormEvent } from "react";
import { useMachine } from "./hooks/useMachine";
import { ConnectionPanel } from "./components/ConnectionPanel";
import { ErrorBanner } from "./components/ErrorBanner";
import { MachineStatusPanel } from "./components/MachineStatusPanel";
import { MesWritePanel } from "./components/MesWritePanel";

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
    connect,
    disconnect,
    writeJobData,
  } = useMachine();

  const [numeroOrdine, setNumeroOrdine] = useState("");
  const [commessa, setCommessa] = useState("");
  const [quantitaRichiesta, setQuantitaRichiesta] = useState("");
  const [writeStatus, setWriteStatus] = useState<string | null>(null);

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

  return (
    <>
      <main className="min-h-[calc(100vh-2rem)] bg-slate-300 text-slate-900 p-4 sm:p-6 font-sans flex justify-center items-start">
        <div className="w-full max-w-6xl mx-auto">
          <header className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 bg-slate-200 p-4 rounded-2xl border border-slate-400 shadow-sm gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
                Delta Mini 15 D — HMI
              </h1>
              <p className="text-xs sm:text-sm text-slate-600">
                Interfaccia OPC UA ABB NextMove ESB2
              </p>
            </div>

            <ConnectionPanel
              isConnected={isConnected}
              ipAddress={ipAddress}
              portNumber={portNumber}
              loading={loading}
              onIpAddressChange={setIpAddress}
              onPortNumberChange={setPortNumber}
              onConnect={() => connect(ipAddress)}
              onDisconnect={disconnect}
            />
          </header>

          {error && <ErrorBanner message={error} />}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <MachineStatusPanel
              machineData={machineData}
              isConnected={isConnected}
            />

            <MesWritePanel
              isConnected={isConnected}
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
        </div>
      </main>
      <footer className="h-[2rem] mt-auto border-t border-slate-400 bg-slate-200 px-4 py-1.5 text-center text-xs text-slate-600">
        <p>Copyright © 2026 OCIMA. All rights reserved.</p>
      </footer>
    </>
  );
}

export default App;
