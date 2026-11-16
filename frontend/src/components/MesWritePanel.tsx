import type { FormEvent } from "react";
import { CheckCircle2, FileText, Send } from "lucide-react";

type MesWritePanelProps = {
  isConnected: boolean;
  machineRunning: boolean;
  numeroOrdine: string;
  Lavorazione: string;
  quantita: string;
  writeStatus: string | null;
  onNumeroOrdineChange: (value: string) => void;
  onLavorazioneChange: (value: string) => void;
  onQuantitaChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  channel?: string;
};

type FieldProps = {
  label: string;
  value: string;
  placeholder: string;
  disabled: boolean;
  onChange: (value: string) => void;
};

function MesField({ label, value, placeholder, disabled, onChange }: FieldProps) {
  const id = label.toLowerCase().replaceAll(" ", "-");
  
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-muted       mb-1 uppercase tracking-wide">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
              className="w-full bg-white border border-line rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:opacity-50 disabled:bg-canvas font-mono transition"
        placeholder={placeholder}
      />
    </div>
  );
}

export function MesWritePanel({
  isConnected,
  machineRunning,
  numeroOrdine,
  Lavorazione,
  quantita,
  writeStatus,
  onNumeroOrdineChange,
  onLavorazioneChange,
  onQuantitaChange,
  onSubmit,
  channel = "Canale Scrittura OPC UA",
}: MesWritePanelProps) {
  const locked = !isConnected || machineRunning;
  return (
    <section className="bg-white border border-line rounded-xl p-4 shadow-sm">
      <div>
        <div className="flex items-center gap-2.5 mb-3">
          <span className="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center">
            <FileText size={16} />
          </span>
          <div>
            <h2 className="text-sm font-bold leading-tight">Dati dal MES</h2>
            <p className="text-[11px] text-muted">Parametri di lavoro da inviare alla macchina</p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <MesField
            label="Numero Commessa"
            value={numeroOrdine}
            onChange={onNumeroOrdineChange}
            disabled={locked}
            placeholder="es. ORD-2026-001"
          />
          <MesField
            label="Lavorazione"
            value={Lavorazione}
            onChange={onLavorazioneChange}
            disabled={locked}
            placeholder="es. CMMS-998"
          />
          <MesField
            label="Quantità Produzione"
            value={quantita}
            onChange={onQuantitaChange}
            disabled={locked}
            placeholder="es. 100"
          />

          {machineRunning && (
            <div role="alert" className="sm:col-span-3 text-xs font-semibold bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 rounded-lg">
              Macchina in Lavorazioni (RUN): la scrittura dei parametri è bloccata finché non si ferma.
            </div>
          )}

          <button
            type="submit"
            disabled={locked}
            className="sm:col-span-3 bg-brand-500 hover:bg-brand-600 text-white py-2 rounded-lg text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Send size={16} /> Scrivi Parametri alla Macchina
          </button>

          {writeStatus && (
            <div role="status" className="sm:col-span-3 text-xs text-center font-medium bg-brand-50 p-2.5 rounded-lg border border-brand-100 text-brand-700 flex items-center justify-center gap-2">
              <CheckCircle2 size={16} />
              {writeStatus}
            </div>
          )}
        </form>
      </div>

      <div className="mt-3 pt-2 border-t border-line text-[11px] text-muted flex justify-between">
        <span>{channel}</span>
        <span className="font-mono">Node Tags Attivi</span>
      </div>
    </section>
  );
}
