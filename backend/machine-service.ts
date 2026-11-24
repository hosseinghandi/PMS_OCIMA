import {
  OPCUAClient,
  AttributeIds,
  DataType,
  Variant,
  StatusCodes,
  MessageSecurityMode,
  SecurityPolicy,
} from "node-opcua";

type MESDataFromMachine = {
  pezziProdottiTot: string | number;
  pezziPlateau: string | number;
  stato: boolean;
  statoDeriva: boolean;
  allarme: number;
  inizioCiclo: boolean;
  fineCiclo: boolean;
};

type MESDataToMachine = {
  numeroOrdine: string;
  Lavorazione: string;
  quantita: string;
};

const nodeIds = {
  pezziProdottiTot: "ns=2;s=Tags.PezziTot",
  pezziPlateau: "ns=2;s=Tags.PezziPlateau",
  stato: "ns=2;s=Tags.Stato",
  statoDeriva: "ns=2;s=Tags.StatoDeriva",
  allarme: "ns=2;s=Tags.Allarme",
  inizioCiclo: "ns=2;s=Tags.InizioCiclo",
  fineCiclo: "ns=2;s=Tags.FineCiclo",
  numeroOrdine: "ns=2;s=Tags.NumeroOrdine",
  Lavorazione: "ns=2;s=Tags.Commessa",
  quantita: "ns=2;s=Tags.QtaRichiesta",
} as const;

const writeFields = [
  "numeroOrdine",
  "Lavorazione",
  "quantita",
] as const;
type WriteField = (typeof writeFields)[number];
type Client = ReturnType<typeof OPCUAClient.create>;
type Session = import("node-opcua-client").ClientSession;

const writeDataTypes: Record<WriteField, DataType> = {
  numeroOrdine: DataType.String,
  Lavorazione: DataType.String,
  quantita: DataType.String,
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function statusMessage(statusCode: { toString(): string } | undefined): string {
  return statusCode?.toString() || "Unknown OPC UA status";
}

function toBoolean(value: unknown, field: string): boolean {
  if (typeof value === "boolean") return value;
  if (value === 0 || value === 1) return value === 1;
  throw new Error(`${field} must contain a Boolean or 0/1 value.`);
}

function dataTypeName(dataType: number | undefined): string {
  return dataType === undefined
    ? "unknown"
    : DataType[dataType] || `unknown (${dataType})`;
}

export class OPCUAMachineService {
  private client: Client | null = null;
  private session: Session | null = null;

  get isConnected(): boolean {
    return this.session !== null;
  }

  async disconnect(): Promise<void> {
    // Clear references before closing so a failed close cannot leave a stale connection.
    const session = this.session;
    const client = this.client;
    this.session = null;
    this.client = null;

    let closeError: unknown;
    if (session) {
      try {
        await session.close();
      } catch (error) {
        closeError = error;
      }
    }
    if (client) {
      try {
        await client.disconnect();
      } catch (error) {
        closeError ??= error;
      }
    }
    if (closeError) throw closeError;
  }

  async connect(
    ipAddress: unknown,
    port: unknown = 48010,
  ): Promise<{ success: boolean; message?: string }> {
    if (typeof ipAddress !== "string" || !ipAddress.trim()) {
      return { success: false, message: "Enter the machine IP address." };
    }
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
      return { success: false, message: "Enter a valid OPC UA port." };
    }

    try {
      await this.disconnect();
    } catch (error) {
      console.warn("Error closing the previous OPC UA connection:", error);
    }

    const client = OPCUAClient.create({
      endpointMustExist: false,
      securityMode: MessageSecurityMode.None,
      securityPolicy: SecurityPolicy.None,
      connectionStrategy: { maxRetry: 1, initialDelay: 1000, maxDelay: 2000 },
      requestedSessionTimeout: 30000,
      keepSessionAlive: true,
    });

    try {
      await client.connect(`opc.tcp://${ipAddress.trim()}:${port}`);
      this.session = await client.createSession();
      this.client = client;
      return { success: true };
    } catch (error) {
      try {
        await client.disconnect();
      } catch (cleanupError) {
        console.warn("Error cleaning up failed OPC UA connection:", cleanupError);
      }
      console.error("OPC UA connection failed:", error);
      return { success: false, message: errorMessage(error) };
    }
  }

  async readData(): Promise<{
    success: boolean;
    data?: MESDataFromMachine;
    message?: string;
  }> {
    if (!this.session) {
      return { success: false, message: "Not connected to the machine." };
    }

    const fields = [
      "pezziProdottiTot",
      "pezziPlateau",
      "stato",
      "statoDeriva",
      "allarme",
      "inizioCiclo",
      "fineCiclo",
    ] as const;

    try {
      const results = await this.session.read(
        fields.map((field) => ({
          nodeId: nodeIds[field],
          attributeId: AttributeIds.Value,
        })),
      );
      const invalid = results
        .map((result, index) => ({ result, field: fields[index] }))
        .filter(({ result }) => result.statusCode !== StatusCodes.Good);

      if (invalid.length) {
        const details = invalid
          .map(({ result, field }) => `${field}: ${statusMessage(result.statusCode)}`)
          .join("; ");
        return { success: false, message: `OPC UA read failed — ${details}` };
      }

      const values = results.map((result) => result.value?.value);
      if (values.some((value) => value === null || value === undefined)) {
        return { success: false, message: "The OPC UA server returned an empty value." };
      }

      const total = values[0];
      const plateau = values[1];
      const alarm = Number(values[4]);
      if (
        (typeof total !== "string" && typeof total !== "number") ||
        (typeof plateau !== "string" && typeof plateau !== "number") ||
        !Number.isFinite(alarm)
      ) {
        return {
          success: false,
          message: "The OPC UA server returned an unexpected value type.",
        };
      }

      return {
        success: true,
        data: {
          pezziProdottiTot: total,
          pezziPlateau: plateau,
          stato: toBoolean(values[2], "stato"),
          statoDeriva: toBoolean(values[3], "statoDeriva"),
          allarme: alarm,
          inizioCiclo: toBoolean(values[5], "inizioCiclo"),
          fineCiclo: toBoolean(values[6], "fineCiclo"),
        },
      };
    } catch (error) {
      console.error("OPC UA read failed:", error);
      return { success: false, message: errorMessage(error) };
    }
  }

  async readJob(): Promise<{ success: true; data: MESDataToMachine } | { success: false; message: string }> {
    if (!this.session) return { success: false, message: "Macchina non collegata." };
    try {
      const results = await this.session.read(
        writeFields.map((field) => ({
          nodeId: nodeIds[field],
          attributeId: AttributeIds.Value,
        })),
      );
      if (results.length !== writeFields.length) return { success: false, message: "Risposta PLC incompleta durante la lettura dei parametri." };
      for (const [index, result] of results.entries()) {
        if (result.statusCode !== StatusCodes.Good || result.value?.dataType !== DataType.String || typeof result.value.value !== "string") {
          return { success: false, message: `Lettura ${writeFields[index]} non valida: ${statusMessage(result.statusCode)}, tipo ${dataTypeName(result.value?.dataType)}.` };
        }
      }
      const [numeroOrdine, Lavorazione, quantita] = results.map((result) => String(result.value.value));
      return { success: true, data: { numeroOrdine, Lavorazione, quantita } };
    } catch (error) {
      return { success: false, message: `Lettura parametri PLC fallita: ${errorMessage(error)}` };
    }
  }

  async writeData(
    data: unknown,
  ): Promise<{ success: boolean; message?: string }> {
    if (!this.session) {
      return { success: false, message: "Not connected to the machine." };
    }
    if (
      !data ||
      typeof data !== "object" ||
      writeFields.some(
        (field) =>
          typeof (data as Partial<MESDataToMachine>)[field] !== "string",
      )
    ) {
      return { success: false, message: "Invalid job parameter data." };
    }
    const jobData = data as MESDataToMachine;

    try {
      // Verify the server's tag types before writing values to the machine.
      const nodes = await this.session.read(
        writeFields.map((field) => ({
          nodeId: nodeIds[field],
          attributeId: AttributeIds.Value,
        })),
      );
      if (nodes.length !== writeFields.length) {
        return { success: false, message: "Risposta PLC incompleta durante il controllo dei parametri." };
      }
      const badNode = nodes.find((node) => node.statusCode !== StatusCodes.Good);
      if (badNode) {
        const index = nodes.indexOf(badNode);
        return {
          success: false,
          message: `Cannot inspect ${writeFields[index]}: ${statusMessage(badNode.statusCode)}`,
        };
      }

      const typeMismatch = nodes
        .map((node, index) => ({
          field: writeFields[index],
          actual: node.value?.dataType,
          expected: writeDataTypes[writeFields[index]],
        }))
        .find(({ actual, expected }) => actual !== expected);
      if (typeMismatch) {
        return {
          success: false,
          message: `Cannot write ${typeMismatch.field}: server reports ${dataTypeName(typeMismatch.actual)}, but the machine tag table specifies ${dataTypeName(typeMismatch.expected)}.`,
        };
      }

      const writes = writeFields.map((field) => ({
        nodeId: nodeIds[field],
        attributeId: AttributeIds.Value,
        value: {
          value: new Variant({
            dataType: writeDataTypes[field],
            value: jobData[field],
          }),
        },
      }));
      const statuses = await this.session.write(writes);
      if (statuses.length !== writeFields.length) {
        return { success: false, message: "Risposta PLC incompleta durante la scrittura dei parametri." };
      }
      const failed = statuses
        .map((status, index) => ({ status, field: writeFields[index] }))
        .filter(({ status }) => status !== StatusCodes.Good);
      if (failed.length) {
        return {
          success: false,
          message: failed
            .map(({ status, field }) => `${field}: ${statusMessage(status)}`)
            .join("; "),
        };
      }
      return { success: true };
    } catch (error) {
      console.error("OPC UA write failed:", error);
      return { success: false, message: errorMessage(error) };
    }
  }
}
