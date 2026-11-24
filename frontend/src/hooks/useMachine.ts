import { useState, useEffect } from "react";
import type { MESDataFromMachine, MESDataToMachine } from "../types/types";

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

async function callRemoteApi<T>(machineApi: string, endpoint: string, body: object = {}): Promise<T> {
  const response = await fetch(`/api/${machineApi}/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = (await response.json()) as T & { message?: string };

  if (!response.ok) {
    throw new Error(result.message || "Network request failed.");
  }
  return result;
}

export function useMachine(machineApi: string, defaultIp: string, defaultPort: number) {
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [ipAddress, setIpAddress] = useState<string>(defaultIp);
  const [portNumber, setPortNumber] = useState<number>(defaultPort);
  const [machineData, setMachineData] = useState<MESDataFromMachine | null>(
    null,
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [reconnecting, setReconnecting] = useState<boolean>(false);
  const [backendOffline, setBackendOffline] = useState<boolean>(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [unassignedRunning, setUnassignedRunning] = useState(false);

  // Mirror the backend's real link state (it auto-connects and auto-retries on its own),
  // and restore the saved IP/port only once, on the first response.
  useEffect(() => {
    let cancelled = false;
    let first = true;
    let timeout: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const status = await callRemoteApi<{
          connected: boolean;
          reconnecting: boolean;
          ip: string | null;
          port: number | null;
          lastError: string | null;
          syncError?: string | null;
          unassignedRunning: boolean;
        }>(machineApi, "status");
        if (cancelled) return;
        if (first) {
          if (status.ip) setIpAddress(status.ip);
          if (status.port) setPortNumber(status.port);
          first = false;
        }
        setBackendOffline(false);
        setIsConnected(status.connected);
        setReconnecting(status.reconnecting);
        setUnassignedRunning(status.connected && status.unassignedRunning);
        setStatusError(status.connected ? null : status.lastError);
        setSyncError(status.connected ? status.syncError ?? null : null);
      } catch {
        if (cancelled) return;
        setBackendOffline(true);
        setIsConnected(false);
        setReconnecting(false);
        setUnassignedRunning(false);
        setSyncError(null);
      } finally {
        if (!cancelled) timeout = setTimeout(refresh, 2000);
      }
    };
    void refresh();
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [machineApi]);

  // Connect using the current port and reset displayed values after a successful session.
  const connect = async (ip: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await callRemoteApi<{
        success: boolean;
        message?: string;
      }>(machineApi, "connect", { ip, port: portNumber });
      if (response.success) {
        setIsConnected(true);
        setMachineData(null);
      } else {
        setIsConnected(false);
        setError(response.message || "Connection failed");
      }
    } catch (err: unknown) {
      setIsConnected(false);
      setError(getErrorMessage(err, "Unexpected connection error"));
    } finally {
      setLoading(false);
    }
  };

  // Disconnect and clear the last machine snapshot when the session closes.
  const disconnect = async () => {
    try {
      const response = await callRemoteApi<{
        success: boolean;
        message?: string;
      }>(machineApi, "disconnect");
      if (!response.success) {
        setError(response.message || "Error disconnecting");
        return;
      }
      setIsConnected(false);
      setMachineData(null);
      setError(null);
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Error disconnecting"));
    }
  };

  // Send the MES job fields through the preload API and surface failures in the UI.
  const writeJobData = async (data: MESDataToMachine) => {
    try {
      const response = await callRemoteApi<{
        success: boolean;
        message?: string;
      }>(machineApi, "write", data);
      if (!response.success) {
        setError(response.message || "Write error");
      } else {
        setError(null);
      }
      return response;
    } catch (err: unknown) {
      const message = getErrorMessage(err, "Write error");
      setError(message);
      return { success: false, message };
    }
  };

  // Poll while connected; the cancellation flag prevents stale async responses updating state.
  useEffect(() => {
    if (!isConnected) return;

    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await callRemoteApi<{
          success: boolean;
          data?: MESDataFromMachine;
          message?: string;
        }>(machineApi, "read");
        if (cancelled) return;
        if (response.success && response.data) {
          setMachineData(response.data);
          setError(null);
        } else if (response.message) {
          setError(response.message);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(getErrorMessage(err, "Machine read failed"));
        }
      } finally {
        // Schedule the next read only after the current request finishes.
        if (!cancelled) timeout = setTimeout(poll, 1000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [isConnected, machineApi]);

  return {
    isConnected,
    ipAddress,
    portNumber,
    setIpAddress,
    setPortNumber,
    machineData,
    loading,
    error,
    reconnecting,
    backendOffline,
    statusError,
    syncError,
    unassignedRunning,
    connect,
    disconnect,
    writeJobData,
  };
}
