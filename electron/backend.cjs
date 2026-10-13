const path = require("path");
const { OPCUAMachineService } = require("./machine-service.cjs");
const { createServer } = require("./server.cjs");

const machineService = new OPCUAMachineService();
const server = createServer({
  appPath: path.join(__dirname, ".."),
  host: "0.0.0.0",
  machineService,
  port: 3010,
});

function shutdown() {
  server.close();
  void machineService.disconnect().catch((error) => {
    console.error("Error disconnecting from the machine:", error);
    process.exitCode = 1;
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
