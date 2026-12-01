import fs from "node:fs";
import path from "node:path";
import { authRequired } from "./auth.js";
import { startChatWatch, stopChatWatch } from "./chat.js";
import { rebuildThumbnails } from "./creations.js";
import { closeDatabase, databasePath, getSetting, openDatabase, setSetting } from "./db.js";
import { applyOwnerTimezone } from "./clock.js";
import { loadRuntimeConfig } from "./runtimeConfig.js";
import { demoMode, ensureDataDirs, loadEnv, memoryDir, publishedDir, repoRoot, serverPidFile, worldDistDir } from "./env.js";
import { noteNewProjects, startQuietWatch, stopQuietWatch } from "./alerts.js";
import { stopAcceptingTicks, waitForTickToFinish } from "./loop.js";
import { startScheduler, stopScheduler } from "./schedule.js";
import { startServer } from "./server.js";
import { startSeasonClock, stopSeasonClock } from "./season.js";
import { startSimulator, stopSimulator } from "./simulator.js";
import { readMemory, writeMemory } from "./memory.js";
import { readIdentitySeed } from "./reset.js";
import { initTickFromDb } from "./tickState.js";
import { startTraitsClock, stopTraitsClock } from "./traits.js";

loadEnv(path.join(repoRoot(), ".env"));
applyOwnerTimezone();
loadRuntimeConfig();

if (process.env.NODE_ENV === "production" && !authRequired()) {
  console.error("OWNER_PASSWORD is missing or shorter than 8 characters. Refusing to start.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production" && !fs.existsSync(path.join(worldDistDir(), "index.html"))) {
  console.error("The world build is missing. Run npm run build before npm start.");
  process.exit(1);
}

ensureDataDirs();
if (!readMemory("identity.md").trim()) {
  writeMemory("identity.md", readIdentitySeed());
  console.log("Identity file was empty. Wrote the starting line.");
}
openDatabase();
if (!getSetting("arrived_at") && readMemory("identity.md").trim() === readIdentitySeed().trim()) {
  setSetting("arrived_at", new Date().toISOString());
  console.log("Arrival marked. The first notes stay with the village.");
}
fs.writeFileSync(serverPidFile(), `${process.pid}\n`);
rebuildThumbnails();
initTickFromDb();
console.log(`Database ${databasePath()}`);
console.log(`Memory ${memoryDir()}`);
console.log(`Published ${publishedDir()}`);
if (authRequired()) console.log("Owner login is on.");
else console.log("OWNER_PASSWORD is not set. Login is off.");

if (demoMode()) startSimulator();
else startScheduler();
startSeasonClock();
startTraitsClock();
startChatWatch();
void noteNewProjects();
startQuietWatch();
const server = startServer();

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal}: finishing the current tick.`);
  stopAcceptingTicks();
  stopScheduler();
  stopSimulator();
  stopChatWatch();
  stopSeasonClock();
  stopTraitsClock();
  stopQuietWatch();
  await waitForTickToFinish();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    setTimeout(resolve, 10_000);
  });
  closeDatabase();
  fs.rmSync(serverPidFile(), { force: true });
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
