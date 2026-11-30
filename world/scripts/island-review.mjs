import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const world = path.resolve(here, "..");
const repo = path.resolve(world, "..");
const dest = path.join(repo, "shots", "island");
fs.mkdirSync(dest, { recursive: true });

const port = 5203;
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
  const angles = [0.2, 2.2, 4.2];
  for (const period of ["dawn", "noon", "dusk"]) {
    for (const [index, angle] of angles.entries()) {
      await page.evaluate(({ period, angle }) => window.__island(period, angle), { period, angle });
      await page.screenshot({ path: path.join(dest, `island-${period}-${index + 1}.png`) });
    }
  }
  await page.evaluate(() => window.__coast());
  await page.screenshot({ path: path.join(dest, "coast-dock.png") });
  await page.evaluate(() => window.__blend());
  await page.screenshot({ path: path.join(dest, "village-blend.png") });
  await page.evaluate(() => window.__builds());
  await page.screenshot({ path: path.join(dest, "building-area.png") });
  await page.evaluate(() => window.__leaving());
  await page.screenshot({ path: path.join(dest, "leaving.png") });
  await page.evaluate(() => window.__away());
  await page.screenshot({ path: path.join(dest, "away.png") });
  await page.evaluate(() => window.__return());
  await page.screenshot({ path: path.join(dest, "return.png") });
  await page.evaluate(() => window.__map());
  await page.screenshot({ path: path.join(dest, "island-map.png") });
  await page.evaluate(() => window.__cards("diary"));
  await page.screenshot({ path: path.join(dest, "postcard-diary.png") });
  await page.evaluate(() => window.__cards("gallery"));
  await page.screenshot({ path: path.join(dest, "postcard-gallery.png") });
  await browser.close();
  console.log(`Wrote island shots to ${dest}`);
} finally {
  vite.kill("SIGTERM");
}
