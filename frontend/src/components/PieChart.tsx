import { useState } from "react";

export type PieBreakdown = { key: string; title: string; slices: PieSlice[] };

export type PieSlice = {
  label: string;
  percentage: number;
  color: string;
  detail?: string;
  id?: string;
  breakdowns?: PieBreakdown[];
};

const point = (angle: number, radius = 280) => ({
  x: 500 + radius * Math.cos(angle),
  y: 350 + radius * Math.sin(angle),
});

function percentageText(value: number): string {
  if (value > 0 && value < 0.05) return "<0,1%";
  return `${value.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;
}

function PieView({ slices, label, selectedId, onSelect }: { slices: PieSlice[]; label: string; compact: boolean; selectedId?: string; onSelect?: (id: string) => void }) {
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null);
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
    return { slice, start, end, middle: (start + end) / 2 };
  });
  const active = hover ? visible[hover.index] : undefined;
  const track = (index: number) => (event: React.MouseEvent) => {
    const box = event.currentTarget.closest("[data-pie]")!.getBoundingClientRect();
    setHover({ index, x: event.clientX - box.left, y: event.clientY - box.top });
  };
  return <div data-pie className="relative flex flex-col items-center gap-4" onMouseLeave={() => setHover(null)}>
    <div className="w-full max-w-sm">
      <svg viewBox="205 55 590 590" role="img" aria-label={label} className="w-full h-auto">
        {parts.map(({ slice, start, end, middle }, index) => {
          const raised = hover?.index === index;
          const a = point(start), b = point(end);
          const shift = { transform: raised ? `translate(${9 * Math.cos(middle)}px, ${9 * Math.sin(middle)}px) scale(1.02)` : "none", transformOrigin: "500px 350px", opacity: hover && !raised ? 0.6 : 1 };
          const style = { ...shift, transition: "transform 150ms ease-out, opacity 150ms", cursor: "pointer" };
          return visible.length === 1
            ? <circle key={index} cx="500" cy="350" r={raised ? 294 : 280} fill={slice.color} style={{ transition: "r 150ms ease-out" }} onMouseMove={track(index)} />
            : <path key={index} d={`M 500 350 L ${a.x} ${a.y} A 280 280 0 ${slice.percentage > 50 ? 1 : 0} 1 ${b.x} ${b.y} Z`} fill={slice.color} stroke="white" strokeWidth="2"
              style={style} onMouseMove={track(index)} />;
        })}
      </svg>
    </div>
    {active && hover && <div role="tooltip" className={`pointer-events-none absolute z-10 min-w-44 rounded-xl border border-line bg-white px-4 py-3 shadow-lg`}
        style={{ left: hover.x + 14, top: hover.y + 14 }}>
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: active.color }} />
          <span className="text-sm font-bold text-ink">{active.label}</span>
        </div>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          {active.detail && <><dt className="text-muted">Tempo</dt><dd className="text-right font-semibold tabular-nums text-ink">{active.detail}</dd></>}
          <dt className="text-muted">Sul totale</dt><dd className="text-right font-bold tabular-nums text-ink">{percentageText(active.percentage)}</dd>
        </dl>
      </div>}
    <ul className="w-full flex flex-wrap items-center justify-center gap-y-2">
      {visible.map((slice, index) => {
        const id = slice.id ?? slice.label;
        const content = <>
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: slice.color }} />
          <span className="text-xs font-semibold text-ink">{slice.label}</span>
          <span className="text-xs font-bold tabular-nums text-ink">{percentageText(slice.percentage)}</span>
        </>;
        const hoverProps = {
          onMouseEnter: (event: React.MouseEvent<HTMLElement>) => {
            const root = event.currentTarget.closest("[data-pie]")!;
            const box = root.getBoundingClientRect();
            const svg = root.querySelector("svg")!.getBoundingClientRect();
            const anchor = point(parts[index].middle, 200);
            const scale = svg.width / 590;
            setHover({ index, x: svg.left - box.left + (anchor.x - 205) * scale - 14, y: svg.top - box.top + (anchor.y - 55) * scale - 14 });
          },
          onMouseLeave: () => setHover(null),
        };
        return <li key={index} className="flex items-center">
          {index > 0 && <span aria-hidden="true" className="mx-1.5 text-line select-none">|</span>}
          {onSelect
            ? <button type="button" aria-pressed={selectedId === id} onClick={() => onSelect(id)} {...hoverProps}
                className={`flex items-center gap-2 rounded-md px-2 py-0.5 cursor-pointer border transition-colors hover:bg-brand-50 ${selectedId === id ? "border-brand-600 bg-brand-50" : "border-transparent"}`}>{content}</button>
            : <div className="flex items-center gap-2 rounded-md px-2 py-0.5 cursor-pointer transition-colors hover:bg-brand-50" {...hoverProps}>{content}</div>}
        </li>;
      })}
    </ul>
  </div>;
}
// With breakdown, clicking a slice (RUN by default) shows a second pie splitting that slice by its breakdowns (e.g. Lavorazione / Commessa).
export function PieChart({ slices, label, compact = false, breakdown = false }: { slices: PieSlice[]; label: string; compact?: boolean; breakdown?: boolean }) {
  const [selected, setSelected] = useState<string>();
  const [mode, setMode] = useState<string>();
  if (!breakdown) return <PieView slices={slices} label={label} compact={compact} />;

  const idOf = (slice: PieSlice) => slice.id ?? slice.label;
  const current = slices.find((slice) => idOf(slice) === selected) ?? slices[0];
  const options = current?.breakdowns ?? [];
  const active = options.find((option) => option.key === mode) ?? options[0];
  const tab = (on: boolean) =>
    `px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${on ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line text-muted hover:bg-canvas"}`;
  return <div className="flex flex-col gap-5">
    <PieView slices={slices} label={label} compact={compact} selectedId={current && idOf(current)} onSelect={setSelected} />
    {current && active && <div className="border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">{current.label}</h4>
        <div className="flex gap-2">{options.map((option) =>
          <button key={option.key} type="button" aria-pressed={option.key === active.key} className={tab(option.key === active.key)} onClick={() => setMode(option.key)}>{option.title}</button>)}</div>
      </div>
      <PieView slices={active.slices} label={`${current.label} - ${active.title}`} compact={compact} />
    </div>}
  </div>;
}