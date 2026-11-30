import { dockPoint, islandRadius, sampleLand } from "@pips/shared";
import { getState, subscribe } from "./state";
import { postcardList } from "./postcard";

let pipX = 0;
let pipZ = 0;

export function notePip(x: number, z: number): void {
  pipX = x;
  pipZ = z;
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
  context.fillStyle = "#8fb7c9";
  context.fillRect(0, 0, size, size);
  const reach = islandRadius();
  const span = reach * 2.3;
  const steps = size < 80 ? 48 : 96;
  const cell = size / steps;
  for (let row = 0; row < steps; row += 1) {
    for (let col = 0; col < steps; col += 1) {
      const x = -span / 2 + ((col + 0.5) / steps) * span;
      const z = span / 2 - ((row + 0.5) / steps) * span;
      const sample = sampleLand(x, z);
      if (Math.hypot(x, z) > reach * 1.02 && sample.water) continue;
      context.fillStyle = `rgb(${Math.round(sample.r * 255)}, ${Math.round(sample.g * 255)}, ${Math.round(sample.b * 255)})`;
      context.fillRect(col * cell, row * cell, cell + 0.5, cell + 0.5);
    }
  }
  const project = (x: number, z: number) => ({
    x: ((x + span / 2) / span) * size,
    y: ((span / 2 - z) / span) * size,
  });
  const dock = project(dockPoint().x, dockPoint().z);
  context.fillStyle = "#8d6a45";
  context.fillRect(dock.x - 3, dock.y - 2, 8, 4);
  const land = getState().land;
  const away = land.presence === "away" || land.presence === "leaving";
  const pip = project(away ? dockPoint().x : pipX || land.x, away ? dockPoint().z : pipZ || land.z);
  if (land.presence !== "away") {
    context.beginPath();
    context.fillStyle = "#8e3b28";
    context.arc(pip.x, pip.y, size < 80 ? 2.5 : 5, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "#f6f0e4";
    context.lineWidth = 1.5;
    context.stroke();
  }
}

export function mountPlotMap(): void {
  const open = document.getElementById("open-map");
  const panel = document.getElementById("plot-map");
  const canvas = document.getElementById("plot-map-canvas");
  const mini = document.getElementById("mini-map");
  const close = document.getElementById("close-map");
  const travelButton = document.getElementById("open-travel");
  const travel = document.getElementById("travel-journal");
  const travelBody = document.getElementById("travel-body");
  const travelClose = document.getElementById("close-travel");
  if (!(open instanceof HTMLButtonElement)) return;
  if (!(panel instanceof HTMLElement)) return;
  if (!(canvas instanceof HTMLCanvasElement)) return;
  if (!(close instanceof HTMLButtonElement)) return;

  const paint = () => {
    if (mini instanceof HTMLCanvasElement) paintWorldMap(mini, 36);
    if (!panel.hidden) paintWorldMap(canvas, 280);
    if (travelBody) travelBody.innerHTML = postcardList(getState().land.reports);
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
  travelButton?.addEventListener("click", () => {
    if (!(travel instanceof HTMLElement)) return;
    travel.hidden = !travel.hidden;
    travelButton.setAttribute("aria-expanded", travel.hidden ? "false" : "true");
    paint();
  });
  travelClose?.addEventListener("click", () => {
    if (!(travel instanceof HTMLElement)) return;
    travel.hidden = true;
    travelButton?.setAttribute("aria-expanded", "false");
  });
  subscribe(() => paint());
  window.setInterval(paint, 800);
  paint();
}
