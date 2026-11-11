const fs = require("node:fs");
const path = require("node:path");

function isInside(candidate, parent) {
  const relative = path.relative(parent, candidate);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function overlaps(first, second) {
  return isInside(first, second) || isInside(second, first);
}

function resolvedPath(location) {
  const absolute = path.resolve(location);
  let existing = absolute;
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) throw new Error(`Percorso non disponibile: ${location}`);
    existing = parent;
  }
  return path.join(fs.realpathSync(existing), path.relative(existing, absolute));
}

function readBackupDirectory(dataDirectory) {
  const pointer = path.join(dataDirectory, "general", "backup-location.json");
  let contents;
  try {
    contents = fs.readFileSync(pointer, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const parsed = JSON.parse(contents);
  if (typeof parsed.directory !== "string" || !path.isAbsolute(parsed.directory)) {
    throw new Error(`Percorso backup non valido: ${pointer}`);
  }
  return parsed.directory;
}

function assertRegularTree(location) {
  const stat = fs.lstatSync(location);
  if (stat.isSymbolicLink()) throw new Error(`Collegamento non supportato nei dati: ${location}`);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(location)) assertRegularTree(path.join(location, name));
  } else if (!stat.isFile()) {
    throw new Error(`File non supportato nei dati: ${location}`);
  }
}

function removeExcept(location, protectedPaths) {
  if (protectedPaths.some((protectedPath) => isInside(location, protectedPath))) return;
  const stat = fs.lstatSync(location);
  if (stat.isSymbolicLink()) return;
  if (!stat.isDirectory()) {
    fs.unlinkSync(location);
    return;
  }
  for (const name of fs.readdirSync(location)) {
    removeExcept(path.join(location, name), protectedPaths);
  }
  if (fs.readdirSync(location).length === 0) fs.rmdirSync(location);
}

async function prepareUninstall({ userData, installDirectory, dialog }) {
  const root = resolvedPath(userData);
  const data = path.join(root, "data");
  const install = resolvedPath(installDirectory);
  const backupDirectory = readBackupDirectory(data);
  const protectedPaths = [path.join(root, "backup")];
  if (backupDirectory) {
    protectedPaths.push(path.resolve(backupDirectory), resolvedPath(backupDirectory));
  }
  for (const backup of protectedPaths) {
    if (isInside(root, backup) || overlaps(backup, install) || overlaps(backup, data)) {
      throw new Error(`La cartella backup si sovrappone ai dati o all'installazione: ${backup}`);
    }
  }

  if (fs.existsSync(data)) {
    assertRegularTree(data);
    const warning = await dialog.showMessageBox({
      type: "warning",
      title: "Disinstallazione PMS OCIMA",
      message: "I dati dell'app verranno eliminati.",
      detail: `Dati: ${data}\n\nScegli una cartella in cui salvarne una copia prima di continuare. Il backup esistente non verrà modificato.`,
      buttons: ["Scegli cartella", "Annulla"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (warning.response !== 0) return false;
    const picked = await dialog.showOpenDialog({
      title: "Seleziona la cartella per la copia dei dati",
      properties: ["openDirectory", "createDirectory"],
    });
    if (picked.canceled || !picked.filePaths[0]) return false;
    const destination = resolvedPath(picked.filePaths[0]);
    if ([root, install, ...protectedPaths].some((item) => overlaps(destination, item))) {
      throw new Error("Scegli una cartella separata dai dati dell'app, dall'installazione e dal backup.");
    }
    const copyDirectory = fs.mkdtempSync(path.join(destination, "PMS-OCIMA-dati-"));
    fs.cpSync(data, path.join(copyDirectory, "data"), { recursive: true, errorOnExist: true, force: false });
    const confirmation = await dialog.showMessageBox({
      type: "warning",
      title: "Conferma disinstallazione",
      message: "La copia dei dati è stata salvata.",
      detail: `Copia: ${copyDirectory}\n\nEliminare i dati dell'app e continuare la disinstallazione? Il backup esistente non verrà eliminato.`,
      buttons: ["Elimina e disinstalla", "Annulla"],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (confirmation.response !== 0) return false;
  }

  if (fs.existsSync(root)) removeExcept(root, protectedPaths);
  return true;
}

module.exports = { prepareUninstall };
