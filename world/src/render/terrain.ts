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
  if (position) {
    for (let index = 0; index < position.count; index += 1) {
      const x = position.getX(index) ?? 0;
      const z = position.getZ(index) ?? 0;
      const sample = sampleLand(x, z);
      const inside = Math.hypot(x, z) < reach * 1.02;
      position.setY(index, inside ? sample.height : -1.4);
      const color = new THREE.Color(sample.r, sample.g, sample.b);
      if (!inside || sample.water && Math.hypot(x, z) > reach * 0.98) color.setRGB(0.22, 0.45, 0.58);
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

  const seaGeo = new THREE.PlaneGeometry(reach * 8, reach * 8, 48, 48);
  const seaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uShallow: { value: new THREE.Color("#6eafc6") },
      uDeep: { value: new THREE.Color("#1d4e66") },
    },
    vertexShader: `
      uniform float uTime;
      varying float vWave;
      void main() {
        vec3 moved = position;
        float wave = sin(position.x * 0.045 + uTime * 0.8) * 0.12 + cos(position.z * 0.038 + uTime * 0.55) * 0.1;
        moved.y += wave;
        vWave = wave;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(moved, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      varying float vWave;
      void main() {
        float mixAmt = smoothstep(-0.12, 0.14, vWave);
        gl_FragColor = vec4(mix(uDeep, uShallow, mixAmt), 1.0);
      }
    `,
  });
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.35;
  sea.name = "sea";
  root.add(sea);

  const foam = new THREE.Mesh(
    new THREE.TorusGeometry(reach * 0.955, 1.15, 6, 96),
    new THREE.MeshBasicMaterial({ color: "#f4f7f2", transparent: true, opacity: 0.45 }),
  );
  foam.rotation.x = Math.PI / 2;
  foam.position.y = 0.08;
  foam.name = "foam";
  root.add(foam);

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
      seaMat.uniforms.uTime.value = time;
      foam.material.opacity = 0.38 + Math.sin(time * 1.4) * 0.08;
      void shown;
    },
  };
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
