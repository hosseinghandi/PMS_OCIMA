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

// Selected Lavorazione is "" for samples recorded without a job, so null means "none selected".
export function useJobs(dataApi: string, search: string, selected: string | null) {
  const [result, setResult] = useState<JobsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const body = await post<JobsResult>(dataApi, "jobs", { search, Lavorazione: selected ?? undefined });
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

  const deleteJob = useCallback(async (Lavorazione: string, password: string) => {
    await post(dataApi, "delete-job", { Lavorazione, password });
    setReloadKey((key) => key + 1);
  }, [dataApi]);

  const resetJob = useCallback(async (Lavorazione: string, password: string) => {
    await post(dataApi, "reset-job", { Lavorazione, password });
    setReloadKey((key) => key + 1);
  }, [dataApi]);

  // Errors are thrown so the edit dialog can show them.
  const editJob = useCallback(
    async (Lavorazione: string, changes: { newLavorazione?: string; ordine?: string; qtaRichiesta?: string | number; stato?: "in corso" | "finished" | "stopped" }) => {
      await post(dataApi, "edit-job", { Lavorazione, ...changes });
      setReloadKey((key) => key + 1);
    },
    [dataApi],
  );

  const toggleCycleProduction = useCallback(
    async (Lavorazione: string, cycleStart: number, isProduction: boolean) => {
      try {
        console.log("Toggling cycle production:", { Lavorazione, cycleStart, isProduction });
        const result = await post(dataApi, "toggle-cycle-production", { Lavorazione, cycleStart, isProduction });
        console.log("Toggle result:", result);
        setReloadKey((key) => key + 1);
      } catch (err) {
        console.error("Toggle error:", err);
        throw err;
      }
    },
    [dataApi],
  );

  return { result, error, deleteJob, resetJob, editJob, toggleCycleProduction };
}
