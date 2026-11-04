import { useCallback, useEffect, useState } from "react";
import type { JobsResult } from "../types/types";

async function post<T>(dataApi: string, endpoint: string, body: object): Promise<T> {
  const response = await fetch(`/api/${dataApi}/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = (await response.json()) as T & { message?: string };
  if (!response.ok) throw new Error(result.message || "Richiesta fallita.");
  return result;
}

// Selected commessa is "" for samples recorded without a job, so null means "none selected".
export function useJobs(dataApi: string, search: string, selected: string | null) {
  const [result, setResult] = useState<JobsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const body = await post<JobsResult>(dataApi, "jobs", { search, commessa: selected ?? undefined });
        if (!cancelled) {
          setResult(body);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Errore.");
      }
    };
    // Short delay while typing; the 1 s refresh keeps running jobs live.
    const first = window.setTimeout(() => void load(), 200);
    const interval = window.setInterval(() => void load(), 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [dataApi, search, selected, reloadKey]);

  const deleteJob = useCallback(async (commessa: string, password: string) => {
    await post(dataApi, "delete-job", { commessa, password });
    setReloadKey((key) => key + 1);
  }, [dataApi]);

  const resetJob = useCallback(async (commessa: string, password: string) => {
    await post(dataApi, "reset-job", { commessa, password });
    setReloadKey((key) => key + 1);
  }, [dataApi]);

  // Errors are thrown so the edit dialog can show them.
  const editJob = useCallback(
    async (commessa: string, changes: { newCommessa: string; ordine: string }) => {
      await post(dataApi, "edit-job", { commessa, ...changes });
      setReloadKey((key) => key + 1);
    },
    [dataApi],
  );

  return { result, error, deleteJob, resetJob, editJob };
}
