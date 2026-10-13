export interface MESDataFromMachine {
  pezziProdottiTot: string | number;
  pezziPlateau: string | number;
  stato: boolean;
  statoDeriva: boolean;
  allarme: number;
  inizioCiclo: boolean;
  fineCiclo: boolean;
}

export interface MESDataToMachine {
  numeroOrdine: string;
  commessa: string;
  quantitaRichiesta: string;
}

export interface MachineAPI {
  connect: (
    ip: string,
    port: number,
  ) => Promise<{ success: boolean; message?: string }>;
  disconnect: () => Promise<{ success: boolean; message?: string }>;
  readData: () => Promise<{
    success: boolean;
    data?: MESDataFromMachine;
    message?: string;
  }>;
  writeData: (
    data: MESDataToMachine,
  ) => Promise<{ success: boolean; message?: string }>;
}

declare global {
  interface Window {
    machineApi?: MachineAPI;
  }
}
