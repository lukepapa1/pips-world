import * as THREE from "three";
import { dockPoint, groundHeightAt, islandRadius, sampleLand, type DayPeriod, type LandView, type Presence } from "@pips/shared";
import { paintWorldMap } from "./plotMap";
import { postcardHtml } from "./postcard";
import { createAtmosphere } from "./render/atmosphere";
import { createTerrain } from "./render/terrain";
import { createVillage } from "./render/village";

const HOURS: Record<"dawn" | "noon" | "dusk", number> = { dawn: 6.5, noon: 12.6, dusk: 19.1 };

const viewNode = document.getElementById("view");
const mapNode = document.getElementById("map");
const cardsNode = document.getElementById("cards");
if (!(viewNode instanceof HTMLElement) || !(mapNode instanceof HTMLCanvasElement) || !(cardsNode instanceof HTMLElement)) {
  throw new Error("Missing land check nodes");
}
const view: HTMLElement = viewNode;
const map: HTMLCanvasElement = mapNode;
const cards: HTMLElement = cardsNode;
const chipNode = document.getElementById("chip");

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
view.append(renderer.domElement);

const atmosphere = createAtmosphere(scene, renderer);
atmosphere.setQuality("high");
const village = createVillage(scene, "high");
const terrain = createTerrain(scene);
const pip = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.28, 0.7, 3, 6),
  new THREE.MeshStandardMaterial({ color: "#8e3b28", roughness: 0.7 }),
);
pip.castShadow = true;
scene.add(pip);
const props = new THREE.Group();
scene.add(props);

function resize(): void {
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener("resize", resize);

function blank(presence: Presence = "home"): LandView {
  return {
    x: 0,
    z: 0,
    placeId: presence === "home" || presence === "returning" ? "village" : "mirror-lake",
    energy: 80,
    discovered: [],
    visited: [],
    names: [],
    journey: null,
    log: [],
    claims: [],
    presence,
    awayMinutes: presence === "away" ? 90 : 0,
    islandRadius: islandRadius(),
    reports: [],
  };
}

function showWorld(): void {
  cards.hidden = true;
  map.style.display = "none";
  view.style.display = "block";
}

function frame(x: number, z: number, distance: number, lookX = x, lookZ = z): void {
  const y = sampleLand(lookX, lookZ).height;
  camera.position.set(x, y + distance * 0.42, z);
  camera.lookAt(lookX, y + 1, lookZ);
  atmosphere.sun.target.position.set(lookX, y, lookZ);
  atmosphere.sun.position.set(lookX + 18, y + 28, lookZ + 10);
}

function render(period: "dawn" | "noon" | "dusk"): void {
  const light: DayPeriod = period === "dawn" ? "dawn" : period === "dusk" ? "dusk" : "afternoon";
  atmosphere.holdHours(HOURS[period]);
  terrain.update(camera, "high", "summer", light, 2);
  atmosphere.update(0);
  renderer.render(scene, camera);
}

function apply(presence: Presence): void {
  const land = blank(presence);
  terrain.sync(land);
  village.setAway(presence === "away" || presence === "leaving");
  pip.visible = presence !== "away";
  if (chipNode) {
    const away = presence === "away";
    chipNode.style.display = away ? "block" : "none";
    chipNode.textContent = away ? "Away exploring · 1 h 30 min" : "";
  }
}

function island(period: "dawn" | "noon" | "dusk", angle: number): void {
  showWorld();
  props.clear();
  apply("home");
  const reach = islandRadius() * 0.15;
  const x = Math.cos(angle) * reach;
  const z = Math.sin(angle) * reach + islandRadius() * 0.85;
  pip.position.set(2, 0.8, 2);
  frame(x, z, islandRadius() * 1.15, 0, 0);
  render(period);
}

function coast(): void {
  showWorld();
  props.clear();
  apply("home");
  const dock = dockPoint();
  pip.position.set(dock.x - 6, groundHeightAt(dock.x, dock.z) + 0.8, dock.z - 2);
  frame(dock.x - 18, dock.z + 16, 28, dock.x, dock.z);
  render("noon");
}

function blend(): void {
  showWorld();
  props.clear();
  apply("home");
  pip.position.set(8, 0.8, 2);
  frame(-6, -4, 14, 4, 48);
  render("noon");
}

function builds(): void {
  showWorld();
  props.clear();
  apply("home");
  const spots = [
    [28, 8],
    [34, 6],
    [31, 14],
    [40, 10],
    [36, 16],
  ];
  const colours = ["#c4a574", "#8e3b28", "#2f6b4f", "#d7c4a3", "#2c455c"];
  spots.forEach(([x, z], index) => {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 1.1 + (index % 3) * 0.4, 1.4),
      new THREE.MeshStandardMaterial({ color: colours[index] ?? "#c4a574" }),
    );
    box.position.set(x ?? 0, groundHeightAt(x ?? 0, z ?? 0) + 0.6, z ?? 0);
    box.castShadow = true;
    props.add(box);
  });
  pip.position.set(24, 0.8, 8);
  frame(18, 22, 26, 34, 10);
  render("noon");
}

function leaving(): void {
  showWorld();
  props.clear();
  apply("leaving");
  const dock = dockPoint();
  pip.position.set(dock.x - 1, groundHeightAt(dock.x, dock.z) + 0.8, dock.z);
  frame(dock.x - 12, dock.z + 10, 18, dock.x + 2, dock.z);
  render("noon");
}

function away(): void {
  showWorld();
  props.clear();
  apply("away");
  frame(1.6, 1.2, 7, 0, 6.4);
  render("dusk");
}

function returning(): void {
  showWorld();
  props.clear();
  apply("returning");
  const dock = dockPoint();
  pip.position.set(dock.x - 4, groundHeightAt(dock.x, dock.z) + 0.8, dock.z - 1);
  frame(dock.x - 14, dock.z + 12, 20, dock.x, dock.z);
  render("noon");
}

function showMap(): void {
  cards.hidden = true;
  view.style.display = "none";
  map.style.display = "block";
  paintWorldMap(map, Math.min(window.innerWidth, window.innerHeight, 640));
}

function showCards(which: "diary" | "gallery"): void {
  view.style.display = "none";
  map.style.display = "none";
  cards.hidden = false;
  const card = postcardHtml({
    placeName: "Mirror Lake",
    caption: "The reeds were taller than me.",
    text: "A still afternoon on the water.",
    tick: 12,
    photoUrl: null,
    pending: false,
  });
  const painted = `<figure class="postcard"><canvas id="postcard-art" width="640" height="420"></canvas><figcaption><strong>The reeds were taller than me.</strong><span>Mirror Lake</span><span>Tick 12</span><span class="according">According to Pip</span><span class="ai-made">AI-made</span></figcaption></figure>`;
  cards.innerHTML =
    which === "diary"
      ? `<article class="entry"><header><span>Afternoon</span></header><p>I left the boat and the reeds were taller than me.</p>${painted}</article>`
      : `<section class="postcard-wall"><h3>Postcard wall</h3>${painted}${card}</section>`;
  const canvas = document.getElementById("postcard-art");
  if (canvas instanceof HTMLCanvasElement) {
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = "#f3ddb0";
      context.fillRect(0, 0, 640, 420);
      context.fillStyle = "#7eb6c9";
      context.fillRect(0, 180, 640, 240);
      context.fillStyle = "#2f6b4f";
      context.beginPath();
      context.ellipse(180, 210, 30, 90, 0.2, 0, Math.PI * 2);
      context.fill();
      context.beginPath();
      context.ellipse(230, 200, 24, 100, -0.1, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#e7c27a";
      context.beginPath();
      context.arc(520, 70, 36, 0, Math.PI * 2);
      context.fill();
    }
  }
}

declare global {
  interface Window {
    __ready: boolean;
    __island: (period: "dawn" | "noon" | "dusk", angle: number) => void;
    __coast: () => void;
    __blend: () => void;
    __builds: () => void;
    __leaving: () => void;
    __away: () => void;
    __return: () => void;
    __map: () => void;
    __cards: (which: "diary" | "gallery") => void;
  }
}

window.__island = island;
window.__coast = coast;
window.__blend = blend;
window.__builds = builds;
window.__leaving = leaving;
window.__away = away;
window.__return = returning;
window.__map = showMap;
window.__cards = showCards;
window.__ready = true;
resize();
island("noon", 0.4);
