import { PLACES } from "./places.js";

export const WORLD_SIZE = 600;
export const WORLD_HALF = WORLD_SIZE / 2;
export const VILLAGE_ZONE = 36;
export const DISCOVERY_CELL = 20;
export const TRAVEL_UNITS_PER_TICK = 40;
export const REVEAL_RADIUS = 22;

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

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix * 374761393 ^ iz * 668265263, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  return (h % 10000) / 10000;
}

function noise(x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = fade(x - x0);
  const fz = fade(z - z0);
  const v00 = hash2(x0, z0);
  const v10 = hash2(x0 + 1, z0);
  const v01 = hash2(x0, z0 + 1);
  const v11 = hash2(x0 + 1, z0 + 1);
  return v00 + (v10 - v00) * fx + (v01 - v00) * fz + (v00 - v10 - v01 + v11) * fx * fz;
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

export function shoreX(z: number): number {
  return 150 + Math.sin(z / 48) * 18 + (noise(z / 28, 3.2) - 0.5) * 12;
}

export function riverZ(x: number): number {
  return -58 + x * 0.06 + Math.sin(x / 52) * 18;
}

export function clampToWorld(x: number, z: number): { x: number; z: number } {
  return {
    x: Math.min(WORLD_HALF - 2, Math.max(-WORLD_HALF + 2, x)),
    z: Math.min(WORLD_HALF - 2, Math.max(-WORLD_HALF + 2, z)),
  };
}

export function inVillage(x: number, z: number, radius = 0): boolean {
  return Math.hypot(x, z) + radius <= VILLAGE_ZONE;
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
  const broad = fbm(x / 96, z / 96);
  const fine = fbm(x / 38 + 19, z / 38 - 7);
  let height = (broad - 0.46) * 6.5 + (fine - 0.5) * 1.3;

  const peak = Math.hypot(x + 150, z + 160);
  if (peak < 78) height += (1 - peak / 78) ** 1.6 * 13;
  if (x < -70 && Math.abs(z + 28) < 55) height += (1 - Math.min(1, Math.abs(z + 28) / 55)) * 3.4;
  const mill = Math.hypot(x - 70, z - 115);
  if (mill < 42) height += (1 - mill / 42) * 2.6;
  const caves = Math.hypot(x + 170, z - 90);
  if (caves < 40) height += (1 - caves / 40) * 3.8;
  const ruins = Math.hypot(x + 35, z - 130);
  if (ruins < 28) height += (1 - ruins / 28) * 1.1;

  const shore = shoreX(z);
  const river = Math.abs(z - riverZ(x));
  const lake = Math.hypot(x - 55, z + 70);
  let water = false;
  if (x > shore + 10) {
    height = -1.05;
    water = true;
  } else if (x > shore - 8) {
    height = Math.min(height, 0.12 + (shore + 10 - x) * 0.02);
  }
  if (x < shore - 2 && x > -170 && river < 7) {
    height = Math.min(height, -0.25);
    if (river < 3.4) water = true;
  }
  if (lake < 20) {
    height = Math.min(height, -0.45);
    if (lake < 16.5) water = true;
  }
  if (dist < VILLAGE_ZONE) height = 0;
  else if (dist < VILLAGE_ZONE + 16) height *= (dist - VILLAGE_ZONE) / 16;
  height = Math.max(-1.4, Math.min(15, height));

  let biome: Biome = "meadow";
  if (x > shore + 6) biome = "lake";
  else if (x > shore - 14) biome = "beach";
  else if (water && lake < 22) biome = "lake";
  else if (water) biome = "lake";
  else if (height > 5.5) biome = "rocky";
  else if (x < -80 && z < 20 && z > -90) biome = "pine";
  else if (Math.hypot(x - 40, z + 160) < 36) biome = "marsh";
  else if (height > 2) biome = "hills";
  else if (fine > 0.56 && dist > VILLAGE_ZONE) biome = "forest";

  for (const place of PLACES) {
    if (Math.hypot(x - place.x, z - place.z) < place.radius * 0.72) biome = place.biome;
  }

  const tint = 0.94 + (hash2(Math.floor(x * 0.5), Math.floor(z * 0.5)) - 0.5) * 0.1;
  const rgb = RGB[biome];
  return {
    height,
    biome,
    water: biome === "lake" && (water || x > shore),
    r: rgb[0] * tint,
    g: rgb[1] * tint,
    b: rgb[2] * tint,
  };
}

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
};

export function journeyPoint(journey: LandJourney): { x: number; z: number } {
  const t = journey.ticksTotal <= 0 ? 1 : Math.min(1, journey.ticksDone / journey.ticksTotal);
  return {
    x: journey.fromX + (journey.toX - journey.fromX) * t,
    z: journey.fromZ + (journey.toZ - journey.fromZ) * t,
  };
}

export function cellsInRadius(x: number, z: number, radius: number): string[] {
  const keys: string[] = [];
  const reach = Math.ceil(radius / DISCOVERY_CELL) + 1;
  const origin = cellOf(x, z);
  for (let cz = origin.cz - reach; cz <= origin.cz + reach; cz += 1) {
    for (let cx = origin.cx - reach; cx <= origin.cx + reach; cx += 1) {
      const px = (cx + 0.5) * DISCOVERY_CELL;
      const pz = (cz + 0.5) * DISCOVERY_CELL;
      if (Math.hypot(px - x, pz - z) <= radius) keys.push(cellKey(cx, cz));
    }
  }
  return keys;
}
