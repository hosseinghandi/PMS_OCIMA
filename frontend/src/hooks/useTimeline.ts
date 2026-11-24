import { useCallback, useEffect, useRef, useState } from "react";
import type { Timeline } from "../types/types";

// A null edge means "open": the oldest stored sample, or the live edge for the end.
export type TimeSelection = { from: number | null; to: number | null };

async function post<T>(dataApi: string, endpoint: string, body: object = {}): Promise<T> {
  const response = await fetch(`/api/${dataApi}/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = (await response.json()) as T & { message?: string };
  if (!response.ok) throw new Error(result.message || "Richiesta non riuscita.");
  return result;
}

export function useTimeline(dataApi: string, selection: TimeSelection) {
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sequence = useRef(0);
  const active = useRef<{ key: string; request: number } | null>(null);
  const { from, to } = selection;
  const key = JSON.stringify([dataApi, from, to]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    if (!force && active.current?.key === key) return;
    const request = ++sequence.current;
    active.current = { key, request };
    try {
      const result = await post<Timeline>(dataApi, "timeline", { from: from ?? undefined, to: to ?? undefined });
      if (request !== sequence.current) return;
      setTimeline(result);
      setLoadedKey(key);
      setError(null);
    } catch (err) {
      if (request !== sequence.current) return;
      setError(err instanceof Error ? err.message : "Impossibile leggere i dati.");
    } finally {
      if (active.current?.request === request) active.current = null;
    }
  }, [dataApi, from, to, key]);

  useEffect(() => {
    const requests = sequence;
    const first = window.setTimeout(() => void load(), 100);
    const interval = window.setInterval(() => void load(), 1000);
    return () => {
      requests.current++;
      if (active.current?.key === key) active.current = null;
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [load, key]);

  const clear = useCallback(async () => {
    await post(dataApi, "clear");
    await load(true);
  }, [dataApi, load]);

  return { timeline, error, clear, loading: loadedKey !== key };
}
