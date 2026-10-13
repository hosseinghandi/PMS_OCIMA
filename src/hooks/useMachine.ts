import { useState, useEffect } from "react";
import type { MESDataFromMachine, MESDataToMachine } from "../types/types";

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

async function callRemoteApi<T>(endpoint: string, body: object = {}): Promise<T> {
  const response = await fetch(`/api/machine/${endpoint}`, {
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

export function useMachine() {
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [ipAddress, setIpAddress] = useState<string>("192.168.1.91");
  const [portNumber, setPortNumber] = useState<number>(48010);
  const [machineData, setMachineData] = useState<MESDataFromMachine | null>(
    null,
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Connect using the current port and reset displayed values after a successful session.
  const connect = async (ip: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = window.machineApi
        ? await window.machineApi.connect(ip, portNumber)
        : await callRemoteApi<{ success: boolean; message?: string }>(
            "connect",
            { ip, port: portNumber },
          );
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
      const response = window.machineApi
        ? await window.machineApi.disconnect()
        : await callRemoteApi<{ success: boolean; message?: string }>(
            "disconnect",
          );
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
      const response = window.machineApi
        ? await window.machineApi.writeData(data)
        : await callRemoteApi<{ success: boolean; message?: string }>(
            "write",
            data,
          );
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
        const response = window.machineApi
          ? await window.machineApi.readData()
          : await callRemoteApi<{
              success: boolean;
              data?: MESDataFromMachine;
              message?: string;
            }>("read");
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
  }, [isConnected]);

  return {
    isConnected,
    ipAddress,
    portNumber,
    setIpAddress,
    setPortNumber,
    machineData,
    loading,
    error,
    connect,
    disconnect,
    writeJobData,
  };
}
