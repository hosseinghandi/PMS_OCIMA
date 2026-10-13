import type { FormEvent } from "react";
import { CheckCircle2, FileText, Send } from "lucide-react";

type MesWritePanelProps = {
  isConnected: boolean;
  numeroOrdine: string;
  commessa: string;
  quantitaRichiesta: string;
  writeStatus: string | null;
  onNumeroOrdineChange: (value: string) => void;
  onCommessaChange: (value: string) => void;
  onQuantitaRichiestaChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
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
    <div className="bg-white p-3 rounded-xl border border-slate-300 shadow-sm">
      <label htmlFor={id} className="block text-xs font-semibold text-slate-700 mb-1 uppercase tracking-wide">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-slate-600 disabled:opacity-40 font-mono transition"
        placeholder={placeholder}
      />
    </div>
  );
}

export function MesWritePanel({
  isConnected,
  numeroOrdine,
  commessa,
  quantitaRichiesta,
  writeStatus,
  onNumeroOrdineChange,
  onCommessaChange,
  onQuantitaRichiestaChange,
  onSubmit,
}: MesWritePanelProps) {
  return (
    <section className="bg-slate-200 border border-slate-400 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
      <div>
        <h2 className="text-base font-bold text-slate-800 mb-4 flex items-center gap-2 uppercase tracking-wider border-b border-slate-300 pb-2.5">
          <FileText size={18} className="text-slate-700" /> DATI DAL MES
        </h2>

        <form onSubmit={onSubmit} className="space-y-3">
          <MesField
            label="Numero Ordine"
            value={numeroOrdine}
            onChange={onNumeroOrdineChange}
            disabled={!isConnected}
            placeholder="es. ORD-2026-001"
          />
          <MesField
            label="Commessa"
            value={commessa}
            onChange={onCommessaChange}
            disabled={!isConnected}
            placeholder="es. CMMS-998"
          />
          <MesField
            label="Quantità Richiesta"
            value={quantitaRichiesta}
            onChange={onQuantitaRichiestaChange}
            disabled={!isConnected}
            placeholder="es. 500"
          />

          <button
            type="submit"
            disabled={!isConnected}
            className="w-full mt-2 bg-slate-800 hover:bg-slate-900 text-white py-2.5 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-40 shadow-sm cursor-pointer disabled:cursor-not-allowed"
          >
            <Send size={16} /> Scrivi Parametri alla Macchina
          </button>

          {writeStatus && (
            <div role="status" className="text-xs text-center font-medium bg-white p-2.5 rounded-xl border border-slate-300 text-slate-900 flex items-center justify-center gap-2 shadow-sm">
              <CheckCircle2 size={16} className="text-slate-700" />
              {writeStatus}
            </div>
          )}
        </form>
      </div>

      <div className="mt-5 pt-3 border-t border-slate-300 text-xs text-slate-600 flex justify-between">
        <span>Canale Scrittura OPC UA</span>
        <span className="font-mono text-slate-700">Node Tags Attivi</span>
      </div>
    </section>
  );
}
