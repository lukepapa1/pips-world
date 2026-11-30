import * as THREE from "three";
import {
  dockPath,
  dockPoint,
  groundHeightAt,
  islandRadius,
  sampleLand,
  type DayPeriod,
  type LandView,
  type Presence,
  type Season,
} from "@pips/shared";
import type { Quality } from "./quality";

const treeGeo = new THREE.ConeGeometry(0.7, 2.1, 5);
const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 0.7, 5);
const rockGeo = new THREE.DodecahedronGeometry(0.42, 0);
const grassGeo = new THREE.ConeGeometry(0.28, 0.5, 4);

export type TerrainLayer = {
  sync(land: LandView | null): void;
  update(camera: THREE.Camera, quality: Quality, season: Season, period: DayPeriod, time: number): void;
};

function hash(ix: number, iz: number): number {
  let h = Math.imul(ix * 374761393 ^ iz * 668265263, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  return (h % 10000) / 10000;
}

export function createTerrain(scene: THREE.Scene): TerrainLayer {
  const root = new THREE.Group();
  root.name = "terrain";
  scene.add(root);

  const reach = islandRadius();
  const segments = Math.max(48, Math.min(80, Math.round(reach / 2.2)));
  const span = reach * 2.05;
  const geometry = new THREE.PlaneGeometry(span, span, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors = new Float32Array((position?.count ?? 0) * 3);
  const seaY = -0.35;
  const seaInner = reach * 0.83;
  const grid = segments + 1;
  const count = position?.count ?? 0;
  const waterMark = new Uint8Array(count);
  const capHeight = new Float32Array(count);
  const capX = new Float32Array(count);
  const capZ = new Float32Array(count);
  if (position) {
    for (let index = 0; index < position.count; index += 1) {
      const x = position.getX(index) ?? 0;
      const z = position.getZ(index) ?? 0;
      const sample = sampleLand(x, z);
      const dist = Math.hypot(x, z);
      const inside = dist < reach * 1.02;
      let y = inside ? sample.height : -1.4;
      if (inside && dist > seaInner && y < seaY + 0.06) {
        // Drop only the seabed, so the beach slope stays put and the sea is not coplanar with it.
        y = Math.min(y, seaY - 0.45);
      } else if (inside && sample.water) {
        waterMark[index] = 1;
        capHeight[index] = sample.height;
        capX[index] = x;
        capZ[index] = z;
        y = sample.height - 0.32;
      }
      position.setY(index, y);
      const color = new THREE.Color(sample.r, sample.g, sample.b);
      if (!inside || sample.water && dist > reach * 0.98) color.setRGB(0.22, 0.45, 0.58);
      colors[index * 3] = color.r;
      colors[index * 3 + 1] = color.g;
      colors[index * 3 + 2] = color.b;
    }
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, flatShading: true });
  const ground = new THREE.Mesh(geometry, groundMat);
  ground.receiveShadow = true;
  ground.name = "island";
  root.add(ground);

  const seaGeo = new THREE.RingGeometry(seaInner, reach * 4, 160, 36);
  const seaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoast: { value: reach * 0.96 },
      uShallow: { value: new THREE.Color("#6eafc6") },
      uDeep: { value: new THREE.Color("#1d4e66") },
      uFoam: { value: new THREE.Color("#f4f7f2") },
    },
    vertexShader: `
      uniform float uTime;
      varying float vWave;
      varying float vRadius;
      void main() {
        vec3 moved = position;
        float wave = sin(position.x * 0.02 + uTime * 0.6) * 0.018 + cos(position.y * 0.017 + uTime * 0.45) * 0.012;
        // RingGeometry lies on XY. After the mesh is turned flat, local Z is up.
        moved.z += wave;
        vWave = wave;
        vRadius = length(position.xy);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(moved, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      uniform vec3 uFoam;
      uniform float uTime;
      uniform float uCoast;
      varying float vWave;
      varying float vRadius;
      void main() {
        float mixAmt = 0.42 + 0.58 * smoothstep(-0.02, 0.02, vWave);
        vec3 color = mix(uDeep, uShallow, mixAmt);
        float band = smoothstep(uCoast - 10.0, uCoast - 1.5, vRadius) * (1.0 - smoothstep(uCoast + 0.5, uCoast + 12.0, vRadius));
        float pulse = 0.45 + 0.2 * sin(uTime * 1.4);
        color = mix(color, uFoam, band * pulse);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = seaY;
  sea.name = "sea";
  root.add(sea);

  const inlandMat = new THREE.MeshStandardMaterial({
    color: "#4585a8",
    roughness: 0.32,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const inland = new THREE.Mesh(inlandWaterGeometry(grid, waterMark, capHeight, capX, capZ), inlandMat);
  inland.name = "inland-water";
  inland.receiveShadow = false;
  inland.castShadow = false;
  root.add(inland);
  const inlandTint = new THREE.Color("#4585a8");

  addProps(root, reach);
  addPath(root);
  const boat = addDock(root);

  const seasonTint: Record<Season, THREE.Color> = {
    spring: new THREE.Color("#d7f0c4"),
    summer: new THREE.Color("#ffffff"),
    autumn: new THREE.Color("#e4c48a"),
    winter: new THREE.Color("#d5e2ea"),
  };
  let shown: Presence = "home";

  function applyPresence(next: Presence): void {
    shown = next;
    boat.visible = next === "home" || next === "leaving" || next === "returning";
  }

  return {
    sync(land) {
      applyPresence(land?.presence ?? "home");
    },
    update(_camera, _quality, season, _period, time) {
      groundMat.color.copy(seasonTint[season]);
      inlandMat.color.copy(inlandTint).multiply(seasonTint[season]);
      seaMat.uniforms.uTime.value = time;
      void shown;
    },
  };
}

function inlandWaterGeometry(
  grid: number,
  waterMark: Uint8Array,
  capHeight: Float32Array,
  capX: Float32Array,
  capZ: Float32Array,
): THREE.BufferGeometry {
  const positions: number[] = [];
  for (let iy = 0; iy < grid - 1; iy += 1) {
    for (let ix = 0; ix < grid - 1; ix += 1) {
      const i00 = iy * grid + ix;
      const i10 = i00 + 1;
      const i01 = i00 + grid;
      const i11 = i01 + 1;
      if (!waterMark[i00] || !waterMark[i10] || !waterMark[i01] || !waterMark[i11]) continue;
      const y = Math.max(capHeight[i00] ?? 0, capHeight[i10] ?? 0, capHeight[i01] ?? 0, capHeight[i11] ?? 0);
      for (const index of [i00, i10, i11, i00, i11, i01]) {
        positions.push(capX[index] ?? 0, y, capZ[index] ?? 0);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  if (positions.length > 0) geometry.computeVertexNormals();
  return geometry;
}

function addInstances(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  color: string,
  matrices: THREE.Matrix4[],
): void {
  if (matrices.length === 0) return;
  const mesh = new THREE.InstancedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color, roughness: 0.88, flatShading: true }),
    matrices.length,
  );
  matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
  mesh.instanceMatrix.needsUpdate = true;
  parent.add(mesh);
}

function addProps(parent: THREE.Object3D, reach: number): void {
  const trees: THREE.Matrix4[] = [];
  const trunks: THREE.Matrix4[] = [];
  const rocks: THREE.Matrix4[] = [];
  const grasses: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const step = 12;
  for (let x = -reach; x <= reach; x += step) {
    for (let z = -reach; z <= reach; z += step) {
      const jx = (hash(x, z) - 0.5) * 6;
      const jz = (hash(z, x) - 0.5) * 6;
      const px = x + jx;
      const pz = z + jz;
      const dist = Math.hypot(px, pz);
      if (dist < 16 || dist > reach * 0.92) continue;
      const sample = sampleLand(px, pz);
      if (sample.water || sample.biome === "beach") continue;
      const roll = hash(Math.floor(px), Math.floor(pz));
      dummy.rotation.set(0, roll * 6, 0);
      dummy.position.set(px, sample.height, pz);
      if (sample.biome === "forest" || sample.biome === "pine" || (sample.biome === "hills" && roll > 0.45)) {
        dummy.scale.set(1, sample.biome === "pine" ? 1.35 : 1, 1);
        dummy.position.y = sample.height + 1.15;
        dummy.updateMatrix();
        trees.push(dummy.matrix.clone());
        dummy.scale.set(1, 1, 1);
        dummy.position.y = sample.height + 0.35;
        dummy.updateMatrix();
        trunks.push(dummy.matrix.clone());
      } else if (sample.biome === "rocky" || roll > 0.82) {
        dummy.scale.setScalar(0.7 + roll);
        dummy.position.y = sample.height + 0.25;
        dummy.updateMatrix();
        rocks.push(dummy.matrix.clone());
      }
      if (sample.biome === "meadow" && roll > 0.4 && grasses.length < 420) {
        dummy.position.set(px + 1.4, sample.height + 0.18, pz - 1.1);
        dummy.scale.set(0.35, 0.7, 0.35);
        dummy.updateMatrix();
        grasses.push(dummy.matrix.clone());
      }
    }
  }
  addInstances(parent, treeGeo, "#2f6b4f", trees);
  addInstances(parent, trunkGeo, "#4a3224", trunks);
  addInstances(parent, rockGeo, "#8a8178", rocks);
  addInstances(parent, grassGeo, "#6f9a4c", grasses);
}

function addPath(parent: THREE.Object3D): void {
  const points = dockPath();
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (!a || !b) continue;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(length / 3));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.08, 1.15),
        new THREE.MeshStandardMaterial({ color: "#c4ae8a", roughness: 1 }),
      );
      tile.position.set(x, groundHeightAt(x, z) + 0.04, z);
      tile.receiveShadow = true;
      parent.add(tile);
    }
  }
}

function addDock(parent: THREE.Object3D): THREE.Group {
  const dock = dockPoint();
  const group = new THREE.Group();
  group.name = "dock";
  const y = Math.max(0.2, groundHeightAt(dock.x, dock.z));
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.16, 7),
    new THREE.MeshStandardMaterial({ color: "#8d6a45", roughness: 0.85 }),
  );
  deck.position.set(dock.x + 2.2, y + 0.35, dock.z);
  group.add(deck);
  for (const [ox, oz] of [
    [1.2, -3],
    [3.2, -3],
    [1.2, 3],
    [3.2, 3],
  ] as const) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.12, 1.3, 5),
      new THREE.MeshStandardMaterial({ color: "#5c4632", roughness: 0.9 }),
    );
    post.position.set(dock.x + ox, y - 0.1, dock.z + oz);
    group.add(post);
  }
  const boat = new THREE.Group();
  boat.name = "boat";
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.38, 2.6),
    new THREE.MeshStandardMaterial({ color: "#f4efe4", roughness: 0.7 }),
  );
  hull.position.y = 0.2;
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(1.32, 0.1, 2.62),
    new THREE.MeshStandardMaterial({ color: "#2c455c" }),
  );
  stripe.position.y = 0.32;
  boat.add(hull, stripe);
  boat.position.set(dock.x + 4.2, y + 0.15, dock.z + 0.4);
  group.add(boat);
  parent.add(group);
  return boat;
}
