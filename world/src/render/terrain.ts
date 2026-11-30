import * as THREE from "three";
import {
  PLACES,
  VILLAGE_BLEND,
  VILLAGE_ZONE,
  WORLD_HALF,
  cellKey,
  cellOf,
  journeyPoint,
  sampleLand,
  type DayPeriod,
  type LandView,
  type Season,
} from "@pips/shared";
import { animalsFor, buildLandmark, dressSeason, pathRibbon, stepAnimals } from "./landmarks";
import type { Quality } from "./quality";

const CHUNK = 48;
const mistColor = new THREE.Color("#c5d5dc");
const treeGeo = new THREE.ConeGeometry(0.55, 1.7, 5);
const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 0.8, 5);
const rockGeo = new THREE.DodecahedronGeometry(0.35, 0);
const grassGeo = new THREE.ConeGeometry(0.35, 0.55, 4);

type ChunkRecord = { group: THREE.Group; near: boolean };

export type TerrainLayer = {
  sync(land: LandView | null): void;
  update(camera: THREE.Camera, quality: Quality, season: Season, period: DayPeriod, time: number): void;
};

function discoveredAt(discovered: Set<string>, x: number, z: number, pipX: number, pipZ: number): boolean {
  if (Math.hypot(x, z) < VILLAGE_ZONE + 8) return true;
  if (Math.hypot(x - pipX, z - pipZ) < 24) return true;
  const cell = cellOf(x, z);
  return discovered.has(cellKey(cell.cx, cell.cz));
}

export function createTerrain(scene: THREE.Scene): TerrainLayer {
  const root = new THREE.Group();
  root.name = "terrain";
  scene.add(root);
  const chunks = new Map<string, ChunkRecord>();
  const roads = new THREE.Group();
  roads.name = "roads";
  root.add(roads);
  const route = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: "#8e3b28" }),
  );
  route.name = "journey-line";
  route.frustumCulled = false;
  root.add(route);
  let discovered = new Set<string>();
  let pipX = 0;
  let pipZ = 0;
  let land: LandView | null = null;
  let roadSig = "";
  let season: Season = "summer";
  let period: DayPeriod = "afternoon";
  const seasonTint: Record<Season, THREE.Color> = {
    spring: new THREE.Color("#d7f0c4"),
    summer: new THREE.Color("#ffffff"),
    autumn: new THREE.Color("#e4c48a"),
    winter: new THREE.Color("#d5e2ea"),
  };

  function buildChunk(cx: number, cz: number, near: boolean): ChunkRecord {
    const group = new THREE.Group();
    const originX = cx * CHUNK;
    const originZ = cz * CHUNK;
    const villageChunk = Math.hypot(originX, originZ) < VILLAGE_BLEND + CHUNK;
    const segments = villageChunk ? (near ? 18 : 8) : near ? 8 : 3;
    const geometry = new THREE.PlaneGeometry(CHUNK, CHUNK, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    const colors = new Float32Array((position?.count ?? 0) * 3);
    let clear = 0;
    if (position) {
      for (let index = 0; index < position.count; index += 1) {
        const x = (position.getX(index) ?? 0) + originX;
        const z = (position.getZ(index) ?? 0) + originZ;
        const sample = sampleLand(x, z);
        position.setY(index, sample.height);
        const open = discoveredAt(discovered, x, z, pipX, pipZ);
        if (open) clear += 1;
        const color = new THREE.Color(sample.r, sample.g, sample.b);
        if (!open) color.lerp(mistColor, 0.72);
        colors[index * 3] = color.r;
        colors[index * 3 + 1] = color.g;
        colors[index * 3 + 2] = color.b;
      }
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
    groundMat.userData.terrain = true;
    const mesh = new THREE.Mesh(geometry, groundMat);
    mesh.userData.own = true;
    mesh.receiveShadow = true;
    mesh.position.set(originX, 0, originZ);
    group.add(mesh);
    const openEnough = clear > (position?.count ?? 1) * 0.35;
    if (near && openEnough) addProps(group, originX, originZ);
    if (!openEnough) {
      const sheet = new THREE.Mesh(
        new THREE.PlaneGeometry(CHUNK * 0.96, CHUNK * 0.96),
        new THREE.MeshBasicMaterial({ color: "#d5e4ea", transparent: true, opacity: 0.28, depthWrite: false }),
      );
      sheet.userData.own = true;
      sheet.rotation.x = -Math.PI / 2;
      sheet.position.set(originX, 2.2, originZ);
      group.add(sheet);
    }
    if (near) {
      for (const place of PLACES) {
        if (Math.floor(place.x / CHUNK) !== cx || Math.floor(place.z / CHUNK) !== cz) continue;
        if (!discoveredAt(discovered, place.x, place.z, pipX, pipZ)) continue;
        const landmark = buildLandmark(place);
        landmark.add(animalsFor(place));
        dressSeason(landmark, place, season, period);
        group.add(landmark);
      }
    }
    root.add(group);
    return { group, near };
  }

  function addProps(group: THREE.Group, originX: number, originZ: number): void {
    const trees: THREE.Matrix4[] = [];
    const trunks: THREE.Matrix4[] = [];
    const rocks: THREE.Matrix4[] = [];
    const grasses: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    for (let step = 0; step < 18; step += 1) {
      const x = originX - CHUNK / 2 + ((step * 47) % CHUNK);
      const z = originZ - CHUNK / 2 + ((step * 19) % CHUNK);
      const dist = Math.hypot(x, z);
      if (dist < 20) continue;
      if (Math.abs(x) > WORLD_HALF - 4 || Math.abs(z) > WORLD_HALF - 4) continue;
      const sample = sampleLand(x, z);
      if (sample.water || sample.biome === "beach" || sample.biome === "lake") continue;
      const base = sample.height;
      dummy.position.set(x, base + (sample.biome === "rocky" || step % 3 === 0 ? 0.28 : 0.85), z);
      dummy.scale.set(1, sample.biome === "pine" ? 1.4 : 1, 1);
      dummy.rotation.set(0, step, 0);
      dummy.updateMatrix();
      if (sample.biome === "rocky") rocks.push(dummy.matrix.clone());
      else if (sample.biome === "forest" || sample.biome === "pine" || sample.biome === "hills") {
        trees.push(dummy.matrix.clone());
        dummy.position.y = sample.height + 0.4;
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        trunks.push(dummy.matrix.clone());
      } else if (step % 3 === 0) rocks.push(dummy.matrix.clone());
      if (dist > 22 && dist < VILLAGE_BLEND + 16 && step % 2 === 0) {
        dummy.position.set(x + 1.6, base + 0.16, z - 1.1);
        dummy.scale.set(0.22, 0.45, 0.22);
        dummy.rotation.y = step;
        dummy.updateMatrix();
        grasses.push(dummy.matrix.clone());
      }
    }
    const addInstances = (geo: THREE.BufferGeometry, color: string, matrices: THREE.Matrix4[]) => {
      if (matrices.length === 0) return;
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true }), matrices.length);
      mesh.userData.ownMaterial = true;
      matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
    };
    addInstances(treeGeo, "#2f6b4f", trees);
    addInstances(trunkGeo, "#4a3224", trunks);
    addInstances(rockGeo, "#8a8178", rocks);
    addInstances(grassGeo, "#5f8f45", grasses);
  }

  function disposeChunk(record: ChunkRecord): void {
    record.group.traverse((node) => {
      if (!(node instanceof THREE.Mesh || node instanceof THREE.InstancedMesh)) return;
      if (node.userData.own === true) node.geometry.dispose();
      if (node.userData.own === true || node.userData.ownMaterial === true) {
        const material = node.material;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material.dispose();
      }
    });
    root.remove(record.group);
  }

  function rebuildRoads(): void {
    while (roads.children.length) roads.remove(roads.children[0]!);
    for (const place of PLACES) {
      if (!discoveredAt(discovered, place.x, place.z, pipX, pipZ) && Math.hypot(place.x, place.z) > 80) continue;
      roads.add(pathRibbon(place));
    }
  }

  return {
    sync(next) {
      land = next;
      discovered = new Set(next?.discovered ?? []);
      pipX = next?.x ?? 0;
      pipZ = next?.z ?? 0;
      if (next?.journey?.status === "traveling") {
        const point = journeyPoint(next.journey);
        const positions = new Float32Array([
          next.journey.fromX, sampleLand(next.journey.fromX, next.journey.fromZ).height + 0.4, next.journey.fromZ,
          point.x, sampleLand(point.x, point.z).height + 0.5, point.z,
          next.journey.toX, sampleLand(next.journey.toX, next.journey.toZ).height + 0.4, next.journey.toZ,
        ]);
        route.geometry.dispose();
        route.geometry = new THREE.BufferGeometry();
        route.geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        route.visible = true;
      } else route.visible = false;
      const sig = `${discovered.size}:${pipX.toFixed(0)}:${pipZ.toFixed(0)}`;
      if (sig !== roadSig) {
        roadSig = sig;
        for (const record of chunks.values()) disposeChunk(record);
        chunks.clear();
        rebuildRoads();
      }
    },
    update(camera, quality, nextSeason, nextPeriod, time) {
      season = nextSeason;
      period = nextPeriod;
      const tint = seasonTint[season];
      root.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || node.userData.own !== true) return;
        const material = node.material;
        if (material instanceof THREE.MeshStandardMaterial && material.userData.terrain === true) material.color.copy(tint);
      });
      const cx = Math.floor(camera.position.x / CHUNK);
      const cz = Math.floor(camera.position.z / CHUNK);
      const reach = quality === "high" ? 2 : 1;
      const want = new Set<string>();
      for (let dz = -(reach + 1); dz <= reach + 1; dz += 1) {
        for (let dx = -(reach + 1); dx <= reach + 1; dx += 1) {
          const x = (cx + dx) * CHUNK;
          const z = (cz + dz) * CHUNK;
          if (Math.abs(x) > WORLD_HALF || Math.abs(z) > WORLD_HALF) continue;
          want.add(`${cx + dx},${cz + dz}`);
        }
      }
      for (const [key, record] of chunks) {
        if (!want.has(key)) {
          disposeChunk(record);
          chunks.delete(key);
        }
      }
      for (const key of want) {
        if (chunks.has(key)) continue;
        const [sx, sz] = key.split(",");
        const ix = Number(sx);
        const iz = Number(sz);
        const near = Math.abs(ix - cx) <= reach && Math.abs(iz - cz) <= reach;
        chunks.set(key, buildChunk(ix, iz, near));
      }
      for (const record of chunks.values()) {
        const landmark = record.group.children.find((child) => typeof child.userData.placeId === "string");
        if (landmark instanceof THREE.Group) stepAnimals(landmark, time);
      }
      void land;
    },
  };
}
