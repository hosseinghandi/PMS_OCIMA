import { useState } from "react";
import { FileDown } from "lucide-react";
import type { TimeSelection } from "../hooks/useTimeline";

function toInput(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function AnalysisPeriodFilter({ oldest, newest, selection, onChange, onExport }: {
  oldest: number | null;
  newest: number | null;
  selection: TimeSelection;
  onChange: (selection: TimeSelection) => void;
  onExport: () => Promise<void>;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const apply = () => {
    const start = from ? new Date(from).getTime() : null;
    const end = to ? new Date(to).getTime() + 60_000 : null;
    if ((start !== null && !Number.isFinite(start)) || (end !== null && !Number.isFinite(end)) ||
        (start !== null && end !== null && end <= start)) {
      setError("Seleziona un intervallo valido.");
      return;
    }
    setError(null);
    onChange({ from: start, to: end });
  };
  const preset = (ms: number) => {
    if (oldest === null || newest === null) return;
    const start = Math.floor(Math.max(oldest, newest - ms) / 60_000) * 60_000;
    const end = Math.floor(newest / 60_000) * 60_000 + 60_000;
    setFrom(toInput(start)); setTo(toInput(newest)); setError(null);
    onChange({ from: start, to: end });
  };
  const exportPdf = async () => {
    setBusy(true); setError(null);
    try { await onExport(); }
    catch (err) { setError(err instanceof Error ? err.message : "Creazione PDF fallita."); }
    finally { setBusy(false); }
  };
  const hasData = oldest !== null && newest !== null && newest > oldest;
  const includesAll = hasData && (selection.from !== null || selection.to !== null) &&
    (selection.from === null || selection.from <= oldest) && (selection.to === null || selection.to >= newest);
  return <div className="flex flex-col gap-2 pt-3 border-t border-line">
    <div className="flex flex-wrap justify-between gap-2">
      <h3 className="text-xs font-bold uppercase text-muted">Periodo grafico e Lavorazioni</h3>
      <div className="flex gap-1.5">
        {([["Ultime 24 h", 86_400_000], ["Ultimi 7 giorni", 7 * 86_400_000]] as const).map(([label, ms]) =>
          <button key={label} type="button" disabled={!hasData} onClick={() => preset(ms)} className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-line bg-white text-muted disabled:opacity-40">{label}</button>)}
        <button type="button" onClick={() => { setFrom(""); setTo(""); setError(null); onChange({ from: null, to: null }); }} className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-line bg-white text-muted">Tutto</button>
      </div>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-xs text-muted">Dal <input type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} className="block border border-line rounded-md p-1.5" /></label>
      <label className="text-xs text-muted">Al <input type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} className="block border border-line rounded-md p-1.5" /></label>
      <button type="button" disabled={!hasData} onClick={apply} className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white disabled:opacity-40">Applica</button>
      <button type="button" disabled={!hasData || busy} onClick={() => void exportPdf()} className="flex items-center gap-1 bg-brand-500 text-white px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-40"><FileDown size={15} /> {busy ? "Creazione…" : "Crea PDF"}</button>
    </div>
    {includesAll && <p role="status" className="text-xs text-muted">Il periodo selezionato comprende tutti i dati disponibili: il grafico può rimanere invariato.</p>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </div>;
}
