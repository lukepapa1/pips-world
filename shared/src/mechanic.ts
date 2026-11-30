import { isBlueprintName, validateBlueprint, type BlueprintSpec } from "./blueprint.js";
import { islandRadius } from "./land.js";

const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
const DAY_PERIODS = ["dawn", "morning", "afternoon", "dusk", "night"] as const;

export type MechanicSeason = (typeof SEASONS)[number];
export type MechanicPeriod = (typeof DAY_PERIODS)[number];

export const MAX_RULES = 20;
export const MAX_SPAWNED = 50;
export const MAX_RECIPE_TICKS = 48;
export const MAX_SPAWN_EVERY = 48;
export const MAX_STATION_CAPACITY = 8;
export const MAX_INVENTORY_SLOTS = 12;
export const MAX_STOCK = 50;
export const MAX_STACK = 20;
export const MAX_PATH_POINTS = 12;
export const MAX_WANDER_RADIUS = 8;
export const MAX_PROPOSED_BLUEPRINTS = 4;
export const WORK_CAP = 40;
export const NEAR_STATION = 2.5;

function locationLimit(): number {
  return islandRadius() - 2;
}

export const MECHANIC_ICONS = [
  "leaf",
  "seed",
  "root",
  "flower",
  "fish",
  "clay",
  "drop",
  "sun",
  "bug",
  "basket",
  "sprout",
  "berry",
] as const;

export type MechanicIcon = (typeof MECHANIC_ICONS)[number];

export const ICON_TINT: Record<MechanicIcon, string> = {
  leaf: "#6a8f4e",
  seed: "#c4a15a",
  root: "#c46b4a",
  flower: "#d47aa8",
  fish: "#6aa0b8",
  clay: "#b36a48",
  drop: "#7eb6d6",
  sun: "#e2b34a",
  bug: "#7d8a4a",
  basket: "#c4a574",
  sprout: "#8fbf6a",
  berry: "#a84a5a",
};

export const WEATHER = ["clear", "cloud", "rain", "snow"] as const;
export type Weather = (typeof WEATHER)[number];

export const CREATURE_BEHAVIOURS = ["wander", "rest", "follow_path"] as const;
export type CreatureBehaviour = (typeof CREATURE_BEHAVIOURS)[number];

export type MechanicPoint = { x: number; z: number };

export type MechanicResource = {
  id: string;
  name: string;
  icon: MechanicIcon;
};

export type MechanicStackLine = {
  resource: string;
  count: number;
};

export type MechanicRecipe = {
  id: string;
  name: string;
  inputs: MechanicStackLine[];
  outputs: MechanicStackLine[];
  ticks: number;
};

export type MechanicStation = {
  id: string;
  name: string;
  blueprint: string;
  location: MechanicPoint;
  capacity: number;
  recipes: MechanicRecipe[];
};

export type MechanicSpawner = {
  id: string;
  name: string;
  resource: string;
  every: number;
  amount: number;
  cap: number;
  location: MechanicPoint;
  season?: MechanicSeason;
  period?: MechanicPeriod;
  weather?: Weather;
  blueprint?: string;
};

export type MechanicCreature = {
  id: string;
  name: string;
  icon: MechanicIcon;
  behaviour: CreatureBehaviour;
  home?: MechanicPoint;
  radius?: number;
  path?: MechanicPoint[];
};

export type ProposedBlueprint = {
  name: string;
  spec: unknown;
};

export type MechanicSpec = {
  resources: MechanicResource[];
  stations: MechanicStation[];
  spawners: MechanicSpawner[];
  creatures: MechanicCreature[];
  inventory: { slots: number };
  stock: { capacity: number };
  blueprints?: { name: string; spec: BlueprintSpec }[];
};

export type MechanicContext = {
  blueprints?: string[];
  resources?: string[];
};

const ID = /^[a-z][a-z0-9_]{0,31}$/;
const LABEL = /^[A-Za-z][A-Za-z0-9' -]{0,39}$/;

const SPEC_KEYS = new Set(["resources", "stations", "spawners", "creatures", "inventory", "stock", "blueprints"]);
const RESOURCE_KEYS = new Set(["id", "name", "icon"]);
const STATION_KEYS = new Set(["id", "name", "blueprint", "location", "capacity", "recipes"]);
const RECIPE_KEYS = new Set(["id", "name", "inputs", "outputs", "ticks"]);
const STACK_KEYS = new Set(["resource", "count"]);
const SPAWNER_KEYS = new Set([
  "id",
  "name",
  "resource",
  "every",
  "amount",
  "cap",
  "location",
  "season",
  "period",
  "weather",
  "blueprint",
]);
const CREATURE_KEYS = new Set(["id", "name", "icon", "behaviour", "home", "radius", "path"]);
const POINT_KEYS = new Set(["x", "z"]);
const INVENTORY_KEYS = new Set(["slots"]);
const STOCK_KEYS = new Set(["capacity"]);
const PROPOSED_KEYS = new Set(["name", "spec"]);

export function isMechanicName(value: string): boolean {
  return ID.test(value);
}

export function ruleCount(spec: Pick<MechanicSpec, "stations" | "spawners" | "creatures">): number {
  const recipes = spec.stations.reduce((sum, station) => sum + station.recipes.length, 0);
  return spec.stations.length + recipes + spec.spawners.length + spec.creatures.length;
}

export function validateMechanic(
  value: unknown,
  context: MechanicContext = {},
): { spec: MechanicSpec } | { error: string } {
  if (typeof value === "string") return { error: "A mechanic is JSON data, not code." };
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: "A mechanic is a JSON object, not code." };
  }
  const raw = value as Record<string, unknown>;
  const unknown = onlyKeys(raw, SPEC_KEYS, "mechanic");
  if (unknown) return { error: unknown };

  const resources = parseResources(raw.resources);
  if ("error" in resources) return resources;
  const knownResources = new Set([...(context.resources ?? []), ...resources.resources.map((item) => item.id)]);

  const knownBlueprints = new Set(context.blueprints ?? []);
  let blueprints: MechanicSpec["blueprints"];
  if (raw.blueprints !== undefined) {
    const proposed = parseBlueprints(raw.blueprints);
    if ("error" in proposed) return proposed;
    blueprints = proposed.blueprints;
    for (const item of proposed.blueprints) knownBlueprints.add(item.name);
  }

  const stations = parseStations(raw.stations, knownResources, knownBlueprints);
  if ("error" in stations) return stations;
  const spawners = parseSpawners(raw.spawners, knownResources, knownBlueprints);
  if ("error" in spawners) return spawners;
  const creatures = parseCreatures(raw.creatures);
  if ("error" in creatures) return creatures;
  const inventory = parseInventory(raw.inventory);
  if ("error" in inventory) return inventory;
  const stock = parseStock(raw.stock);
  if ("error" in stock) return stock;

  const spec: MechanicSpec = {
    resources: resources.resources,
    stations: stations.stations,
    spawners: spawners.spawners,
    creatures: creatures.creatures,
    inventory: inventory.inventory,
    stock: stock.stock,
  };
  if (blueprints && blueprints.length > 0) spec.blueprints = blueprints;

  const rules = ruleCount(spec);
  if (rules < 1) return { error: "A mechanic needs at least one station, spawner, or creature." };
  if (rules > MAX_RULES) {
    return {
      error: `Too many rules (${rules}). The maximum is ${MAX_RULES}. Stations, recipes, spawners, and creatures each count as one.`,
    };
  }
  const ids = [
    ...spec.resources.map((item) => item.id),
    ...spec.stations.map((item) => item.id),
    ...spec.stations.flatMap((station) => station.recipes.map((recipe) => recipe.id)),
    ...spec.spawners.map((item) => item.id),
    ...spec.creatures.map((item) => item.id),
  ];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) return { error: `The id "${id}" is used more than once.` };
    seen.add(id);
  }
  const alive = spec.spawners.reduce((sum, spawner) => sum + spawner.cap, 0) + spec.creatures.length;
  if (alive > MAX_SPAWNED) {
    return { error: `This would keep ${alive} things in the world. The maximum at once is ${MAX_SPAWNED}.` };
  }
  if (spec.stock.capacity + spec.creatures.length > MAX_SPAWNED) {
    return {
      error: `Stock plus creatures would be ${spec.stock.capacity + spec.creatures.length} things. The maximum at once is ${MAX_SPAWNED}.`,
    };
  }
  return { spec };
}

function parseResources(value: unknown): { resources: MechanicResource[] } | { error: string } {
  if (!Array.isArray(value)) return { error: "resources must be a list." };
  if (value.length > MAX_RULES) return { error: `At most ${MAX_RULES} resources.` };
  const resources: MechanicResource[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const where = `resources[${index}]`;
    const row = objectAt(value[index], where);
    if ("error" in row) return row;
    const extra = onlyKeys(row.row, RESOURCE_KEYS, where);
    if (extra) return { error: extra };
    const id = idAt(row.row.id, `${where}.id`);
    if ("error" in id) return id;
    const name = labelAt(row.row.name, `${where}.name`);
    if ("error" in name) return name;
    if (!MECHANIC_ICONS.includes(row.row.icon as MechanicIcon)) {
      return { error: `${where}.icon must be one of: ${MECHANIC_ICONS.join(", ")}.` };
    }
    resources.push({ id: id.id, name: name.label, icon: row.row.icon as MechanicIcon });
  }
  return { resources };
}

function parseStations(
  value: unknown,
  resources: Set<string>,
  blueprints: Set<string>,
): { stations: MechanicStation[] } | { error: string } {
  if (!Array.isArray(value)) return { error: "stations must be a list." };
  if (value.length > MAX_RULES) return { error: `At most ${MAX_RULES} stations.` };
  const stations: MechanicStation[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const where = `stations[${index}]`;
    const row = objectAt(value[index], where);
    if ("error" in row) return row;
    const extra = onlyKeys(row.row, STATION_KEYS, where);
    if (extra) return { error: extra };
    const id = idAt(row.row.id, `${where}.id`);
    if ("error" in id) return id;
    const name = labelAt(row.row.name, `${where}.name`);
    if ("error" in name) return name;
    if (typeof row.row.blueprint !== "string" || !isBlueprintName(row.row.blueprint)) {
      return { error: `${where}.blueprint must be a blueprint name.` };
    }
    if (!blueprints.has(row.row.blueprint)) {
      return { error: `${where}.blueprint "${row.row.blueprint}" does not exist. Propose it under blueprints, or use one that is already live.` };
    }
    const location = pointAt(row.row.location, `${where}.location`);
    if ("error" in location) return location;
    const capacity = whole(row.row.capacity, `${where}.capacity`, 1, MAX_STATION_CAPACITY);
    if ("error" in capacity) return capacity;
    const recipes = parseRecipes(row.row.recipes, `${where}.recipes`, resources);
    if ("error" in recipes) return recipes;
    stations.push({
      id: id.id,
      name: name.label,
      blueprint: row.row.blueprint,
      location: location.point,
      capacity: capacity.value,
      recipes: recipes.recipes,
    });
  }
  return { stations };
}

function parseRecipes(
  value: unknown,
  where: string,
  resources: Set<string>,
): { recipes: MechanicRecipe[] } | { error: string } {
  if (!Array.isArray(value)) return { error: `${where} must be a list.` };
  if (value.length > MAX_RULES) return { error: `${where} has too many recipes.` };
  const recipes: MechanicRecipe[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const at = `${where}[${index}]`;
    const row = objectAt(value[index], at);
    if ("error" in row) return row;
    const extra = onlyKeys(row.row, RECIPE_KEYS, at);
    if (extra) return { error: extra };
    const id = idAt(row.row.id, `${at}.id`);
    if ("error" in id) return id;
    const name = labelAt(row.row.name, `${at}.name`);
    if ("error" in name) return name;
    const inputs = parseStacks(row.row.inputs, `${at}.inputs`, resources);
    if ("error" in inputs) return inputs;
    if (inputs.stacks.length < 1) return { error: `${at} needs at least one input.` };
    const outputs = parseStacks(row.row.outputs, `${at}.outputs`, resources);
    if ("error" in outputs) return outputs;
    if (outputs.stacks.length < 1) return { error: `${at} needs at least one output.` };
    const ticks = whole(row.row.ticks, `${at}.ticks`, 1, MAX_RECIPE_TICKS);
    if ("error" in ticks) return ticks;
    recipes.push({
      id: id.id,
      name: name.label,
      inputs: inputs.stacks,
      outputs: outputs.stacks,
      ticks: ticks.value,
    });
  }
  return { recipes };
}

function parseStacks(
  value: unknown,
  where: string,
  resources: Set<string>,
): { stacks: MechanicStackLine[] } | { error: string } {
  if (!Array.isArray(value)) return { error: `${where} must be a list.` };
  if (value.length > 4) return { error: `${where} can list at most 4 resources.` };
  const stacks: MechanicStackLine[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const at = `${where}[${index}]`;
    const row = objectAt(value[index], at);
    if ("error" in row) return row;
    const extra = onlyKeys(row.row, STACK_KEYS, at);
    if (extra) return { error: extra };
    if (typeof row.row.resource !== "string" || !resources.has(row.row.resource)) {
      return { error: `${at}.resource is not a resource in this mechanic, and it does not exist yet.` };
    }
    const count = whole(row.row.count, `${at}.count`, 1, MAX_STACK);
    if ("error" in count) return count;
    stacks.push({ resource: row.row.resource, count: count.value });
  }
  return { stacks };
}

function parseSpawners(
  value: unknown,
  resources: Set<string>,
  blueprints: Set<string>,
): { spawners: MechanicSpawner[] } | { error: string } {
  if (!Array.isArray(value)) return { error: "spawners must be a list." };
  if (value.length > MAX_RULES) return { error: `At most ${MAX_RULES} spawners.` };
  const spawners: MechanicSpawner[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const where = `spawners[${index}]`;
    const row = objectAt(value[index], where);
    if ("error" in row) return row;
    const extra = onlyKeys(row.row, SPAWNER_KEYS, where);
    if (extra) return { error: extra };
    const id = idAt(row.row.id, `${where}.id`);
    if ("error" in id) return id;
    const name = labelAt(row.row.name, `${where}.name`);
    if ("error" in name) return name;
    if (typeof row.row.resource !== "string" || !resources.has(row.row.resource)) {
      return { error: `${where}.resource is not a resource in this mechanic, and it does not exist yet.` };
    }
    const every = whole(row.row.every, `${where}.every`, 1, MAX_SPAWN_EVERY);
    if ("error" in every) return every;
    const amount = whole(row.row.amount, `${where}.amount`, 1, 5);
    if ("error" in amount) return amount;
    const cap = whole(row.row.cap, `${where}.cap`, 1, MAX_SPAWNED);
    if ("error" in cap) return cap;
    const location = pointAt(row.row.location, `${where}.location`);
    if ("error" in location) return location;
    const spawner: MechanicSpawner = {
      id: id.id,
      name: name.label,
      resource: row.row.resource,
      every: every.value,
      amount: amount.value,
      cap: cap.value,
      location: location.point,
    };
    if (row.row.season !== undefined) {
      if (!SEASONS.includes(row.row.season as MechanicSeason)) {
        return { error: `${where}.season must be spring, summer, autumn, or winter.` };
      }
      spawner.season = row.row.season as MechanicSeason;
    }
    if (row.row.period !== undefined) {
      if (!DAY_PERIODS.includes(row.row.period as MechanicPeriod)) {
        return { error: `${where}.period must be dawn, morning, afternoon, dusk, or night.` };
      }
      spawner.period = row.row.period as MechanicPeriod;
    }
    if (row.row.weather !== undefined) {
      if (!WEATHER.includes(row.row.weather as Weather)) {
        return { error: `${where}.weather must be clear, cloud, rain, or snow.` };
      }
      spawner.weather = row.row.weather as Weather;
    }
    if (row.row.blueprint !== undefined) {
      if (typeof row.row.blueprint !== "string" || !isBlueprintName(row.row.blueprint) || !blueprints.has(row.row.blueprint)) {
        return { error: `${where}.blueprint does not exist. Propose it under blueprints, or use one that is already live.` };
      }
      spawner.blueprint = row.row.blueprint;
    }
    spawners.push(spawner);
  }
  return { spawners };
}

function parseCreatures(value: unknown): { creatures: MechanicCreature[] } | { error: string } {
  if (!Array.isArray(value)) return { error: "creatures must be a list." };
  if (value.length > MAX_RULES) return { error: `At most ${MAX_RULES} creatures.` };
  const creatures: MechanicCreature[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const where = `creatures[${index}]`;
    const row = objectAt(value[index], where);
    if ("error" in row) return row;
    const extra = onlyKeys(row.row, CREATURE_KEYS, where);
    if (extra) return { error: extra };
    const id = idAt(row.row.id, `${where}.id`);
    if ("error" in id) return id;
    const name = labelAt(row.row.name, `${where}.name`);
    if ("error" in name) return name;
    if (!MECHANIC_ICONS.includes(row.row.icon as MechanicIcon)) {
      return { error: `${where}.icon must be one of: ${MECHANIC_ICONS.join(", ")}.` };
    }
    if (!CREATURE_BEHAVIOURS.includes(row.row.behaviour as CreatureBehaviour)) {
      return { error: `${where}.behaviour must be wander, rest, or follow_path.` };
    }
    const behaviour = row.row.behaviour as CreatureBehaviour;
    const creature: MechanicCreature = {
      id: id.id,
      name: name.label,
      icon: row.row.icon as MechanicIcon,
      behaviour,
    };
    if (behaviour === "follow_path") {
      if (row.row.home !== undefined || row.row.radius !== undefined) {
        return { error: `${where} follow_path uses path only.` };
      }
      const path = pathAt(row.row.path, `${where}.path`);
      if ("error" in path) return path;
      creature.path = path.path;
    } else {
      if (row.row.path !== undefined) return { error: `${where} ${behaviour} does not use a path.` };
      const home = pointAt(row.row.home, `${where}.home`);
      if ("error" in home) return home;
      creature.home = home.point;
      if (behaviour === "wander") {
        const radius = numberAt(row.row.radius, `${where}.radius`, 0.4, MAX_WANDER_RADIUS);
        if ("error" in radius) return radius;
        creature.radius = radius.value;
      } else if (row.row.radius !== undefined) {
        return { error: `${where} rest does not use a radius.` };
      }
    }
    creatures.push(creature);
  }
  return { creatures };
}

function parseInventory(value: unknown): { inventory: { slots: number } } | { error: string } {
  const row = objectAt(value, "inventory");
  if ("error" in row) return row;
  const extra = onlyKeys(row.row, INVENTORY_KEYS, "inventory");
  if (extra) return { error: extra };
  const slots = whole(row.row.slots, "inventory.slots", 1, MAX_INVENTORY_SLOTS);
  if ("error" in slots) return slots;
  return { inventory: { slots: slots.value } };
}

function parseStock(value: unknown): { stock: { capacity: number } } | { error: string } {
  const row = objectAt(value, "stock");
  if ("error" in row) return row;
  const extra = onlyKeys(row.row, STOCK_KEYS, "stock");
  if (extra) return { error: extra };
  const capacity = whole(row.row.capacity, "stock.capacity", 1, MAX_STOCK);
  if ("error" in capacity) return capacity;
  return { stock: { capacity: capacity.value } };
}

function parseBlueprints(value: unknown): { blueprints: { name: string; spec: BlueprintSpec }[] } | { error: string } {
  if (!Array.isArray(value)) return { error: "blueprints must be a list." };
  if (value.length > MAX_PROPOSED_BLUEPRINTS) {
    return { error: `At most ${MAX_PROPOSED_BLUEPRINTS} blueprints can be proposed with a mechanic.` };
  }
  const blueprints: { name: string; spec: BlueprintSpec }[] = [];
  const names = new Set<string>();
  for (let index = 0; index < value.length; index += 1) {
    const where = `blueprints[${index}]`;
    const row = objectAt(value[index], where);
    if ("error" in row) return row;
    const extra = onlyKeys(row.row, PROPOSED_KEYS, where);
    if (extra) return { error: extra };
    if (typeof row.row.name !== "string" || !isBlueprintName(row.row.name)) {
      return { error: `${where}.name must be a blueprint name.` };
    }
    if (names.has(row.row.name)) return { error: `Blueprint "${row.row.name}" is proposed twice.` };
    names.add(row.row.name);
    const checked = validateBlueprint(row.row.spec);
    if ("error" in checked) return { error: `${where}.spec: ${checked.error}` };
    blueprints.push({ name: row.row.name, spec: checked.spec });
  }
  return { blueprints };
}

function objectAt(value: unknown, where: string): { row: Record<string, unknown> } | { error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { error: `${where} must be an object.` };
  return { row: value as Record<string, unknown> };
}

const BLOCKED_KEYS = new Set([
  "money",
  "payment",
  "bank",
  "request",
  "requests",
  "publish",
  "publishing",
  "network",
  "url",
  "http",
  "https",
  "webhook",
  "settings",
  "approval",
  "approvals",
]);

function onlyKeys(row: Record<string, unknown>, allowed: Set<string>, where: string): string | null {
  for (const key of Object.keys(row)) {
    if (BLOCKED_KEYS.has(key)) {
      return "A mechanic cannot touch money, requests, publishing, settings, or the network.";
    }
    if (!allowed.has(key)) return `${where} has unknown field "${key}".`;
  }
  return null;
}

function idAt(value: unknown, where: string): { id: string } | { error: string } {
  if (typeof value !== "string" || !ID.test(value)) {
    return { error: `${where} must be lowercase letters, numbers, and underscores.` };
  }
  return { id: value };
}

function labelAt(value: unknown, where: string): { label: string } | { error: string } {
  if (typeof value !== "string" || !LABEL.test(value)) {
    return { error: `${where} must be a short name, letters and spaces.` };
  }
  return { label: value };
}

function whole(value: unknown, where: string, min: number, max: number): { value: number } | { error: string } {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    return { error: `${where} must be a whole number from ${min} to ${max}.` };
  }
  return { value };
}

function numberAt(value: unknown, where: string, min: number, max: number): { value: number } | { error: string } {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    return { error: `${where} must be a number from ${min} to ${max}.` };
  }
  return { value: Math.round(value * 100) / 100 };
}

function pointAt(value: unknown, where: string): { point: MechanicPoint } | { error: string } {
  const row = objectAt(value, where);
  if ("error" in row) return row;
  const extra = onlyKeys(row.row, POINT_KEYS, where);
  if (extra) return { error: extra };
  const limit = locationLimit();
  const x = numberAt(row.row.x, `${where}.x`, -limit, limit);
  if ("error" in x) return x;
  const z = numberAt(row.row.z, `${where}.z`, -limit, limit);
  if ("error" in z) return z;
  return { point: { x: x.value, z: z.value } };
}

function pathAt(value: unknown, where: string): { path: MechanicPoint[] } | { error: string } {
  if (!Array.isArray(value)) return { error: `${where} must be a list of points.` };
  if (value.length < 2 || value.length > MAX_PATH_POINTS) {
    return { error: `${where} needs 2 to ${MAX_PATH_POINTS} points.` };
  }
  const path: MechanicPoint[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const point = pointAt(value[index], `${where}[${index}]`);
    if ("error" in point) return point;
    path.push(point.point);
  }
  return { path };
}

/** Stable weather for a village date. Snow belongs to winter. The same date always returns the same weather. */
export function weatherFor(date: string, season: MechanicSeason): Weather {
  let hash = 0;
  for (const char of date) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  const roll = hash % 10;
  if (season === "winter") {
    if (roll < 4) return "snow";
    if (roll < 7) return "cloud";
    return "clear";
  }
  if (season === "summer") {
    if (roll < 6) return "clear";
    if (roll < 8) return "cloud";
    return "rain";
  }
  if (roll < 3) return "clear";
  if (roll < 6) return "cloud";
  return "rain";
}
