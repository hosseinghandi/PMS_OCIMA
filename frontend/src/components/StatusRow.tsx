type StatusRowProps = {
  label: string;
  value: string | number;
  active?: boolean;
  activeText?: string;
  inactiveText?: string;
  emphasis?: "normal" | "alarm";
};

export function StatusRow({
  label,
  value,
  active,
  activeText,
  inactiveText,
  emphasis = "normal",
}: StatusRowProps) {
  const isAlarm = emphasis === "alarm" && Boolean(value) && value !== "0";

  return (
    <div
      className={`px-3 py-1.5 rounded-lg border flex items-center justify-between ${
        isAlarm ? "bg-red-50 border-red-200" : "bg-white border-line"
      }`}
    >
      <span className="text-xs uppercase tracking-wide font-semibold text-muted">
        {label}
      </span>

      {typeof active === "boolean" ? (
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              active ? "bg-brand-500" : "bg-slate-300"
            } ${active && label === "Stato" ? "animate-pulse" : ""}`}
          />
          <span className="text-xs font-mono font-bold text-ink">
            {active ? activeText : inactiveText}
          </span>
        </div>
      ) : (
        <span
          className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-bold ${
            isAlarm ? "bg-red-600 text-white" : "bg-brand-50 text-brand-700"
          }`}
        >
          {value}
        </span>
      )}
    </div>
  );
}
