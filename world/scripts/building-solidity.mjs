import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const world = path.resolve(here, "..");
const repo = path.resolve(world, "..");
const shots = path.join(repo, "shots", "buildings", "review");
const sequence = path.join(repo, "shots", "buildings", "sequence");
fs.mkdirSync(shots, { recursive: true });
fs.mkdirSync(sequence, { recursive: true });

const port = 5199;
const vite = spawn(path.join(repo, "node_modules", ".bin", "vite"), ["--port", String(port), "--strictPort"], {
  cwd: world,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer() {
  const deadline = Date.now() + 20000;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/building-check.html`);
      if (response.ok) return;
      last = String(response.status);
    } catch (error) {
      last = error instanceof Error ? error.message : "waiting";
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Vite did not start (${last})`);
}

const buildings = ["home", "library", "studio", "gallery", "mailbox", "workshop", "barn"];

try {
  await waitForServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${port}/building-check.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const report = await page.evaluate(() => window.__report);
  for (const name of buildings) {
    await page.evaluate((id) => window.__pretty(id, "out", 1, 1), name);
    await page.screenshot({ path: path.join(shots, `${name}-out.png`) });
    await page.evaluate((id) => window.__pretty(id, "in", 0), name);
    await page.screenshot({ path: path.join(shots, `${name}-in.png`) });
    await page.evaluate((id) => window.__pretty(id, "night", 1, 0), name);
    await page.screenshot({ path: path.join(shots, `${name}-night.png`) });
    for (let yaw = 0; yaw < 8; yaw += 1) {
      for (let elev = 0; elev < 2; elev += 1) {
        await page.evaluate(({ id, yaw, elev }) => window.__pretty(id, "out", yaw, elev), { id: name, yaw, elev });
        await page.screenshot({ path: path.join(shots, `${name}-yaw${yaw}-elev${elev}.png`) });
      }
    }
    for (let index = 0; index < 4; index += 1) {
      await page.evaluate(({ id, index }) => window.__pretty(id, "in", index), { id: name, index });
      await page.screenshot({ path: path.join(shots, `${name}-in${index}.png`) });
    }
  }

  const village = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await village.goto(`http://127.0.0.1:${port}/?shot=1`, { waitUntil: "domcontentloaded" });
  await village.waitForFunction(() => window.__pipShot, null, { timeout: 20000 });
  await village.waitForTimeout(400);
  const order = ["home", "library", "workshop", "gallery", "mailbox"];
  for (const id of order) {
    await village.evaluate((building) => window.__pipShot.showBuilding(building, "noon", "out"), id);
    await village.waitForTimeout(80);
    await village.screenshot({ path: path.join(shots, `village-${id}-out.png`) });
    await village.evaluate((building) => window.__pipShot.showBuilding(building, "noon", "in"), id);
    await village.waitForTimeout(80);
    await village.screenshot({ path: path.join(shots, `village-${id}-in.png`) });
    await village.evaluate((building) => window.__pipShot.showBuilding(building, "night", "out"), id);
    await village.waitForTimeout(80);
    await village.screenshot({ path: path.join(shots, `village-${id}-night.png`) });
  }
  await village.evaluate(() => window.__pipShot.showDesigned("noon", "out"));
  await village.waitForTimeout(80);
  await village.screenshot({ path: path.join(shots, "village-barn-out.png") });
  await village.evaluate(() => window.__pipShot.showDesigned("noon", "in"));
  await village.waitForTimeout(80);
  await village.screenshot({ path: path.join(shots, "village-barn-in.png") });
  await village.close();

  const walk = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await walk.goto(`http://127.0.0.1:${port}/?shot=1`, { waitUntil: "domcontentloaded" });
  await walk.waitForFunction(() => window.__pipShot, null, { timeout: 20000 });
  await walk.waitForTimeout(400);
  await walk.evaluate(() => window.__pipShot.showBuilding("home", "noon", "out"));
  await walk.waitForTimeout(80);
  await walk.screenshot({ path: path.join(sequence, "1-outside.png") });
  await walk.evaluate(() => {
    window.__pipShot.enter("home");
    window.__pipShot.sample(0.34);
  });
  await walk.screenshot({ path: path.join(sequence, "2-gliding.png") });
  await walk.evaluate(() => window.__pipShot.sample(1));
  await walk.screenshot({ path: path.join(sequence, "3-inside.png") });
  await walk.evaluate(() => window.__pipShot.orbit(1.15));
  await walk.screenshot({ path: path.join(sequence, "4-rotated.png") });
  await walk.evaluate(() => {
    window.__pipShot.leave();
    window.__pipShot.sample(0.4);
  });
  await walk.screenshot({ path: path.join(sequence, "5-leaving.png") });
  await walk.evaluate(() => window.__pipShot.sample(1));
  await walk.screenshot({ path: path.join(sequence, "6-left.png") });
  await browser.close();

  const failPath = path.join(shots, "failures.json");
  fs.writeFileSync(failPath, JSON.stringify(report, null, 2));
  if (report.failures.length > 0) {
    console.error(report.failures.slice(0, 40).join("\n"));
    console.error(`${report.failures.length} building checks failed`);
    process.exitCode = 1;
  } else {
    console.log("Building solidity checks passed");
  }
} finally {
  vite.kill("SIGTERM");
}
