import { Power } from "lucide-react";

type ConnectionPanelProps = {
  isConnected: boolean;
  ipAddress: string;
  portNumber: number;
  loading: boolean;
  onIpAddressChange: (value: string) => void;
  onPortNumberChange: (value: number) => void;
  onConnect: () => void;
  onDisconnect: () => void;
};

export function ConnectionPanel({
  isConnected,
  ipAddress,
  portNumber,
  loading,
  onIpAddressChange,
  onPortNumberChange,
  onConnect,
  onDisconnect,
}: ConnectionPanelProps) {
  return (
    <div className="flex flex-wrap items-center gap-3 bg-white p-2 rounded-xl border border-slate-400 shadow-sm">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <span
          aria-label={isConnected ? "Connesso" : "Disconnesso"}
          className={`w-2.5 h-2.5 rounded-full ${
            isConnected ? "bg-emerald-600 animate-pulse" : "bg-slate-400"
          }`}
        />
        <input
          aria-label="Indirizzo IP"
          type="text"
          value={ipAddress}
          onChange={(event) => onIpAddressChange(event.target.value)}
          disabled={isConnected}
          className="bg-slate-100 px-3 py-1.5 rounded-lg text-sm w-36 sm:w-40 border border-slate-300 focus:outline-none focus:border-slate-600 disabled:opacity-50 font-mono text-slate-800"
          placeholder="192.168.1.91"
        />
        <input
          aria-label="Porta OPC UA"
          type="number"
          value={portNumber}
          onChange={(event) => onPortNumberChange(Number(event.target.value))}
          disabled={isConnected}
          className="bg-slate-100 px-3 py-1.5 rounded-lg text-sm w-24 sm:w-28 border border-slate-300 focus:outline-none focus:border-slate-600 disabled:opacity-50 font-mono text-slate-800"
          placeholder="Porta"
        />
      </div>

      {isConnected ? (
        <button
          type="button"
          onClick={onDisconnect}
          className="bg-slate-800 hover:bg-slate-900 text-white px-3.5 py-1.5 rounded-lg text-sm font-semibold transition flex items-center gap-1.5 shadow-sm cursor-pointer"
        >
          <Power size={16} /> Disconnetti
        </button>
      ) : (
        <button
          type="button"
          onClick={onConnect}
          disabled={loading}
          className="bg-slate-700 hover:bg-slate-800 text-white px-3.5 py-1.5 rounded-lg text-sm font-semibold transition flex items-center gap-1.5 disabled:opacity-50 shadow-sm cursor-pointer"
        >
          <Power size={16} /> {loading ? "Connessione..." : "Connetti"}
        </button>
      )}
    </div>
  );
}
