import React, { useState } from "react";
import { useMachine } from "./hooks/useMachine";
import {
  Activity,
  Power,
  Send,
  AlertTriangle,
  FileText,
  CheckCircle2,
} from "lucide-react";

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
        ? "Parametri inviati con successo!"
        : result.message || "Invio parametri fallito.",
    );
    setTimeout(() => setWriteStatus(null), 3000);
  };

  return (
    <div className="min-h-screen bg-slate-300 text-slate-900 p-4 sm:p-6 font-sans flex justify-center items-start">
      {/* Contenitore principale ottimizzato per viewport HMI senza overflow */}
      <div className="w-full max-w-6xl mx-auto">
        {/* Intestazione */}
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 bg-slate-200 p-4 rounded-2xl border border-slate-400 shadow-sm gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <Activity className="text-slate-700" /> Delta Mini 15 D — HMI
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Interfaccia OPC UA ABB NextMove ESB2
            </p>
          </div>

          {/* Barra di Connessione */}
          <div className="flex items-center gap-3 bg-white p-2 rounded-xl border border-slate-400 shadow-sm">
            <div className="flex items-center gap-2 px-1">
              <span
                className={`w-2.5 h-2.5 rounded-full ${isConnected ? "bg-emerald-600 animate-pulse" : "bg-slate-400"}`}
              />
              <input
                type="text"
                value={ipAddress}
                onChange={(e) => setIpAddress(e.target.value)}
                disabled={isConnected}
                className="bg-slate-100 px-3 py-1.5 rounded-lg text-sm w-36 sm:w-40 border border-slate-300 focus:outline-none focus:border-slate-600 disabled:opacity-50 font-mono text-slate-800"
                placeholder="192.168.1.91"
              />
            </div>
            {isConnected ? (
              <button
                onClick={disconnect}
                className="bg-slate-800 hover:bg-slate-900 text-white px-3.5 py-1.5 rounded-lg text-sm font-semibold transition flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Power size={16} /> Disconnetti
              </button>
            ) : (
              <button
                onClick={() => connect(ipAddress)}
                disabled={loading}
                className="bg-slate-700 hover:bg-slate-800 text-white px-3.5 py-1.5 rounded-lg text-sm font-semibold transition flex items-center gap-1.5 disabled:opacity-50 shadow-sm cursor-pointer"
              >
                <Power size={16} /> {loading ? "Connessione..." : "Connetti"}
              </button>
            )}
          </div>
        </header>

        {error && (
          <div className="mb-6 bg-red-100 border border-red-400 text-red-900 px-4 py-3 rounded-xl text-sm flex items-center gap-2 shadow-sm">
            <AlertTriangle size={18} className="text-red-700 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Griglia a Due Colonne Affiancate */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* ================= COLONNA 1: DATI PER MES (Verticali) ================= */}
          <div className="bg-slate-200 border border-slate-400 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-800 mb-4 flex items-center gap-2 uppercase tracking-wider border-b border-slate-300 pb-2.5">
                <Activity size={18} className="text-slate-700" /> DATI PER MES
              </h2>

              {/* Lista verticale degli elementi */}
              <div className="flex flex-col gap-2.5">
                {/* Pezzi Prodotti Tot */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 flex items-center justify-between shadow-sm">
                  <span className="text-xs text-slate-700 uppercase tracking-wide font-semibold">
                    Pezzi Prodotti Tot
                  </span>
                  <span className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono">
                    {machineData?.pezziProdottiTot ?? 0}
                  </span>
                </div>

                {/* Pezzi Plateau */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 flex items-center justify-between shadow-sm">
                  <span className="text-xs text-slate-700 uppercase tracking-wide font-semibold">
                    Pezzi Plateau
                  </span>
                  <span className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono">
                    {machineData?.pezziPlateau ?? 0}
                  </span>
                </div>

                {/* Stato */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 flex items-center justify-between shadow-sm">
                  <span className="text-xs text-slate-700 uppercase tracking-wide font-semibold">
                    Stato
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-3 h-3 rounded-full ${machineData?.stato ? "bg-slate-900 animate-pulse" : "bg-slate-400"}`}
                    />
                    <span className="text-xs font-mono font-bold text-slate-900">
                      {machineData?.stato ? "RUN" : "STOP"}
                    </span>
                  </div>
                </div>

                {/* Allarme (Rosso solo in caso di errore) */}
                <div
                  className={`p-3 rounded-xl border flex items-center justify-between shadow-sm ${machineData?.allarme ? "bg-red-100 border-red-400 text-red-900" : "bg-white border-slate-300 text-slate-900"}`}
                >
                  <span className="text-xs uppercase tracking-wide font-semibold">
                    Allarme
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded text-xs font-mono font-bold ${machineData?.allarme ? "bg-red-600 text-white" : "bg-slate-200 text-slate-800"}`}
                  >
                    {machineData?.allarme ?? 0}
                  </span>
                </div>

                {/* Stato Deriva */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 flex items-center justify-between shadow-sm">
                  <span className="text-xs text-slate-700 uppercase tracking-wide font-semibold">
                    Stato Deriva
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-3 h-3 rounded-full ${machineData?.statoDeriva ? "bg-slate-900" : "bg-slate-400"}`}
                    />
                    <span className="text-xs font-mono font-bold text-slate-900">
                      {machineData?.statoDeriva ? "ATTIVO" : "INATTIVO"}
                    </span>
                  </div>
                </div>

                {/* Inizio Ciclo */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 flex items-center justify-between shadow-sm">
                  <span className="text-xs text-slate-700 uppercase tracking-wide font-semibold">
                    Inizio Ciclo
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${machineData?.inizioCiclo ? "bg-slate-800 text-white" : "bg-slate-200 text-slate-700"}`}
                  >
                    {machineData?.inizioCiclo ? "ATTIVO" : "DISATTIVO"}
                  </span>
                </div>

                {/* Fine Ciclo */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 flex items-center justify-between shadow-sm">
                  <span className="text-xs text-slate-700 uppercase tracking-wide font-semibold">
                    Fine Ciclo
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${machineData?.fineCiclo ? "bg-slate-800 text-white" : "bg-slate-200 text-slate-700"}`}
                  >
                    {machineData?.fineCiclo ? "COMPLETATO" : "IN CORSO"}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-3 border-t border-slate-300 text-xs text-slate-600 flex justify-between">
              <span>Aggiornamento live</span>
              <span
                className={
                  isConnected
                    ? "text-slate-900 font-bold"
                    : "text-slate-500 font-bold"
                }
              >
                {isConnected ? "COLLEGATO" : "DISCONNESSO"}
              </span>
            </div>
          </div>

          {/* ================= COLONNA 2: DATI DAL MES ================= */}
          <div className="bg-slate-200 border border-slate-400 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-800 mb-4 flex items-center gap-2 uppercase tracking-wider border-b border-slate-300 pb-2.5">
                <FileText size={18} className="text-slate-700" /> DATI DAL MES
              </h2>

              <form onSubmit={handleWriteSubmit} className="space-y-3">
                {/* Numero Ordine */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 shadow-sm">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 uppercase tracking-wide">
                    Numero Ordine
                  </label>
                  <input
                    type="text"
                    value={numeroOrdine}
                    onChange={(e) => setNumeroOrdine(e.target.value)}
                    disabled={!isConnected}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-slate-600 disabled:opacity-40 font-mono transition"
                    placeholder="es. ORD-2026-001"
                  />
                </div>

                {/* Commessa */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 shadow-sm">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 uppercase tracking-wide">
                    Commessa
                  </label>
                  <input
                    type="text"
                    value={commessa}
                    onChange={(e) => setCommessa(e.target.value)}
                    disabled={!isConnected}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-slate-600 disabled:opacity-40 font-mono transition"
                    placeholder="es. CMMS-998"
                  />
                </div>

                {/* Quantità Richiesta */}
                <div className="bg-white p-3 rounded-xl border border-slate-300 shadow-sm">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 uppercase tracking-wide">
                    Quantità Richiesta
                  </label>
                  <input
                    type="text"
                    value={quantitaRichiesta}
                    onChange={(e) => setQuantitaRichiesta(e.target.value)}
                    disabled={!isConnected}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-slate-600 disabled:opacity-40 font-mono transition"
                    placeholder="es. 500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!isConnected}
                  className="w-full mt-2 bg-slate-800 hover:bg-slate-900 text-white py-2.5 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-40 shadow-sm cursor-pointer disabled:cursor-not-allowed"
                >
                  <Send size={16} /> Scrivi Parametri alla Macchina
                </button>

                {writeStatus && (
                  <div className="text-xs text-center font-medium bg-white p-2.5 rounded-xl border border-slate-300 text-slate-900 flex items-center justify-center gap-2 shadow-sm">
                    <CheckCircle2 size={16} className="text-slate-700" />{" "}
                    {writeStatus}
                  </div>
                )}
              </form>
            </div>

            <div className="mt-5 pt-3 border-t border-slate-300 text-xs text-slate-600 flex justify-between">
              <span>Canale Scrittura OPC UA</span>
              <span className="font-mono text-slate-700">Node Tags Attivi</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
