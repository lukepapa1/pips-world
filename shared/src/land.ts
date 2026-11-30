export const VILLAGE_ZONE = 36;
/** Flat village green. The blend ring runs from here out to VILLAGE_BLEND. */
export const VILLAGE_CORE = 40;
export const VILLAGE_BLEND = 60;
export const DISCOVERY_CELL = 20;
export const TRAVEL_UNITS_PER_TICK = 40;
export const REVEAL_RADIUS = 22;
/** A rise above this, across a small footprint, is too steep to build on. */
export const LAND_SLOPE = 0.55;

const DEFAULT_RADIUS = 160;
let radius = DEFAULT_RADIUS;

/** Island radius in world units. The island is about twice this across. */
export function islandRadius(): number {
  return radius;
}

/** Read once at startup. Raising WORLD_RADIUS rebuilds the same island larger. */
export function configureIsland(next: number): void {
  if (!Number.isFinite(next)) return;
  radius = Math.min(480, Math.max(80, next));
}

export function configureIslandFromEnv(raw: string | undefined): void {
  if (raw === undefined || raw.trim() === "") {
    configureIsland(DEFAULT_RADIUS);
    return;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) configureIsland(DEFAULT_RADIUS);
  else configureIsland(parsed);
}

export const BIOMES = ["meadow", "forest", "pine", "marsh", "lake", "beach", "hills", "rocky"] as const;
export type Biome = (typeof BIOMES)[number];

export type LandSample = {
  height: number;
  biome: Biome;
  water: boolean;
  r: number;
  g: number;
  b: number;
};

const RGB: Record<Biome, [number, number, number]> = {
  meadow: [0.56, 0.72, 0.38],
  forest: [0.18, 0.42, 0.28],
  pine: [0.12, 0.28, 0.24],
  marsh: [0.36, 0.48, 0.36],
  lake: [0.27, 0.52, 0.66],
  beach: [0.89, 0.8, 0.62],
  hills: [0.55, 0.62, 0.4],
  rocky: [0.55, 0.52, 0.48],
};

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const span = edge1 - edge0;
  if (span <= 0) return value >= edge1 ? 1 : 0;
  const t = Math.min(1, Math.max(0, (value - edge0) / span));
  return t * t * (3 - 2 * t);
}

const VILLAGE_RGB: [number, number, number] = [0.45, 0.62, 0.34];

type FloorPatch = { x: number; z: number; radius: number; y: number };
let floors: FloorPatch[] = [];

/** Interior floors Pip can stand on. The world registers these from placed buildings. */
export function setGroundFloors(next: FloorPatch[]): void {
  floors = next;
}

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix * 374761393 ^ iz * 668265263, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  return (h % 10000) / 10000;
}

function noise(x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const v00 = hash2(x0, z0);
  const v10 = hash2(x0 + 1, z0);
  const v01 = hash2(x0, z0 + 1);
  const v11 = hash2(x0 + 1, z0 + 1);
  return v00 + (v10 - v00) * u + (v01 - v00) * v + (v00 - v10 - v01 + v11) * u * v;
}

function fbm(x: number, z: number): number {
  let n = 0;
  let amp = 0.55;
  let freq = 1;
  let sum = 0;
  for (let octave = 0; octave < 4; octave += 1) {
    n += noise(x * freq, z * freq) * amp;
    sum += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return n / sum;
}

function lakeCenter(): { x: number; z: number; radius: number } {
  const reach = islandRadius();
  return { x: -reach * 0.28, z: -reach * 0.22, radius: Math.max(16, reach * 0.1) };
}

function hillCenter(): { x: number; z: number; radius: number } {
  const reach = islandRadius();
  return { x: -reach * 0.36, z: reach * 0.1, radius: Math.max(26, reach * 0.18) };
}

function knobCenter(): { x: number; z: number } {
  const reach = islandRadius();
  return { x: reach * 0.22, z: reach * 0.4 };
}

/** Coast radius at this angle, a few units of wobble so the beach is not a perfect circle. */
export function coastRadius(x: number, z: number): number {
  const angle = Math.atan2(z, x);
  const wobble = Math.sin(angle * 5 + 0.6) * 0.018 + (noise(Math.cos(angle) * 3, Math.sin(angle) * 3) - 0.5) * 0.02;
  return islandRadius() * (0.96 + wobble);
}

/** East-south beach, inside the sand, clear of the lake and the hill. */
export function dockPoint(): { x: number; z: number } {
  const angle = 0.22;
  const reach = coastRadius(Math.cos(angle), Math.sin(angle)) - 12;
  return { x: Math.cos(angle) * reach, z: Math.sin(angle) * reach };
}

export function dockPath(): { x: number; z: number }[] {
  const dock = dockPoint();
  return [
    { x: 10, z: 3 },
    { x: dock.x * 0.42, z: dock.z * 0.35 },
    { x: dock.x * 0.78, z: dock.z * 0.72 },
    dock,
  ];
}

function segmentDistance(x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-6) return Math.hypot(x - a.x, z - a.z);
  const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2));
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}

function onDockPath(x: number, z: number, reach: number): boolean {
  const route = dockPath();
  for (let index = 0; index < route.length - 1; index += 1) {
    const a = route[index];
    const b = route[index + 1];
    if (!a || !b) continue;
    if (segmentDistance(x, z, a, b) <= reach) return true;
  }
  return false;
}

function streamDistance(x: number, z: number): number {
  const hill = hillCenter();
  const lake = lakeCenter();
  const dx = lake.x - hill.x;
  const dz = lake.z - hill.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1) return 99;
  const t = Math.min(1, Math.max(0, ((x - hill.x) * dx + (z - hill.z) * dz) / len2));
  if (t < 0.08 || t > 0.92) return 99;
  const wobble = Math.sin(t * 7.5) * 5;
  const px = hill.x + dx * t;
  const pz = hill.z + dz * t + wobble;
  return Math.hypot(x - px, z - pz);
}

export function clampToWorld(x: number, z: number): { x: number; z: number } {
  const limit = coastRadius(x, z) - 8;
  const dist = Math.hypot(x, z);
  if (dist <= limit || dist < 0.001) return { x, z };
  const scale = limit / dist;
  return { x: x * scale, z: z * scale };
}

export function inVillage(x: number, z: number, pad = 0): boolean {
  return Math.hypot(x, z) + pad <= VILLAGE_ZONE;
}

export function cellOf(x: number, z: number): { cx: number; cz: number } {
  return {
    cx: Math.floor(x / DISCOVERY_CELL),
    cz: Math.floor(z / DISCOVERY_CELL),
  };
}

export function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function travelTicks(fromX: number, fromZ: number, toX: number, toZ: number): number {
  const distance = Math.hypot(toX - fromX, toZ - fromZ);
  if (distance < 4) return 1;
  return Math.max(1, Math.ceil(distance / TRAVEL_UNITS_PER_TICK));
}

export function sampleLand(x: number, z: number): LandSample {
  const dist = Math.hypot(x, z);
  const coast = coastRadius(x, z);
  const inland = coast - dist;
  const lake = lakeCenter();
  const hill = hillCenter();
  const knob = knobCenter();
  const lakeDist = Math.hypot(x - lake.x, z - lake.z);
  const hillDist = Math.hypot(x - hill.x, z - hill.z);
  const knobDist = Math.hypot(x - knob.x, z - knob.z);
  const stream = streamDistance(x, z);

  let height = (fbm(x / 88, z / 88) - 0.5) * 1.15 + (fbm(x / 34 + 4, z / 34 - 3) - 0.5) * 0.35;
  if (Math.abs(z) < 10 && x > 36) height = Math.max(0.05, (dist - 40) * 0.012);
  if (hillDist < hill.radius) height += (1 - hillDist / hill.radius) ** 1.7 * 5.2;
  if (knobDist < 6) height += (1 - knobDist / 6) ** 1.4 * 3.4;

  let water = false;
  if (inland < -2) {
    height = -1.15 - Math.min(2.4, (-inland) * 0.02);
    water = true;
  } else if (inland < 16) {
    height = Math.min(height, 0.08 + inland * 0.035);
  }
  if (lakeDist < lake.radius) {
    height = Math.min(height, -0.35);
    if (lakeDist < lake.radius - 3) water = true;
  }
  if (!water && stream < 2.4 && dist > VILLAGE_BLEND) {
    height = Math.min(height, -0.2);
    if (stream < 1.35) water = true;
  }

  const openHeight = height;
  if (dist <= VILLAGE_CORE) height = 0;
  else if (dist < VILLAGE_BLEND) height = openHeight * smoothstep(VILLAGE_CORE, VILLAGE_BLEND, dist);
  if (water && dist > VILLAGE_CORE) height = Math.min(height, openHeight);
  height = Math.max(-2.2, Math.min(12, height));

  let biome: Biome = "meadow";
  if (water && inland < 0) biome = "lake";
  else if (water && lakeDist < lake.radius) biome = "lake";
  else if (water) biome = "lake";
  else if (inland < 18) biome = "beach";
  else if (knobDist < 6 && height > 2.2) biome = "rocky";
  else if (hillDist < hill.radius * 0.85 && height > 1.4) biome = "hills";
  else if (x < -islandRadius() * 0.08 && z > islandRadius() * 0.08 && dist > VILLAGE_BLEND) biome = "forest";

  const tint = 0.94 + (hash2(Math.floor(x * 0.5), Math.floor(z * 0.5)) - 0.5) * 0.1;
  const rgb = RGB[biome];
  let r = rgb[0] * tint;
  let g = rgb[1] * tint;
  let b = rgb[2] * tint;
  if (dist < VILLAGE_BLEND && !water) {
    const blend = dist <= VILLAGE_CORE ? 0 : smoothstep(VILLAGE_CORE, VILLAGE_BLEND, dist);
    const speck = hash2(Math.floor(x * 0.85), Math.floor(z * 0.85));
    const vr = VILLAGE_RGB[0] * (0.9 + speck * 0.16);
    const vg = VILLAGE_RGB[1] * (0.9 + speck * 0.16);
    const vb = VILLAGE_RGB[2] * (0.9 + speck * 0.16);
    r = vr + (r - vr) * blend;
    g = vg + (g - vg) * blend;
    b = vb + (b - vb) * blend;
  }
  return { height, biome, water, r, g, b };
}

export function groundHeightAt(x: number, z: number): number {
  const sample = sampleLand(x, z);
  let height = sample.height;
  const dist = Math.hypot(x, z);
  if (dist > VILLAGE_CORE - 6 && onDockPath(x, z, sample.water ? 1.2 : 1.6)) {
    height = Math.max(height, sample.water ? 0.42 : sample.height + 0.06);
  }
  for (const floor of floors) {
    if (Math.hypot(x - floor.x, z - floor.z) <= floor.radius) height = Math.max(height, floor.y);
  }
  return height;
}

export function buildableLand(x: number, z: number, pad = 0): boolean {
  const samples: number[] = [];
  const offsets: [number, number][] = [
    [0, 0],
    [pad, 0],
    [-pad, 0],
    [0, pad],
    [0, -pad],
  ];
  for (const [dx, dz] of offsets) {
    const sample = sampleLand(x + dx, z + dz);
    if (sample.water) return false;
    if (Math.hypot(x + dx, z + dz) > coastRadius(x + dx, z + dz) - 6) return false;
    samples.push(sample.height);
  }
  const high = Math.max(...samples);
  const low = Math.min(...samples);
  return high - low <= LAND_SLOPE;
}

export function nearestBuildable(x: number, z: number): { x: number; z: number } {
  if (buildableLand(x, z, 0.6)) return { x: round1(x), z: round1(z) };
  const limit = islandRadius();
  for (let ring = 2; ring < limit; ring += 3) {
    const steps = 12 + Math.floor(ring / 8);
    for (let step = 0; step < steps; step += 1) {
      const angle = (step / steps) * Math.PI * 2;
      const px = x + Math.cos(angle) * ring;
      const pz = z + Math.sin(angle) * ring;
      if (buildableLand(px, pz, 0.6)) return { x: round1(px), z: round1(pz) };
    }
  }
  return { x: 4, z: 2 };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export type IslandZone = { id: string; name: string; x: number; z: number; note: string };

/** Areas of the island. They describe the ground. They are not instructions. */
export function islandZones(): IslandZone[] {
  const lake = lakeCenter();
  const hill = hillCenter();
  const reach = islandRadius();
  return [
    { id: "village", name: "Village", x: 0, z: 0, note: "Flat ground at the centre, where the houses stand." },
    {
      id: "woodland-edge",
      name: "Woodland edge",
      x: round1(-reach * 0.22),
      z: round1(reach * 0.28),
      note: "Trees give way to open meadow.",
    },
    {
      id: "lakeside",
      name: "Lakeside",
      x: round1(lake.x + lake.radius + 6),
      z: round1(lake.z + 4),
      note: "Open ground beside the lake.",
    },
    {
      id: "hill",
      name: "Hill shoulder",
      x: round1(hill.x + 16),
      z: round1(hill.z - 8),
      note: "A gentle rise, short of the crest.",
    },
  ];
}

export type Presence = "home" | "leaving" | "away" | "returning";

export type TravelReport = {
  id: string;
  placeId: string;
  placeName: string;
  poiId: string;
  poiName: string;
  tick: number;
  text: string;
  caption: string;
  photoUrl: string | null;
  pending: boolean;
};

export type LandJourney = {
  placeId: string;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  ticksTotal: number;
  ticksDone: number;
  status: "traveling" | "arrived";
};

export type LandVisit = { placeId: string; firstTick: number; lastTick: number; visits: number };
export type LandName = { placeId: string; note: string };
export type LandLog = { tick: number; placeId: string; text: string };
export type LandClaim = { placeId: string; status: "pending" | "approved" | "denied"; x: number; z: number; radius: number };

export type LandView = {
  x: number;
  z: number;
  placeId: string;
  energy: number;
  discovered: string[];
  visited: LandVisit[];
  names: LandName[];
  journey: LandJourney | null;
  log: LandLog[];
  claims: LandClaim[];
  presence: Presence;
  awayMinutes: number;
  islandRadius: number;
  reports: TravelReport[];
};

export function journeyPoint(journey: LandJourney): { x: number; z: number } {
  const t = journey.ticksTotal <= 0 ? 1 : Math.min(1, journey.ticksDone / journey.ticksTotal);
  return {
    x: journey.fromX + (journey.toX - journey.fromX) * t,
    z: journey.fromZ + (journey.toZ - journey.fromZ) * t,
  };
}

export function cellsInRadius(x: number, z: number, reach: number): string[] {
  const keys: string[] = [];
  const steps = Math.ceil(reach / DISCOVERY_CELL) + 1;
  const origin = cellOf(x, z);
  for (let cz = origin.cz - steps; cz <= origin.cz + steps; cz += 1) {
    for (let cx = origin.cx - steps; cx <= origin.cx + steps; cx += 1) {
      const px = (cx + 0.5) * DISCOVERY_CELL;
      const pz = (cz + 0.5) * DISCOVERY_CELL;
      if (Math.hypot(px - x, pz - z) <= reach) keys.push(cellKey(cx, cz));
    }
  }
  return keys;
}
