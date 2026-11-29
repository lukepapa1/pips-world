import * as THREE from "three";
import { fromTemplate, villageBuilding, type BuildingBody, type DoorSide } from "@pips/shared";
import { makeBuildingMesh, setCutaway, setWindowsGlow, solidProbes, type SolidProbe } from "./render/buildingMesh";

type Case = { name: string; spec: BuildingBody };

const cases: Case[] = [
  { name: "home", spec: villageBuilding("home") },
  { name: "library", spec: villageBuilding("library") },
  { name: "studio", spec: villageBuilding("workshop") },
  { name: "gallery", spec: villageBuilding("gallery") },
  { name: "mailbox", spec: villageBuilding("mailbox") },
  { name: "workshop", spec: fromTemplate("workshop", { chimney: true }, undefined, "Workshop").spec },
  { name: "barn", spec: fromTemplate("barn", { chimney: true, window_count: 4 }, undefined, "Barn").spec },
];

const width = 960;
const height = 640;
const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true });
renderer.setSize(width, height);
renderer.setClearColor(0xff00ff, 1);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.AmbientLight("#ffffff", 0.72));
const sun = new THREE.DirectionalLight("#fff6ea", 1.15);
sun.position.set(4, 8, 3);
scene.add(sun);
const groundMat = new THREE.MeshBasicMaterial({ color: "#00ff00" });
const ground = new THREE.Mesh(new THREE.CircleGeometry(18, 48), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = 0;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(38, width / height, 0.05, 80);
const meshes = new Map<string, THREE.Group>();
for (const item of cases) {
  const mesh = makeBuildingMesh(item.spec);
  mesh.visible = false;
  scene.add(mesh);
  meshes.set(item.name, mesh);
}

const failures: string[] = [];
const gl = renderer.getContext();
const pixel = new Uint8Array(4);

function showOnly(name: string): THREE.Group {
  for (const [key, mesh] of meshes) mesh.visible = key === name;
  const mesh = meshes.get(name);
  if (!mesh) throw new Error(name);
  return mesh;
}

function readAt(x: number, y: number): [number, number, number] {
  gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return [pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0];
}

function isLeak(rgb: [number, number, number]): boolean {
  const sky = rgb[0] > 210 && rgb[2] > 210 && rgb[1] < 70;
  const earth = rgb[1] > 200 && rgb[0] < 70 && rgb[2] < 70;
  return sky || earth;
}

function cast(root: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): THREE.Intersection | null {
  const direction = to.clone().sub(from);
  const distance = direction.length();
  if (distance < 0.02) return null;
  direction.multiplyScalar(1 / distance);
  const ray = new THREE.Raycaster(from, direction, 0, distance - 0.01);
  const hits = ray.intersectObject(root, true).filter((hit) => hit.object.visible && hit.object.userData.glaze !== true);
  return hits[0] ?? null;
}

function placeOutside(spec: BuildingBody, yawIndex: number, elevIndex: number): void {
  const yaw = (yawIndex / 8) * Math.PI * 2;
  const elev = elevIndex === 0 ? 0.18 : 0.72;
  const radius = Math.max(spec.footprint.width, spec.footprint.depth) * 2.1 + 3.2;
  const eye = spec.floors === 2 ? 1.8 : 1.15;
  camera.position.set(Math.sin(yaw) * Math.cos(elev) * radius, eye + Math.sin(elev) * radius, Math.cos(yaw) * Math.cos(elev) * radius);
  camera.lookAt(0, eye, 0);
  camera.updateMatrixWorld();
}

function placeInside(spec: BuildingBody, index: number): THREE.Vector3 {
  const eye = spec.floors === 2 ? 1.65 : 1.4;
  const reach = Math.max(spec.footprint.width, spec.footprint.depth) / 2 + 1.5;
  const spots = [
    new THREE.Vector3(0.1, eye, reach),
    new THREE.Vector3(reach, eye, 0.1),
    new THREE.Vector3(-0.1, eye, -reach),
    new THREE.Vector3(-reach, eye, -0.15),
  ];
  const spot = spots[index] ?? spots[0];
  if (!spot) return new THREE.Vector3();
  camera.position.copy(spot);
  camera.lookAt(0, eye * 0.72, 0);
  camera.updateMatrixWorld();
  return spot;
}

function checkView(name: string, mesh: THREE.Group, probes: SolidProbe[], label: string, hidden: Set<DoorSide>): void {
  mesh.updateMatrixWorld(true);
  renderer.render(scene, camera);
  for (const probe of probes) {
    if (probe.side && hidden.has(probe.side)) continue;
    const from = new THREE.Vector3(...probe.from);
    const to = new THREE.Vector3(...probe.to);
    const hit = cast(mesh, from, to);
    if (!hit) {
      failures.push(`${name} ${label} hole ${probe.name}`);
      continue;
    }
    const outward = from.clone().sub(to).normalize();
    const facing = camera.position.clone().sub(hit.point).normalize();
    if (outward.dot(facing) < 0.2) continue;
    const ndc = hit.point.clone().project(camera);
    if (ndc.z > 1) continue;
    const x = Math.round((ndc.x * 0.5 + 0.5) * width);
    const y = Math.round((ndc.y * 0.5 + 0.5) * height);
    if (x < 3 || y < 3 || x > width - 4 || y > height - 4) continue;
    const seen = cast(mesh, camera.position, hit.point.clone().add(outward.multiplyScalar(0.02)));
    if (!seen) continue;
    if (seen.distance + 0.08 < camera.position.distanceTo(hit.point)) continue;
    const rgb = readAt(x, y);
    if (isLeak(rgb)) failures.push(`${name} ${label} see-through ${probe.name}`);
  }
}

function audit(): void {
  groundMat.color.set("#00ff00");
  renderer.setClearColor(0xff00ff, 1);
  for (const item of cases) {
    const mesh = showOnly(item.name);
    setCutaway(mesh, false);
    setWindowsGlow(mesh, 0);
    const probes = solidProbes(item.spec);
    for (let yaw = 0; yaw < 8; yaw += 1) {
      for (let elev = 0; elev < 2; elev += 1) {
        placeOutside(item.spec, yaw, elev);
        checkView(item.name, mesh, probes.filter((probe) => probe.part !== "floor"), `out-${yaw}-${elev}`, new Set());
      }
    }
    const shell = probes.filter((probe) => probe.part !== "roof");
    for (let index = 0; index < 4; index += 1) {
      const spot = placeInside(item.spec, index);
      setCutaway(mesh, true, spot);
      const hidden = new Set<DoorSide>(mesh.userData.hiddenSides ?? []);
      const walls = mesh.userData.walls as Partial<Record<DoorSide, THREE.Object3D>>;
      for (const side of ["front", "back", "left", "right"] as DoorSide[]) {
        const wall = walls[side];
        if (!wall) {
          failures.push(`${item.name} in-${index} missing ${side}`);
          continue;
        }
        if (wall.visible === hidden.has(side)) failures.push(`${item.name} in-${index} ${side} visibility`);
      }
      const roof = mesh.userData.roof as THREE.Object3D | undefined;
      if (roof?.visible) failures.push(`${item.name} in-${index} roof visible`);
      let beam = false;
      mesh.traverse((node) => {
        if (node.name === "beam" && node.visible) beam = true;
      });
      if (!beam) failures.push(`${item.name} in-${index} beams missing`);
      checkView(item.name, mesh, shell, `in-${index}`, hidden);
    }
    setCutaway(mesh, false);
  }
}

function pretty(name: string, mode: "out" | "in" | "night" | "night-in", yaw = 1, elev = 1): void {
  const item = cases.find((entry) => entry.name === name);
  const mesh = meshes.get(name);
  if (!item || !mesh) return;
  const night = mode === "night" || mode === "night-in";
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(night ? 0x1c2838 : 0xb7d4ea, 1);
  groundMat.color.set(night ? "#3d5344" : "#8fbf6a");
  showOnly(name);
  setWindowsGlow(mesh, night ? 1 : 0);
  sun.intensity = night ? 0.18 : 1.15;
  sun.color.set(night ? "#9bb4d4" : "#fff6ea");
  if (mode === "in" || mode === "night-in") {
    const spot = placeInside(item.spec, yaw % 4);
    setCutaway(mesh, true, spot);
  } else {
    setCutaway(mesh, false);
    placeOutside(item.spec, yaw % 8, elev % 2);
  }
  renderer.render(scene, camera);
}

audit();
const report = { failures, buildings: cases.map((item) => item.name) };
Object.assign(window, {
  __ready: true,
  __report: report,
  __pretty: pretty,
});
