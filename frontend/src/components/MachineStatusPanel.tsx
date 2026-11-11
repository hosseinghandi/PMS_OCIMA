import { Activity } from "lucide-react";
import type { useMachine } from "../hooks/useMachine";
import { StatusRow } from "./StatusRow";

type MachineData = ReturnType<typeof useMachine>["machineData"];

type MachineStatusPanelProps = {
  machineData: MachineData;
  isConnected: boolean;
  // Machines without drift and cycle signals (Q-Grind) hide those rows.
  showCycleSignals?: boolean;
};

export function MachineStatusPanel({
  machineData,
  isConnected,
  showCycleSignals = true,
}: MachineStatusPanelProps) {
  return (
    <section className="bg-white border border-line rounded-xl p-6 shadow-sm">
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <StatusRow
            label="Stato"
            value=""
            active={Boolean(machineData?.stato)}
            activeText={machineData?.waiting ? "WAIT" : "RUN"}
            inactiveText="STOP"
          />
          <StatusRow
            label="Allarme"
            value={machineData?.allarme ?? 0}
            emphasis="alarm"
          />
          {showCycleSignals && (
            <>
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
            </>
          )}
          {machineData?.extra?.map(({ label, value }) => (
            <StatusRow
              key={label}
              label={label}
              value={value}
              emphasis={label === "Errori" ? "alarm" : "normal"}
            />
          ))}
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
