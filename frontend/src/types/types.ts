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
