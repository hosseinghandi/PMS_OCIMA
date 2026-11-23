import { useMemo, useState } from "react";

export interface HistoryPoint {
  t: number;
  value: number;
  // Text shown in the tooltip instead of the formatted value (e.g. "ERRORE #3").
  label?: string;
  // Second tooltip line (e.g. the Lavorazione).
  meta?: string;
}

export interface HistorySeries {
  id: string;
  name: string;
  color?: string;
  points: HistoryPoint[];
}

interface HistoryChartProps {
  // A single series...
  points?: HistoryPoint[];
  // ...or several: the legend below the chart selects the one being drawn.
  series?: HistorySeries[];
  // Points failing this test are "inactive" and collapse into a fixed-width box.
  isActive?: (point: HistoryPoint) => boolean;
  formatValue?: (value: number) => string;
  // Fixed Y domain and labelled ticks (top to bottom); computed from the data when omitted.
  yDomain?: [number, number];
  yTicks?: { value: number; label: string }[];
  inactiveLabel?: string;
  // Inactive periods shorter than this stay on the line instead of getting a box.
  minInactiveMs?: number;
  emptyTitle?: string;
  emptyText?: string;
  // Show only the most recent N points (all when omitted), like the original history chart.
  selectedRange?: number;
  // Fill the parent height instead of the default fixed one.
  fill?: boolean;
}

interface Placed {
  point: HistoryPoint;
  x: number;
  y: number;
}

interface RenderItem {
  type: "active" | "inactive";
  segment?: Placed[];
  startX: number;
  width: number;
  startT: number;
  endT: number;
}

const COLORS = ["#16C69A", "#3B82F6", "#F59E0B", "#8B5CF6", "#EF4444", "#06B6D4", "#EC4899", "#84CC16"];
const COMPACT_BOX_WIDTH = 55;
const MIN_SEGMENT_WIDTH = 4;
const WIDTH = 1000;
const HEIGHT = 230;

const defaultIsActive = (point: HistoryPoint) => point.value > 0;
const defaultFormat = (value: number) => {
  if (!Number.isFinite(value)) return "0";
  if (Math.abs(value) >= 1000) return value.toLocaleString("it-IT", { maximumFractionDigits: 1 });
  return value.toFixed(1);
};

const timeOpts = { hour12: false, timeZone: "Europe/Rome" } as const;
const formatTime = (t: number) =>
  new Date(t).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit", ...timeOpts });
const formatShortTime = (t: number) =>
  new Date(t).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", ...timeOpts });

const HistoryChart = ({
  points = [],
  series,
  isActive = defaultIsActive,
  formatValue = defaultFormat,
  yDomain,
  yTicks,
  inactiveLabel = "MACCHINA INATTIVA",
  minInactiveMs = 0,
  emptyTitle = "Macchina inattiva",
  emptyText = "Nessuna attività registrata nel periodo.",
  fill = false,
  selectedRange,
}: HistoryChartProps) => {
  const isGroup = !!series && series.length > 0;
  const limit = selectedRange && selectedRange > 0 ? selectedRange : Infinity;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hovered, setHovered] = useState<Placed | null>(null);

  const groups = useMemo(
    () =>
      (series ?? [])
        .map((s, i) => {
          const sorted = [...s.points].sort((a, b) => a.t - b.t).slice(-limit);
          const values = sorted.filter(isActive).map((p) => p.value);
          return {
            ...s,
            points: sorted,
            color: s.color ?? COLORS[i % COLORS.length],
            min: values.length ? Math.min(...values) : 0,
            max: values.length ? Math.max(...values) : 0,
            avg: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0,
          };
        })
        .filter((s) => s.points.length > 0),
    [series, limit, isActive],
  );
  const selected = groups.find((g) => g.id === selectedId) ?? groups[0];
  const color = isGroup ? (selected?.color ?? COLORS[0]) : COLORS[0];

  const ordered = useMemo(
    () => (isGroup ? (selected?.points ?? []) : [...points].sort((a, b) => a.t - b.t).slice(-limit)),
    [isGroup, selected, points, limit],
  );
  const hasData = ordered.some(isActive);

  const activeValues = ordered.filter(isActive).map((p) => p.value);
  const dataMin = activeValues.length ? Math.min(...activeValues) : 0;
  const dataMax = activeValues.length ? Math.max(...activeValues) : 1;
  const margin = dataMax === dataMin ? Math.max(Math.abs(dataMin) * 0.05, 1) : (dataMax - dataMin) * 0.05;
  const [minVal, maxVal] = yDomain ?? [dataMin - margin, dataMax + margin];

  const ticks =
    yTicks ??
    Array.from({ length: 6 }, (_, i) => {
      const value = maxVal - ((maxVal - minVal) * i) / 5;
      return { value, label: formatValue(value) };
    });
  const leftAxisWidth = Math.max(48, ticks.reduce((n, t) => Math.max(n, t.label.length), 0) * 7 + 12);

  // Inactive periods collapse into compact boxes; active ones share the remaining width by time.
  const layout = useMemo(() => {
    if (ordered.length === 0) return { items: [] as RenderItem[], placed: [] as Placed[], labels: [] as { x: number; t: number }[] };

    type Chunk = { active: boolean; pts: HistoryPoint[] };
    let chunks: Chunk[] = [];
    for (const p of ordered) {
      const active = isActive(p);
      const last = chunks[chunks.length - 1];
      if (last && last.active === active) last.pts.push(p);
      else chunks.push({ active, pts: [p] });
    }
    // Short inactive periods stay on the line; the inactive span reaches up to the next point.
    chunks = chunks.map((c, i) => {
      if (c.active) return c;
      const next = chunks[i + 1]?.pts[0];
      const end = next ? next.t : c.pts[c.pts.length - 1].t;
      return end - c.pts[0].t < minInactiveMs ? { ...c, active: true } : c;
    });
    const merged: Chunk[] = [];
    for (const c of chunks) {
      const last = merged[merged.length - 1];
      if (last && last.active === c.active) last.pts.push(...c.pts);
      else merged.push({ active: c.active, pts: [...c.pts] });
    }

    const inactiveCount = merged.filter((c) => !c.active).length;
    const avail = Math.max(100, WIDTH - inactiveCount * COMPACT_BOX_WIDTH);
    const activeChunks = merged.filter((c) => c.active);
    const spans = activeChunks.map((c) => c.pts[c.pts.length - 1].t - c.pts[0].t);
    const totalSpan = spans.reduce((a, b) => a + b, 0);
    const raw = spans.map((s) => (totalSpan > 0 ? Math.max(MIN_SEGMENT_WIDTH, (s / totalSpan) * avail) : avail / Math.max(1, spans.length)));
    const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
    const widths = raw.map((w) => (w / rawSum) * avail);

    const items: RenderItem[] = [];
    const placed: Placed[] = [];
    const labels: { x: number; t: number }[] = [];
    let x = 0;
    let ai = 0;
    for (const chunk of merged) {
      const first = chunk.pts[0];
      const lastPt = chunk.pts[chunk.pts.length - 1];
      if (!chunk.active) {
        items.push({ type: "inactive", startX: x, width: COMPACT_BOX_WIDTH, startT: first.t, endT: lastPt.t });
        x += COMPACT_BOX_WIDTH;
        continue;
      }
      const segW = widths[ai];
      const span = spans[ai];
      ai++;
      const segment = chunk.pts.map((p) => {
        const px = span > 0 ? x + ((p.t - first.t) / span) * segW : x + segW / 2;
        const py = HEIGHT - ((p.value - minVal) / (maxVal - minVal || 1)) * HEIGHT;
        const item = { point: p, x: Math.min(WIDTH, Math.max(0, px)), y: py };
        placed.push(item);
        return item;
      });
      items.push({ type: "active", segment, startX: x, width: segW, startT: first.t, endT: lastPt.t });
      labels.push({ x, t: first.t });
      if (span > 0) labels.push({ x: x + segW, t: lastPt.t });
      x += segW;
    }

    const spaced: { x: number; t: number }[] = [];
    let lastX = -Infinity;
    for (const l of labels) {
      if (l.x - lastX >= 75) {
        spaced.push(l);
        lastX = l.x;
      }
    }
    return { items, placed, labels: spaced };
  }, [ordered, minVal, maxVal, minInactiveMs, isActive]);

  const handleMouseMove = (event: React.MouseEvent<SVGElement>) => {
    if (layout.placed.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const mouseX = ((event.clientX - rect.left) / rect.width) * WIDTH;
    let closest = layout.placed[0];
    for (const p of layout.placed) {
      if (Math.abs(mouseX - p.x) < Math.abs(mouseX - closest.x)) closest = p;
    }
    setHovered(closest);
  };

  const tooltipLeft = () => {
    if (!hovered) return "50%";
    const pct = (hovered.x / WIDTH) * 100;
    return `${Math.min(88, Math.max(12, pct))}%`;
  };

  if (!hasData) {
    return (
      <div className="flex h-[280px] w-full flex-col items-center justify-center rounded-lg border border-[#D7DDE2] bg-white p-6 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF3C7] text-[#D97706]">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
            />
          </svg>
        </div>
        <h3 className="text-sm font-semibold text-[#17202B]">{emptyTitle}</h3>
        <p className="mt-1 max-w-sm text-xs text-[#718091]">{emptyText}</p>
      </div>
    );
  }

  return (
    <div className={`rounded-lg border border-[#D7DDE2] bg-white p-4 overflow-hidden ${fill ? "flex h-full min-h-0 flex-col" : ""}`}>
      <div className={`relative w-full ${fill ? "min-h-0 flex-1" : ""}`}>
        <div className="relative overflow-hidden" style={fill ? { height: "100%", minHeight: 200 } : { height: "260px" }}>
          {/* Y-AXIS & GRID LINES */}
          <div className="absolute inset-0 flex flex-col justify-between pb-7 pt-2">
            {ticks.map((tick, index) => (
              <div key={index} className="flex items-center gap-3">
                <span className="shrink-0 text-right text-xs text-[#718091]" style={{ width: `${leftAxisWidth}px` }}>
                  {tick.label}
                </span>
                <div className="h-px flex-1 bg-[#EEF1F3]" />
              </div>
            ))}
          </div>

          {/* MAIN CHART SVG AREA */}
          <div className="absolute bottom-7 top-1 right-0 overflow-hidden" style={{ left: `${leftAxisWidth + 12}px` }}>
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              preserveAspectRatio="none"
              className="h-full w-full overflow-visible cursor-pointer"
              onMouseLeave={() => setHovered(null)}
              onMouseMove={handleMouseMove}
            >
              <defs>
                <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#20C89C" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#20C89C" stopOpacity="0" />
                </linearGradient>
              </defs>

              {layout.items.map((item, idx) => {
                if (item.type === "inactive") {
                  return (
                    <g key={`inactive-box-${idx}`}>
                      <text
                        x={-(HEIGHT / 2)}
                        y={item.startX + item.width / 2 - 5}
                        transform="rotate(-90)"
                        textAnchor="middle"
                        fill="#000000"
                        fontSize="12"
                        fontWeight="400"
                        pointerEvents="none"
                      >
                        {inactiveLabel}
                      </text>
                      <text
                        x={-(HEIGHT / 2)}
                        y={item.startX + item.width / 2 + 8}
                        transform="rotate(-90)"
                        textAnchor="middle"
                        fill="#000000"
                        fontSize="10"
                        fontWeight="500"
                        pointerEvents="none"
                      >
                        {`${formatShortTime(item.startT)} - ${formatShortTime(item.endT)}`}
                      </text>
                      <rect
                        x={item.startX}
                        y={0}
                        width={"2px"}
                        height={HEIGHT}
                        fill="#661313"
                        stroke="#661313"
                        strokeWidth="1"
                        rx="3"
                        pointerEvents="none"
                      />
                    </g>
                  );
                }

                const seg = item.segment ?? [];
                if (seg.length === 0) return null;
                const line = seg.map((pt) => `${pt.x},${pt.y}`).join(" ");
                const area = `${seg[0].x},${HEIGHT} ${line} ${seg[seg.length - 1].x},${HEIGHT}`;
                return (
                  <g key={`active-seg-${idx}`}>
                    {!isGroup && <polygon points={area} fill="url(#chartGradient)" pointerEvents="none" />}
                    <polyline
                      points={line}
                      fill="none"
                      stroke={color}
                      strokeWidth="2.5"
                      vectorEffect="non-scaling-stroke"
                      pointerEvents="none"
                    />
                  </g>
                );
              })}

              {hovered && (
                <line
                  x1={hovered.x}
                  x2={hovered.x}
                  y1={0}
                  y2={HEIGHT}
                  stroke="#000000"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
              )}
            </svg>

            {hovered && (
              <div
                className="pointer-events-none absolute z-20 h-[10px] w-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[2px] border-black bg-black"
                style={{ left: `${(hovered.x / WIDTH) * 100}%`, top: `${(hovered.y / HEIGHT) * 100}%` }}
              />
            )}

            {hovered && (
              <div
                className="pointer-events-none absolute top-30 z-30 min-w-fit -translate-x-1/2 rounded-lg border border-[#D7DDE2] bg-white px-3 py-2 shadow-lg"
                style={{ left: tooltipLeft() }}
              >
                {isGroup && selected && (
                  <div className="mb-1 truncate text-xs font-semibold text-[#17202B]">{selected.name}</div>
                )}
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#17202B]">
                    {hovered.point.label ?? formatValue(hovered.point.value)}
                  </span>
                </div>
                {hovered.point.meta && <div className="text-[11px] text-[#526577]">{hovered.point.meta}</div>}
                <div className="mt-1 text-[10px] text-[#718091]">{formatTime(hovered.point.t)}</div>
              </div>
            )}
          </div>

          {/* X-AXIS TIME LABELS FOR ACTIVE PERIODS */}
          <div className="absolute bottom-0 right-0 h-5 overflow-hidden" style={{ left: `${leftAxisWidth + 12}px` }}>
            {layout.labels.map((lbl, idx) => {
              const leftPercent = (lbl.x / WIDTH) * 100;
              return (
                <span
                  key={`label-${idx}`}
                  className="absolute text-[10px] text-[#718091] whitespace-nowrap"
                  style={{
                    left: `${leftPercent}%`,
                    transform:
                      leftPercent < 5 ? "translateX(0%)" : leftPercent > 95 ? "translateX(-100%)" : "translateX(-50% )",
                  }}
                >
                  {formatTime(lbl.t)}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* SERIES LEGEND */}
      {isGroup && (
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {groups.map((item) => {
            const isSelected = selected?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`min-w-0 rounded-md border px-2.5 py-1.5 text-left transition-all ${
                  isSelected ? "bg-white shadow-sm" : "bg-[#FAFBFB] opacity-50 hover:opacity-80"
                }`}
                style={{ borderColor: isSelected ? item.color : "#D7DDE2" }}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-1.5 w-6 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color, opacity: isSelected ? 1 : 0.65 }}
                  />
                  <span
                    className={`truncate text-[14px] ${isSelected ? "font-semibold text-[#17202B]" : "font-medium text-[#526577]"}`}
                    title={item.name}
                  >
                    {item.name}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 pl-7 text-[11px] leading-3 text-[#718091]">
                  <span>Min: {formatValue(item.min)}</span>
                  <span>Max: {formatValue(item.max)}</span>
                  <span>Avg: {formatValue(item.avg)}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const STATE_LEVEL = { stop: 0, run: 1, alarm: 2, unknown: 3 } as const;
const MIN_SAMPLES = 10;
const STATE_TEXT = { stop: "OFF", run: "ON", alarm: "ERRORE", unknown: "NON DISPONIBILE" } as const;

export function MachineStateChart({
  states,
  fill = true,
  stopLabel = "OFF",
}: {
  states: { from: number; to: number; state: "run" | "stop" | "alarm" | "unknown"; job: string; code: number }[];
  fill?: boolean;
  stopLabel?: string;
}) {
  const [chosen, setChosen] = useState<number | null>(MIN_SAMPLES);
  const total = states.length;
  const hasUnknown = states.some((state) => state.state === "unknown");
  const min = Math.min(MIN_SAMPLES, total);
  const shown = chosen === null ? total : Math.min(Math.max(chosen, min), total);
  const points = useMemo<HistoryPoint[]>(
    () =>
      states.slice(-shown).flatMap((s) => {
        const level = STATE_LEVEL[s.state];
        const label = s.state === "alarm" ? `ERRORE #${s.code}` : s.state === "stop" ? stopLabel : STATE_TEXT[s.state];
        const meta = s.job || "Senza Lavorazione";
        return [
          { t: s.from, value: level, label, meta },
          { t: s.to, value: level, label, meta },
        ];
      }),
    [states, shown, stopLabel],
  );
  return (
    <div className={fill ? "flex h-full min-h-0 flex-col gap-2" : "flex flex-col gap-2"}>
      {total > 0 && (
        <label className="flex shrink-0 items-center gap-3 text-[11px] font-semibold text-[#718091]">
          Campioni mostrati
          <input
            type="range"
            min={min}
            max={Math.max(total, min + 1)}
            step={1}
            value={shown}
            disabled={total <= MIN_SAMPLES}
            onChange={(e) => setChosen(Number(e.target.value) >= total ? null : Number(e.target.value))}
            className="h-1 flex-1 cursor-pointer accent-[#16C69A]"
          />
          <span className="w-24 text-right font-mono text-[#17202B]">
            {shown} / {total}
          </span>
        </label>
      )}
      <div className={fill ? "min-h-0 flex-1" : ""}>
        <HistoryChart
          points={points}
          fill={fill}
          yDomain={[0, hasUnknown ? 3 : 2]}
          yTicks={[
            ...(hasUnknown ? [{ value: 3, label: "N/D" }] : []),
            ...(!hasUnknown || states.some((s) => s.state === "alarm") ? [{ value: 2, label: "ERRORE" }] : []),
            { value: 1, label: "ON" },
            { value: 0, label: stopLabel },
          ]}
          inactiveLabel={stopLabel === "OFF" ? "MACCHINA INATTIVA" : stopLabel}
          minInactiveMs={5000}
        />
      </div>
    </div>
  );
}

export default HistoryChart;