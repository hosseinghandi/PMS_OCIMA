import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Trash2 } from "lucide-react";
import { useTimeline, type TimeSelection } from "../hooks/useTimeline";
import type { MachineState, StateSegment } from "../types/types";

const NO_JOB = "Senza commessa";
const MIN_WINDOW_MS = 60_000;
const STATE_COLOR: Record<MachineState, string> = { run: "#00a352", stop: "#cbd5e1", alarm: "#dc2626" };
const STATE_LABEL: Record<MachineState, string> = { run: "RUN", stop: "STOP", alarm: "ERRORE" };

const fmtTime = (t: number) => new Date(t).toLocaleString("it-IT");
const fmtMb = (bytes: number) => (bytes / 1024 / 1024).toFixed(2);

function fmtDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d) return `${d} g ${h} h`;
  if (h) return `${h} h ${String(m).padStart(2, "0")} min`;
  if (m) return `${m} min ${String(s).padStart(2, "0")} s`;
  return `${s} s`;
}

function axisLabel(t: number, span: number): string {
  const date = new Date(t);
  if (span > 2 * 86_400_000) {
    return date.toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleTimeString("it-IT", {
    hour: "2-digit",
    minute: "2-digit",
    second: span < 900_000 ? "2-digit" : undefined,
  });
}

const LEFT = 64;
const RIGHT = 14;
const card = "bg-white rounded-xl border border-line shadow-sm";

function Axis({ start, end, y, height, width }: { start: number; end: number; y: number; height: number; width: number }) {
  const span = Math.max(1, end - start);
  const x = (t: number) => LEFT + ((t - start) / span) * (width - LEFT - RIGHT);
  const count = width < 600 ? 5 : 9;
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const t = start + (span * i) / (count - 1);
        return (
          <g key={i}>
            <line x1={x(t)} x2={x(t)} y1={0} y2={height} stroke="#e5e9e6" />
            <text
              x={x(t)}
              y={y}
              textAnchor={i === 0 ? "start" : i === count - 1 ? "end" : "middle"}
              fontSize="11"
              className="fill-muted"
            >
              {axisLabel(t, span)}
            </text>
          </g>
        );
      })}
    </>
  );
}

const LEVEL: Record<MachineState, number> = { stop: 0, run: 1, alarm: 2 };
const LEVEL_LABEL = ["OFF", "ON", "ERRORE"];
const PAD_T = 12;
const AXIS_H = 22;

// Step line chart (OFF / ON / ERRORE) that fills its parent exactly; gaps with no data are left blank.
export function StateLineChart({ states, start, end }: { states: StateSegment[]; start: number; end: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 200 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: Math.max(300, el.clientWidth), h: Math.max(120, el.clientHeight) }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { w, h } = size;
  const plotH = h - AXIS_H - PAD_T;
  const span = Math.max(1, end - start);
  const x = (t: number) => LEFT + ((t - start) / span) * (w - LEFT - RIGHT);
  const y = (level: number) => PAD_T + (1 - level / 2) * plotH;
  const runs: StateSegment[][] = [];
  for (const seg of states) {
    const last = runs[runs.length - 1];
    if (last && seg.from - last[last.length - 1].to < 2000) last.push(seg);
    else runs.push([seg]);
  }
  return (
    <div ref={box} className="h-full w-full min-h-0">
      <svg width={w} height={h} className="block" role="img" aria-label="Stato macchina">
        <defs>
          <linearGradient id="lineFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00a352" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#00a352" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2].map((level) => (
          <g key={level}>
            <line x1={LEFT} x2={w - RIGHT} y1={y(level)} y2={y(level)} stroke="#e5e9e6" />
            <text x={LEFT - 10} y={y(level) + 4} textAnchor="end" fontSize="12" fontWeight={600} className="fill-muted">
              {LEVEL_LABEL[level]}
            </text>
          </g>
        ))}
        <Axis start={start} end={end} y={h - 6} height={PAD_T + plotH} width={w} />
        {runs.map((run, i) => {
          let d = `M ${x(run[0].from)} ${y(LEVEL[run[0].state])}`;
          for (let k = 0; k < run.length; k++) {
            d += ` H ${x(run[k].to)}`;
            if (run[k + 1]) d += ` V ${y(LEVEL[run[k + 1].state])}`;
          }
          const area = `${d} V ${y(0)} H ${x(run[0].from)} Z`;
          return (
            <g key={i}>
              <path d={area} fill="url(#lineFill)" stroke="none" />
              <path d={d} fill="none" stroke="#00a352" strokeWidth={2} strokeLinejoin="round" />
            </g>
          );
        })}
        {states.map((s, i) => (
          <rect key={i} x={x(s.from)} y={PAD_T} width={Math.max(2, x(s.to) - x(s.from))} height={plotH} fill="transparent">
            <title>
              {`${STATE_LABEL[s.state]}${s.state === "alarm" ? ` #${s.code}` : ""} \u00b7 ${s.job || NO_JOB}\n${fmtTime(s.from)} \u2192 ${fmtTime(s.to)} (${fmtDuration(s.to - s.from)})`}
            </title>
          </rect>
        ))}
        {states
          .filter((s) => s.state === "alarm")
          .map((s, i) => (
            <circle key={`a${i}`} cx={x(s.from)} cy={y(2)} r={4} fill="#dc2626" />
          ))}
      </svg>
    </div>
  );
}

// Compact dual-handle slider used beside card titles.
export function RangeSlider({
  min,
  max,
  start,
  end,
  onStart,
  onEnd,
}: {
  min: number;
  max: number;
  start: number;
  end: number;
  onStart: (v: number) => void;
  onEnd: (v: number) => void;
}) {
  const pct = (t: number) => (max > min ? ((t - min) / (max - min)) * 100 : 0);
  return (
    <div className="flex items-center gap-3 min-w-0 flex-1 justify-end">
      <span className="font-mono text-[11px] font-semibold whitespace-nowrap">{fmtTime(start)}</span>
      <div className="dual-range relative h-6 flex-1 max-w-md">
        <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-canvas" />
        <div
          className="absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-brand-500/60"
          style={{ left: `${pct(start)}%`, width: `${Math.max(0, pct(end) - pct(start))}%` }}
        />
        <input type="range" min={min} max={max} step={1000} value={start} onChange={(e) => onStart(Number(e.target.value))} aria-label="Inizio intervallo" />
        <input type="range" min={min} max={max} step={1000} value={end} onChange={(e) => onEnd(Number(e.target.value))} aria-label="Fine intervallo" />
      </div>
      <span className="font-mono text-[11px] font-semibold whitespace-nowrap">{fmtTime(end)}</span>
    </div>
  );
}

export function AnalysisPanel() {
  const [selection, setSelection] = useState<TimeSelection>({ from: null, to: null });
  const { timeline, error, clear } = useTimeline(selection);

  const oldest = timeline?.storage.oldest ?? null;
  const newest = timeline?.storage.newest ?? null;
  const hasData = oldest !== null && newest !== null && newest > oldest;

  const start = hasData ? Math.max(oldest, selection.from ?? oldest) : 0;
  const end = hasData ? Math.min(newest, selection.to ?? newest) : 0;

  const totals = useMemo(() => {
    const sum = { run: 0, stop: 0, alarm: 0 };
    for (const s of timeline?.states ?? []) sum[s.state] += s.to - s.from;
    return sum;
  }, [timeline]);

  const setStart = (value: number) => {
    const limit = end - MIN_WINDOW_MS;
    const next = Math.min(value, limit);
    setSelection((cur) => ({ ...cur, from: oldest !== null && next <= oldest ? null : next }));
  };
  const setEnd = (value: number) => {
    const limit = start + MIN_WINDOW_MS;
    const next = Math.max(value, limit);
    // The right edge sticks to the live edge so the diagrams keep following the machine.
    setSelection((cur) => ({ ...cur, to: newest !== null && next >= newest - 2000 ? null : next }));
  };

  const pct = (t: number) => (hasData ? ((t - oldest) / (newest - oldest)) * 100 : 0);
  const storage = timeline?.storage;
  const usedPercent = storage ? Math.min(100, (storage.usedBytes / storage.maxBytes) * 100) : 0;
  const filtered = selection.from !== null || selection.to !== null;

  return (
    <section className="flex flex-col gap-3 h-[calc(100vh-8.5rem)] min-h-[420px]">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center">
            <BarChart3 size={17} />
          </div>
          <div>
            <h2 className="text-base font-bold leading-tight">Storico macchina</h2>
            <p className="text-xs text-muted">Stato della macchina · live</p>
          </div>
        </div>
        <button
          type="button"
          title="Elimina dati"
          onClick={() => {
            if (window.confirm("Eliminare tutti i dati registrati?")) void clear();
          }}
          className="p-2 rounded-lg border border-line bg-white text-muted hover:text-red-600 hover:bg-red-50 cursor-pointer"
        >
          <Trash2 size={15} />
        </button>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}

      {!hasData ? (
        <div className={`${card} p-8 text-center text-sm text-muted`}>
          Nessun dato registrato. I grafici compaiono appena la macchina è collegata.
        </div>
      ) : (
        <>
          <div className={`${card} px-4 py-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono font-semibold">{fmtTime(start)}</span>
              <span className="text-muted">Intervallo: {fmtDuration(end - start)}</span>
              <span className="font-mono font-semibold">{selection.to === null ? "Adesso (live)" : fmtTime(end)}</span>
            </div>
            <div className="dual-range relative h-6 mt-1">
              <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-canvas" />
              <div
                className="absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-brand-500/60"
                style={{ left: `${pct(start)}%`, width: `${Math.max(0, pct(end) - pct(start))}%` }}
              />
              <input
                type="range"
                min={oldest}
                max={newest}
                step={1000}
                value={start}
                onChange={(event) => setStart(Number(event.target.value))}
                aria-label="Inizio intervallo"
              />
              <input
                type="range"
                min={oldest}
                max={newest}
                step={1000}
                value={end}
                onChange={(event) => setEnd(Number(event.target.value))}
                aria-label="Fine intervallo"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>{fmtTime(oldest)}</span>
              {filtered && (
                <button
                  type="button"
                  onClick={() => setSelection({ from: null, to: null })}
                  className="font-semibold text-brand-600 hover:underline cursor-pointer"
                >
                  Mostra tutto
                </button>
              )}
              <span>{fmtTime(newest)}</span>
            </div>
          </div>

          <div className={`${card} p-4 min-h-0 flex-1 flex flex-col`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0">
              <h3 className="text-xs font-bold uppercase tracking-wide text-muted">Stato macchina</h3>
              <div className="flex items-center gap-4 text-xs">
                {(["run", "stop", "alarm"] as const).map((state) => (
                  <span key={state} className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ background: STATE_COLOR[state] }} />
                    <span className="font-semibold">{STATE_LABEL[state]}</span>
                    <span className="font-mono text-muted">{fmtDuration(totals[state])}</span>
                  </span>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1"><StateLineChart states={timeline?.states ?? []} start={start} end={end} /></div>
          </div>

        </>
      )}

      {storage && (
        <div className="flex items-center gap-3 text-[11px] text-muted shrink-0">
          <span className="whitespace-nowrap">
            Archivio {fmtMb(storage.usedBytes)} / {fmtMb(storage.maxBytes)} MB · {storage.totalSamples.toLocaleString("it-IT")} campioni
          </span>
          <div className="h-1.5 flex-1 rounded-full bg-canvas overflow-hidden">
            <div className="h-full bg-brand-500" style={{ width: `${Math.max(usedPercent, 1)}%` }} />
          </div>
          <span className="whitespace-nowrap">oltre 20 MB i dati più vecchi vengono eliminati</span>
        </div>
      )}
    </section>
  );
}
