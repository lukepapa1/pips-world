import {
  ICON_TINT,
  MAX_SPAWNED,
  MAX_STACK,
  NEAR_STATION,
  WORK_CAP,
  type MechanicCreature,
  type MechanicIcon,
  type MechanicPeriod,
  type MechanicPoint,
  type MechanicRecipe,
  type MechanicSeason,
  type MechanicSpec,
  type MechanicSpawner,
  type MechanicStation,
  type Weather,
} from "./mechanic.js";

export type MechanicRunClock = {
  tick: number;
  season: MechanicSeason;
  period: MechanicPeriod;
  weather: Weather;
};

export type MechanicStack = {
  resource: string;
  name: string;
  count: number;
};

export type SpawnedThing = {
  id: string;
  mechanic: string;
  spawner: string;
  resource: string;
  x: number;
  z: number;
  bornTick: number;
};

export type CreatureSpot = {
  id: string;
  mechanic: string;
  creature: string;
  x: number;
  z: number;
  step: number;
};

export type MechanicJob = {
  id: string;
  mechanic: string;
  station: string;
  recipe: string;
  readyTick: number;
  holding: boolean;
  noted: boolean;
};

export type MechanicWorld = {
  inventory: MechanicStack[];
  stock: MechanicStack[];
  spawned: SpawnedThing[];
  creatures: CreatureSpot[];
  jobs: MechanicJob[];
  spawnedAt: Record<string, number>;
};

export type MechanicMarker = {
  id: string;
  kind: "station" | "spawn" | "creature" | "job";
  x: number;
  z: number;
  icon: string;
  label: string;
  tint: string;
};

export type MechanicView = {
  markers: MechanicMarker[];
  inventory: MechanicStack[];
  stock: MechanicStack[];
};

export type MechanicRun = {
  name: string;
  spec: MechanicSpec;
};

export type StepResult = {
  world: MechanicWorld;
  lines: string[];
  diaries: string[];
  view: MechanicView;
  stoppedEarly: boolean;
};

export function emptyMechanicWorld(): MechanicWorld {
  return { inventory: [], stock: [], spawned: [], creatures: [], jobs: [], spawnedAt: {} };
}

export function isMechanicView(value: unknown): value is MechanicView {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const view = value as Partial<MechanicView>;
  return Array.isArray(view.markers) && Array.isArray(view.inventory) && Array.isArray(view.stock);
}

export function stepMechanics(
  runs: MechanicRun[],
  source: MechanicWorld,
  clock: MechanicRunClock,
  workCap = WORK_CAP,
): StepResult {
  const world = cloneWorld(source);
  const ordered = [...runs].sort((left, right) => left.name.localeCompare(right.name));
  const lines: string[] = [];
  const diaries: string[] = [];
  let work = 0;
  let stoppedEarly = false;

  const take = (): boolean => {
    if (work >= workCap) {
      stoppedEarly = true;
      return false;
    }
    work += 1;
    return true;
  };

  const slots = ordered.length === 0 ? MAX_STACK : Math.min(...ordered.map((run) => run.spec.inventory.slots));
  const stockCap = ordered.length === 0 ? 0 : Math.min(...ordered.map((run) => run.spec.stock.capacity));

  const kept: MechanicJob[] = [];
  for (const job of [...world.jobs].sort((left, right) => left.id.localeCompare(right.id))) {
    if (job.readyTick > clock.tick && !job.holding) {
      kept.push(job);
      continue;
    }
    const run = ordered.find((item) => item.name === job.mechanic);
    const station = run?.spec.stations.find((item) => item.id === job.station);
    const recipe = station?.recipes.find((item) => item.id === job.recipe);
    if (!run || !station || !recipe) continue;
    if (!take()) {
      kept.push(job);
      continue;
    }
    const placed = placeOutputs(world, ordered, station, recipe, slots, stockCap);
    if (placed.ok) {
      lines.push(placed.summary);
      diaries.push(placed.diary);
    } else {
      kept.push({ ...job, holding: true, noted: true });
      if (!job.noted) {
        lines.push(placed.summary);
        diaries.push(placed.diary);
      }
    }
  }
  world.jobs = kept;

  for (const run of ordered) {
    for (const creature of [...run.spec.creatures].sort((left, right) => left.id.localeCompare(right.id))) {
      if (visualCount(world) >= MAX_SPAWNED && !world.creatures.some((spot) => spot.id === creatureId(run.name, creature.id))) {
        stoppedEarly = true;
        continue;
      }
      if (!take()) continue;
      moveCreature(world, run, creature, clock, lines);
    }
  }

  for (const run of ordered) {
    for (const spawner of [...run.spec.spawners].sort((left, right) => left.id.localeCompare(right.id))) {
      if (!spawnerMatches(spawner, clock)) continue;
      const key = `${run.name}/${spawner.id}`;
      const last = world.spawnedAt[key];
      if (last !== undefined && clock.tick - last < spawner.every) continue;
      const alive = world.spawned.filter((thing) => thing.mechanic === run.name && thing.spawner === spawner.id).length;
      const room = Math.min(spawner.amount, spawner.cap - alive, MAX_SPAWNED - visualCount(world), stockCap - stockCount(world));
      if (room <= 0) continue;
      if (!take()) continue;
      let made = 0;
      for (let index = 0; index < room; index += 1) {
        if (stockCount(world) >= stockCap || visualCount(world) >= MAX_SPAWNED) break;
        const spot = offset(key, clock.tick, index);
        const thing: SpawnedThing = {
          id: `${key}:${clock.tick}:${index}`,
          mechanic: run.name,
          spawner: spawner.id,
          resource: spawner.resource,
          x: round2(spawner.location.x + spot.x),
          z: round2(spawner.location.z + spot.z),
          bornTick: clock.tick,
        };
        world.spawned.push(thing);
        addStack(world.stock, ordered, spawner.resource, 1);
        made += 1;
      }
      if (made > 0) {
        world.spawnedAt[key] = clock.tick;
        const label = resourceName(ordered, spawner.resource);
        lines.push(`${spawner.name} left ${made} ${label}. World stock has ${countOf(world.stock, spawner.resource)} ${label}.`);
      }
    }
  }

  if (stoppedEarly) lines.push("The mechanic clock did one batch and saved the rest for the next tick.");
  return { world, lines, diaries, view: viewOf(ordered, world), stoppedEarly };
}

export function beginRecipe(
  runs: MechanicRun[],
  source: MechanicWorld,
  tick: number,
  stationId: string,
  recipeId: string | null,
  pip: MechanicPoint,
): { world: MechanicWorld; summary: string; ok: boolean } {
  const world = cloneWorld(source);
  const ordered = [...runs].sort((left, right) => left.name.localeCompare(right.name));
  const matches = ordered.flatMap((run) =>
    run.spec.stations.filter((station) => station.id === stationId).map((station) => ({ run, station })),
  );
  if (matches.length === 0) return { world: source, summary: `No station is named ${stationId}.`, ok: false };
  if (matches.length > 1) return { world: source, summary: `Two stations are named ${stationId}.`, ok: false };
  const found = matches[0];
  if (!found) return { world: source, summary: `No station is named ${stationId}.`, ok: false };
  const { run, station } = found;
  const distance = Math.hypot(pip.x - station.location.x, pip.z - station.location.z);
  if (distance > NEAR_STATION) {
    return {
      world: source,
      summary: `You are ${distance.toFixed(1)} metres from the ${station.name}. Stand next to it, then interact again.`,
      ok: false,
    };
  }
  if (station.recipes.length === 0) return { world: source, summary: `The ${station.name} has no recipe.`, ok: false };
  const recipe = recipeId
    ? station.recipes.find((item) => item.id === recipeId)
    : station.recipes.length === 1
      ? station.recipes[0]
      : undefined;
  if (!recipe) {
    const names = station.recipes.map((item) => item.id).join(", ");
    return { world: source, summary: `The ${station.name} can ${names}. Name the recipe.`, ok: false };
  }
  const running = world.jobs.filter((job) => job.mechanic === run.name && job.station === station.id).length;
  if (running >= station.capacity) {
    return { world: source, summary: `The ${station.name} is already working on ${running}.`, ok: false };
  }
  const slots = Math.min(...ordered.map((item) => item.spec.inventory.slots));
  const stockCap = Math.min(...ordered.map((item) => item.spec.stock.capacity));
  if (!inventoryRoom(world, recipe.outputs, slots) && stockCount(world) + outputCount(recipe) > stockCap) {
    return { world: source, summary: `There is no room in your pockets or the world stock for ${recipe.name}.`, ok: false };
  }
  const taken = takeInputs(world, ordered, recipe.inputs);
  if (!taken.ok) return { world: source, summary: taken.summary, ok: false };
  world.jobs.push({
    id: `job:${run.name}:${station.id}:${recipe.id}:${tick}:${running}`,
    mechanic: run.name,
    station: station.id,
    recipe: recipe.id,
    readyTick: tick + recipe.ticks,
    holding: false,
    noted: false,
  });
  return {
    world,
    ok: true,
    summary: `Started ${recipe.name} at the ${station.name}. It takes ${recipe.ticks} ticks. ${taken.summary}`,
  };
}

export function viewOf(runs: MechanicRun[], world: MechanicWorld): MechanicView {
  return { markers: markersOf(runs, world), inventory: world.inventory.map(copyStack), stock: world.stock.map(copyStack) };
}

function markersOf(runs: MechanicRun[], world: MechanicWorld): MechanicMarker[] {
  const markers: MechanicMarker[] = [];
  for (const run of runs) {
    for (const station of run.spec.stations) {
      markers.push(marker(`station:${run.name}:${station.id}`, "station", station.location, "basket", station.name));
    }
  }
  for (const thing of world.spawned) {
    const icon = resourceIcon(runs, thing.resource);
    markers.push(
      marker(`spawn:${thing.id}`, "spawn", thing, icon, resourceName(runs, thing.resource)),
    );
  }
  for (const spot of world.creatures) {
    const run = runs.find((item) => item.name === spot.mechanic);
    const creature = run?.spec.creatures.find((item) => item.id === spot.creature);
    markers.push(marker(`creature:${spot.id}`, "creature", spot, creature?.icon ?? "bug", creature?.name ?? spot.creature));
  }
  for (const job of world.jobs) {
    const run = runs.find((item) => item.name === job.mechanic);
    const station = run?.spec.stations.find((item) => item.id === job.station);
    if (!station) continue;
    markers.push(marker(`job:${job.id}`, "job", station.location, "sprout", station.name));
  }
  return markers;
}

function moveCreature(
  world: MechanicWorld,
  run: MechanicRun,
  creature: MechanicCreature,
  clock: MechanicRunClock,
  lines: string[],
): void {
  const id = creatureId(run.name, creature.id);
  let spot = world.creatures.find((item) => item.id === id);
  const created = !spot;
  if (!spot) {
    const origin = creature.home ?? creature.path?.[0] ?? { x: 0, z: 0 };
    spot = { id, mechanic: run.name, creature: creature.id, x: origin.x, z: origin.z, step: 0 };
    world.creatures.push(spot);
  }
  if (creature.behaviour === "rest" && creature.home) {
    const moved = stepToward(spot, creature.home, 0.4);
    if (moved) lines.push(`${creature.name} goes back to rest at ${spot.x}, ${spot.z}.`);
    else if (created) lines.push(`${creature.name} rests at ${spot.x}, ${spot.z}.`);
    return;
  }
  if (creature.behaviour === "follow_path" && creature.path && creature.path.length > 0) {
    if (!created) spot.step = (spot.step + 1) % creature.path.length;
    const point = creature.path[spot.step] ?? creature.path[0];
    if (!point) return;
    spot.x = point.x;
    spot.z = point.z;
    lines.push(`${creature.name} follows the path to ${spot.x}, ${spot.z}.`);
    return;
  }
  const home = creature.home ?? { x: spot.x, z: spot.z };
  const radius = creature.radius ?? 1;
  const next = wanderStep(home, radius, `${id}:${clock.tick}`);
  spot.x = next.x;
  spot.z = next.z;
  spot.step += 1;
  lines.push(`${creature.name} wanders to ${spot.x}, ${spot.z}.`);
}

function placeOutputs(
  world: MechanicWorld,
  runs: MechanicRun[],
  station: MechanicStation,
  recipe: MechanicRecipe,
  slots: number,
  stockCap: number,
): { ok: boolean; summary: string; diary: string } {
  const phrase = recipe.outputs.map((line) => `${line.count} ${resourceName(runs, line.resource)}`).join(" and ");
  const diaryBase = `The ${station.name} finished ${recipe.name}.`;
  if (inventoryRoom(world, recipe.outputs, slots)) {
    for (const line of recipe.outputs) addStack(world.inventory, runs, line.resource, line.count);
    const diary = `${diaryBase} ${phrase} went into my pockets.`;
    return { ok: true, summary: diary, diary };
  }
  if (stockCount(world) + outputCount(recipe) <= stockCap && visualCount(world) + outputCount(recipe) <= MAX_SPAWNED) {
    for (const line of recipe.outputs) {
      for (let index = 0; index < line.count; index += 1) {
        world.spawned.push({
          id: `held:${station.id}:${recipe.id}:${world.spawned.length}`,
          mechanic: "",
          spawner: station.id,
          resource: line.resource,
          x: station.location.x,
          z: station.location.z,
          bornTick: 0,
        });
        addStack(world.stock, runs, line.resource, 1);
      }
    }
    const diary = `${diaryBase} My pockets were full, so ${phrase} stayed in the world stock.`;
    return { ok: true, summary: diary, diary };
  }
  return {
    ok: false,
    summary: `${diaryBase} It is holding ${phrase} until there is room.`,
    diary: `${diaryBase} It is holding ${phrase} until there is room.`,
  };
}

function takeInputs(
  world: MechanicWorld,
  runs: MechanicRun[],
  inputs: MechanicRecipe["inputs"],
): { ok: true; summary: string } | { ok: false; summary: string } {
  for (const line of inputs) {
    const have = countOf(world.inventory, line.resource) + countOf(world.stock, line.resource);
    if (have < line.count) {
      return {
        ok: false,
        summary: `${resourceName(runs, line.resource)} needs ${line.count}. Your pockets and the world stock have ${have}.`,
      };
    }
  }
  const notes: string[] = [];
  for (const line of inputs) {
    let left = line.count;
    const fromPockets = Math.min(left, countOf(world.inventory, line.resource));
    if (fromPockets > 0) {
      removeStack(world.inventory, line.resource, fromPockets);
      left -= fromPockets;
      notes.push(`${fromPockets} ${resourceName(runs, line.resource)} came from my pockets`);
    }
    if (left > 0) {
      removeStack(world.stock, line.resource, left);
      removeSpawned(world, line.resource, left);
      notes.push(`${left} ${resourceName(runs, line.resource)} came from the world stock`);
    }
  }
  return { ok: true, summary: `${notes.join(", ")}.` };
}

function inventoryRoom(world: MechanicWorld, outputs: MechanicRecipe["outputs"], slots: number): boolean {
  const seen = new Set(world.inventory.map((line) => line.resource));
  let extra = 0;
  for (const line of outputs) {
    const stack = countOf(world.inventory, line.resource);
    if (stack + line.count > MAX_STACK) return false;
    if (!seen.has(line.resource)) {
      extra += 1;
      seen.add(line.resource);
    }
  }
  return world.inventory.length + extra <= slots;
}

function addStack(stacks: MechanicStack[], runs: MechanicRun[], resource: string, count: number): void {
  const found = stacks.find((line) => line.resource === resource);
  if (found) {
    found.count += count;
    return;
  }
  stacks.push({ resource, name: resourceName(runs, resource), count });
}

function removeStack(stacks: MechanicStack[], resource: string, count: number): void {
  const found = stacks.find((line) => line.resource === resource);
  if (!found) return;
  found.count -= count;
  if (found.count <= 0) {
    const index = stacks.indexOf(found);
    if (index >= 0) stacks.splice(index, 1);
  }
}

function removeSpawned(world: MechanicWorld, resource: string, count: number): void {
  const matches = world.spawned.filter((thing) => thing.resource === resource);
  const drop = new Set(matches.slice(0, count).map((thing) => thing.id));
  world.spawned = world.spawned.filter((thing) => !drop.has(thing.id));
}

function spawnerMatches(spawner: MechanicSpawner, clock: MechanicRunClock): boolean {
  if (spawner.season && spawner.season !== clock.season) return false;
  if (spawner.period && spawner.period !== clock.period) return false;
  if (spawner.weather && spawner.weather !== clock.weather) return false;
  return true;
}

function resourceName(runs: MechanicRun[], id: string): string {
  for (const run of runs) {
    const found = run.spec.resources.find((item) => item.id === id);
    if (found) return found.name;
  }
  return id;
}

function resourceIcon(runs: MechanicRun[], id: string): MechanicIcon {
  for (const run of runs) {
    const found = run.spec.resources.find((item) => item.id === id);
    if (found) return found.icon;
  }
  return "seed";
}

function countOf(stacks: MechanicStack[], resource: string): number {
  return stacks.find((line) => line.resource === resource)?.count ?? 0;
}

function stockCount(world: MechanicWorld): number {
  return world.stock.reduce((sum, line) => sum + line.count, 0);
}

function outputCount(recipe: MechanicRecipe): number {
  return recipe.outputs.reduce((sum, line) => sum + line.count, 0);
}

function visualCount(world: MechanicWorld): number {
  return world.spawned.length + world.creatures.length;
}

function creatureId(mechanic: string, creature: string): string {
  return `${mechanic}/${creature}`;
}

function marker(id: string, kind: MechanicMarker["kind"], point: MechanicPoint, icon: string, label: string): MechanicMarker {
  const tint = icon in ICON_TINT ? ICON_TINT[icon as MechanicIcon] : "#c4a574";
  return { id, kind, x: point.x, z: point.z, icon, label, tint };
}

function stepToward(spot: CreatureSpot, home: MechanicPoint, distance: number): boolean {
  const dx = home.x - spot.x;
  const dz = home.z - spot.z;
  const length = Math.hypot(dx, dz);
  if (length <= 0.05) {
    spot.x = home.x;
    spot.z = home.z;
    return false;
  }
  const step = Math.min(distance, length);
  spot.x = round2(spot.x + (dx / length) * step);
  spot.z = round2(spot.z + (dz / length) * step);
  return true;
}

function wanderStep(home: MechanicPoint, radius: number, key: string): MechanicPoint {
  const rng = mulberry32(hashString(key));
  const angle = rng() * Math.PI * 2;
  const dist = rng() * radius;
  return { x: round2(home.x + Math.cos(angle) * dist), z: round2(home.z + Math.sin(angle) * dist) };
}

function offset(key: string, tick: number, index: number): MechanicPoint {
  const rng = mulberry32(hashString(`${key}:${tick}:${index}`));
  const angle = rng() * Math.PI * 2;
  const dist = 0.25 + rng() * 0.45;
  return { x: round2(Math.cos(angle) * dist), z: round2(Math.sin(angle) * dist) };
}

function hashString(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function copyStack(line: MechanicStack): MechanicStack {
  return { resource: line.resource, name: line.name, count: line.count };
}

function cloneWorld(source: MechanicWorld): MechanicWorld {
  return {
    inventory: source.inventory.map(copyStack),
    stock: source.stock.map(copyStack),
    spawned: source.spawned.map((thing) => ({ ...thing })),
    creatures: source.creatures.map((spot) => ({ ...spot })),
    jobs: source.jobs.map((job) => ({ ...job })),
    spawnedAt: { ...source.spawnedAt },
  };
}
