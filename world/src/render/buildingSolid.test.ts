import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { BUILDING_TEMPLATES, fromTemplate, villageBuilding, type BuildingBody, type DoorSide } from "@pips/shared";
import { makeBuildingMesh, setCutaway, solidProbes, wallsToward, type SolidProbe } from "./buildingMesh.js";

const VILLAGE = ["home", "library", "workshop", "gallery", "mailbox"] as const;

function bodies(): { name: string; spec: BuildingBody }[] {
  const village = VILLAGE.map((name) => ({ name, spec: villageBuilding(name) }));
  const designed = BUILDING_TEMPLATES.map((template) => ({
    name: template,
    spec: fromTemplate(template, {}, undefined, template).spec,
  }));
  const roofs = [
    { name: "shed-barn", spec: fromTemplate("barn", { roof_style: "shed" }, undefined, "Shed").spec },
    { name: "flat-stall", spec: fromTemplate("stall", { roof_style: "flat" }, undefined, "Flat").spec },
  ];
  return [...village, ...designed, ...roofs];
}

function cast(root: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): THREE.Intersection[] {
  const direction = to.clone().sub(from);
  const distance = direction.length();
  if (distance < 0.001) return [];
  direction.multiplyScalar(1 / distance);
  const ray = new THREE.Raycaster(from, direction, 0, Math.max(0, distance - 0.015));
  return ray.intersectObject(root, true).filter((hit) => hit.object.visible && hit.object.userData.glaze !== true);
}

function misses(root: THREE.Object3D, probes: SolidProbe[], allow: (probe: SolidProbe) => boolean): string[] {
  root.updateMatrixWorld(true);
  const failed: string[] = [];
  for (const probe of probes) {
    if (!allow(probe)) continue;
    const from = new THREE.Vector3(...probe.from);
    const to = new THREE.Vector3(...probe.to);
    if (cast(root, from, to).length === 0) failed.push(probe.name);
  }
  return failed;
}

test("every shell is solid from the outside and the room stays enclosed", () => {
  const problems: string[] = [];
  for (const { name, spec } of bodies()) {
    const mesh = makeBuildingMesh(spec);
    const probes = solidProbes(spec);
    const outside = misses(mesh, probes, (probe) => probe.part !== "floor");
    for (const item of outside) problems.push(`${name} outside ${item}`);

    const views: [string, number, number][] = [
      ["front", 0, spec.footprint.depth / 2 + 1.55],
      ["right", spec.footprint.width / 2 + 1.55, 0.05],
      ["back", 0, -(spec.footprint.depth / 2 + 1.55)],
      ["left", -(spec.footprint.width / 2 + 1.55), -0.05],
    ];
    for (const [label, x, z] of views) {
      const camera = new THREE.Vector3(x, spec.floors === 2 ? 1.7 : 1.35, z);
      setCutaway(mesh, true, camera);
      const hidden = new Set<DoorSide>(mesh.userData.hiddenSides ?? []);
      if (hidden.size < 1 || hidden.size > 2) problems.push(`${name} ${label} hid ${hidden.size} walls`);
      const walls = mesh.userData.walls as Partial<Record<DoorSide, THREE.Object3D>>;
      for (const side of ["front", "back", "left", "right"] as DoorSide[]) {
        const wall = walls[side];
        if (!wall) {
          problems.push(`${name} ${label} missing ${side}`);
          continue;
        }
        if (hidden.has(side) === wall.visible) problems.push(`${name} ${label} ${side} visibility`);
      }
      const roof = mesh.userData.roof as THREE.Object3D;
      if (roof.visible) problems.push(`${name} ${label} roof stayed visible`);
      const interior = mesh.userData.interior as THREE.Object3D;
      if (!interior.visible) problems.push(`${name} ${label} interior hidden`);
      let beam = false;
      interior.traverse((node) => {
        if (node.name === "beam" && node.visible) beam = true;
      });
      if (!beam) problems.push(`${name} ${label} beams missing`);
      const open = misses(mesh, probes, (probe) => {
        if (probe.part === "roof") return false;
        if (probe.side && hidden.has(probe.side)) return false;
        return true;
      });
      for (const item of open) problems.push(`${name} inside ${label} ${item}`);
    }
    const corner = new THREE.Vector3(spec.footprint.width / 2 + 1.2, 1.5, spec.footprint.depth / 2 + 1.2);
    setCutaway(mesh, true, corner);
    const cornerHidden = new Set<DoorSide>(mesh.userData.hiddenSides ?? []);
    if (!cornerHidden.has("front") || !cornerHidden.has("right")) problems.push(`${name} corner did not open both near walls`);
    const cornerMiss = misses(mesh, probes, (probe) => {
      if (probe.part === "roof") return false;
      if (probe.side && cornerHidden.has(probe.side)) return false;
      return true;
    });
    for (const item of cornerMiss) problems.push(`${name} corner ${item}`);
  }
  assert.deepEqual(problems, []);
});

test("corner views keep the far walls", () => {
  const spec = villageBuilding("home");
  const mesh = makeBuildingMesh(spec);
  const camera = new THREE.Vector3(spec.footprint.width / 2 + 1.1, 1.4, spec.footprint.depth / 2 + 1.1);
  setCutaway(mesh, true, camera);
  const hidden = mesh.userData.hiddenSides as DoorSide[];
  assert.ok(hidden.includes("front") && hidden.includes("right"));
  assert.equal(hidden.includes("back"), false);
  assert.equal(hidden.includes("left"), false);
  const expected = wallsToward(spec.footprint.width, spec.footprint.depth, camera.x, camera.z);
  assert.deepEqual(hidden, expected);
});
