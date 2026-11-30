import * as THREE from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import {
  measuresOf,
  porchOf,
  type BuildingBody,
  type BuildingMeasures,
  type BuildingSlot,
  type DoorSide,
} from "@pips/shared";
import { activitySlot, doorPad } from "@pips/shared";
import { applyInteriorGlow, dressInterior, slotProp } from "./interior";

export type SlotVisual = {
  slot: string;
  label: string;
  colour: string;
  creationId?: string;
};

const DOOR_W = 0.66;
const DOOR_H = 1.42;
const WIN_W = 0.5;
const WIN_H = 0.56;
const EAVE_DROP = 0.28;

type Hole = { u0: number; u1: number; y0: number; y1: number; kind: "door" | "window" };
type Rect = { u0: number; u1: number; y0: number; y1: number };
type WallPlan = {
  side: DoorSide;
  along: "x" | "z";
  outward: 1 | -1;
  fixed: number;
  length: number;
  holes: Hole[];
};

function mat(color: string, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, side: THREE.FrontSide, ...extra });
}

function addBox(
  parent: THREE.Object3D,
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  name = "",
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.02, width), Math.max(0.02, height), Math.max(0.02, depth)), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function spanOf(spec: BuildingBody, side: DoorSide): number {
  return side === "front" || side === "back" ? spec.footprint.width : spec.footprint.depth;
}

function openingU(spec: BuildingBody, side: DoorSide, position: number): number {
  const along = position * (spanOf(spec, side) / 2 - 0.55);
  return side === "back" ? -along : along;
}

function subtractHoles(length: number, height: number, holes: Hole[]): Rect[] {
  let rects: Rect[] = [{ u0: -length / 2, u1: length / 2, y0: 0, y1: height }];
  for (const hole of holes) {
    const next: Rect[] = [];
    for (const rect of rects) {
      const u0 = Math.max(rect.u0, hole.u0);
      const u1 = Math.min(rect.u1, hole.u1);
      const y0 = Math.max(rect.y0, hole.y0);
      const y1 = Math.min(rect.y1, hole.y1);
      if (u1 - u0 < 0.02 || y1 - y0 < 0.02) {
        next.push(rect);
        continue;
      }
      if (hole.u0 > rect.u0 + 0.01) next.push({ ...rect, u1: hole.u0 });
      if (hole.u1 < rect.u1 - 0.01) next.push({ ...rect, u0: hole.u1 });
      if (hole.y0 > rect.y0 + 0.01) next.push({ u0, u1, y0: rect.y0, y1: hole.y0 });
      if (hole.y1 < rect.y1 - 0.01) next.push({ u0, u1, y0: hole.y1, y1: rect.y1 });
    }
    rects = next.filter((rect) => rect.u1 - rect.u0 > 0.02 && rect.y1 - rect.y0 > 0.02);
  }
  return rects;
}

function wallPlan(spec: BuildingBody, measures: BuildingMeasures): WallPlan[] {
  const { width, depth, wallHeight, thickness } = measures;
  const sides: WallPlan[] = [
    { side: "front", along: "x", outward: 1, fixed: depth / 2, length: width, holes: [] },
    { side: "back", along: "x", outward: -1, fixed: -depth / 2, length: width, holes: [] },
    { side: "left", along: "z", outward: -1, fixed: -width / 2, length: depth, holes: [] },
    { side: "right", along: "z", outward: 1, fixed: width / 2, length: depth, holes: [] },
  ];
  const doorSide = sides.find((item) => item.side === spec.door.side);
  if (doorSide) {
    const u = openingU(spec, spec.door.side, spec.door.position);
    const half = DOOR_W / 2;
    const limit = doorSide.length / 2 - thickness - 0.08;
    const center = Math.min(limit - half, Math.max(-limit + half, u));
    doorSide.holes.push({ u0: center - half, u1: center + half, y0: 0, y1: Math.min(DOOR_H, wallHeight - 0.28), kind: "door" });
  }
  for (const win of spec.windows) {
    const host = sides.find((item) => item.side === win.side);
    if (!host) continue;
    const u = openingU(spec, win.side, win.position);
    const half = WIN_W / 2;
    const limit = host.length / 2 - thickness - 0.06;
    const center = Math.min(limit - half, Math.max(-limit + half, u));
    const sill = win.floor === 2 ? measures.wallHeight * 0.58 : 0.98;
    const top = Math.min(wallHeight - 0.16, sill + WIN_H);
    if (top - sill < 0.28) continue;
    const hole: Hole = { u0: center - half, u1: center + half, y0: sill, y1: top, kind: "window" };
    const blocked = host.holes.some((item) => item.u1 > hole.u0 + 0.04 && item.u0 < hole.u1 - 0.04 && item.y1 > hole.y0 + 0.04 && item.y0 < hole.y1 - 0.04);
    if (!blocked) host.holes.push(hole);
  }
  return sides;
}

function place(along: "x" | "z", u: number, y: number, fixedAxis: "x" | "z", fixed: number): [number, number, number] {
  return along === "x" ? [u, y, fixed] : [fixed, y, u];
}

function innerColour(style: BuildingBody["wall"]["style"]): string {
  if (style === "timber") return "#e7d3b0";
  if (style === "stone") return "#e4dfd4";
  if (style === "board") return "#f1e2cc";
  return "#f7f1e4";
}

function addWallSolids(
  parent: THREE.Object3D,
  plan: WallPlan,
  measures: BuildingMeasures,
  outerMat: THREE.Material,
  innerMat: THREE.Material,
  trimMat: THREE.Material,
): void {
  const { thickness, wallHeight } = measures;
  const outerT = thickness * 0.72;
  const innerT = thickness * 0.46;
  const rects = subtractHoles(plan.length, wallHeight, plan.holes);
  for (const rect of rects) {
    const u = (rect.u0 + rect.u1) / 2;
    const y = (rect.y0 + rect.y1) / 2;
    const len = rect.u1 - rect.u0;
    const h = rect.y1 - rect.y0;
    const outerFixed = plan.fixed - plan.outward * (outerT / 2);
    const innerFace = plan.fixed - plan.outward * thickness;
    const innerFixed = innerFace + plan.outward * (innerT / 2);
    const outerSize: [number, number, number] = plan.along === "x" ? [len, h, outerT] : [outerT, h, len];
    const innerSize: [number, number, number] = plan.along === "x" ? [len, h, innerT] : [innerT, h, len];
    const [ox, oy, oz] = place(plan.along, u, y, plan.along === "x" ? "z" : "x", outerFixed);
    const [ix, iy, iz] = place(plan.along, u, y, plan.along === "x" ? "z" : "x", innerFixed);
    addBox(parent, outerSize[0], outerSize[1], outerSize[2], outerMat, ox, oy, oz, `wall-${plan.side}`);
    addBox(parent, innerSize[0], innerSize[1], innerSize[2], innerMat, ix, iy, iz, `inner-${plan.side}`);
    if (rect.y0 < 0.04 && h > 0.2) {
      const skirtH = 0.16;
      const skirtT = 0.045;
      const skirtFixed = innerFace - plan.outward * (skirtT / 2 - 0.012);
      const skirtSize: [number, number, number] = plan.along === "x" ? [len, skirtH, skirtT] : [skirtT, skirtH, len];
      const [sx, , sz] = place(plan.along, u, 0, plan.along === "x" ? "z" : "x", skirtFixed);
      addBox(parent, skirtSize[0], skirtSize[1], skirtSize[2], trimMat, sx, 0.08 + skirtH / 2, sz, "skirting");
    }
    if (rect.y1 > wallHeight - 0.04 && h > 0.2) {
      const railH = 0.07;
      const railT = 0.04;
      const railFixed = innerFace - plan.outward * (railT / 2 - 0.01);
      const railSize: [number, number, number] = plan.along === "x" ? [len, railH, railT] : [railT, railH, len];
      const [rx, , rz] = place(plan.along, u, 0, plan.along === "x" ? "z" : "x", railFixed);
      addBox(parent, railSize[0], railSize[1], railSize[2], trimMat, rx, wallHeight - railH / 2 - 0.02, rz, "rail");
    }
  }
}

function addOpeningDress(
  parent: THREE.Object3D,
  plan: WallPlan,
  hole: Hole,
  measures: BuildingMeasures,
  trim: THREE.Material,
  glass: THREE.Material | null,
  doorMat: THREE.Material | null,
): void {
  const { thickness } = measures;
  const u = (hole.u0 + hole.u1) / 2;
  const y = (hole.y0 + hole.y1) / 2;
  const w = hole.u1 - hole.u0;
  const h = hole.y1 - hole.y0;
  const fixed = plan.fixed - plan.outward * (thickness / 2);
  const bar = 0.06;
  const depth = thickness * 0.7;
  const put = (
    lenU: number,
    lenY: number,
    du: number,
    dy: number,
    material: THREE.Material,
    name = "",
    depthOverride = depth,
    fixedOverride = fixed,
  ) => {
    const size: [number, number, number] = plan.along === "x" ? [lenU, lenY, depthOverride] : [depthOverride, lenY, lenU];
    const [x, yy, z] = place(plan.along, u + du, y + dy, plan.along === "x" ? "z" : "x", fixedOverride);
    return addBox(parent, size[0], size[1], size[2], material, x, yy, z, name);
  };
  // Horizontal bars sit a little proud of the uprights so their faces are not coplanar.
  const stick = 0.014;
  const frontDepth = depth + stick;
  const frontFixed = fixed + plan.outward * (stick / 2);
  put(w + bar, bar, 0, h / 2 - bar / 2, trim, "", frontDepth, frontFixed);
  if (hole.kind === "window") put(w + bar, bar, 0, -h / 2 + bar / 2, trim, "", frontDepth, frontFixed);
  put(bar, h, -w / 2 + bar / 2, 0, trim);
  put(bar, h, w / 2 - bar / 2, 0, trim);
  if (hole.kind === "window" && glass) {
    put(bar * 0.55, h - bar * 2, 0, 0, trim);
    put(w - bar * 2, bar * 0.55, 0, 0, trim, "", frontDepth, frontFixed);
    const paneDepth = 0.018;
    const paneFixed = fixed - plan.outward * ((depth - paneDepth) / 2 + 0.01);
    const gap = 0.012;
    const muntinHalfU = (bar * 0.55) / 2 + gap;
    const muntinHalfY = (bar * 0.55) / 2 + gap;
    const paneW = w / 2 - bar - gap - muntinHalfU;
    const paneH = h / 2 - bar - gap - muntinHalfY;
    const cu = (w / 2 - bar - gap + muntinHalfU) / 2;
    const cy = (h / 2 - bar - gap + muntinHalfY) / 2;
    if (paneW > 0.04 && paneH > 0.04) {
      for (const su of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const pane = put(paneW, paneH, su * cu, sy * cy, glass, "window", paneDepth, paneFixed);
          pane.castShadow = false;
          pane.receiveShadow = false;
          pane.userData.glaze = true;
          pane.userData.glow = true;
        }
      }
    }
    const sillT = 0.07;
    const sillFixed = plan.fixed + plan.outward * 0.012;
    const sillSize: [number, number, number] = plan.along === "x" ? [w + 0.12, 0.045, sillT] : [sillT, 0.045, w + 0.12];
    const [sx, , sz] = place(plan.along, u, 0, plan.along === "x" ? "z" : "x", sillFixed);
    addBox(parent, sillSize[0], sillSize[1], sillSize[2], trim, sx, hole.y0 - 0.01, sz, "sill");
  }
  if (hole.kind === "door" && doorMat) {
    const leafT = 0.05;
    const leafFixed = plan.fixed - plan.outward * (thickness * 0.18);
    const leafW = w - bar * 1.1;
    const leafH = h - bar * 0.4;
    const leafSize: [number, number, number] = plan.along === "x" ? [leafW, leafH, leafT] : [leafT, leafH, leafW];
    const [dx, , dz] = place(plan.along, u, 0, plan.along === "x" ? "z" : "x", leafFixed);
    const door = addBox(parent, leafSize[0], leafSize[1], leafSize[2], doorMat, dx, hole.y0 + leafH / 2, dz, "door");
    door.userData.door = true;
    const panel = mat("#c4a574");
    put(leafW * 0.55, leafH * 0.42, 0, leafH * 0.12, panel);
  }
}

function addStyle(parent: THREE.Object3D, plan: WallPlan, measures: BuildingMeasures, style: BuildingBody["wall"]["style"], trim: THREE.Material): void {
  const post = 0.1;
  const y = measures.wallHeight / 2;
  const h = measures.wallHeight;
  // Clear of the outer wall face so battens and bands do not share it.
  const fixed = plan.fixed + plan.outward * 0.024;
  const ends = [-plan.length / 2 + post / 2, plan.length / 2 - post / 2];
  if (style === "plaster" || style === "timber" || style === "board") {
    for (const u of ends) {
      const size: [number, number, number] = plan.along === "x" ? [post, h, post] : [post, h, post];
      const [x, , z] = place(plan.along, u, 0, plan.along === "x" ? "z" : "x", fixed);
      addBox(parent, size[0], size[1], size[2], trim, x, y, z, "post");
    }
  }
  if (style === "timber") {
    const band: [number, number, number] = plan.along === "x" ? [plan.length - 0.16, 0.08, 0.04] : [0.04, 0.08, plan.length - 0.16];
    const [x, , z] = place(plan.along, 0, 0, plan.along === "x" ? "z" : "x", fixed);
    addBox(parent, band[0], band[1], band[2], trim, x, measures.wallHeight * 0.62, z, "band");
  }
  if (style === "stone") {
    for (const u of ends) {
      for (let i = 0; i < 4; i += 1) {
        const tall = i % 2 === 0 ? 0.28 : 0.2;
        const [x, , z] = place(plan.along, u, 0, plan.along === "x" ? "z" : "x", fixed);
        addBox(parent, 0.16, tall, 0.08, trim, x, 0.16 + i * 0.5, z, "quoin");
      }
    }
  }
  if (style === "board") {
    const step = 0.42;
    for (let u = -plan.length / 2 + 0.3; u < plan.length / 2 - 0.2; u += step) {
      const blocked = plan.holes.some((hole) => u > hole.u0 - 0.05 && u < hole.u1 + 0.05);
      if (blocked) continue;
      const size: [number, number, number] = plan.along === "x" ? [0.045, h * 0.92, 0.03] : [0.03, h * 0.92, 0.045];
      const [x, , z] = place(plan.along, u, 0, plan.along === "x" ? "z" : "x", fixed);
      addBox(parent, size[0], size[1], size[2], trim, x, y, z, "batten");
    }
  }
}

function roofTopY(measures: BuildingMeasures, style: BuildingBody["roof"]["style"], x: number, z: number): number {
  const { width, depth, wallHeight, pitch, overhang } = measures;
  const eave = wallHeight - EAVE_DROP;
  if (style === "flat") return wallHeight + 0.08;
  if (style === "shed") {
    const run = depth + overhang * 2;
    const rise = pitch * depth;
    const front = depth / 2 + overhang;
    const t = (front - z) / run;
    return eave + Math.min(1, Math.max(0, t)) * rise;
  }
  if (style === "hip") {
    const hw = width / 2 + overhang;
    const hd = depth / 2 + overhang;
    const rise = pitch * (Math.min(width, depth) / 2);
    const rate = rise / Math.min(hw, hd);
    const inset = Math.min(hw - Math.abs(x), hd - Math.abs(z));
    return eave + Math.max(0, inset) * rate;
  }
  const run = width / 2 + overhang;
  const rise = pitch * (width / 2);
  const t = Math.min(1, Math.abs(x) / run);
  return eave + rise * (1 - t);
}

function addGableRoof(roof: THREE.Object3D, measures: BuildingMeasures, roofMat: THREE.Material): void {
  const { width, depth, wallHeight, pitch, overhang } = measures;
  const run = width / 2 + overhang;
  const rise = pitch * (width / 2);
  const eave = wallHeight - EAVE_DROP;
  const ridge = eave + rise;
  const theta = Math.atan2(rise, run);
  const length = Math.hypot(run, rise) + 0.55;
  const slabZ = depth + overhang * 2;
  const thick = 0.2;
  const midX = run / 2;
  const midY = (eave + ridge) / 2;
  const right = addBox(roof, length, thick, slabZ, roofMat, midX, midY, 0, "roof-slope");
  right.rotation.z = -theta;
  const left = addBox(roof, length, thick, slabZ, roofMat, -midX, midY, 0, "roof-slope");
  left.rotation.z = theta;
  addBox(roof, 0.38, 0.16, slabZ, roofMat, 0, ridge + 0.04, 0, "ridge");
}

function trianglePrism(base: number, height: number, depth: number): THREE.BufferGeometry {
  const w = base / 2;
  const d = depth / 2;
  const h = height;
  const data = [
    -w, 0, d, w, 0, d, 0, h, d,
    w, 0, -d, -w, 0, -d, 0, h, -d,
    -w, 0, -d, w, 0, -d, w, 0, d,
    -w, 0, -d, w, 0, d, -w, 0, d,
    -w, 0, -d, -w, 0, d, 0, h, d,
    -w, 0, -d, 0, h, d, 0, h, -d,
    w, 0, d, w, 0, -d, 0, h, -d,
    w, 0, d, 0, h, -d, 0, h, d,
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function addGables(parent: THREE.Object3D, side: DoorSide, measures: BuildingMeasures, wallMat: THREE.Material): void {
  const { width, depth, wallHeight, pitch, thickness } = measures;
  const eave = wallHeight - EAVE_DROP;
  const ridge = eave + pitch * (width / 2);
  const height = ridge - (wallHeight - 0.04) - 0.05;
  if (height < 0.12) return;
  const mesh = new THREE.Mesh(trianglePrism(width, height, thickness), wallMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = "gable";
  const z = side === "front" ? depth / 2 - thickness / 2 : -(depth / 2 - thickness / 2);
  mesh.position.set(0, wallHeight - 0.04, z);
  if (side === "back") mesh.rotation.y = Math.PI;
  parent.add(mesh);
}

function addHipRoof(roof: THREE.Object3D, measures: BuildingMeasures, roofMat: THREE.Material): void {
  const { width, depth, wallHeight, pitch, overhang } = measures;
  const hw = width / 2 + overhang;
  const hd = depth / 2 + overhang;
  const eave = wallHeight - EAVE_DROP;
  const rise = pitch * (Math.min(width, depth) / 2);
  const rx = Math.max(0.08, Math.abs(hw - hd));
  const alongX = hw >= hd;
  const points = [
    new THREE.Vector3(-hw, eave, -hd),
    new THREE.Vector3(hw, eave, -hd),
    new THREE.Vector3(hw, eave, hd),
    new THREE.Vector3(-hw, eave, hd),
  ];
  if (alongX) {
    points.push(new THREE.Vector3(-rx, eave + rise, 0), new THREE.Vector3(rx, eave + rise, 0));
  } else {
    points.push(new THREE.Vector3(0, eave + rise, -rx), new THREE.Vector3(0, eave + rise, rx));
  }
  const mesh = new THREE.Mesh(new ConvexGeometry(points), roofMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = "roof-hip";
  roof.add(mesh);
}

function addShedRoof(roof: THREE.Object3D, measures: BuildingMeasures, roofMat: THREE.Material): void {
  const { width, depth, wallHeight, pitch, overhang } = measures;
  const run = depth + overhang * 2;
  const rise = pitch * depth;
  const eave = wallHeight - EAVE_DROP;
  const theta = Math.atan2(rise, run);
  const length = Math.hypot(run, rise) + 0.2;
  const slab = addBox(roof, width + overhang * 2, 0.14, length, roofMat, 0, eave + rise / 2, 0, "roof-slope");
  slab.rotation.x = theta;
}

function cheekGeometry(depth: number, frontH: number, backH: number, thick: number): THREE.BufferGeometry {
  const z1 = depth / 2;
  const z0 = -depth / 2;
  const x = thick / 2;
  const f = Math.max(0.02, frontH);
  const b = Math.max(f + 0.02, backH);
  const a = [x, 0, z1];
  const c = [x, 0, z0];
  const d = [x, b, z0];
  const e = [x, f, z1];
  const ai = [-x, 0, z1];
  const ci = [-x, 0, z0];
  const di = [-x, b, z0];
  const ei = [-x, f, z1];
  const faces = [a, c, d, a, d, e, ei, di, ci, ei, ci, ai, a, e, ei, a, ei, ai, c, ci, di, c, di, d, a, ai, ci, a, ci, c, e, d, di, e, di, ei];
  const data = faces.flat();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function addShedCheeks(parent: THREE.Object3D, side: "left" | "right", measures: BuildingMeasures, wallMat: THREE.Material): void {
  const { width, depth, wallHeight, thickness } = measures;
  const base = wallHeight - 0.05;
  const front = Math.max(0.02, roofTopY(measures, "shed", 0, depth / 2) - base);
  const back = Math.max(front + 0.08, roofTopY(measures, "shed", 0, -depth / 2) - base - 0.02);
  const mesh = new THREE.Mesh(cheekGeometry(depth, front, back, thickness), wallMat);
  mesh.position.set(side === "right" ? width / 2 - thickness / 2 : -(width / 2 - thickness / 2), base, 0);
  mesh.name = "gable";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function addSkylight(
  roof: THREE.Object3D,
  measures: BuildingMeasures,
  style: BuildingBody["roof"]["style"],
  glass: THREE.Material,
): void {
  const x = measures.width * 0.12;
  const z = measures.depth * 0.05;
  const y = roofTopY(measures, style, x, z);
  const eps = 0.08;
  const dx = roofTopY(measures, style, x + eps, z) - roofTopY(measures, style, x - eps, z);
  const dz = roofTopY(measures, style, x, z + eps) - roofTopY(measures, style, x, z - eps);
  const tangentX = new THREE.Vector3(eps * 2, dx, 0);
  const tangentZ = new THREE.Vector3(0, dz, eps * 2);
  const normal = new THREE.Vector3().crossVectors(tangentX, tangentZ).normalize();
  if (normal.y < 0) normal.negate();
  const half = style === "gable" ? 0.1 : style === "shed" ? 0.07 : 0;
  const lift = half + 0.05;
  const pane = addBox(roof, 0.42, 0.02, 0.3, glass, x, y, z, "window");
  pane.position.set(x, y, z).addScaledVector(normal, lift);
  pane.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  pane.castShadow = false;
  pane.receiveShadow = false;
  pane.userData.glaze = true;
  pane.userData.glow = true;
}

function addFlatRoof(roof: THREE.Object3D, measures: BuildingMeasures, roofMat: THREE.Material): void {
  const { width, depth, wallHeight, overhang } = measures;
  addBox(roof, width + overhang * 2, 0.14, depth + overhang * 2, roofMat, 0, wallHeight + 0.02, 0, "roof-flat");
}

function signTexture(text: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#f6f0e4";
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = "#5c4636";
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 84);
  ctx.fillStyle = "#2a241c";
  ctx.font = "700 42px Nunito, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text.slice(0, 16), 128, 50);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function addPorch(front: THREE.Object3D, spec: BuildingBody, measures: BuildingMeasures, roofMat: THREE.Material, trim: THREE.Material): void {
  const porch = porchOf(spec);
  const doorU = openingU(spec, spec.door.side, spec.door.position);
  if (spec.door.side !== "front" || !porch) {
    addBox(front, 0.78, 0.08, 0.36, trim, spec.door.side === "front" ? doorU : 0, 0.04, measures.depth / 2 + 0.12, "step");
    return;
  }
  const deckZ = measures.depth / 2 + porch.depth / 2 - 0.1;
  addBox(front, porch.width, 0.1, porch.depth, mat("#b08968"), 0, 0.05, deckZ, "porch-deck");
  const postH = Math.min(1.62, measures.wallHeight - 0.28);
  const px = porch.width / 2 - 0.08;
  const pz = measures.depth / 2 + porch.depth - 0.18;
  addBox(front, 0.08, postH, 0.08, trim, -px, postH / 2, pz, "porch-post");
  addBox(front, 0.08, postH, 0.08, trim, px, postH / 2, pz, "porch-post");
  const roofD = porch.depth + 0.24;
  const roofZ = measures.depth / 2 + (porch.depth - 0.24) / 2;
  addBox(front, porch.width + 0.18, 0.08, roofD, roofMat, 0, postH, roofZ, "porch-roof");
}

function addInterior(interior: THREE.Group, spec: BuildingBody, measures: BuildingMeasures): void {
  const { width, depth, wallHeight, thickness, floors } = measures;
  const kind = dressInterior(interior, spec, measures);
  const beamMat = mat("#6b4630");
  const innerW = width - thickness * 2 + 0.04;
  const beamCount = floors === 2 ? 4 : 3;
  for (let i = 0; i < beamCount; i += 1) {
    const t = i / (beamCount - 1);
    const z = (t - 0.5) * (depth - thickness * 2 - 0.2);
    addBox(interior, innerW, 0.08, 0.1, beamMat, 0, wallHeight - 0.12, z, "beam");
  }
  if (floors === 2) {
    const loftD = depth * 0.42;
    addBox(interior, width - thickness * 2 + 0.04, 0.08, loftD, mat("#c4a574", { roughness: 1 }), 0, wallHeight * 0.5, -(depth - loftD) / 2 + thickness * 0.2, "loft");
    addBox(interior, width - thickness * 2, 0.06, 0.04, beamMat, 0, wallHeight * 0.5 + 0.2, -(depth - loftD) + thickness);
  }
  for (const item of spec.interior) addSlot(interior, item, kind);
}

function activityOf(spec: BuildingBody): THREE.Vector3 {
  const slot = activitySlot(spec);
  if (!slot) return new THREE.Vector3(0, 0, 0);
  const limitX = spec.footprint.width / 2 - 0.45;
  const limitZ = spec.footprint.depth / 2 - 0.45;
  return new THREE.Vector3(
    Math.max(-limitX, Math.min(limitX, slot.position[0] * 0.45)),
    0,
    Math.max(-limitZ, Math.min(limitZ, slot.position[2] * 0.45)),
  );
}

export function makeBuildingMesh(spec: BuildingBody, options: { cutaway?: boolean } = {}): THREE.Group {
  const measures = measuresOf(spec);
  const group = new THREE.Group();
  group.name = "building";
  const outer = mat(spec.wall.colour);
  const inner = mat(innerColour(spec.wall.style));
  const trim = mat("#5c4030");
  const roofMat = mat(spec.roof.colour, { roughness: 0.78 });
  const glass = mat("#f3d7a8", { emissive: "#ffb15a", emissiveIntensity: 0.18, roughness: 0.32 });
  const doorMat = mat("#6b3a28");
  const plans = wallPlan(spec, measures);
  const walls: Partial<Record<DoorSide, THREE.Group>> = {};
  for (const plan of plans) {
    const host = new THREE.Group();
    host.name = plan.side;
    addWallSolids(host, plan, measures, outer, inner, trim);
    addStyle(host, plan, measures, spec.wall.style, trim);
    for (const hole of plan.holes) addOpeningDress(host, plan, hole, measures, trim, hole.kind === "window" ? glass : null, hole.kind === "door" ? doorMat : null);
    if (spec.roof.style === "gable" && (plan.side === "front" || plan.side === "back")) addGables(host, plan.side, measures, outer);
    if (spec.roof.style === "shed" && (plan.side === "left" || plan.side === "right")) addShedCheeks(host, plan.side, measures, outer);
    group.add(host);
    walls[plan.side] = host;
  }
  const front = walls.front;
  if (front) addPorch(front, spec, measures, roofMat, trim);

  const roof = new THREE.Group();
  roof.name = "roof";
  if (spec.roof.style === "flat") addFlatRoof(roof, measures, roofMat);
  else if (spec.roof.style === "shed") addShedRoof(roof, measures, roofMat);
  else if (spec.roof.style === "hip") addHipRoof(roof, measures, roofMat);
  else addGableRoof(roof, measures, roofMat);
  group.add(roof);

  let chimneyLocal: THREE.Vector3 | null = null;
  if (spec.chimney) {
    const x = measures.width * 0.24;
    const z = -measures.depth * 0.06;
    const top = roofTopY(measures, spec.roof.style, x, z);
    const chimney = addBox(roof, 0.32, 0.9, 0.32, mat("#8d4a3a"), x, top + 0.22, z, "chimney");
    addBox(roof, 0.44, 0.08, 0.44, mat("#5c3828"), x, top + 0.68, z, "chimney-cap");
    chimneyLocal = chimney.position.clone();
    chimneyLocal.y = top + 0.7;
  }
  if (spec.skylight && spec.roof.style !== "flat") addSkylight(roof, measures, spec.roof.style, glass);

  addBox(group, measures.width + 0.12, 0.1, measures.depth + 0.12, mat("#6d5646"), 0, 0.04, 0, "foundation");

  if (spec.sign && front) {
    const texture = signTexture(spec.sign);
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.32, 0.05),
      texture ? new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8, color: "#f6efe2" }) : trim,
    );
    const u = openingU(spec, spec.door.side, spec.door.position);
    const porch = porchOf(spec);
    const porchTop = porch && spec.door.side === "front" ? Math.min(1.62, measures.wallHeight - 0.28) : 0;
    const y = Math.max(porchTop + 0.28, Math.min(measures.wallHeight - 0.36, DOOR_H + 0.36));
    if (spec.door.side === "front") board.position.set(u, y, measures.depth / 2 + 0.04);
    else if (spec.door.side === "back") {
      board.position.set(u, y, -measures.depth / 2 - 0.04);
      board.rotation.y = Math.PI;
    } else if (spec.door.side === "left") {
      board.position.set(-measures.width / 2 - 0.04, y, u);
      board.rotation.y = Math.PI / 2;
    } else {
      board.position.set(measures.width / 2 + 0.04, y, u);
      board.rotation.y = -Math.PI / 2;
    }
    board.name = "sign";
    board.castShadow = true;
    (spec.door.side === "front" ? front : walls[spec.door.side] ?? group).add(board);
  }

  if (spec.template === "stall") {
    const right = walls.right ?? group;
    addBox(right, 0.2, 0.18, 0.16, mat("#c23b3b"), measures.width / 2 - 0.02, 0.72, measures.depth * 0.08, "postbox");
  }

  const interior = new THREE.Group();
  interior.name = "interior";
  interior.visible = false;
  addInterior(interior, spec, measures);
  group.add(interior);

  const occupant = new THREE.Group();
  occupant.name = "occupant";
  occupant.visible = false;
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.32, 2, 6), mat("#1c1814"));
  body.position.y = 0.78;
  occupant.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), mat("#1c1814"));
  head.position.y = 1.12;
  occupant.add(head);
  const pad = doorPad(spec);
  occupant.position.set(pad.x * 0.72, 0, pad.z * 0.72);
  group.add(occupant);

  group.userData.spec = spec;
  group.userData.measures = measures;
  group.userData.interior = interior;
  group.userData.roof = roof;
  group.userData.walls = walls;
  group.userData.cutaway = [roof, front].filter(Boolean);
  group.userData.occupant = occupant;
  group.userData.activity = activityOf(spec);
  group.userData.doorLocal = new THREE.Vector3(pad.x, 0, pad.z);
  group.userData.chimneyLocal = chimneyLocal;
  group.userData.hiddenSides = [];
  if (options.cutaway) setCutaway(group, true);
  return group;
}

function addSlot(parent: THREE.Object3D, item: BuildingSlot, kind: Parameters<typeof slotProp>[2]): void {
  const host = new THREE.Group();
  host.name = `slot-${item.id}`;
  host.position.set(item.position[0], item.position[1], item.position[2]);
  host.userData.slotId = item.id;
  host.userData.kind = item.kind;
  host.userData.keep = true;
  slotProp(host, item, kind);
  parent.add(host);
}

export function fillSlots(building: THREE.Object3D, visuals: SlotVisual[]): void {
  const interior = building.userData.interior as THREE.Object3D | undefined;
  if (!interior) return;
  for (const child of interior.children) {
    if (!(child instanceof THREE.Group) || typeof child.userData.slotId !== "string") continue;
    const old = child.getObjectByName("shown");
    if (old) {
      child.remove(old);
      old.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.geometry.dispose();
          const material = node.material;
          if (Array.isArray(material)) material.forEach((item) => item.dispose());
          else material.dispose();
        }
      });
    }
    const visual = visuals.find((item) => item.slot === child.userData.slotId);
    if (!visual) {
      delete child.userData.creationId;
      continue;
    }
    const shown = new THREE.Group();
    shown.name = "shown";
    const colour = mat(visual.colour);
    const kind = child.userData.kind;
    if (kind === "bookcase" || kind === "shelf") {
      const spines = ["#8d3b32", "#355c7d", "#3d6b45", "#c4a574", "#6e5a78"];
      spines.forEach((spine, index) => {
        addBox(shown, 0.06, 0.22, 0.14, mat(index === 0 ? visual.colour : spine), -0.16 + index * 0.08, 0.2, 0.02);
      });
    } else if (kind === "screen") {
      addBox(shown, 0.2, 0.12, 0.02, colour, 0, 0.05, 0.02);
    } else {
      addBox(shown, 0.28, 0.2, 0.03, colour, 0, 0.02, 0.02);
    }
    const canvas = child.getObjectByName("canvas");
    (canvas ?? child).add(shown);
    shown.userData.creationId = visual.creationId;
    if (visual.creationId) child.userData.creationId = visual.creationId;
  }
}

const OPPOSITE: Record<DoorSide, DoorSide> = { front: "back", back: "front", left: "right", right: "left" };

export function wallsToward(width: number, depth: number, x: number, z: number, previous: DoorSide[] = []): DoorSide[] {
  const score: Record<DoorSide, number> = {
    front: z / Math.max(0.4, depth / 2),
    back: -z / Math.max(0.4, depth / 2),
    right: x / Math.max(0.4, width / 2),
    left: -x / Math.max(0.4, width / 2),
  };
  const prev = new Set(previous);
  const ranked = (Object.keys(score) as DoorSide[]).sort((a, b) => score[b] - score[a]);
  const picked: DoorSide[] = [];
  for (const side of ranked) {
    const keep = prev.has(side) ? 0.2 : 0.42;
    if ((score[side] ?? 0) < keep) continue;
    if (picked.some((item) => item === OPPOSITE[side])) continue;
    picked.push(side);
    if (picked.length === 2) break;
  }
  if (picked.length === 0) picked.push(ranked[0] ?? "front");
  return picked;
}

export function setCutaway(building: THREE.Object3D, open: boolean, cameraWorld?: THREE.Vector3): void {
  const spec = building.userData.spec as BuildingBody | undefined;
  const interior = building.userData.interior as THREE.Object3D | undefined;
  const roof = building.userData.roof as THREE.Object3D | undefined;
  const walls = building.userData.walls as Partial<Record<DoorSide, THREE.Object3D>> | undefined;
  if (interior) interior.visible = open;
  if (roof) roof.visible = !open;
  if (!walls || !spec) return;
  let hidden: DoorSide[] = [];
  if (open) {
    const local = new THREE.Vector3();
    if (cameraWorld) {
      building.updateWorldMatrix(true, false);
      local.copy(cameraWorld);
      building.worldToLocal(local);
    } else {
      local.set(0, 1.2, spec.footprint.depth);
    }
    const previous = Array.isArray(building.userData.hiddenSides) ? (building.userData.hiddenSides as DoorSide[]) : [];
    hidden = wallsToward(spec.footprint.width, spec.footprint.depth, local.x, local.z, previous);
  }
  building.userData.hiddenSides = hidden;
  for (const side of ["front", "back", "left", "right"] as DoorSide[]) {
    const wall = walls[side];
    if (wall) wall.visible = !hidden.includes(side);
  }
}

export function setWindowsGlow(root: THREE.Object3D, amount: number): void {
  root.traverse((node) => {
    if (node.name !== "window" || !(node instanceof THREE.Mesh)) return;
    const material = node.material;
    if (!(material instanceof THREE.MeshStandardMaterial)) return;
    material.emissive.set("#ffb15a");
    material.emissiveIntensity = 0.15 + amount * 2.4;
  });
  applyInteriorGlow(root, amount);
}

export function setOccupant(building: THREE.Object3D, present: boolean): void {
  const occupant = building.userData.occupant as THREE.Object3D | undefined;
  if (occupant) occupant.visible = present;
}

export type SolidProbe = {
  name: string;
  from: [number, number, number];
  to: [number, number, number];
  part: "wall" | "roof" | "floor" | "gable";
  side?: DoorSide;
};

export function solidProbes(spec: BuildingBody): SolidProbe[] {
  const measures = measuresOf(spec);
  const probes: SolidProbe[] = [];
  const plans = wallPlan(spec, measures);
  for (const plan of plans) {
    const heights = [0.42, 1.15, measures.wallHeight - 0.22];
    const stations = [-0.32, 0, 0.32];
    for (const station of stations) {
      for (const y of heights) {
        const u = station * (plan.length / 2 - 0.2);
        const hole = plan.holes.some((item) => u > item.u0 - 0.08 && u < item.u1 + 0.08 && y > item.y0 - 0.06 && y < item.y1 + 0.06);
        if (hole) continue;
        const outsideFixed = plan.fixed + plan.outward * 0.08;
        const insideFixed = plan.fixed - plan.outward * (measures.thickness + 0.06);
        const from = place(plan.along, u, y, plan.along === "x" ? "z" : "x", outsideFixed);
        const to = place(plan.along, u, y, plan.along === "x" ? "z" : "x", insideFixed);
        probes.push({ name: `${plan.side}-${station}-${y.toFixed(2)}`, from, to, part: "wall", side: plan.side });
      }
    }
    const cornerU = plan.length / 2 - 0.04;
    for (const u of [-cornerU, cornerU]) {
      const from = place(plan.along, u, 1.05, plan.along === "x" ? "z" : "x", plan.fixed + plan.outward * 0.1);
      const to = place(plan.along, u * 0.92, 1.05, plan.along === "x" ? "z" : "x", plan.fixed - plan.outward * (measures.thickness + 0.05));
      probes.push({ name: `${plan.side}-corner-${u > 0 ? "a" : "b"}`, from, to, part: "wall", side: plan.side });
    }
  }
  if (spec.roof.style === "gable") {
    for (const side of ["front", "back"] as DoorSide[]) {
      const sign = side === "front" ? 1 : -1;
      const y = measures.wallHeight + measures.pitch * (measures.width / 2) * 0.38;
      const zOut = sign * (measures.depth / 2 + measures.overhang + 0.2);
      const zIn = sign * (measures.depth / 2 - measures.thickness - 0.1);
      probes.push({ name: `gable-${side}`, from: [0, y, zOut], to: [0, y, zIn], part: "gable", side });
    }
  }
  const samples: [number, number][] = [
    [0, 0],
    [measures.width * 0.22, measures.depth * 0.1],
    [-measures.width * 0.18, -measures.depth * 0.12],
    [measures.width * 0.12, -measures.depth * 0.2],
  ];
  for (const [x, z] of samples) {
    const y = roofTopY(measures, spec.roof.style, x, z);
    probes.push({ name: `roof-${x.toFixed(2)}-${z.toFixed(2)}`, from: [x, y + 0.35, z], to: [x, y - 0.35, z], part: "roof" });
  }
  probes.push({ name: "floor", from: [0, 0.45, 0], to: [0, -0.15, 0], part: "floor" });
  return probes;
}
