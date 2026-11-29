import * as THREE from "three";
import { PLACES, cellsInRadius, journeyPoint, sampleLand, type DayPeriod, type LandView } from "@pips/shared";
import { paintWorldMap } from "./plotMap";
import { createAtmosphere } from "./render/atmosphere";
import { createTerrain } from "./render/terrain";
import { createVillage } from "./render/village";
import { setLand } from "./state";

const HOURS: Record<"dawn" | "noon" | "dusk", number> = { dawn: 6.5, noon: 12.6, dusk: 19.1 };

const viewNode = document.getElementById("view");
const mapNode = document.getElementById("map");
if (!(viewNode instanceof HTMLElement) || !(mapNode instanceof HTMLCanvasElement)) throw new Error("Missing land check nodes");
const view: HTMLElement = viewNode;
const map: HTMLCanvasElement = mapNode;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 640);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
view.append(renderer.domElement);

const atmosphere = createAtmosphere(scene, renderer);
atmosphere.setQuality("high");
createVillage(scene, "high");
const terrain = createTerrain(scene);
const pip = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.28, 0.7, 3, 6),
  new THREE.MeshStandardMaterial({ color: "#8e3b28", roughness: 0.7 }),
);
pip.castShadow = true;
scene.add(pip);

function resize(): void {
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener("resize", resize);

function blankLand(x: number, z: number, extra: string[]): LandView {
  return {
    x,
    z,
    placeId: "village",
    energy: 80,
    discovered: [...cellsInRadius(0, 0, 40), ...extra],
    visited: [],
    names: [],
    journey: null,
    log: [],
    claims: [],
  };
}

function frame(x: number, z: number, distance: number): void {
  const y = sampleLand(x, z).height;
  camera.position.set(x + distance * 0.75, y + distance * 0.62, z + distance);
  camera.lookAt(x, y + 1.4, z);
  atmosphere.sun.target.position.set(x, y, z);
  atmosphere.sun.position.set(x + 18, y + 28, z + 10);
}

function render(period: "dawn" | "noon" | "dusk"): void {
  const light: DayPeriod = period === "dawn" ? "dawn" : period === "dusk" ? "dusk" : "afternoon";
  atmosphere.holdHours(HOURS[period]);
  terrain.update(camera, "high", "summer", light, 2);
  atmosphere.update(0);
  renderer.render(scene, camera);
}

function showPlace(id: string, period: "dawn" | "noon" | "dusk"): void {
  map.style.display = "none";
  view.style.display = "block";
  const place = PLACES.find((item) => item.id === id);
  if (!place) return;
  const land = blankLand(place.x, place.z, cellsInRadius(place.x, place.z, place.radius + 30));
  land.placeId = place.id;
  land.visited = [{ placeId: place.id, firstTick: 1, lastTick: 1, visits: 1 }];
  land.x += period === "dawn" ? 0.2 : period === "dusk" ? 0.4 : 0;
  terrain.sync(land);
  setLand(land);
  pip.position.set(place.x + 3, sampleLand(place.x, place.z).height + 0.7, place.z + 3);
  frame(place.x, place.z, 16);
  render(period);
}

function showJourney(): void {
  map.style.display = "none";
  view.style.display = "block";
  const place = PLACES.find((item) => item.id === "mirror-lake");
  if (!place) return;
  const journey = {
    placeId: place.id,
    fromX: 0,
    fromZ: 0,
    toX: place.x,
    toZ: place.z,
    ticksTotal: 3,
    ticksDone: 2,
    status: "traveling" as const,
  };
  const point = journeyPoint(journey);
  const land = blankLand(point.x, point.z, [
    ...cellsInRadius(place.x, place.z, place.radius + 20),
    ...cellsInRadius(point.x, point.z, 30),
  ]);
  land.journey = journey;
  land.visited = [{ placeId: place.id, firstTick: 4, lastTick: 4, visits: 1 }];
  terrain.sync(land);
  setLand(land);
  const y = sampleLand(point.x, point.z).height;
  pip.position.set(point.x, y + 0.7, point.z);
  camera.position.set(-6, 16, 22);
  camera.lookAt(28, 1, -32);
  atmosphere.sun.target.position.set(point.x, y, point.z);
  render("noon");
}

function showMap(): void {
  const place = PLACES.find((item) => item.id === "mirror-lake");
  if (!place) return;
  const journey = {
    placeId: place.id,
    fromX: 0,
    fromZ: 0,
    toX: place.x,
    toZ: place.z,
    ticksTotal: 3,
    ticksDone: 2,
    status: "traveling" as const,
  };
  const point = journeyPoint(journey);
  const land = blankLand(point.x, point.z, [
    ...cellsInRadius(place.x, place.z, 40),
    ...cellsInRadius(point.x, point.z, 36),
    ...cellsInRadius(70, 115, 24),
  ]);
  land.journey = journey;
  land.visited = [
    { placeId: "mirror-lake", firstTick: 4, lastTick: 4, visits: 1 },
    { placeId: "windmill-hill", firstTick: 2, lastTick: 2, visits: 1 },
  ];
  land.names = [{ placeId: "mirror-lake", note: "the quiet water" }];
  setLand(land);
  view.style.display = "none";
  map.style.display = "block";
  paintWorldMap(map, Math.min(window.innerWidth, window.innerHeight));
}

declare global {
  interface Window {
    __ready: boolean;
    __shot: (id: string, period: "dawn" | "noon" | "dusk") => void;
    __journey: () => void;
    __map: () => void;
  }
}

window.__shot = showPlace;
window.__journey = showJourney;
window.__map = showMap;
window.__ready = true;
resize();
showPlace("mirror-lake", "noon");
