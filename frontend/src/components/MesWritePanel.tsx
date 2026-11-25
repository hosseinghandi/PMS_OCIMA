import { useState, type FormEvent } from "react";
import { CheckCircle2, FileText, Send } from "lucide-react";
import { WriteConfirmDialog } from "./WriteConfirmDialog";
import { StateMonitorAdvancedFields, type StateMonitorAdvanced } from "./StateMonitorAdvancedFields";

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
  busy?: boolean;
  queueMode?: boolean;
  blockedReason?: string | null;
  stateMonitor?: {
    workstep: string;
    batch: string;
    batchQuantity: string;
    itemName: string;
    allowLegacyRetry?: boolean;
    advanced: StateMonitorAdvanced;
    onWorkstepChange: (value: string) => void;
    onBatchChange: (value: string) => void;
    onBatchQuantityChange: (value: string) => void;
    onItemNameChange: (value: string) => void;
    onAdvancedChange: (value: StateMonitorAdvanced) => void;
  };
};

type FieldProps = {
  label: string;
  value: string;
  placeholder: string;
  disabled: boolean;
  required?: boolean;
  onChange: (value: string) => void;
};

function MesField({ label, value, placeholder, disabled, required, onChange }: FieldProps) {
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
        required={required}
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
  busy = false,
  queueMode = false,
  blockedReason,
  stateMonitor,
}: MesWritePanelProps) {
  const locked = !isConnected || machineRunning || busy || Boolean(blockedReason);
  const [pending, setPending] = useState<FormEvent<HTMLFormElement> | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const requestWrite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^A/i.test(Lavorazione.trim())) return setFormError("Il nome della Lavorazione deve iniziare con la lettera A.");
    setFormError(null);
    setPending(event);
  };
  const normalizedName = `A${Lavorazione.trim().slice(1)}`;
  return (
    <section className="bg-white border border-line rounded-xl p-4 shadow-sm">
      <div>
        <div className="flex items-center gap-2.5 mb-3">
          <span className="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center">
            <FileText size={16} />
          </span>
          <div>
            <h2 className="text-sm font-bold leading-tight">Dati dal MES</h2>
            <p className="text-[11px] text-muted">{queueMode ? "La Lavorazione corrente della coda viene mostrata sul pannello macchina." : "Parametri di lavoro da inviare alla macchina"}</p>
          </div>
        </div>

        <form onSubmit={requestWrite} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {!stateMonitor && <MesField
            label="Numero Commessa"
            value={numeroOrdine}
            onChange={onNumeroOrdineChange}
            disabled={locked}
            placeholder="es. ORD-2026-001"
          />}
          <MesField
            label="Lavorazione"
            value={Lavorazione}
            onChange={(value) => onLavorazioneChange(value.replace(/\s/g, "").replace(/^a/, "A"))}
            disabled={locked}
            placeholder="es. A-998"
          />
          {stateMonitor && <>
            <MesField label="Fase di lavoro" value={stateMonitor.workstep} onChange={stateMonitor.onWorkstepChange} disabled={locked} placeholder="es. 10" />
            <MesField label="Lotto" value={stateMonitor.batch} onChange={stateMonitor.onBatchChange} disabled={locked} placeholder="es. 1" />
          </>}
          <MesField
            label="Quantità Produzione"
            value={quantita}
            onChange={onQuantitaChange}
            disabled={locked}
            placeholder="es. 100"
          />
          {stateMonitor && <>
            <MesField label="Quantità lotto (opzionale)" value={stateMonitor.batchQuantity} onChange={stateMonitor.onBatchQuantityChange} disabled={locked} placeholder="Numero lotto se omessa" />
            <MesField label="Commessa" value={stateMonitor.itemName} onChange={stateMonitor.onItemNameChange} disabled={locked} required={!stateMonitor.allowLegacyRetry} placeholder="Numero commessa" />
            <StateMonitorAdvancedFields value={stateMonitor.advanced} onChange={stateMonitor.onAdvancedChange} disabled={locked} />
          </>}

          {(blockedReason || machineRunning) && (
            <div role="alert" className="sm:col-span-3 text-xs font-semibold bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 rounded-lg">
              {blockedReason ?? "Macchina in Lavorazioni (RUN): la scrittura dei parametri è bloccata finché non si ferma."}
            </div>
          )}

          {formError && (
            <div role="alert" className="sm:col-span-3 text-xs font-semibold bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg">{formError}</div>
          )}

          <button
            type="submit"
            disabled={locked}
            className="sm:col-span-3 bg-brand-500 hover:bg-brand-600 text-white py-2 rounded-lg text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Send size={16} /> {queueMode ? "Aggiungi Lavorazione" : "Scrivi Parametri alla Macchina"}
          </button>

          {writeStatus && (
            <div role="status" className="sm:col-span-3 text-xs text-center font-medium bg-brand-50 p-2.5 rounded-lg border border-brand-100 text-brand-700 flex items-center justify-center gap-2">
              <CheckCircle2 size={16} />
              {writeStatus}
            </div>
          )}
        </form>
      </div>
      {pending && (
        <WriteConfirmDialog
          lavorazione={normalizedName}
          quantita={quantita.trim()}
          details={[
            ...(numeroOrdine.trim() && !stateMonitor ? [{ label: "Numero Commessa", value: numeroOrdine.trim() }] : []),
            ...(stateMonitor ? [{ label: "Commessa", value: stateMonitor.itemName }, { label: "Fase", value: stateMonitor.workstep }, { label: "Lotto", value: stateMonitor.batch }] : []),
          ]}
          onClose={() => setPending(null)}
          onConfirm={async () => {
            onSubmit(pending);
            setPending(null);
          }}
        />
      )}

      <div className="mt-3 pt-2 border-t border-line text-[11px] text-muted flex justify-between">
        <span>{channel}</span>
        <span className="font-mono">{stateMonitor ? "PostgreSQL" : "Node Tags Attivi"}</span>
      </div>
    </section>
  );
}
