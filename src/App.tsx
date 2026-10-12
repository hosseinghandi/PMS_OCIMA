import React, { useState } from "react";
import { useMachine } from "./hooks/useMachine";
import { Activity, Power, Send } from "lucide-react";

export function App() {
  const {
    isConnected,
    ipAddress,
    setIpAddress,
    machineData,
    loading,
    error,
    connect,
    disconnect,
    writeJobData,
  } = useMachine();

  // Local form state for MES job parameters
  const [numeroOrdine, setNumeroOrdine] = useState("");
  const [commessa, setCommessa] = useState("");
  const [quantitaRichiesta, setQuantitaRichiesta] = useState("");
  const [writeStatus, setWriteStatus] = useState<string | null>(null);

  const handleWriteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = await writeJobData({
      numeroOrdine,
      commessa,
      quantitaRichiesta,
    });
    setWriteStatus(
      result.success
        ? "Job parameters sent successfully!"
        : result.message || "Failed to send parameters.",
    );
    setTimeout(() => setWriteStatus(null), 3000);
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 p-6 font-sans">
      <header className="flex justify-between items-center mb-8 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Delta Mini 15 D — HMI
          </h1>
          <p className="text-sm text-slate-400">
            ABB NextMove ESB2 OPC UA Interface
          </p>
        </div>

        {/* Connection Bar */}
        <div className="flex items-center gap-3 bg-slate-800 p-2 rounded-lg border border-slate-700">
          <input
            type="text"
            value={ipAddress}
            onChange={(e) => setIpAddress(e.target.value)}
            disabled={isConnected}
            className="bg-slate-900 px-3 py-1.5 rounded text-sm w-36 border border-slate-700 focus:outline-none focus:border-blue-500"
          />
          {isConnected ? (
            <button
              onClick={disconnect}
              className="bg-red-600 hover:bg-red-500 px-4 py-1.5 rounded text-sm font-medium transition flex items-center gap-1.5"
            >
              <Power size={16} /> Disconnect
            </button>
          ) : (
            <button
              onClick={() => connect(ipAddress)}
              disabled={loading}
              className="bg-blue-600 hover:bg-blue-500 px-4 py-1.5 rounded text-sm font-medium transition flex items-center gap-1.5 disabled:opacity-50"
            >
              <Power size={16} /> {loading ? "Connecting..." : "Connect"}
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="mb-6 bg-red-950/50 border border-red-800 text-red-200 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {/* Main Dashboard Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Status Column */}
        <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Activity className="text-blue-400" size={20} /> Machine Status
            </h2>
            <div className="space-y-3">
              <div className="flex justify-between items-center bg-slate-800 p-3 rounded-lg">
                <span className="text-slate-400 text-sm">Stato (Running)</span>
                <span
                  className={`w-3 h-3 rounded-full ${machineData?.stato ? "bg-emerald-500 animate-pulse" : "bg-slate-600"}`}
                />
              </div>
              <div className="flex justify-between items-center bg-slate-800 p-3 rounded-lg">
                <span className="text-slate-400 text-sm">Allarme Code</span>
                <span
                  className={`px-2 py-0.5 rounded text-xs font-bold ${machineData?.allarme ? "bg-red-900 text-red-200" : "bg-emerald-900 text-emerald-200"}`}
                >
                  {machineData?.allarme ?? 0}
                </span>
              </div>
              <div className="flex justify-between items-center bg-slate-800 p-3 rounded-lg">
                <span className="text-slate-400 text-sm">
                  Inizio / Fine Ciclo
                </span>
                <span className="text-xs font-mono">
                  {machineData?.inizioCiclo ? "STARTED" : "IDLE"} /{" "}
                  {machineData?.fineCiclo ? "DONE" : "ACTIVE"}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-700/50 text-xs text-slate-500">
            Connection State: {isConnected ? "Online" : "Offline"}
          </div>
        </div>

        {/* Production Metrics */}
        <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-5">
          <h2 className="text-lg font-semibold mb-4">Production Output</h2>
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-slate-800 p-4 rounded-lg border border-slate-700/50">
              <span className="text-xs text-slate-400 block mb-1">
                Pezzi Totali
              </span>
              <span className="text-3xl font-extrabold text-blue-400 font-mono">
                {machineData?.pezziProdottiTot ?? 0}
              </span>
            </div>
            <div className="bg-slate-800 p-4 rounded-lg border border-slate-700/50">
              <span className="text-xs text-slate-400 block mb-1">
                Pezzi Plateau
              </span>
              <span className="text-3xl font-extrabold text-emerald-400 font-mono">
                {machineData?.pezziPlateau ?? 0}
              </span>
            </div>
          </div>
        </div>

        {/* MES Job Write Panel */}
        <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-5">
          <h2 className="text-lg font-semibold mb-4">MES Job Parameters</h2>
          <form onSubmit={handleWriteSubmit} className="space-y-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Numero Ordine
              </label>
              <input
                type="text"
                value={numeroOrdine}
                onChange={(e) => setNumeroOrdine(e.target.value)}
                disabled={!isConnected}
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500 disabled:opacity-50"
                placeholder="e.g. ORD-2026-001"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Commessa
              </label>
              <input
                type="text"
                value={commessa}
                onChange={(e) => setCommessa(e.target.value)}
                disabled={!isConnected}
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500 disabled:opacity-50"
                placeholder="e.g. CMMS-998"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Quantità Richiesta
              </label>
              <input
                type="text"
                value={quantitaRichiesta}
                onChange={(e) => setQuantitaRichiesta(e.target.value)}
                disabled={!isConnected}
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500 disabled:opacity-50"
                placeholder="e.g. 500"
              />
            </div>
            <button
              type="submit"
              disabled={!isConnected}
              className="w-full mt-2 bg-emerald-600 hover:bg-emerald-500 py-2 rounded text-sm font-medium transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Send size={16} /> Write to Machine
            </button>
            {writeStatus && (
              <p className="text-xs text-center text-emerald-400 mt-2">
                {writeStatus}
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

export default App;
