const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("path");
const { createServer } = require("./server.cjs");
const {
  OPCUAClient,
  AttributeIds,
  DataType,
  Variant,
  StatusCodes,
  MessageSecurityMode,
  SecurityPolicy,
} = require("node-opcua");

// Keep the controller tag names in one place so reads and writes target the same nodes.
const nodeIds = {
  pezziProdottiTot: "ns=2;s=Tags.PezziTot",
  pezziPlateau: "ns=2;s=Tags.PezziPlateau",
  stato: "ns=2;s=Tags.Stato",
  statoDeriva: "ns=2;s=Tags.StatoDeriva",
  allarme: "ns=2;s=Tags.Allarme",
  inizioCiclo: "ns=2;s=Tags.InizioCiclo",
  fineCiclo: "ns=2;s=Tags.FineCiclo",
  numeroOrdine: "ns=2;s=Tags.NumeroOrdine",
  commessa: "ns=2;s=Tags.Commessa",
  quantitaRichiesta: "ns=2;s=Tags.QtaRichiesta",
};

const writeFields = ["numeroOrdine", "commessa", "quantitaRichiesta"];
// These fields are text in the MES form and must be written using the matching OPC UA type.
const writeDataTypes = {
  numeroOrdine: DataType.String,
  commessa: DataType.String,
  quantitaRichiesta: DataType.String,
};

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function statusMessage(statusCode) {
  return statusCode?.toString?.() || "Unknown OPC UA status";
}

function toBoolean(value, field) {
  if (typeof value === "boolean") return value;
  if (value === 0 || value === 1) return value === 1;
  throw new Error(`${field} must contain a Boolean or 0/1 value.`);
}

function dataTypeName(dataType) {
  return DataType[dataType] || `unknown (${dataType})`;
}

class OPCUAMachineService {
  constructor() {
    this.client = null;
    this.session = null;
  }

  async disconnect() {
    // Clear references first so a failed close cannot leave the service appearing connected.
    const session = this.session;
    const client = this.client;
    this.session = null;
    this.client = null;

    let closeError = null;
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
        if (!closeError) closeError = error;
      }
    }
    if (closeError) throw closeError;
  }

  async connect(ipAddress, port = 48010) {
    if (typeof ipAddress !== "string" || !ipAddress.trim()) {
      return { success: false, message: "Enter the machine IP address." };
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { success: false, message: "Enter a valid OPC UA port." };
    }

    // Always release an earlier session before opening a new machine connection.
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
      const session = await client.createSession();
      this.client = client;
      this.session = session;
      return { success: true };
    } catch (error) {
      try {
        await client.disconnect();
      } catch (cleanupError) {
        console.warn(
          "Error cleaning up failed OPC UA connection:",
          cleanupError,
        );
      }
      console.error("OPC UA connection failed:", error);
      return { success: false, message: errorMessage(error) };
    }
  }

  async readData() {
    if (!this.session) {
      return { success: false, message: "Not connected to the machine." };
    }

    // Read status tags together to keep each displayed machine snapshot consistent.
    const fields = [
      "pezziProdottiTot",
      "pezziPlateau",
      "stato",
      "statoDeriva",
      "allarme",
      "inizioCiclo",
      "fineCiclo",
    ];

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
          .map(
            ({ result, field }) =>
              `${field}: ${statusMessage(result.statusCode)}`,
          )
          .join("; ");
        return { success: false, message: `OPC UA read failed — ${details}` };
      }

      const values = results.map((result) => result.value?.value);
      if (values.some((value) => value === null || value === undefined)) {
        return {
          success: false,
          message: "The OPC UA server returned an empty value.",
        };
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

  async writeData(data) {
    if (!this.session) {
      return { success: false, message: "Not connected to the machine." };
    }
    if (!data || writeFields.some((field) => typeof data[field] !== "string")) {
      return { success: false, message: "Invalid job parameter data." };
    }

    try {
      // Confirm the server's tag types before sending values, avoiding invalid OPC UA writes.
      const nodes = await this.session.read(
        writeFields.map((field) => ({
          nodeId: nodeIds[field],
          attributeId: AttributeIds.Value,
        })),
      );
      const badNode = nodes.find(
        (node) => node.statusCode !== StatusCodes.Good,
      );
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
            value: data[field],
          }),
        },
      }));
      const statuses = await this.session.write(writes);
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

const machineService = new OPCUAMachineService();
let mainWindow;
let machineServer;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: path.join(app.getAppPath(), "dist", "app-icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devServerUrl =
    process.env.VITE_DEV_SERVER_URL || "http://127.0.0.1:3010";
  // Development uses Vite's live server; packaged builds load the bundled renderer.
  if (app.isPackaged) {
    mainWindow.loadURL("http://127.0.0.1:3010");
  } else {
    mainWindow.loadURL(devServerUrl);
  }
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  machineServer = createServer({
    appPath: app.getAppPath(),
    host: "0.0.0.0",
    machineService,
    port: app.isPackaged ? 3010 : Number(process.env.MACHINE_API_PORT) || 3011,
  });
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error) => {
  console.error("Could not start the application server:", error);
  dialog.showErrorBox(
    "Delta Mini 15D Interface",
    `Could not start the application server on port 3010.\n\n${errorMessage(error)}`,
  );
  app.quit();
});

// Close the OPC UA session when the desktop app is exiting.
app.on("before-quit", () => {
  machineServer?.close();
  void machineService.disconnect().catch((error) => {
    console.error("Error disconnecting OPC UA during shutdown:", error);
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("machine:connect", (_, ip, port) =>
  machineService.connect(ip, port),
);
ipcMain.handle("machine:disconnect", async () => {
  try {
    await machineService.disconnect();
    return { success: true };
  } catch (error) {
    return { success: false, message: errorMessage(error) };
  }
});
ipcMain.handle("machine:read", () => machineService.readData());
ipcMain.handle("machine:write", (_, data) => machineService.writeData(data));
