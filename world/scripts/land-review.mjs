import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const world = path.resolve(here, "..");
const repo = path.resolve(world, "..");
const round = process.argv[2] ?? "round1";
const dest = path.join(repo, "shots", "land", round);
fs.mkdirSync(dest, { recursive: true });

const places = [
  "whispering-woods",
  "mirror-lake",
  "driftwood-beach",
  "stonebrook-ruins",
  "windmill-hill",
  "old-harbour",
  "observatory-peak",
  "crystal-caves",
  "market-town",
  "meadow-farm",
  "the-marsh",
  "pine-ridge",
];

const port = 5202;
const vite = spawn(path.join(repo, "node_modules", ".bin", "vite"), ["--port", String(port), "--strictPort"], {
  cwd: world,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/land-check.html`);
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Vite did not start");
}

try {
  await waitForServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${port}/land-check.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  for (const id of places) {
    for (const period of ["dawn", "noon", "dusk"]) {
      await page.evaluate(({ id, period }) => window.__shot(id, period), { id, period });
      await page.screenshot({ path: path.join(dest, `${id}-${period}.png`) });
    }
  }
  await page.evaluate(() => window.__map());
  await page.screenshot({ path: path.join(dest, "world-map.png") });
  await page.evaluate(() => window.__journey());
  await page.screenshot({ path: path.join(dest, "journey-mirror-lake.png") });
  await browser.close();
  console.log(`Wrote land shots to ${dest}`);
} finally {
  vite.kill("SIGTERM");
}
