import * as THREE from "three";
import type { BuildingBody, BuildingMeasures, BuildingSlot, BuildingTemplate } from "@pips/shared";
import {
  bake,
  block,
  bookRow,
  CREAM,
  contact,
  floorMaterial,
  labelMaterial,
  propAnvil,
  propArcade,
  propArmchair,
  propBarrel,
  propBed,
  propBench,
  propBlanket,
  propBlueprints,
  propBookcase,
  propCatBed,
  propCatalogue,
  propChair,
  propCoatHooks,
  propCounter,
  propCup,
  propDryingRack,
  propEasel,
  propEnvelope,
  propFireplace,
  propFrame,
  propGlobe,
  propJars,
  propKiln,
  hearthMaterial,
  lampShadeMaterial,
  propLamp,
  propMap,
  propNotice,
  propPegboard,
  propPigeonholes,
  propPlant,
  propPlinth,
  propRug,
  propSack,
  propScale,
  propSplatter,
  propSpotlight,
  propStool,
  propStove,
  propTable,
  propVase,
  propWardrobe,
  propWreath,
  shaftMaterial,
  WOOD,
  WOOD_DARK,
} from "./props";

export type RoomKind = "cottage" | "library" | "studio" | "gallery" | "mailbox" | "workshop" | "barn";

export type InteriorLife = {
  notes: string[];
  plan: string;
  requests: { title: string; waiting: boolean }[];
  season: "spring" | "summer" | "autumn" | "winter";
};

const TRIANGLE_CAP = 6500;

type Spot = { x: number; z: number; w: number; d: number };

function roomKind(spec: BuildingBody): RoomKind {
  const sign = (spec.sign ?? "").toLowerCase();
  const kinds = new Set(spec.interior.map((slot) => slot.kind));
  if (sign === "studio") return "studio";
  if (sign === "gallery") return "gallery";
  if (sign === "library") return "library";
  if (sign === "mailbox") return "mailbox";
  if (sign === "home") return "cottage";
  if (kinds.has("wall_frame")) return "gallery";
  if (kinds.has("bed") && !kinds.has("easel")) return "cottage";
  if (kinds.has("easel")) return sign.includes("workshop") ? "workshop" : "studio";
  if (kinds.has("bookcase") && kinds.has("desk") && spec.floors === 2) return "library";
  if (kinds.has("desk") && kinds.size <= 2) return "mailbox";
  const template: BuildingTemplate = spec.template;
  if (template === "workshop") return "workshop";
  if (template === "tower") return "library";
  if (template === "pavilion") return "gallery";
  if (template === "stall") return "mailbox";
  if (template === "barn") return "barn";
  return "cottage";
}

function blocked(slots: BuildingSlot[], spot: Spot): boolean {
  return slots.some((slot) => {
    if (slot.position[1] > 0.55) return false;
    const width = Math.max(slot.size[0], 0.3);
    const depth = Math.max(slot.size[2], 0.25);
    return Math.abs(slot.position[0] - spot.x) < (width + spot.w) / 2 + 0.08 && Math.abs(slot.position[2] - spot.z) < (depth + spot.d) / 2 + 0.08;
  });
}

function at(width: number, depth: number, nx: number, nz: number): { x: number; z: number } {
  return {
    x: nx * Math.max(0.35, width / 2 - 0.62),
    z: nz * Math.max(0.35, depth / 2 - 0.58),
  };
}

function tryAdd(parent: THREE.Object3D, slots: BuildingSlot[], spot: Spot, build: (group: THREE.Group) => void): boolean {
  if (blocked(slots, spot)) return false;
  const group = new THREE.Group();
  group.position.set(spot.x, 0, spot.z);
  build(group);
  parent.add(group);
  return true;
}

function wainscot(parent: THREE.Object3D, width: number, depth: number): void {
  const y = 0.48;
  const inset = 0.04;
  block(parent, width - 0.2, 0.9, 0.04, "#efe6d4", 0, y, -depth / 2 + inset);
  block(parent, 0.04, 0.9, depth - 0.3, "#efe6d4", -width / 2 + inset, y, -0.08);
  block(parent, 0.04, 0.9, depth - 0.3, "#efe6d4", width / 2 - inset, y, -0.08);
  block(parent, width - 0.28, 0.06, 0.03, WOOD_DARK, 0, 0.92, -depth / 2 + inset + 0.02);
}

function curtains(parent: THREE.Object3D, width: number, depth: number): void {
  for (const side of [-1, 1]) {
    block(parent, 0.08, 0.7, 0.04, "#8e3b28", side * (width / 2 - 0.1), 1.35, -depth * 0.05);
    block(parent, 0.22, 0.04, 0.05, WOOD, side * (width / 2 - 0.1), 1.72, -depth * 0.05);
  }
}

function shafts(parent: THREE.Object3D, width: number): void {
  for (const side of [-1, 1]) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 1.3), shaftMaterial);
    mesh.position.set(side * (width / 2 - 0.35), 1.15, 0.05);
    mesh.rotation.y = side * 0.4;
    mesh.rotation.x = 0.15;
    mesh.userData.keep = true;
    mesh.userData.shaft = true;
    parent.add(mesh);
  }
}

function dust(parent: THREE.Object3D): void {
  const positions: number[] = [];
  for (let index = 0; index < 8; index += 1) {
    positions.push(Math.sin(index * 2.1) * 0.35, 0.7 + (index % 4) * 0.22, Math.cos(index * 1.7) * 0.25);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color: "#fff6ea", size: 0.035, transparent: true, opacity: 0.7, depthWrite: false }));
  points.userData.keep = true;
  points.name = "dust";
  parent.add(points);
}

function seasonGroups(parent: THREE.Object3D, kind: RoomKind, width: number, depth: number): void {
  const seasons = ["spring", "summer", "autumn", "winter"] as const;
  for (const season of seasons) {
    const group = new THREE.Group();
    group.name = `season-${season}`;
    group.userData.keep = true;
    group.visible = season === "summer";
    if ((season === "spring" || season === "summer") && kind !== "mailbox") {
      const vase = new THREE.Group();
      const spot = at(width, depth, kind === "cottage" ? 0.92 : 0.78, kind === "cottage" ? 0.88 : -0.72);
      vase.position.set(spot.x, 0, spot.z);
      propVase(vase);
      group.add(vase);
    }
    if (season === "autumn" || season === "winter") {
      const wreath = new THREE.Group();
      wreath.position.set(0, 0, -depth / 2 + 0.08);
      propWreath(wreath);
      group.add(wreath);
    }
    if (season === "winter" && (kind === "cottage" || kind === "library")) {
      const blanket = new THREE.Group();
      const spot = at(width, depth, -0.35, -0.1);
      blanket.position.set(spot.x, 0, spot.z);
      propBlanket(blanket);
      group.add(blanket);
    }
    parent.add(group);
  }
}

function lightsFor(kind: RoomKind, width: number, depth: number): { x: number; y: number; z: number; color: string; intensity: number; distance: number }[] {
  const back = at(width, depth, 0.05, -0.75);
  const mid = at(width, depth, -0.1, 0.05);
  if (kind === "cottage") {
    return [
      { x: back.x, y: 0.7, z: back.z, color: "#ff8a3d", intensity: 1.1, distance: 4.2 },
      { x: mid.x, y: 1.55, z: mid.z, color: "#ffd7a1", intensity: 0.45, distance: 4.5 },
    ];
  }
  if (kind === "library") {
    return [
      { x: at(width, depth, 0.35, 0.2).x, y: 1.15, z: at(width, depth, 0.35, 0.2).z, color: "#9fbf7a", intensity: 0.7, distance: 3.6 },
      { x: mid.x, y: 1.7, z: mid.z, color: "#ffd7a1", intensity: 0.35, distance: 4 },
    ];
  }
  if (kind === "workshop") {
    const forge = at(width, depth, 1.02, -1.0);
    return [
      { x: forge.x, y: 0.7, z: forge.z, color: "#ff7a32", intensity: 1.2, distance: 5 },
      { x: mid.x, y: 1.8, z: mid.z, color: "#ffd7a1", intensity: 0.3, distance: 6 },
    ];
  }
  if (kind === "gallery") {
    return [
      { x: at(width, depth, -0.4, -0.4).x, y: 2.0, z: at(width, depth, -0.4, -0.4).z, color: "#fff6ea", intensity: 0.55, distance: 5 },
      { x: at(width, depth, 0.45, -0.35).x, y: 2.0, z: at(width, depth, 0.45, -0.35).z, color: "#fff6ea", intensity: 0.55, distance: 5 },
    ];
  }
  return [
    { x: mid.x, y: 1.6, z: mid.z, color: "#ffd7a1", intensity: 0.7, distance: Math.max(3.5, width) },
    { x: back.x, y: 1.3, z: back.z, color: "#ffc48a", intensity: 0.4, distance: 4 },
  ];
}

function furnish(parent: THREE.Object3D, kind: RoomKind, spec: BuildingBody, measures: BuildingMeasures): void {
  const { width, depth } = measures;
  const slots = spec.interior;
  const drop = (nx: number, nz: number, w: number, d: number, build: (group: THREE.Group) => void, force = false) => {
    const spot = at(width, depth, nx, nz);
    if (force) {
      const group = new THREE.Group();
      group.position.set(spot.x, 0, spot.z);
      build(group);
      parent.add(group);
      return;
    }
    tryAdd(parent, slots, { ...spot, w, d }, build);
  };

  if (kind === "cottage") {
    drop(0, -0.08, 1.6, 1.1, (group) => propRug(group, Math.min(1.7, width * 0.55), Math.min(1.15, depth * 0.42)), true);
    drop(0.05, -0.72, 0.85, 0.4, (group) => propFireplace(group), true);
    drop(-0.95, 0.85, 0.55, 0.48, (group) => propStove(group));
    drop(0.95, -0.9, 0.7, 0.42, (group) => propWardrobe(group));
    drop(-0.05, 0.9, 0.36, 0.36, (group) => propCatBed(group));
    drop(-0.92, 0.15, 0.2, 0.15, (group) => propCoatHooks(group));
    drop(0.9, 0.15, 0.28, 0.28, (group) => propPlant(group));
    drop(-0.15, 0.4, 0.4, 0.4, (group) => propChair(group, 0.4));
  } else if (kind === "library") {
    drop(0, 0.2, 1.1, 0.8, (group) => propRug(group, Math.min(1.2, width * 0.48), Math.min(0.85, depth * 0.34), "#2c455c"));
    drop(-0.9, 0.2, 0.5, 0.34, (group) => propCatalogue(group));
    drop(1, -0.55, 0.12, 0.55, (group) => {
      group.rotation.y = Math.PI / 2;
      propMap(group);
    });
    drop(-0.2, 0.95, 0.62, 0.58, (group) => propArmchair(group, 0.6));
  } else if (kind === "studio") {
    drop(0.15, 0.05, 1.8, 1.3, (group) => propRug(group, Math.min(2.2, width * 0.4), Math.min(1.5, depth * 0.35), "#6e5a78"));
    drop(0.55, 0.15, 0.8, 0.55, (group) => {
      propTable(group, 1.1, 0.6);
      propJars(group, 0.86);
      propCup(group, 0.9);
    });
    drop(-0.7, -0.15, 0.95, 0.4, (group) => propDryingRack(group));
    drop(0.98, -0.2, 0.12, 0.9, (group) => {
      group.rotation.y = -Math.PI / 2;
      propPegboard(group);
    });
    drop(-0.8, -0.75, 0.5, 0.3, (group) => propBlueprints(group));
    drop(0.8, -0.7, 0.45, 0.45, (group) => propPlinth(group, 0.55));
    drop(0.45, 0.4, 0.35, 0.35, (group) => propStool(group));
    drop(0.1, 0.25, 0.4, 0.3, (group) => propSplatter(group));
    drop(-0.85, 0.45, 0.35, 0.35, (group) => propPlant(group));
  } else if (kind === "gallery") {
    drop(0, 0.15, 1.4, 2.2, (group) => propRug(group, Math.min(1.2, width * 0.28), Math.min(2.2, depth * 0.5), "#2a241c"));
    drop(0, 0.35, 1.2, 0.45, (group) => propBench(group, Math.min(1.3, width * 0.28)));
    drop(-0.85, 0.4, 0.4, 0.2, (group) => {
      const sign = new THREE.Group();
      block(sign, 0.5, 0.28, 0.04, WOOD_DARK, 0, 1.4, 0);
      const face = block(sign, 0.4, 0.18, 0.02, CREAM, 0, 1.4, 0.03);
      face.material = labelMaterial("Gallery");
      face.userData.keep = true;
      group.add(sign);
    });
    drop(-0.55, -0.72, 0.2, 0.2, (group) => propSpotlight(group, Math.min(2.05, measures.wallHeight - 0.35)));
    drop(0.5, -0.72, 0.2, 0.2, (group) => propSpotlight(group, Math.min(2.05, measures.wallHeight - 0.35)));
    drop(0.85, 0.15, 0.35, 0.35, (group) => propPlant(group));
    drop(-0.9, -0.2, 0.7, 0.12, (group) => propFrame(group, 0.5, 0.4));
    drop(0.9, -0.55, 0.7, 0.12, (group) => propFrame(group, 0.46, 0.36));
  } else if (kind === "mailbox") {
    drop(-0.72, 0.7, 0.4, 0.4, (group) => propSack(group));
    drop(-1, 0.15, 0.1, 0.45, (group) => {
      group.rotation.y = -Math.PI / 2;
      propNotice(group);
    });
    drop(0.85, 0.7, 0.28, 0.28, (group) => propPlant(group));
  } else if (kind === "workshop") {
    drop(1.02, -1.0, 0.7, 0.6, (group) => propKiln(group), true);
    drop(0.82, 0.2, 0.42, 0.32, (group) => propAnvil(group));
    drop(-0.8, -0.6, 0.45, 0.45, (group) => propBarrel(group));
    drop(0.85, 0.4, 0.45, 0.45, (group) => propBarrel(group));
    drop(-0.9, 0.05, 0.2, 0.2, (group) => propPegboard(group));
    drop(0.7, -0.75, 0.4, 0.3, (group) => propStool(group));
    drop(-0.4, 0.45, 0.35, 0.35, (group) => propPlant(group));
  } else {
    drop(0, 0.05, 1.6, 1.1, (group) => propRug(group, Math.min(1.8, width * 0.4), Math.min(1.2, depth * 0.35), "#7d5434"));
    drop(0.7, -0.7, 0.45, 0.45, (group) => propBarrel(group));
    drop(-0.75, -0.65, 0.45, 0.45, (group) => propBarrel(group));
    drop(0, -0.82, 0.9, 0.15, (group) => propPegboard(group));
    drop(0.15, 0.45, 1.1, 0.4, (group) => propBench(group, Math.min(1.2, width * 0.3)));
    drop(-0.55, 0.35, 0.3, 0.3, (group) => propLamp(group, 0.7));
    drop(0.8, 0.2, 0.35, 0.35, (group) => propPlant(group));
    drop(-0.2, -0.4, 0.4, 0.4, (group) => propSack(group));
  }
}

export function dressInterior(interior: THREE.Group, spec: BuildingBody, measures: BuildingMeasures): RoomKind {
  const kind = roomKind(spec);
  interior.userData.roomKind = kind;
  const { width, depth, wallHeight, thickness } = measures;
  const floorKind = kind === "gallery" ? "tile" : kind === "barn" || kind === "workshop" ? "board" : "wood";
  const floor = new THREE.Mesh(new THREE.BoxGeometry(width - thickness, 0.08, depth - thickness), floorMaterial(floorKind));
  floor.position.y = 0.06;
  floor.receiveShadow = true;
  floor.name = "floor";
  interior.add(floor);

  const shell = new THREE.Group();
  shell.name = "shell-dress";
  wainscot(shell, width - thickness, depth - thickness);
  curtains(shell, width - thickness, depth - thickness);
  furnish(shell, kind, spec, measures);
  interior.add(shell);
  const triangles = bake(shell);
  if (triangles > TRIANGLE_CAP) {
    shell.traverse((node) => {
      if (node.userData.extra === true) node.visible = false;
    });
  }

  shafts(interior, width);
  dust(interior);
  for (const lamp of lightsFor(kind, width, depth).slice(0, 4)) {
    const light = new THREE.PointLight(lamp.color, lamp.intensity, lamp.distance, 2);
    light.position.set(lamp.x, Math.min(lamp.y, wallHeight - 0.3), lamp.z);
    light.castShadow = false;
    light.userData.base = lamp.intensity;
    light.name = "room-light";
    interior.add(light);
  }
  seasonGroups(interior, kind, width, depth);
  const life = new THREE.Group();
  life.name = "life";
  life.userData.keep = true;
  interior.add(life);
  return kind;
}

export function slotProp(host: THREE.Object3D, slot: BuildingSlot, kind: RoomKind): void {
  const [width, , depth] = slot.size;
  if (kind === "mailbox" && (slot.kind === "desk" || slot.kind === "table")) {
    propCounter(host, Math.min(Math.max(width, 0.9), 1.3));
    const scale = new THREE.Group();
    propScale(scale);
    scale.position.set(width * 0.22, 0.94, 0.05);
    host.add(scale);
    propLamp(host, 0.96);
    const marker = block(host, 0.16, 0.02, 0.12, "#f6f0e4", -0.1, 0.98, 0);
    marker.name = "canvas";
    return;
  }
  if (kind === "mailbox" && (slot.kind === "shelf" || slot.kind === "bookcase")) {
    const holes = new THREE.Group();
    holes.position.y = -slot.position[1];
    propPigeonholes(holes, Math.min(Math.max(width, 0.8), 1.15));
    host.add(holes);
    const marker = block(host, 0.16, 0.1, 0.02, "#f6f0e4", 0, 0.15 - slot.position[1], 0.08);
    marker.name = "canvas";
    return;
  }
  if (kind === "library" && slot.kind === "desk") {
    propTable(host, Math.min(Math.max(width, 0.7), 1.15), Math.min(Math.max(depth, 0.45), 0.65));
    const lamp = new THREE.Group();
    propLamp(lamp, 0.84);
    lamp.position.x = -width * 0.34;
    host.add(lamp);
    const shade = lamp.getObjectByName("lamp-shade");
    if (shade instanceof THREE.Mesh && shade.material instanceof THREE.MeshStandardMaterial) {
      shade.material = shade.material.clone();
      shade.material.color.set("#d7e6c4");
      shade.material.emissive.set("#8fb56a");
    }
    const globe = new THREE.Group();
    propGlobe(globe);
    globe.position.set(width * 0.36, 0.34, 0.02);
    host.add(globe);
    return;
  }
  if (kind === "library" && slot.kind === "bookcase") {
    propBookcase(host, Math.min(Math.max(width, 0.55), 1), Math.min(Math.max(slot.size[1], 1.35), 1.9), Math.min(depth, 0.34));
    return;
  }
  if (slot.kind === "bed") propBed(host, Math.min(width, 1.05), Math.min(Math.max(depth, 1.2), 1.85));
  else if (slot.kind === "table") {
    propTable(host, Math.min(Math.max(width, 0.7), 1.3), Math.min(Math.max(depth, 0.45), 0.7));
    propCup(host, 0.86);
  }
  else if (slot.kind === "desk") {
    propTable(host, Math.min(Math.max(width, 0.7), 1.15), Math.min(Math.max(depth, 0.45), 0.65));
    propLamp(host, 0.84);
    if (kind === "cottage") {
      const diary = block(host, 0.16, 0.03, 0.2, "#8e3b28", -0.12, 0.84, 0.05);
      diary.material = labelMaterial("Diary", "#f6f0e4", "#2a241c");
      diary.userData.keep = true;
    }
  } else if (slot.kind === "workbench") propTable(host, Math.min(Math.max(width, 1), 1.5), Math.min(Math.max(depth, 0.5), 0.7), 0.8);
  else if (slot.kind === "bookcase") propBookcase(host, Math.min(Math.max(width, 0.55), 1), Math.min(Math.max(slot.size[1], 1.35), 1.9), Math.min(depth, 0.34));
  else if (slot.kind === "shelf") {
    propBookcase(host, Math.min(Math.max(width, 0.5), 0.9), Math.min(Math.max(slot.size[1], 0.7), 1.1), 0.26);
  } else if (slot.kind === "easel") propEasel(host);
  else if (slot.kind === "wall_frame") propFrame(host, Math.min(Math.max(width, 0.45), 0.8), Math.min(Math.max(slot.size[1], 0.36), 0.6));
  else if (slot.kind === "plinth") propPlinth(host, Math.min(Math.max(slot.size[1], 0.55), 0.85));
  else if (slot.kind === "screen") propArcade(host);
  else if (slot.kind === "floor_item") {
    block(host, 0.34, 0.22, 0.28, "#6b4630", 0, 0.12, 0);
    block(host, 0.36, 0.04, 0.3, "#4a3224", 0, 0.24, 0);
    const marker = block(host, 0.2, 0.02, 0.16, "#f6f0e4", 0, 0.28, 0);
    marker.name = "canvas";
    contact(host, 0, 0, 0.36, 0.3);
  }
  else {
    propTable(host, Math.min(width, 0.8), Math.min(depth, 0.55), 0.55);
    contact(host, 0, 0, 0.4, 0.4);
  }
}

function clearGroup(group: THREE.Object3D): void {
  for (const child of [...group.children]) group.remove(child);
}

export function applyInteriorLife(building: THREE.Object3D, life: InteriorLife): void {
  const interior = building.userData.interior as THREE.Object3D | undefined;
  const spec = building.userData.spec as BuildingBody | undefined;
  if (!interior || !spec) return;
  const root = interior.getObjectByName("life");
  if (!(root instanceof THREE.Group)) return;
  clearGroup(root);
  const kind = (interior.userData.roomKind as RoomKind | undefined) ?? roomKind(spec);
  for (const season of ["spring", "summer", "autumn", "winter"] as const) {
    const group = interior.getObjectByName(`season-${season}`);
    if (group) group.visible = group.name.endsWith(life.season);
  }
  if (kind === "library") {
    const bookcase = spec.interior.find((slot) => slot.kind === "bookcase");
    const notes = life.notes.slice(0, 8);
    notes.forEach((note, index) => {
      const book = new THREE.Group();
      const x = (bookcase?.position[0] ?? -0.4) - 0.2 + (index % 4) * 0.1;
      const y = 0.55 + Math.floor(index / 4) * 0.28;
      const z = (bookcase?.position[2] ?? -0.4) + 0.08;
      book.position.set(x, y, z);
      bookRow(book, 1, 0, 0.12, 0, 0.08, note);
      if (index < 3) {
        const title = block(book, 0.12, 0.16, 0.02, "#f6f0e4", 0, 0.12, 0.08);
        title.material = labelMaterial(note);
        title.userData.keep = true;
      }
      root.add(book);
    });
    if (life.plan) {
      const desk = spec.interior.find((slot) => slot.kind === "desk");
      const paper = block(root, 0.22, 0.01, 0.16, "#f6f0e4", desk?.position[0] ?? 0.2, 0.86, desk?.position[2] ?? 0.2);
      paper.material = labelMaterial(life.plan);
      paper.userData.keep = true;
    }
  }
  if (kind === "mailbox") {
    const waiting = life.requests.filter((item) => item.waiting).slice(0, 6);
    const answered = life.requests.filter((item) => !item.waiting).slice(0, 4);
    const shown = waiting.length + answered.length > 0 ? life.requests : [];
    if (shown.length === 0) {
      const sample = new THREE.Group();
      sample.position.set(-0.15, 1.15, -spec.footprint.depth / 2 + 0.35);
      propEnvelope(sample, 0, false);
      root.add(sample);
    }
    waiting.forEach((request, index) => {
      const mail = new THREE.Group();
      mail.position.set(-0.3 + (index % 4) * 0.18, 1.05 + Math.floor(index / 4) * 0.2, -spec.footprint.depth / 2 + 0.32);
      propEnvelope(mail, 0, true);
      root.add(mail);
    });
    answered.forEach((request, index) => {
      const mail = new THREE.Group();
      mail.position.set(0.15 + index * 0.12, 0.96, spec.footprint.depth * 0.12);
      propEnvelope(mail, 0, false);
      root.add(mail);
    });
  }
}

export function applyInteriorGlow(root: THREE.Object3D, amount: number): void {
  lampShadeMaterial.emissiveIntensity = 0.22 + amount * 1.8;
  hearthMaterial.emissiveIntensity = 0.45 + amount * 1.6;
  root.traverse((node) => {
    if (node instanceof THREE.PointLight && typeof node.userData.base === "number") {
      node.intensity = node.userData.base * (0.4 + amount * 1.7);
    }
    if (node.userData.shaft === true && node instanceof THREE.Mesh) {
      const material = node.material;
      if (material instanceof THREE.MeshBasicMaterial) material.opacity = 0.16 * (1 - amount * 0.65);
    }
  });
}
