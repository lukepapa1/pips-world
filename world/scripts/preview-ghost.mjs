import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const world = path.resolve(here, "..");
const repo = path.resolve(world, "..");
const dest = path.join(repo, "shots", "previews");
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
      const response = await fetch(`http://127.0.0.1:${port}/preview-check.html`);
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Vite did not start");
}

function readShape(data, width, height) {
  const solid = new Uint8Array(width * height);
  let solidCount = 0;
  let partial = 0;
  for (let index = 0; index < width * height; index += 1) {
    const alpha = data[index * 4 + 3];
    if (alpha > 170) {
      solid[index] = 1;
      solidCount += 1;
    } else if (alpha > 24) partial += 1;
  }
  const seen = new Uint8Array(width * height);
  let parts = 0;
  const stack = [];
  for (let start = 0; start < solid.length; start += 1) {
    if (!solid[start] || seen[start]) continue;
    let count = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const index = stack.pop();
      count += 1;
      const x = index % width;
      const y = (index - x) / width;
      const next = [
        x > 0 ? index - 1 : -1,
        x + 1 < width ? index + 1 : -1,
        y > 0 ? index - width : -1,
        y + 1 < height ? index + width : -1,
      ];
      for (const neighbor of next) {
        if (neighbor < 0 || !solid[neighbor] || seen[neighbor]) continue;
        seen[neighbor] = 1;
        stack.push(neighbor);
      }
    }
    if (count > 24) parts += 1;
  }
  return { parts, solidCount, partial };
}

try {
  await waitForServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${port}/preview-check.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__ready === true);
  await page.waitForTimeout(400);
  const canvas = page.locator("canvas");
  for (let frame = 1; frame <= 5; frame += 1) {
    await canvas.screenshot({ path: path.join(dest, `frame-${frame}.png`) });
    const shape = await page.evaluate(() => {
      const node = document.querySelector("canvas");
      if (!(node instanceof HTMLCanvasElement)) return null;
      const context = node.getContext("2d");
      if (!context) return null;
      const image = context.getImageData(0, 0, node.width, node.height);
      return { width: node.width, height: node.height, data: Array.from(image.data) };
    });
    if (!shape) throw new Error("The preview canvas has no pixels");
    const result = readShape(shape.data, shape.width, shape.height);
    console.log(`frame ${frame}: parts=${result.parts} solid=${result.solidCount} partial=${result.partial}`);
    if (result.parts !== 1) throw new Error(`Frame ${frame} shows ${result.parts} objects`);
    if (result.partial > result.solidCount) throw new Error(`Frame ${frame} is more fringe than object`);
    if (frame < 5) await page.waitForTimeout(100);
  }
  await browser.close();
  console.log(`Wrote preview frames to ${dest}`);
} finally {
  vite.kill("SIGTERM");
}
