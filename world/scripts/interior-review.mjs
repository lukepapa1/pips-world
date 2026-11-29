import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const world = path.resolve(here, "..");
const repo = path.resolve(world, "..");
const round = process.argv[2] ?? "before";
const dest = path.join(repo, "shots", "buildings", "interiors", round);
fs.mkdirSync(dest, { recursive: true });

const port = 5201;
const vite = spawn(path.join(repo, "node_modules", ".bin", "vite"), ["--port", String(port), "--strictPort"], {
  cwd: world,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/building-check.html`);
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Vite did not start");
}

const buildings = ["home", "library", "studio", "gallery", "mailbox", "workshop", "barn"];

try {
  await waitForServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${port}/building-check.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  for (const name of buildings) {
    for (const angle of [0, 1, 2]) {
      await page.evaluate(({ name, angle }) => window.__pretty(name, "in", angle), { name, angle });
      await page.screenshot({ path: path.join(dest, `${name}-day-${angle}.png`) });
      await page.evaluate(({ name, angle }) => window.__pretty(name, "night-in", angle), { name, angle });
      await page.screenshot({ path: path.join(dest, `${name}-night-${angle}.png`) });
    }
  }
  await browser.close();
  console.log(`Wrote interior shots to ${dest}`);
} finally {
  vite.kill("SIGTERM");
}
