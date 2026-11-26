import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Database, X } from "lucide-react";

type Config = { host: string; port: string; database: string; user: string; machineName: string; hasPassword: boolean };

async function post(endpoint: string, body: object = {}) {
  const response = await fetch(`/api/statemonitor/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = (await response.json().catch(() => ({}))) as { message?: string; config?: Config };
  if (!response.ok) throw new Error(result.message || "Richiesta fallita.");
  return result;
}

const input = "w-full bg-white border border-line rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:opacity-50";
const label = "block text-xs font-semibold text-muted mb-1 uppercase tracking-wide";

export function StateMonitorConfigDialog({ onClose }: { onClose: () => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    post("config").then((result) => setConfig(result.config ?? null)).catch((err) => setError(err instanceof Error ? err.message : "Errore."));
  }, []);

  const set = (key: keyof Config) => (value: string) => setConfig((current) => (current ? { ...current, [key]: value } : current));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!config) return;
    setBusy(true);
    setError(null);
    try {
      await post("save-config", { ...config, password });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore.");
      setBusy(false);
    }
  };

  const field = (title: string, key: Exclude<keyof Config, "hasPassword">, inputMode?: "numeric") => (
    <div>
      <label className={label}>{title}</label>
      <input className={input} value={config?.[key] ?? ""} inputMode={inputMode} disabled={!config || busy} onChange={(e) => set(key)(e.target.value)} />
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form role="dialog" aria-modal="true" onSubmit={(event) => void submit(event)} className="w-full max-w-sm bg-white rounded-xl border border-line shadow-xl p-5 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center"><Database size={16} /></span>
            <div>
              <h3 className="text-base font-bold leading-tight">PostgreSQL / StateMonitor</h3>
              <p className="text-xs text-muted">Dati di connessione al database</p>
            </div>
          </div>
          <button type="button" aria-label="Chiudi" onClick={onClose} disabled={busy} className="p-1.5 rounded-md text-muted hover:bg-canvas cursor-pointer"><X size={16} /></button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">{field("Host", "host")}</div>
          {field("Porta", "port", "numeric")}
        </div>
        {field("Database", "database")}
        {field("Utente", "user")}
        <div>
          <label className={label}>Password</label>
          <input
            type="password"
            autoComplete="new-password"
            className={input}
            value={password}
            disabled={!config || busy}
            placeholder={config?.hasPassword ? "Invariata (digita per cambiarla)" : "Non impostata"}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {field("Nome macchina", "machineName")}
        {error && <p role="alert" className="text-xs font-semibold text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" disabled={busy} onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:bg-canvas cursor-pointer disabled:opacity-40">Annulla</button>
          <button type="submit" disabled={busy || !config} className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-brand-500 text-white hover:bg-brand-600 cursor-pointer disabled:opacity-40">{busy ? "Salvataggio..." : "Salva"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
