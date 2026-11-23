export type StateMonitorAdvanced = {
  priority: string;
  plannedStart: string;
  latestEnd: string;
  description: string;
};

export function StateMonitorAdvancedFields({ value, onChange, disabled }: {
  value: StateMonitorAdvanced;
  onChange: (value: StateMonitorAdvanced) => void;
  disabled: boolean;
}) {
  const field = "w-full bg-white border border-line rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:opacity-50 disabled:bg-canvas";
  const label = "block text-xs font-semibold text-muted uppercase tracking-wide";
  return <details className="sm:col-span-3 border border-line rounded-lg p-3">
    <summary className="text-sm font-semibold text-muted cursor-pointer">Impostazioni avanzate (opzionali)</summary>
    <div className="grid sm:grid-cols-2 gap-3 mt-3">
      <label className={label}>Priorità
        <select value={value.priority} disabled={disabled} onChange={(event) => onChange({ ...value, priority: event.target.value })} className={`${field} mt-1`}>
          <option value="">Non specificata</option>
          <option value="EXTREM_HIGH">Molto alta</option><option value="HIGH">Alta</option>
          <option value="NORMAL">Normale</option><option value="LOW">Bassa</option><option value="EXTREM_LOW">Molto bassa</option>
        </select>
      </label>
      <label className={label}>Inizio previsto
        <input type="datetime-local" value={value.plannedStart} disabled={disabled} onChange={(event) => onChange({ ...value, plannedStart: event.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={label}>Fine massima
        <input type="datetime-local" value={value.latestEnd} disabled={disabled} onChange={(event) => onChange({ ...value, latestEnd: event.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={label}>Descrizione
        <input type="text" maxLength={250} value={value.description} disabled={disabled} onChange={(event) => onChange({ ...value, description: event.target.value })} className={`${field} mt-1`} />
      </label>
    </div>
    <p className="text-xs text-muted mt-2">Date e orari sono locali. I campi vuoti non vengono specificati.</p>
  </details>;
}
