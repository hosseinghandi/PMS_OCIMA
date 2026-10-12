import { useState, useEffect } from "react";
import type { MESDataFromMachine, MESDataToMachine } from "../types/types";

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function useMachine() {
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [ipAddress, setIpAddress] = useState<string>("192.168.1.91");
  const [machineData, setMachineData] = useState<MESDataFromMachine | null>(
    null,
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Handle connection request
  const connect = async (ip: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await window.machineApi.connect(ip, 48010);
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

  // Handle disconnection request
  const disconnect = async () => {
    try {
      const response = await window.machineApi.disconnect();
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

  // Handle writing MES parameters to the machine
  const writeJobData = async (data: MESDataToMachine) => {
    try {
      const response = await window.machineApi.writeData(data);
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

  // Background polling loop when connected
  useEffect(() => {
    if (!isConnected) return;

    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await window.machineApi.readData();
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
    setIpAddress,
    machineData,
    loading,
    error,
    connect,
    disconnect,
    writeJobData,
  };
}
