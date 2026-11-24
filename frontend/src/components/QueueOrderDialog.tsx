import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronsUp, ChevronUp, GripVertical, Undo2, X } from "lucide-react";

export interface QueueItem {
  name: string;
  ordine: string;
  produced: number;
  target: string;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function QueueOrderDialog({
  items,
  hasManual,
  onClose,
  onSave,
  onReset,
}: {
  items: QueueItem[];
  hasManual: boolean;
  onClose: () => void;
  onSave: (order: string[]) => Promise<void>;
  onReset: () => Promise<void>;
}) {
  // The draft is a snapshot taken when the dialog opens, so live updates never move rows under the cursor.
  const [initial] = useState(() => items.map((item) => item.name));
  const [byName] = useState(() => new Map(items.map((item) => [item.name, item])));
  const [order, setOrder] = useState<string[]>(initial);
  const [dragName, setDragName] = useState<string | null>(null);
  const [overName, setOverName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const titleId = useId();
  const descId = useId();
  const dirty = order.some((name, index) => name !== initial[index]);

  const run = async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await task();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore.");
      busyRef.current = false;
      setBusy(false);
    }
  };

  const requestClose = () => {
    if (busyRef.current) return;
    if (dirty && !window.confirm("Scartare le modifiche all'ordine?")) return;
    onClose();
  };
  const closeOnEscape = useEffectEvent(requestClose);

  // Modal behaviour: lock page scroll, trap focus, close on Escape, restore focus on exit.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeOnEscape();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const nodes = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!nodes.length) return;
      const first = nodes[0];
      const lastNode = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panelRef.current)) {
        event.preventDefault();
        lastNode.focus();
      } else if (!event.shiftKey && active === lastNode) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  const move = (name: string, to: number) => {
    setOrder((current) => {
      const next = current.filter((n) => n !== name);
      next.splice(Math.max(0, Math.min(to, next.length)), 0, name);
      return next;
    });
  };

  const iconButton =
    "p-1.5 rounded-md text-muted hover:text-brand-700 hover:bg-brand-50 cursor-pointer disabled:opacity-30 disabled:cursor-default disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-brand-500";

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="w-full max-w-lg max-h-[85vh] bg-white rounded-xl border border-line shadow-xl flex flex-col outline-none"
      >
        <header className="flex items-start justify-between gap-3 p-5 pb-3 border-b border-line">
          <div>
            <h3 id={titleId} className="text-base font-bold">Ordine delle Lavorazioni</h3>
            <p id={descId} className="text-xs text-muted mt-1">
              La macchina lavora sempre la numero 1. Quando una Lavorazione raggiunge la quantità passa alla successiva.
            </p>
          </div>
          <button type="button" aria-label="Chiudi" onClick={requestClose} disabled={busy} className={iconButton}>
            <X size={16} />
          </button>
        </header>

        <ol className="flex-1 overflow-y-auto p-3 flex flex-col gap-1.5" aria-label="Coda di lavoro">
          {order.map((name, index) => {
            const item = byName.get(name);
            if (!item) return null;
            return (
              <li
                key={name}
                draggable={!busy}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  setDragName(name);
                }}
                onDragOver={(event) => {
                  if (dragName === null) return;
                  event.preventDefault();
                  setOverName(name);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragName !== null && dragName !== name) move(dragName, index);
                  setDragName(null);
                  setOverName(null);
                }}
                onDragEnd={() => {
                  setDragName(null);
                  setOverName(null);
                }}
                className={`flex items-center gap-2 rounded-lg border px-2 py-2 bg-white ${
                  index === 0 ? "border-brand-500 bg-brand-50/50" : "border-line"
                } ${dragName === name ? "opacity-40" : ""} ${
                  overName === name && dragName !== name ? "ring-2 ring-brand-500" : ""
                }`}
              >
                <GripVertical size={16} className="text-muted cursor-grab shrink-0" aria-hidden />
                <span
                  className={`w-6 h-6 shrink-0 rounded-full text-[11px] font-extrabold flex items-center justify-center ${
                    index === 0 ? "bg-brand-500 text-white" : "bg-canvas text-muted border border-line"
                  }`}
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold truncate">{name}</p>
                  <p className="text-xs text-muted truncate">
                    {item.ordine ? `Commessa ${item.ordine}` : "Senza com."} · {item.produced}/{item.target || "—"} pezzi
                  </p>
                </div>
                {index === 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-brand-100 text-brand-700 text-[10px] font-extrabold uppercase shrink-0">
                    In lavoro
                  </span>
                )}
                <button type="button" title="In cima" aria-label={`Porta in cima ${name}`} disabled={busy || index === 0} onClick={() => move(name, 0)} className={iconButton}>
                  <ChevronsUp size={15} />
                </button>
                <button type="button" title="Su" aria-label={`Sposta su ${name}`} disabled={busy || index === 0} onClick={() => move(name, index - 1)} className={iconButton}>
                  <ChevronUp size={15} />
                </button>
                <button type="button" title="Giù" aria-label={`Sposta giù ${name}`} disabled={busy || index === order.length - 1} onClick={() => move(name, index + 1)} className={iconButton}>
                  <ChevronDown size={15} />
                </button>
              </li>
            );
          })}
        </ol>

        <footer className="p-4 border-t border-line flex flex-col gap-2">
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy || (!hasManual && !dirty)}
              onClick={() => {
                if (hasManual) void run(onReset);
                else setOrder(initial);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-line bg-white text-muted hover:bg-canvas cursor-pointer disabled:opacity-40 disabled:cursor-default"
            >
              <Undo2 size={13} /> {hasManual ? "Ordine automatico" : "Annulla modifiche"}
            </button>
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={requestClose} className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-line bg-white text-muted hover:bg-canvas cursor-pointer disabled:opacity-40">
                Annulla
              </button>
              <button
                type="button"
                disabled={busy || !dirty}
                onClick={() => void run(() => onSave(order))}
                className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-brand-500 text-white hover:bg-brand-600 cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                {busy ? "Salvataggio..." : "Salva ordine"}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
