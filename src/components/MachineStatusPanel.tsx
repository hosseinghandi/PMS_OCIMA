import { Activity } from "lucide-react";
import type { useMachine } from "../hooks/useMachine";
import { StatusRow } from "./StatusRow";

type MachineData = ReturnType<typeof useMachine>["machineData"];

type MachineStatusPanelProps = {
  machineData: MachineData;
  isConnected: boolean;
};

function MetricRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-white p-3 rounded-xl border border-slate-300 flex items-center justify-between shadow-sm">
      <span className="text-xs text-slate-700 uppercase tracking-wide font-semibold">
        {label}
      </span>
      <span className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono">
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
    <section className="bg-slate-200 border border-slate-400 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
      <div>
        <h2 className="text-base font-bold text-slate-800 mb-4 flex items-center gap-2 uppercase tracking-wider border-b border-slate-300 pb-2.5">
          <Activity size={18} className="text-slate-700" /> DATI PER MES
        </h2>

        <div className="flex flex-col gap-2.5">
          <MetricRow label="Pezzi Prodotti Tot" value={machineData?.pezziProdottiTot ?? 0} />
          <MetricRow label="Pezzi Plateau" value={machineData?.pezziPlateau ?? 0} />
          <StatusRow label="Stato" value="" active={Boolean(machineData?.stato)} activeText="RUN" inactiveText="STOP" />
          <StatusRow label="Allarme" value={machineData?.allarme ?? 0} emphasis="alarm" />
          <StatusRow label="Stato Deriva" value="" active={Boolean(machineData?.statoDeriva)} activeText="ATTIVO" inactiveText="INATTIVO" />
          <StatusRow label="Inizio Ciclo" value={machineData?.inizioCiclo ? "ATTIVO" : "DISATTIVO"} />
          <StatusRow label="Fine Ciclo" value={machineData?.fineCiclo ? "COMPLETATO" : "IN CORSO"} />
        </div>
      </div>

      <div className="mt-5 pt-3 border-t border-slate-300 text-xs text-slate-600 flex justify-between">
        <span>Aggiornamento live</span>
        <span className={isConnected ? "text-slate-900 font-bold" : "text-slate-500 font-bold"}>
          {isConnected ? "COLLEGATO" : "DISCONNESSO"}
        </span>
      </div>
    </section>
  );
}
