import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const geometries = new Map<string, THREE.BufferGeometry>();
const materials = new Map<string, THREE.MeshStandardMaterial>();

export const WOOD = "#6b4630";
export const WOOD_DARK = "#4a3224";
export const WOOD_LIGHT = "#c4a574";
export const PAPER = "#f6f0e4";
export const INK = "#2a241c";
export const MOSS = "#2f6b4f";
export const CLAY = "#8e3b28";
export const NAVY = "#2c455c";
export const BRASS = "#c6a15b";
export const CREAM = "#f3efe6";
export const IRON = "#3a3532";

const SPINES = ["#8e3b28", "#2c455c", "#2f6b4f", "#6e5a78", "#c4a574", "#a33b32", "#355c7d", "#d4a017", "#7d4e3b", "#3d6b62"];

export function spineColour(topic: string, index = 0): string {
  let hash = index * 17;
  for (const char of topic) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return SPINES[hash % SPINES.length] ?? CLAY;
}

function geometry(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let cached = geometries.get(key);
  if (!cached) {
    cached = make();
    geometries.set(key, cached);
  }
  return cached;
}

export function boxGeo(width: number, height: number, depth: number): THREE.BufferGeometry {
  const w = Math.max(0.02, width);
  const h = Math.max(0.02, height);
  const d = Math.max(0.02, depth);
  return geometry(`b:${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}`, () => new THREE.BoxGeometry(w, h, d));
}

export function cylGeo(radiusTop: number, radiusBottom: number, height: number, segments = 8): THREE.BufferGeometry {
  return geometry(
    `c:${radiusTop.toFixed(3)}:${radiusBottom.toFixed(3)}:${height.toFixed(3)}:${segments}`,
    () => new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments),
  );
}

export function sphereGeo(radius: number, widthSeg = 8, heightSeg = 6): THREE.BufferGeometry {
  return geometry(`s:${radius.toFixed(3)}:${widthSeg}:${heightSeg}`, () => new THREE.SphereGeometry(radius, widthSeg, heightSeg));
}

export function shade(color: string, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const emissive = typeof extra.emissive === "string" ? extra.emissive : "";
  const key = `${color}:${emissive}:${extra.emissiveIntensity ?? 0}:${extra.roughness ?? 0.86}:${extra.transparent ? 1 : 0}`;
  let material = materials.get(key);
  if (!material) {
    material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.86,
      metalness: 0,
      flatShading: true,
      ...extra,
    });
    materials.set(key, material);
  }
  return material;
}

export const lampShadeMaterial = shade("#f3d7a8", { emissive: "#ffb15a", emissiveIntensity: 0.35, roughness: 0.45 });
export const hearthMaterial = shade("#ff9a4a", { emissive: "#ff6a2a", emissiveIntensity: 0.85, roughness: 0.6 });
export const shaftMaterial = new THREE.MeshBasicMaterial({
  color: "#fff1d2",
  transparent: true,
  opacity: 0.14,
  depthWrite: false,
  side: THREE.DoubleSide,
});
export const shadowMaterial = new THREE.MeshBasicMaterial({
  color: "#2a241c",
  transparent: true,
  opacity: 0.22,
  depthWrite: false,
});

const floorMaterials = new Map<string, THREE.MeshStandardMaterial>();

export function floorMaterial(pattern: "wood" | "tile" | "board"): THREE.MeshStandardMaterial {
  const cached = floorMaterials.get(pattern);
  if (cached) return cached;
  const fallback = pattern === "tile" ? "#e4d7c4" : pattern === "board" ? "#8a6244" : "#b08968";
  if (typeof document === "undefined") {
    const plain = shade(fallback, { roughness: 0.95 });
    floorMaterials.set(pattern, plain);
    return plain;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const material = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.94, metalness: 0 });
  if (ctx) {
    if (pattern === "tile") {
      for (let col = 0; col < 4; col += 1) {
        for (let row = 0; row < 4; row += 1) {
          ctx.fillStyle = (col + row) % 2 === 0 ? "#f7f2e8" : "#c5b49a";
          ctx.fillRect(col * 32, row * 32, 32, 32);
          ctx.strokeStyle = "#8d7b66";
          ctx.strokeRect(col * 32 + 0.5, row * 32 + 0.5, 31, 31);
        }
      }
    } else {
      const bands = pattern === "board" ? ["#9a6b45", "#7d5434", "#b08355", "#8a5e3c"] : ["#c4a574", "#b08968", "#d2b48c", "#a67c52"];
      bands.forEach((band, index) => {
        ctx.fillStyle = band;
        ctx.fillRect(0, index * 32, 128, 32);
        ctx.fillStyle = "rgba(42,36,28,0.08)";
        ctx.fillRect(0, index * 32, 128, 3);
      });
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(pattern === "tile" ? 5 : 2, pattern === "tile" ? 5 : 4);
    material.map = texture;
    material.color.set("#ffffff");
  } else {
    material.color.set(fallback);
  }
  floorMaterials.set(pattern, material);
  return material;
}

export function put(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotY = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  if (rotY) mesh.rotation.y = rotY;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function block(
  parent: THREE.Object3D,
  width: number,
  height: number,
  depth: number,
  color: string,
  x: number,
  y: number,
  z: number,
  rotY = 0,
): THREE.Mesh {
  return put(parent, boxGeo(width, height, depth), shade(color), x, y, z, rotY);
}

export function contact(parent: THREE.Object3D, x: number, z: number, width: number, depth: number): void {
  put(parent, boxGeo(width, 0.012, depth), shadowMaterial, x, 0.02, z);
}

export function bookRow(parent: THREE.Object3D, count: number, x: number, y: number, z: number, span: number, topic = ""): void {
  const mesh = new THREE.InstancedMesh(boxGeo(0.055, 0.22, 0.13), shade("#ffffff", { roughness: 0.8 }), count);
  mesh.userData.keep = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let index = 0; index < count; index += 1) {
    const lean = index % 5 === 0 ? 0.08 : 0;
    dummy.position.set(x - span / 2 + (index + 0.5) * (span / count), y, z);
    dummy.rotation.set(0, 0, lean);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    mesh.setColorAt(index, color.set(spineColour(topic || "shelf", index)));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  parent.add(mesh);
}

const labels = new Map<string, THREE.CanvasTexture>();

export function labelMaterial(text: string, paper = PAPER, ink = INK): THREE.Material {
  if (typeof document === "undefined" || text.length === 0) return shade(paper);
  const key = `${text}:${paper}:${ink}`;
  let texture = labels.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (!ctx) return shade(paper);
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = ink;
    ctx.font = "600 28px Source Sans 3, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text.slice(0, 22), 128, 50);
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    labels.set(key, texture);
  }
  const material = new THREE.MeshStandardMaterial({ map: texture, color: "#ffffff", roughness: 0.85 });
  return material;
}

function kept(node: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = node;
  while (current) {
    if (current.userData.keep === true) return true;
    current = current.parent;
  }
  return false;
}

/** Fold static meshes that share a material into one mesh. Marked pieces stay separate. */
export function bake(root: THREE.Object3D): number {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const removing: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || node instanceof THREE.InstancedMesh) return;
    if (kept(node)) return;
    const geometry = node.geometry.clone();
    geometry.applyMatrix4(inverse.clone().multiply(node.matrixWorld));
    const list = buckets.get(node.material) ?? [];
    list.push(geometry);
    buckets.set(node.material, list);
    removing.push(node);
  });
  for (const mesh of removing) mesh.parent?.remove(mesh);
  let triangles = 0;
  for (const [material, list] of buckets) {
    const merged = mergeGeometries(list, false);
    list.forEach((item) => item.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.receiveShadow = true;
    root.add(mesh);
    const count = merged.index ? merged.index.count : merged.getAttribute("position").count;
    triangles += count / 3;
  }
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !kept(node)) return;
    const geometry = node.geometry;
    const count = geometry.index ? geometry.index.count : geometry.getAttribute("position")?.count ?? 0;
    triangles += count / 3;
  });
  return triangles;
}

export function propBed(parent: THREE.Object3D, width = 0.95, length = 1.7): void {
  block(parent, width, 0.22, length, WOOD_DARK, 0, 0.16, 0);
  block(parent, width * 0.92, 0.14, length * 0.88, CREAM, 0, 0.32, 0.02);
  block(parent, width * 0.88, 0.08, length * 0.42, "#c4553a", 0, 0.42, -length * 0.12);
  block(parent, width * 0.28, 0.1, 0.16, PAPER, -width * 0.22, 0.46, -length * 0.36);
  block(parent, width * 0.28, 0.1, 0.16, "#f7f3ea", width * 0.22, 0.46, -length * 0.36);
  block(parent, width, 0.28, 0.08, WOOD, 0, 0.4, -length / 2 + 0.04);
  const quilt = block(parent, width * 0.5, 0.05, length * 0.28, "#f4efe4", 0, 0.46, length * 0.16, 0);
  quilt.name = "canvas";
  contact(parent, 0, 0, width * 0.9, length * 0.9);
}

export function propTable(parent: THREE.Object3D, width = 0.9, depth = 0.55, top = 0.78): void {
  block(parent, width, 0.06, depth, WOOD_LIGHT, 0, top, 0);
  block(parent, 0.06, top, 0.06, WOOD, -width / 2 + 0.06, top / 2, -depth / 2 + 0.06);
  block(parent, 0.06, top, 0.06, WOOD, width / 2 - 0.06, top / 2, -depth / 2 + 0.06);
  block(parent, 0.06, top, 0.06, WOOD, -width / 2 + 0.06, top / 2, depth / 2 - 0.06);
  block(parent, 0.06, top, 0.06, WOOD, width / 2 - 0.06, top / 2, depth / 2 - 0.06);
  const topMark = block(parent, width * 0.4, 0.02, depth * 0.45, PAPER, 0, top + 0.04, 0);
  topMark.name = "canvas";
  contact(parent, 0, 0, width * 0.85, depth * 0.85);
}

export function propChair(parent: THREE.Object3D, rotY = 0): void {
  const group = new THREE.Group();
  group.rotation.y = rotY;
  block(group, 0.38, 0.05, 0.38, WOOD_LIGHT, 0, 0.45, 0);
  block(group, 0.36, 0.4, 0.05, WOOD, 0, 0.7, -0.16);
  for (const [x, z] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]] as const) {
    block(group, 0.04, 0.45, 0.04, WOOD_DARK, x, 0.22, z);
  }
  parent.add(group);
  contact(parent, 0, 0, 0.4, 0.4);
}

export function propArmchair(parent: THREE.Object3D, rotY = 0): void {
  const group = new THREE.Group();
  group.rotation.y = rotY;
  block(group, 0.62, 0.12, 0.58, "#6e4a3a", 0, 0.28, 0);
  block(group, 0.62, 0.1, 0.58, "#8e3b28", 0, 0.38, 0);
  block(group, 0.62, 0.42, 0.08, "#6e4a3a", 0, 0.62, -0.25);
  block(group, 0.08, 0.28, 0.5, "#6e4a3a", -0.3, 0.52, 0);
  block(group, 0.08, 0.28, 0.5, "#6e4a3a", 0.3, 0.52, 0);
  parent.add(group);
  contact(parent, 0, 0, 0.7, 0.65);
}

export function propLamp(parent: THREE.Object3D, base = 0): void {
  block(parent, 0.16, 0.04, 0.16, "#c6a15b", 0, base + 0.02, 0);
  block(parent, 0.04, 0.18, 0.04, "#c6a15b", 0, base + 0.12, 0);
  const shadeMesh = block(parent, 0.22, 0.14, 0.22, "#f3d7a8", 0, base + 0.28, 0);
  shadeMesh.material = lampShadeMaterial;
  shadeMesh.name = "lamp-shade";
  shadeMesh.userData.keep = true;
}

export function propBookcase(parent: THREE.Object3D, width = 0.8, height = 1.7, depth = 0.32): void {
  block(parent, width, height, 0.04, WOOD_DARK, 0, height / 2, -depth / 2);
  block(parent, 0.04, height, depth, WOOD, -width / 2, height / 2, 0);
  block(parent, 0.04, height, depth, WOOD, width / 2, height / 2, 0);
  const shelves = 4;
  for (let index = 0; index < shelves; index += 1) {
    const y = 0.08 + index * ((height - 0.16) / (shelves - 1));
    block(parent, width - 0.06, 0.04, depth - 0.02, WOOD_LIGHT, 0, y, 0.02);
    if (index < shelves - 1) bookRow(parent, Math.max(4, Math.floor(width / 0.07)), 0, y + 0.16, 0.02, width - 0.16);
  }
  const marker = block(parent, width * 0.28, 0.16, 0.02, PAPER, 0, height * 0.45, -depth / 2 + 0.03);
  marker.name = "canvas";
  contact(parent, 0, 0, width, depth);
}

export function propLadder(parent: THREE.Object3D): void {
  block(parent, 0.04, 1.7, 0.04, WOOD, -0.16, 0.85, 0);
  block(parent, 0.04, 1.7, 0.04, WOOD, 0.16, 0.85, 0);
  for (let index = 0; index < 5; index += 1) block(parent, 0.36, 0.03, 0.04, WOOD_LIGHT, 0, 0.28 + index * 0.3, 0);
}

export function propEasel(parent: THREE.Object3D, height = 1.45): void {
  block(parent, 0.05, height, 0.05, WOOD, -0.18, height / 2, 0);
  block(parent, 0.05, height, 0.05, WOOD, 0.18, height / 2, 0);
  block(parent, 0.05, height * 0.7, 0.05, WOOD, 0, height * 0.32, -0.16);
  block(parent, 0.46, 0.04, 0.04, WOOD, 0, height * 0.72, 0);
  const canvas = block(parent, 0.42, 0.52, 0.03, PAPER, 0, height * 0.5, 0.04);
  canvas.name = "canvas";
  contact(parent, 0, 0, 0.5, 0.4);
}

export function propFrame(parent: THREE.Object3D, width = 0.62, height = 0.48): void {
  block(parent, width, height, 0.04, WOOD_DARK, 0, 0, 0);
  const canvas = block(parent, width - 0.08, height - 0.08, 0.02, CREAM, 0, 0, 0.03);
  canvas.name = "canvas";
  block(parent, width * 0.55, 0.08, 0.02, PAPER, 0, -height / 2 - 0.08, 0.02);
}

export function propPlinth(parent: THREE.Object3D, height = 0.72): void {
  block(parent, 0.38, 0.08, 0.38, "#d9d0c3", 0, 0.06, 0);
  block(parent, 0.3, height - 0.12, 0.3, "#efe8dc", 0, height / 2, 0);
  const top = block(parent, 0.22, 0.04, 0.22, CREAM, 0, height, 0);
  top.name = "canvas";
  contact(parent, 0, 0, 0.42, 0.42);
}

export function propArcade(parent: THREE.Object3D): void {
  block(parent, 0.48, 0.1, 0.42, WOOD_DARK, 0, 0.08, 0);
  block(parent, 0.46, 0.7, 0.4, NAVY, 0, 0.5, 0);
  const screen = block(parent, 0.3, 0.24, 0.03, "#d7ecff", 0, 0.72, 0.2);
  screen.name = "canvas";
  block(parent, 0.16, 0.04, 0.1, IRON, 0, 0.42, 0.22);
  contact(parent, 0, 0, 0.5, 0.45);
}

export function propRug(parent: THREE.Object3D, width = 1.5, depth = 1.05, color = "#8e3b28"): void {
  block(parent, width, 0.02, depth, color, 0, 0.025, 0);
  block(parent, width - 0.16, 0.015, depth - 0.16, "#f3e6c8", 0, 0.04, 0);
}

export function propPlant(parent: THREE.Object3D): void {
  block(parent, 0.18, 0.16, 0.18, "#7d4e3b", 0, 0.1, 0);
  block(parent, 0.22, 0.16, 0.22, MOSS, 0, 0.26, 0);
  block(parent, 0.12, 0.14, 0.12, "#3d6b45", 0.06, 0.36, 0.02);
  contact(parent, 0, 0, 0.28, 0.28);
}

export function propStove(parent: THREE.Object3D): void {
  block(parent, 0.55, 0.5, 0.48, IRON, 0, 0.32, 0);
  block(parent, 0.48, 0.06, 0.42, "#2a241c", 0, 0.6, 0);
  put(parent, cylGeo(0.08, 0.1, 0.16, 7), shade("#c4553a"), -0.12, 0.7, 0);
  const kettle = put(parent, sphereGeo(0.07, 6, 5), shade(BRASS), 0.1, 0.7, 0);
  kettle.name = "kettle";
  block(parent, 0.08, 0.35, 0.08, IRON, 0.16, 0.95, -0.16);
  contact(parent, 0, 0, 0.6, 0.5);
}

export function propFireplace(parent: THREE.Object3D): void {
  block(parent, 0.95, 1.15, 0.28, "#d9d3c7", 0, 0.6, 0);
  block(parent, 0.5, 0.42, 0.16, "#2a241c", 0, 0.32, 0.08);
  block(parent, 1.05, 0.08, 0.36, WOOD_DARK, 0, 1.16, 0);
  const fire = put(parent, boxGeo(0.28, 0.16, 0.08), hearthMaterial, 0, 0.22, 0.12);
  fire.name = "hearth";
  fire.userData.keep = true;
  block(parent, 0.22, 0.06, 0.06, WOOD, -0.06, 0.12, 0.1);
  block(parent, 0.22, 0.06, 0.06, WOOD_DARK, 0.06, 0.14, 0.1);
  contact(parent, 0, 0.2, 1, 0.4);
}

export function propPigeonholes(parent: THREE.Object3D, width = 1.05): void {
  block(parent, width, 0.78, 0.08, WOOD, 0, 1.2, -0.06);
  const cols = 4;
  const rows = 3;
  for (let col = 0; col < cols; col += 1) {
    for (let row = 0; row < rows; row += 1) {
      const x = -width / 2 + (col + 0.5) * (width / cols);
      const y = 0.92 + row * 0.22;
      block(parent, width / cols - 0.05, 0.16, 0.06, "#2a241c", x, y, 0.02);
      block(parent, width / cols - 0.08, 0.1, 0.02, "#f4e4a8", x, y, 0.05);
    }
  }
}

export function propCounter(parent: THREE.Object3D, width = 1.2): void {
  block(parent, width, 0.08, 0.48, WOOD_LIGHT, 0, 0.9, 0);
  block(parent, width, 0.82, 0.08, WOOD, 0, 0.42, -0.2);
  block(parent, 0.06, 0.9, 0.46, WOOD_DARK, -width / 2 + 0.04, 0.45, 0);
  block(parent, 0.06, 0.9, 0.46, WOOD_DARK, width / 2 - 0.04, 0.45, 0);
  contact(parent, 0, 0, width, 0.5);
}

export function propScale(parent: THREE.Object3D): void {
  block(parent, 0.22, 0.04, 0.14, IRON, 0, 0.04, 0);
  put(parent, cylGeo(0.015, 0.015, 0.18, 6), shade(BRASS), 0, 0.14, 0);
  block(parent, 0.2, 0.02, 0.02, BRASS, 0, 0.24, 0);
  put(parent, cylGeo(0.05, 0.05, 0.02, 8), shade(BRASS), -0.08, 0.22, 0);
}

export function propGlobe(parent: THREE.Object3D): void {
  block(parent, 0.28, 0.06, 0.28, WOOD, 0, 0.46, 0);
  block(parent, 0.06, 0.22, 0.06, WOOD_DARK, 0, 0.58, 0);
  put(parent, sphereGeo(0.16, 10, 8), shade("#355c7d"), 0, 0.84, 0);
  block(parent, 0.18, 0.02, 0.04, BRASS, 0, 0.84, 0);
}

export function propMap(parent: THREE.Object3D): void {
  block(parent, 0.7, 0.5, 0.03, WOOD_DARK, 0, 1.35, 0);
  block(parent, 0.6, 0.4, 0.02, "#e7d7b0", 0, 1.35, 0.02);
  block(parent, 0.22, 0.16, 0.015, MOSS, -0.08, 1.38, 0.035);
  block(parent, 0.12, 0.1, 0.015, NAVY, 0.12, 1.28, 0.035);
}

export function propBarrel(parent: THREE.Object3D): void {
  put(parent, cylGeo(0.18, 0.18, 0.42, 8), shade("#7d5434"), 0, 0.24, 0);
  put(parent, cylGeo(0.19, 0.19, 0.04, 8), shade(IRON), 0, 0.12, 0);
  put(parent, cylGeo(0.19, 0.19, 0.04, 8), shade(IRON), 0, 0.36, 0);
  contact(parent, 0, 0, 0.4, 0.4);
}

export function propKiln(parent: THREE.Object3D): void {
  block(parent, 0.7, 0.85, 0.6, "#a33b32", 0, 0.48, 0);
  block(parent, 0.32, 0.36, 0.08, "#2a241c", 0, 0.38, 0.28);
  const mouth = put(parent, boxGeo(0.18, 0.16, 0.04), hearthMaterial, 0, 0.36, 0.32);
  mouth.name = "hearth";
  mouth.userData.keep = true;
  block(parent, 0.16, 0.4, 0.16, "#8d4a3a", 0.18, 1.05, -0.1);
  contact(parent, 0, 0, 0.75, 0.65);
}

export function propAnvil(parent: THREE.Object3D): void {
  block(parent, 0.28, 0.35, 0.22, WOOD_DARK, 0, 0.2, 0);
  block(parent, 0.42, 0.1, 0.16, IRON, 0, 0.42, 0);
  block(parent, 0.12, 0.08, 0.12, IRON, 0.18, 0.38, 0);
  contact(parent, 0, 0, 0.4, 0.3);
}

export function propStair(parent: THREE.Object3D): void {
  put(parent, cylGeo(0.05, 0.05, 1.7, 6), shade(WOOD_DARK), 0, 0.85, 0);
  for (let index = 0; index < 8; index += 1) {
    const angle = index * 0.7;
    block(parent, 0.28, 0.04, 0.12, WOOD_LIGHT, Math.cos(angle) * 0.22, 0.12 + index * 0.18, Math.sin(angle) * 0.22, -angle);
  }
}

export function propTelescope(parent: THREE.Object3D): void {
  block(parent, 0.16, 0.7, 0.16, WOOD, 0, 0.35, 0);
  put(parent, cylGeo(0.04, 0.06, 0.35, 7), shade(BRASS), 0.08, 0.85, 0);
  parent.children[parent.children.length - 1]?.rotateZ(-0.6);
}

export function propWardrobe(parent: THREE.Object3D): void {
  block(parent, 0.7, 1.65, 0.4, WOOD, 0, 0.84, 0);
  block(parent, 0.02, 1.45, 0.02, WOOD_DARK, 0, 0.84, 0.2);
  put(parent, sphereGeo(0.03, 6, 4), shade(BRASS), 0.08, 0.85, 0.22);
  contact(parent, 0, 0, 0.7, 0.42);
}

export function propWindowSeat(parent: THREE.Object3D): void {
  block(parent, 0.85, 0.1, 0.4, WOOD_LIGHT, 0, 0.42, 0);
  block(parent, 0.7, 0.08, 0.28, "#c4553a", 0, 0.5, 0);
  block(parent, 0.08, 0.42, 0.38, WOOD, -0.4, 0.22, 0);
  block(parent, 0.08, 0.42, 0.38, WOOD, 0.4, 0.22, 0);
  contact(parent, 0, 0, 0.9, 0.45);
}

export function propCoatHooks(parent: THREE.Object3D): void {
  block(parent, 0.46, 0.06, 0.04, WOOD, 0, 1.45, 0);
  for (const x of [-0.14, 0, 0.14]) block(parent, 0.04, 0.08, 0.06, BRASS, x, 1.38, 0.04);
}

export function propDryingRack(parent: THREE.Object3D): void {
  block(parent, 0.04, 1.1, 0.04, WOOD, -0.4, 0.55, 0);
  block(parent, 0.04, 1.1, 0.04, WOOD, 0.4, 0.55, 0);
  for (let index = 0; index < 3; index += 1) {
    block(parent, 0.84, 0.03, 0.03, WOOD_LIGHT, 0, 0.45 + index * 0.25, 0);
    block(parent, 0.22, 0.28, 0.02, index === 1 ? "#d7ecff" : PAPER, -0.2 + index * 0.2, 0.32 + index * 0.22, 0.03);
  }
}

export function propPegboard(parent: THREE.Object3D): void {
  block(parent, 0.95, 0.78, 0.04, "#efe6d4", 0, 1.28, 0);
  block(parent, 0.08, 0.22, 0.05, WOOD, -0.28, 1.16, 0.05);
  block(parent, 0.32, 0.1, 0.04, "#c4553a", -0.22, 1.32, 0.05);
  block(parent, 0.06, 0.3, 0.05, WOOD, 0.02, 1.18, 0.05);
  block(parent, 0.22, 0.08, 0.06, IRON, 0.02, 1.36, 0.06);
  block(parent, 0.06, 0.28, 0.05, IRON, 0.28, 1.22, 0.05);
  block(parent, 0.12, 0.06, 0.05, BRASS, 0.28, 1.4, 0.05);
}

export function propNotice(parent: THREE.Object3D): void {
  block(parent, 0.55, 0.4, 0.03, WOOD, 0, 1.3, 0);
  block(parent, 0.46, 0.32, 0.02, PAPER, 0, 1.3, 0.02);
  block(parent, 0.12, 0.1, 0.015, "#f4e4a8", -0.1, 1.36, 0.035);
}

export function propBench(parent: THREE.Object3D, width = 1.1): void {
  block(parent, width, 0.06, 0.36, WOOD_LIGHT, 0, 0.45, 0);
  block(parent, 0.06, 0.45, 0.32, WOOD, -width / 2 + 0.06, 0.22, 0);
  block(parent, 0.06, 0.45, 0.32, WOOD, width / 2 - 0.06, 0.22, 0);
  contact(parent, 0, 0, width, 0.4);
}

export function propStool(parent: THREE.Object3D): void {
  put(parent, cylGeo(0.14, 0.14, 0.05, 8), shade(WOOD_LIGHT), 0, 0.5, 0);
  put(parent, cylGeo(0.04, 0.05, 0.48, 6), shade(WOOD), 0, 0.26, 0);
  contact(parent, 0, 0, 0.3, 0.3);
}

export function propSack(parent: THREE.Object3D): void {
  put(parent, sphereGeo(0.18, 7, 5), shade("#c4a574"), 0, 0.16, 0);
  put(parent, cylGeo(0.06, 0.08, 0.1, 6), shade(WOOD_DARK), 0, 0.32, 0);
  contact(parent, 0, 0, 0.36, 0.36);
}

export function propCup(parent: THREE.Object3D, y = 0.82): void {
  put(parent, cylGeo(0.04, 0.035, 0.07, 7), shade(CREAM), 0, y, 0);
  put(parent, sphereGeo(0.02, 5, 4), shade("#ffffff", { transparent: true, opacity: 0.65, emissive: "#ffffff", emissiveIntensity: 0.2 }), 0, y + 0.08, 0);
}

export function propCatBed(parent: THREE.Object3D): void {
  put(parent, cylGeo(0.2, 0.2, 0.06, 8), shade("#c4553a"), 0, 0.05, 0);
  put(parent, sphereGeo(0.08, 6, 4), shade("#f4efe4"), 0.04, 0.1, 0);
}

export function propVase(parent: THREE.Object3D): void {
  block(parent, 0.12, 0.04, 0.12, "#7d9aab", 0, 0.04, 0);
  block(parent, 0.1, 0.16, 0.1, "#7d9aab", 0, 0.12, 0);
  block(parent, 0.13, 0.04, 0.13, "#9bb4c4", 0, 0.22, 0);
  put(parent, sphereGeo(0.045, 6, 5), shade("#e7a0b8"), -0.04, 0.34, 0);
  put(parent, sphereGeo(0.04, 6, 5), shade("#f3ddb0"), 0.045, 0.32, 0.02);
  put(parent, sphereGeo(0.035, 6, 5), shade("#d7e6c8"), 0, 0.36, -0.03);
}

export function propWreath(parent: THREE.Object3D): void {
  put(parent, cylGeo(0.16, 0.16, 0.04, 10), shade(MOSS), 0, 1.5, 0);
  put(parent, sphereGeo(0.04, 5, 4), shade("#c4553a"), 0, 1.38, 0.02);
}

export function propBlanket(parent: THREE.Object3D): void {
  block(parent, 0.55, 0.06, 0.35, "#d5e2ea", 0, 0.5, 0.1);
}

export function propCatalogue(parent: THREE.Object3D): void {
  block(parent, 0.55, 0.7, 0.32, WOOD, 0, 0.38, 0);
  for (let index = 0; index < 4; index += 1) {
    block(parent, 0.46, 0.07, 0.04, PAPER, 0, 0.18 + index * 0.14, 0.16);
    block(parent, 0.04, 0.03, 0.02, BRASS, 0.16, 0.18 + index * 0.14, 0.19);
  }
  contact(parent, 0, 0, 0.55, 0.34);
}

export function propBlueprints(parent: THREE.Object3D): void {
  put(parent, cylGeo(0.05, 0.05, 0.42, 7), shade("#d7ecff"), 0, 0.08, 0);
  parent.children[parent.children.length - 1]?.rotateZ(Math.PI / 2);
  put(parent, cylGeo(0.05, 0.05, 0.36, 7), shade(PAPER), 0.08, 0.12, 0.06);
  parent.children[parent.children.length - 1]?.rotateZ(Math.PI / 2);
}

export function propSplatter(parent: THREE.Object3D): void {
  block(parent, 0.22, 0.008, 0.14, "#c4553a", -0.1, 0.03, 0.05);
  block(parent, 0.12, 0.008, 0.1, NAVY, 0.12, 0.032, -0.04);
  block(parent, 0.08, 0.008, 0.08, "#d4a017", 0.02, 0.034, 0.1);
}

export function propJars(parent: THREE.Object3D, y = 0.82): void {
  const colours = ["#c4553a", NAVY, "#d4a017", MOSS];
  colours.forEach((color, index) => put(parent, cylGeo(0.035, 0.04, 0.08, 6), shade(color), -0.1 + index * 0.07, y, 0));
  block(parent, 0.14, 0.02, 0.1, WOOD_LIGHT, 0.05, y + 0.02, 0.08);
}

export function propEnvelope(parent: THREE.Object3D, y: number, waiting: boolean): void {
  block(parent, 0.14, 0.09, 0.02, waiting ? "#f4e4a8" : PAPER, 0, y, 0);
  block(parent, 0.08, 0.015, 0.015, waiting ? CLAY : MOSS, 0, y + 0.02, 0.012);
}

export function propSpotlight(parent: THREE.Object3D, y = 2.05): void {
  put(parent, cylGeo(0.05, 0.08, 0.08, 6), shade(IRON), 0, y, 0);
  const glow = put(parent, cylGeo(0.02, 0.06, 0.05, 6), shade("#fff6ea", { emissive: "#fff1d2", emissiveIntensity: 0.8 }), 0, y - 0.08, 0);
  glow.userData.keep = true;
  glow.name = "lamp-shade";
}
