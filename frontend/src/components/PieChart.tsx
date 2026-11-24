export type PieSlice = {
  label: string;
  percentage: number;
  color: string;
  detail?: string;
};

const point = (angle: number, radius = 280) => ({
  x: 500 + radius * Math.cos(angle),
  y: 350 + radius * Math.sin(angle),
});

function percentageText(value: number): string {
  if (value > 0 && value < 0.05) return "<0,1%";
  return `${value.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;
}

export function PieChart({ slices, label, compact = false }: { slices: PieSlice[]; label: string; compact?: boolean }) {
  const markerId = useId();
  const total = slices.reduce((sum, slice) => sum + slice.percentage, 0);
  if (slices.some((slice) => !Number.isFinite(slice.percentage) || slice.percentage < 0 || slice.percentage > 100) ||
      !Number.isFinite(total) || (total !== 0 && Math.abs(total - 100) > 0.01)) {
    return <p role="alert" className="text-sm text-red-700">Dati del grafico non validi.</p>;
  }
  if (total === 0) return <p className="text-sm text-muted">Nessun intervallo disponibile.</p>;

  const visible = slices.filter((slice) => slice.percentage > 0);
  const parts = visible.map((slice, index) => {
    const start = -Math.PI / 2 + visible.slice(0, index).reduce((sum, item) => sum + item.percentage, 0) / 100 * 2 * Math.PI;
    const end = start + slice.percentage / 100 * 2 * Math.PI;
    const middle = (start + end) / 2;
    return { slice, start, end, middle, anchor: point(middle), right: Math.cos(middle) >= 0 };
  });
  const labelPositions = new Map<number, number>();
  for (const right of [false, true]) {
    const side = parts.map((part, index) => ({ ...part, index })).filter((part) => part.right === right).sort((a, b) => a.anchor.y - b.anchor.y);
    let previous = 1;
    for (const [position, part] of side.entries()) {
      const y = Math.max(previous + 34, Math.min(665 - (side.length - position - 1) * 34, part.anchor.y));
      labelPositions.set(part.index, y);
      previous = y;
    }
  }
  return <div className="flex flex-col items-center gap-3">
    <svg viewBox="0 0 1000 700" role="img" aria-label={label} className={`w-full h-auto ${compact ? "max-w-xl" : "max-w-[1000px]"}`}>
      <defs><marker id={markerId} markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L9,4.5 L0,9 Z" fill="#718091" /></marker></defs>
      {parts.map(({ slice, start, end }, index) => {
        const a = point(start), b = point(end);
        return visible.length === 1
          ? <circle key={index} cx="500" cy="350" r="280" fill={slice.color}><title>{`${slice.label}: ${percentageText(slice.percentage)}`}</title></circle>
          : <path key={index} d={`M 500 350 L ${a.x} ${a.y} A 280 280 0 ${slice.percentage > 50 ? 1 : 0} 1 ${b.x} ${b.y} Z`} fill={slice.color} stroke="white" strokeWidth="2">
            <title>{`${slice.label}: ${percentageText(slice.percentage)}`}</title>
          </path>;
      })}
      {parts.map(({ slice, anchor, right }, index) => {
        const y = labelPositions.get(index) ?? anchor.y;
        const edge = right ? 825 : 175;
        return <g key={index} aria-hidden="true">
          <polyline points={`${edge},${y} ${right ? 805 : 195},${y} ${anchor.x},${anchor.y}`} fill="none" stroke="#718091" strokeWidth="2" markerEnd={`url(#${markerId})`} />
          <text x={right ? edge + 5 : edge - 5} y={y - 7} textAnchor={right ? "start" : "end"} fill="#374151" fontSize="16" fontWeight="600">{`${percentageText(slice.percentage)} ${slice.label}`}</text>
        </g>;
      })}
    </svg>
    <ul className="w-full flex flex-wrap justify-center gap-x-6 gap-y-2">
      {visible.map((slice, index) => <li key={index} className="flex items-center gap-3 text-sm">
        <span aria-hidden="true" className="h-3 w-3 rounded-sm shrink-0" style={{ backgroundColor: slice.color }} />
        <span className="font-semibold">{slice.label}</span>
        {slice.detail && <span className="text-muted font-mono text-xs">{slice.detail}</span>}
        <span className="font-bold tabular-nums">{percentageText(slice.percentage)}</span>
      </li>)}
    </ul>
  </div>;
}
import { useId } from "react";

