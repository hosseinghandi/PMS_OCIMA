import { useCallback, useEffect, useState } from "react";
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
  const { from, to } = selection;

  const load = useCallback(async () => {
    try {
      setTimeline(await post<Timeline>(dataApi, "timeline", { from: from ?? undefined, to: to ?? undefined }));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossibile leggere i dati.");
    }
  }, [dataApi, from, to]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 100);
    const interval = window.setInterval(() => void load(), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [load]);

  const clear = useCallback(async () => {
    await post(dataApi, "clear");
    await load();
  }, [dataApi, load]);

  return { timeline, error, clear };
}
