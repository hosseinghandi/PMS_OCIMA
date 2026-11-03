import { Activity } from "lucide-react";
import type { useMachine } from "../hooks/useMachine";
import { StatusRow } from "./StatusRow";

type MachineData = ReturnType<typeof useMachine>["machineData"];

type MachineStatusPanelProps = {
  machineData: MachineData;
  isConnected: boolean;
};

function MetricRow({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="bg-canvas px-3 py-2 rounded-lg border border-line">
      <span className="block text-[10px] text-muted uppercase tracking-wide font-semibold">
        {label}
      </span>
      <span className="text-2xl font-extrabold text-ink font-mono leading-tight">
        {value}
      </span>
    </div>
  );
}

export function MachineStatusPanel({
  machineData,
  isConnected,
}: MachineStatusPanelProps) {
  return (
    <section className="bg-white border border-line rounded-xl p-4 shadow-sm">
      <div>
        <div className="flex items-center gap-2.5 mb-3">
          <span className="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center">
            <Activity size={16} />
          </span>
          <div>
            <h2 className="text-sm font-bold leading-tight">Dati per MES</h2>
            <p className="text-[11px] text-muted">
              Valori letti dalla macchina
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 mb-2">
          <MetricRow
            label="Pezzi Totali"
            value={machineData?.pezziProdottiTot ?? 0}
          />
          <MetricRow
            label="Pezzi Plateau"
            value={machineData?.pezziPlateau ?? 0}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <StatusRow
            label="Stato"
            value=""
            active={Boolean(machineData?.stato)}
            activeText="RUN"
            inactiveText="STOP"
          />
          <StatusRow
            label="Allarme"
            value={machineData?.allarme ?? 0}
            emphasis="alarm"
          />
          <StatusRow
            label="Stato Deriva"
            value=""
            active={Boolean(machineData?.statoDeriva)}
            activeText="ATTIVO"
            inactiveText="INATTIVO"
          />
          <StatusRow
            label="Inizio Ciclo"
            value={machineData?.inizioCiclo ? "ATTIVO" : "DISATTIVO"}
          />
          <StatusRow
            label="Fine Ciclo"
            value={machineData?.fineCiclo ? "COMPLETATO" : "IN CORSO"}
          />
        </div>
      </div>

      <div className="mt-3 pt-2 border-t border-line text-[11px] text-muted flex justify-between">
        <span>Aggiornamento live</span>
        <span
          className={
            isConnected ? "text-brand-600 font-bold" : "text-muted font-bold"
          }
        >
          {isConnected ? "COLLEGATO" : "DISCONNESSO"}
        </span>
      </div>
    </section>
  );
}
