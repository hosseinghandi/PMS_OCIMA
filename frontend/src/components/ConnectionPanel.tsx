import { Power } from "lucide-react";

type ConnectionPanelProps = {
  isConnected: boolean;
  reconnecting?: boolean;
  ipAddress: string;
  portNumber: number;
  loading: boolean;
  onIpAddressChange: (value: string) => void;
  onPortNumberChange: (value: number) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  portLabel?: string;
};

const inputClass =
  "bg-canvas px-2.5 py-1 rounded-lg text-[13px] border border-line focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:opacity-50 font-mono text-ink";

export function ConnectionPanel({
  isConnected,
  reconnecting = false,
  ipAddress,
  portNumber,
  loading,
  onIpAddressChange,
  onPortNumberChange,
  onConnect,
  onDisconnect,
  portLabel = "Porta OPC UA",
}: ConnectionPanelProps) {
  const locked = isConnected || reconnecting;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        aria-label="Indirizzo IP"
        type="text"
        value={ipAddress}
        onChange={(event) => onIpAddressChange(event.target.value)}
        disabled={locked}
        className={`${inputClass} w-36`}
        placeholder="192.168.1.91"
      />
      <input
        aria-label={portLabel}
        type="number"
        value={portNumber}
        onChange={(event) => onPortNumberChange(Number(event.target.value))}
        disabled={locked}
        className={`${inputClass} w-20`}
        placeholder="Porta"
      />

      {locked ? (
        <button
          type="button"
          onClick={onDisconnect}
          className="bg-sidebar hover:bg-sidebar-soft text-white px-3.5 py-1 rounded-lg text-sm font-semibold transition flex items-center gap-1.5 cursor-pointer"
        >
          <Power size={16} /> Disconnetti
        </button>
      ) : (
        <button
          type="button"
          onClick={onConnect}
          disabled={loading}
          className="bg-brand-500 hover:bg-brand-600 text-white px-3.5 py-1 rounded-lg text-sm font-semibold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
        >
          <Power size={16} /> {loading ? "Connessione..." : "Connetti"}
        </button>
      )}
    </div>
  );
}
