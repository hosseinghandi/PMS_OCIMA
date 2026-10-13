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
      className={`p-3 rounded-xl border flex items-center justify-between shadow-sm ${
        isAlarm
          ? "bg-red-100 border-red-400 text-red-900"
          : "bg-white border-slate-300 text-slate-900"
      }`}
    >
      <span className="text-xs uppercase tracking-wide font-semibold text-slate-700">
        {label}
      </span>

      {typeof active === "boolean" ? (
        <div className="flex items-center gap-2">
          <span
            className={`w-3 h-3 rounded-full ${
              active ? "bg-slate-900" : "bg-slate-400"
            } ${active && label === "Stato" ? "animate-pulse" : ""}`}
          />
          <span className="text-xs font-mono font-bold text-slate-900">
            {active ? activeText : inactiveText}
          </span>
        </div>
      ) : (
        <span
          className={`px-2.5 py-0.5 rounded text-xs font-mono font-bold ${
            isAlarm ? "bg-red-600 text-white" : "bg-slate-200 text-slate-800"
          }`}
        >
          {value}
        </span>
      )}
    </div>
  );
}
