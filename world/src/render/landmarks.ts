import * as THREE from "three";
import { PLACES, groundHeightAt, routeOf, sampleLand, type PlaceDef } from "@pips/shared";
import type { DayPeriod, Season } from "@pips/shared";

const wood = new THREE.MeshStandardMaterial({ color: "#6b4630", roughness: 0.86, flatShading: true });
const dark = new THREE.MeshStandardMaterial({ color: "#4a3224", roughness: 0.9, flatShading: true });
const stone = new THREE.MeshStandardMaterial({ color: "#cfc6b8", roughness: 0.92, flatShading: true });
const moss = new THREE.MeshStandardMaterial({ color: "#2f6b4f", roughness: 0.9, flatShading: true });
const clay = new THREE.MeshStandardMaterial({ color: "#8e3b28", roughness: 0.84, flatShading: true });
const paper = new THREE.MeshStandardMaterial({ color: "#f6f0e4", roughness: 0.8, flatShading: true });
const navy = new THREE.MeshStandardMaterial({ color: "#2c455c", roughness: 0.7, flatShading: true });
const waterMat = new THREE.MeshStandardMaterial({
  color: "#4f86a8",
  roughness: 0.35,
  metalness: 0.05,
  flatShading: true,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -4,
});
const leaf = new THREE.MeshStandardMaterial({ color: "#2f6b4f", roughness: 0.9, flatShading: true });
const pineMat = new THREE.MeshStandardMaterial({ color: "#1d3b32", roughness: 0.9, flatShading: true });
const sand = new THREE.MeshStandardMaterial({ color: "#e4d2a8", roughness: 1, flatShading: true });
const brass = new THREE.MeshStandardMaterial({ color: "#c6a15b", roughness: 0.45, metalness: 0.2, flatShading: true });

const box = new THREE.BoxGeometry(1, 1, 1);
const cone = new THREE.ConeGeometry(0.7, 1.6, 6);
const cyl = new THREE.CylinderGeometry(0.5, 0.55, 1, 7);

function put(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function tree(parent: THREE.Object3D, x: number, z: number, scale = 1, pine = false): void {
  put(parent, cyl, dark, x, 0.7 * scale, z, 0.16 * scale, 1.4 * scale, 0.16 * scale);
  put(parent, cone, pine ? pineMat : leaf, x, 1.8 * scale, z, scale, scale * 1.1, scale);
  if (pine) put(parent, cone, pineMat, x, 2.5 * scale, z, scale * 0.75, scale * 0.8, scale * 0.75);
}

function sign(parent: THREE.Object3D, text: string, z = 4.2): void {
  put(parent, box, dark, 0, 1.1, z, 0.08, 1.1, 0.08);
  const board = put(parent, box, wood, 0, 1.7, z, 1.6, 0.4, 0.06);
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#6b4630";
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = "#f6f0e4";
  ctx.font = "600 28px Nunito, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 34);
  const material = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(canvas), roughness: 0.8 });
  board.material = material;
}

export function buildLandmark(place: PlaceDef): THREE.Group {
  const group = new THREE.Group();
  group.name = `place-${place.id}`;
  const sample = sampleLand(place.x, place.z);
  const ground = sample.water ? Math.max(sample.height, 0.2) : sample.height;
  group.position.set(place.x, ground, place.z);
  if (place.biome !== "lake" && place.biome !== "beach" && place.biome !== "marsh") {
    const pad = put(group, new THREE.CircleGeometry(5.5, 16), sand, 0, 0.03, 0);
    pad.rotation.x = -Math.PI / 2;
  }
  const lamp = new THREE.PointLight("#f6e2b8", 0.55, 24, 1.6);
  lamp.position.set(1.5, 4.2, 2);
  group.add(lamp);
  switch (place.id) {
    case "whispering-woods":
      for (const [x, z, s] of [[-4, 2, 1.3], [3, -2, 1.1], [-2, -4, 1.4], [5, 3, 1], [0, 4, 1.2]] as const) tree(group, x, z, s);
      put(group, cyl, dark, -6, 1.1, 1, 1.1, 2.2, 1.1);
      {
        const hollow = put(group, cyl, dark, -6, 1.1, 1, 0.55, 1.6, 0.55);
        hollow.material = new THREE.MeshStandardMaterial({ color: "#2a241c", roughness: 1, flatShading: true });
      }
      break;
    case "mirror-lake": {
      const water = put(group, new THREE.CircleGeometry(14, 24), waterMat, 0, 0.08, 0);
      water.rotation.x = -Math.PI / 2;
      put(group, box, wood, -12, 0.4, 1, 1.1, 0.1, 5);
      for (let i = 0; i < 5; i += 1) put(group, cyl, dark, -12, 0.2, -1.2 + i * 1.1, 0.08, 0.4, 0.08);
      for (let i = 0; i < 7; i += 1) put(group, cyl, moss, 8, 0.8, -3 + i * 0.7, 0.07, 1.5, 0.07);
      put(group, box, wood, 5, 0.35, 6, 1.8, 0.28, 0.7);
      break;
    }
    case "driftwood-beach": {
      const pool = put(group, new THREE.CircleGeometry(1.3, 12), waterMat, 3.2, 0.08, 1.4);
      pool.rotation.x = -Math.PI / 2;
      const left = put(group, cyl, paper, -2.4, 0.35, 0.4, 0.16, 2.8, 0.16);
      left.rotation.z = 1.15;
      const right = put(group, cyl, dark, 1.2, 0.3, -1.2, 0.14, 2.2, 0.14);
      right.rotation.z = -0.7;
      put(group, box, moss, -4, 0.2, 2, 1.4, 0.15, 0.8);
      break;
    }
    case "stonebrook-ruins":
      put(group, box, stone, -2, 0.9, 0, 0.4, 1.8, 3);
      put(group, box, stone, 2, 0.6, 0, 0.4, 1.2, 2.4);
      put(group, box, stone, 0, 0.35, -1.4, 3.6, 0.3, 0.4);
      put(group, box, dark, 0.4, 1.3, 0.6, 0.35, 1.5, 0.2);
      put(group, box, waterMat, 0, 0.05, 3.2, 4, 0.08, 1.2);
      break;
    case "windmill-hill":
      put(group, cyl, stone, 0, 1.6, 0, 1.5, 3.2, 1.5);
      put(group, cone, clay, 0, 3.5, 0, 1.8, 0.8, 1.8);
      for (const rot of [0, Math.PI / 2]) {
        const sail = put(group, box, paper, 0, 2.6, 0.8, 0.18, 2.6, 0.06);
        sail.rotation.z = rot;
      }
      put(group, box, wood, 3.2, 0.4, 1, 1.2, 0.12, 0.4);
      break;
    case "old-harbour":
      put(group, cyl, paper, -2, 2.4, 0, 1.1, 4.8, 1.1);
      put(group, cyl, clay, -2, 5, 0, 1.25, 0.7, 1.25);
      put(group, box, brass, -2, 5.5, 0, 0.4, 0.3, 0.4);
      put(group, box, wood, 2, 0.4, 0, 1.1, 0.16, 7);
      put(group, box, sand, 5, 0.7, -2, 1.4, 1.2, 1.2);
      put(group, box, brass, 6, 1.5, -2, 0.3, 0.4, 0.3);
      break;
    case "observatory-peak": {
      put(group, box, stone, 0, 0.7, 0, 3.2, 1.2, 3.2);
      const dome = put(group, new THREE.SphereGeometry(1.35, 12, 8), paper, 0, 2.15, 0);
      dome.scale.y = 0.72;
      put(group, cyl, brass, 0, 2.15, 0, 2.5, 0.08, 2.5);
      const scope = put(group, cyl, navy, 1.6, 1.7, 1.2, 0.16, 1.4, 0.16);
      scope.rotation.z = -0.8;
      scope.rotation.x = 0.4;
      put(group, box, stone, 2.6, 0.7, -0.4, 0.7, 1.2, 0.7);
      break;
    }
    case "crystal-caves": {
      const crystal = new THREE.MeshStandardMaterial({ color: "#d7f2f4", roughness: 0.25, emissive: "#8fd4de", emissiveIntensity: 0.45, flatShading: true });
      put(group, box, stone, -1.6, 1.3, -0.6, 1.1, 2.6, 2.2);
      put(group, box, stone, 1.6, 1.1, -0.6, 1.1, 2.2, 2.2);
      put(group, box, stone, 0, 2.5, -0.6, 2.4, 0.45, 2.2);
      put(group, box, crystal, -0.3, 1.3, -0.2, 0.35, 1.1, 0.28);
      put(group, box, crystal, 0.35, 0.9, -0.5, 0.22, 0.7, 0.2);
      put(group, cyl, dark, 1.1, 1.1, 0.6, 0.08, 1.5, 0.08);
      break;
    }
    case "market-town":
      put(group, box, wood, -2, 0.8, 0, 1.8, 1.4, 1.2);
      put(group, box, clay, -2, 1.7, 0, 2.2, 0.12, 1.6);
      put(group, box, wood, 2, 0.8, 0, 1.8, 1.4, 1.2);
      put(group, box, navy, 2, 1.7, 0, 2.2, 0.12, 1.6);
      put(group, cyl, stone, 0, 0.5, 2, 0.7, 0.9, 0.7);
      break;
    case "meadow-farm":
      put(group, box, clay, 0, 1.1, -1, 3.2, 2, 2.2);
      put(group, box, dark, 0, 2.3, -1, 3.6, 0.3, 2.6);
      put(group, box, wood, -3, 0.5, 2, 0.1, 0.8, 4);
      put(group, box, moss, 2.5, 0.2, 2, 2, 0.3, 3);
      put(group, cyl, dark, -4, 0.6, -1, 0.15, 1.2, 0.15);
      break;
    case "the-marsh": {
      const water = put(group, box, waterMat, 0, 0.04, 0, 16, 0.06, 12);
      water.position.y = 0.05;
      for (let i = 0; i < 8; i += 1) {
        put(group, cyl, dark, -4 + i * 1.15, 0.55, 0, 0.07, 1.1, 0.07);
        put(group, box, wood, -4 + i * 1.15, 1.15, 0, 1.15, 0.08, 0.85);
      }
      put(group, box, paper, 2.2, 0.12, 2.4, 1.1, 0.05, 1.1);
      break;
    }
    default:
      tree(group, -3.2, 1.2, 1.5, true);
      tree(group, 2.4, -2.2, 1.7, true);
      tree(group, 3.6, 2.2, 1.25, true);
      put(group, box, wood, 0, 0.85, 0, 2.4, 1.5, 2);
      put(group, box, dark, 0, 1.75, 0, 2.8, 0.35, 2.4);
      put(group, box, stone, 0.7, 2.15, -0.5, 0.28, 0.7, 0.28);
      put(group, box, wood, -1.5, 0.45, 1.4, 0.9, 0.55, 0.55);
      put(group, box, dark, 0, 0.7, 1.02, 0.55, 0.9, 0.06);
      break;
  }
  sign(group, place.name);
  group.userData.placeId = place.id;
  return group;
}

export function animalsFor(place: PlaceDef): THREE.Group {
  const group = new THREE.Group();
  group.name = "animals";
  const count = place.biome === "lake" || place.biome === "marsh" ? 2 : 3;
  for (let index = 0; index < count; index += 1) {
    const body = put(group, box, place.biome === "beach" ? sand : place.biome === "rocky" ? stone : dark, index * 1.4, 0.2, 0, 0.28, 0.16, 0.18);
    body.userData.phase = index * 1.7 + place.seed;
    body.userData.radius = 2 + index;
  }
  return group;
}

export function dressSeason(group: THREE.Group, place: PlaceDef, season: Season, period: DayPeriod): void {
  const old = group.getObjectByName("season-dress");
  if (old) group.remove(old);
  const dress = new THREE.Group();
  dress.name = "season-dress";
  if (season === "spring" && (place.biome === "forest" || place.biome === "meadow")) {
    put(dress, box, new THREE.MeshStandardMaterial({ color: "#e7a0b8", roughness: 0.8 }), 1.2, 2.2, 0.4, 0.25, 0.25, 0.25);
    put(dress, box, new THREE.MeshStandardMaterial({ color: "#f3ddb0", roughness: 0.8 }), -1, 2.4, -0.6, 0.2, 0.2, 0.2);
  }
  if (season === "winter" && (place.biome === "pine" || place.biome === "rocky" || place.biome === "hills")) {
    put(dress, box, paper, 0, 0.04, 0, 8, 0.06, 8);
  }
  if ((period === "dusk" || period === "night") && place.biome === "lake") {
    const glow = new THREE.MeshStandardMaterial({ color: "#f3ddb0", emissive: "#f3ddb0", emissiveIntensity: 0.8, roughness: 0.4 });
    for (let index = 0; index < 8; index += 1) {
      put(dress, box, glow, Math.sin(index) * 5, 1.6 + (index % 3) * 0.4, Math.cos(index * 1.3) * 4, 0.28, 0.28, 0.28);
    }
  }
  group.add(dress);
}

export function pathRibbon(place: PlaceDef): THREE.Group {
  const group = new THREE.Group();
  group.name = `path-${place.id}`;
  const points = routeOf(place);
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (!a || !b) continue;
    const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (Math.hypot(x, z) < 7) continue;
      if (Math.hypot(place.x - x, place.z - z) < 6) continue;
      const sample = sampleLand(x, z);
      const river = sample.water && sample.biome !== "beach";
      if (sample.biome === "beach") continue;
      const deck = groundHeightAt(x, z);
      put(group, box, river ? wood : sand, x, (river ? Math.max(deck, 0.5) : deck) + 0.02, z, 0.85, 0.05, 0.85);
      if (river) put(group, cyl, dark, x, 0.2, z, 0.08, 0.45, 0.08);
    }
  }
  return group;
}

export function stepAnimals(group: THREE.Group, time: number): void {
  const animals = group.getObjectByName("animals");
  if (!animals) return;
  for (const child of animals.children) {
    const phase = Number(child.userData.phase ?? 0);
    const radius = Number(child.userData.radius ?? 2);
    child.position.x = Math.cos(time * 0.35 + phase) * radius;
    child.position.z = Math.sin(time * 0.28 + phase) * radius;
    child.position.y = 0.2 + Math.sin(time * 2 + phase) * 0.03;
  }
}
