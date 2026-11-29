import { PLACES, WORLD_HALF, cellKey, cellOf, journeyPoint, sampleLand } from "@pips/shared";
import { getState, subscribe } from "./state";

let pipX = 0;
let pipZ = 0;

export function notePip(x: number, z: number): void {
  pipX = x;
  pipZ = z;
}

function openCell(x: number, z: number): boolean {
  const land = getState().land;
  if (Math.hypot(x, z) < 44) return true;
  if (Math.hypot(x - land.x, z - land.z) < 24) return true;
  const cell = cellOf(x, z);
  return land.discovered.includes(cellKey(cell.cx, cell.cz));
}

export function paintWorldMap(canvas: HTMLCanvasElement, size: number): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(size * ratio);
  canvas.height = Math.floor(size * ratio);
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const steps = size < 80 ? 48 : 96;
  const cell = size / steps;
  const span = WORLD_HALF * 2;
  for (let row = 0; row < steps; row += 1) {
    for (let col = 0; col < steps; col += 1) {
      const x = -WORLD_HALF + ((col + 0.5) / steps) * span;
      const z = WORLD_HALF - ((row + 0.5) / steps) * span;
      const sample = sampleLand(x, z);
      const seen = openCell(x, z);
      if (seen) context.fillStyle = `rgb(${Math.round(sample.r * 255)}, ${Math.round(sample.g * 255)}, ${Math.round(sample.b * 255)})`;
      else {
        const shade = 180 + Math.round(sample.height * 4);
        context.fillStyle = `rgb(${shade}, ${shade + 6}, ${shade + 12})`;
      }
      context.fillRect(col * cell, row * cell, cell + 0.5, cell + 0.5);
    }
  }
  const land = getState().land;
  const project = (x: number, z: number) => ({
    x: ((x + WORLD_HALF) / span) * size,
    y: ((WORLD_HALF - z) / span) * size,
  });
  const visited = new Set(land.visited.map((visit) => visit.placeId));
  context.lineWidth = 1.5;
  for (const place of PLACES) {
    if (!visited.has(place.id) && !openCell(place.x, place.z)) continue;
    const point = project(place.x, place.z);
    context.beginPath();
    context.fillStyle = visited.has(place.id) ? "#2f6b4f" : "#2c455c";
    context.arc(point.x, point.y, size < 80 ? 2 : 4, 0, Math.PI * 2);
    context.fill();
    if (size >= 80 && visited.has(place.id)) {
      const named = land.names.find((item) => item.placeId === place.id);
      context.fillStyle = "#2a241c";
      context.font = "600 11px Nunito, sans-serif";
      context.textAlign = "center";
      context.fillText(named?.note || place.name, point.x, point.y - 7);
    }
  }
  if (land.journey?.status === "traveling") {
    const mid = journeyPoint(land.journey);
    const a = project(land.journey.fromX, land.journey.fromZ);
    const b = project(mid.x, mid.z);
    const c = project(land.journey.toX, land.journey.toZ);
    context.beginPath();
    context.strokeStyle = "#8e3b28";
    context.lineWidth = size < 80 ? 1 : 2;
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.lineTo(c.x, c.y);
    context.stroke();
  }
  const pip = project(pipX || land.x, pipZ || land.z);
  context.beginPath();
  context.fillStyle = "#8e3b28";
  context.arc(pip.x, pip.y, size < 80 ? 2.5 : 5, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "#f6f0e4";
  context.lineWidth = 1.5;
  context.stroke();
}

export function mountPlotMap(): void {
  const open = document.getElementById("open-map");
  const panel = document.getElementById("plot-map");
  const canvas = document.getElementById("plot-map-canvas");
  const mini = document.getElementById("mini-map");
  const close = document.getElementById("close-map");
  if (!(open instanceof HTMLButtonElement)) return;
  if (!(panel instanceof HTMLElement)) return;
  if (!(canvas instanceof HTMLCanvasElement)) return;
  if (!(close instanceof HTMLButtonElement)) return;

  const paint = () => {
    if (mini instanceof HTMLCanvasElement) paintWorldMap(mini, 36);
    if (!panel.hidden) paintWorldMap(canvas, 280);
  };
  open.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    open.setAttribute("aria-expanded", panel.hidden ? "false" : "true");
    paint();
  });
  close.addEventListener("click", () => {
    panel.hidden = true;
    open.setAttribute("aria-expanded", "false");
  });
  subscribe(() => paint());
  window.setInterval(paint, 500);
  paint();
}
