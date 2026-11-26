import { useCallback, useEffect, useState } from "react";
import type { JobsResult, JobSummary } from "../types/types";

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
export function useExcessCount(dataApi: string): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const body = await post<JobsResult>(dataApi, "jobs", {});
        if (!cancelled) setCount(body.jobs.filter((job) => isExcess(job)).length);
      } catch {
        /* backend not reachable: keep the last value */
      }
    };
    void load();
    const interval = window.setInterval(() => void load(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [dataApi]);
  return count;
}

export function isExcess(job: JobSummary): boolean {
  const target = parseInt(String(job.qtaRichiesta), 10);
  return target > 0 && job.qtaProdotta > target;
}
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
      await post(dataApi, "toggle-cycle-production", { Lavorazione, cycleStart, isProduction });
      setReloadKey((key) => key + 1);
    },
    [dataApi],
  );

  const setPreparationThreshold = useCallback(
    async (Lavorazione: string, preparationThresholdMinutes: number, enabled: boolean) => {
      await post(dataApi, "set-preparation-threshold", { Lavorazione, preparationThresholdMinutes, enabled });
      setReloadKey((key) => key + 1);
    },
    [dataApi],
  );

  const applyCycleMerges = useCallback(async (Lavorazione: string, removed: number[][], added: number[][], password: string) => {
    await post(dataApi, "apply-cycle-merges", { Lavorazione, removed, added, password });
    setReloadKey((key) => key + 1);
  }, [dataApi]);

  const setQueueOrder = useCallback(
    async (order: string[]) => {
      await post(dataApi, "set-queue-order", { order });
      setReloadKey((key) => key + 1);
    },
    [dataApi],
  );

  const resetQueueOrder = useCallback(async () => {
    await post(dataApi, "reset-queue-order", {});
    setReloadKey((key) => key + 1);
  }, [dataApi]);

  const setPreparation = useCallback(
    async (names: string[], target: string) => {
      await post(dataApi, "set-preparation", { names, target });
      setReloadKey((key) => key + 1);
    },
    [dataApi],
  );

  return { result, error, deleteJob, resetJob, editJob, toggleCycleProduction, setPreparationThreshold, applyCycleMerges, setQueueOrder, resetQueueOrder, setPreparation };
}
