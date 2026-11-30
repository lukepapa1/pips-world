import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  MAX_RULES,
  MAX_SPAWNED,
  STARTER_BLUEPRINTS,
  beginRecipe,
  emptyMechanicWorld,
  ruleCount,
  stepMechanics,
  validateMechanic,
  weatherFor,
  type MechanicRun,
  type MechanicSpec,
  type MechanicWorld,
  type Weather,
} from "@pips/shared";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const gardenPath = path.join(root, "shared/vegetable-garden.json");
const schemaPath = path.join(root, "shared/mechanic.schema.json");
const blueprints = STARTER_BLUEPRINTS.map((item) => item.name);

function gardenSpec(): MechanicSpec {
  const checked = validateMechanic(JSON.parse(fs.readFileSync(gardenPath, "utf8")) as unknown, { blueprints });
  assert.equal("error" in checked, false, "error" in checked ? checked.error : "");
  if ("error" in checked) throw new Error(checked.error);
  return checked.spec;
}

function runOf(spec: MechanicSpec, name = "vegetable_garden"): MechanicRun[] {
  return [{ name, spec }];
}

function seeds(world: MechanicWorld): number {
  return world.stock.find((line) => line.resource === "seed")?.count ?? 0;
}

function clock(tick: number, season: "spring" | "summer" | "autumn" | "winter", weather: Weather) {
  return { tick, season, period: "morning" as const, weather };
}

test("mechanic schema is strict and bounded", () => {
  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8")) as {
    additionalProperties: boolean;
    properties: {
      resources: { maxItems: number };
      stations: { maxItems: number };
      spawners: { maxItems: number };
      creatures: { maxItems: number };
      inventory: { properties: { slots: { maximum: number } } };
      stock: { properties: { capacity: { maximum: number } } };
    };
    $defs: {
      recipe: { properties: { ticks: { minimum: number; maximum: number } }; additionalProperties: boolean };
      spawner: { properties: { every: { minimum: number }; cap: { maximum: number } }; additionalProperties: boolean };
    };
  };
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.properties.resources.maxItems, MAX_RULES);
  assert.equal(schema.properties.stations.maxItems, MAX_RULES);
  assert.equal(schema.properties.spawners.maxItems, MAX_RULES);
  assert.equal(schema.properties.creatures.maxItems, MAX_RULES);
  assert.equal(schema.properties.inventory.properties.slots.maximum, 12);
  assert.equal(schema.properties.stock.properties.capacity.maximum, MAX_SPAWNED);
  assert.equal(schema.$defs.recipe.additionalProperties, false);
  assert.equal(schema.$defs.recipe.properties.ticks.minimum, 1);
  assert.equal(schema.$defs.recipe.properties.ticks.maximum, 48);
  assert.equal(schema.$defs.spawner.additionalProperties, false);
  assert.equal(schema.$defs.spawner.properties.every.minimum, 1);
  assert.equal(schema.$defs.spawner.properties.cap.maximum, MAX_SPAWNED);
});

test("validator allows only known fields, bounded rules, and real blueprints", () => {
  const spec = gardenSpec();
  assert.equal(ruleCount(spec), 8);
  assert.match(errorOf("function grow() {}"), /JSON data/);
  assert.match(errorOf({ ...spec, loop: true }), /unknown field "loop"/);
  const zero = structuredClone(spec);
  const recipe = zero.stations[0]?.recipes[0];
  assert.ok(recipe);
  recipe.ticks = 0;
  assert.match(errorOf(zero), /ticks/);
  const free = structuredClone(spec);
  const spawner = free.spawners[0];
  assert.ok(spawner);
  spawner.every = 0;
  assert.match(errorOf(free), /every/);
  const uncapped = structuredClone(spec) as unknown as { spawners: Array<Record<string, unknown>> };
  delete uncapped.spawners[0]?.cap;
  assert.match(errorOf(uncapped), /cap/);
  const crowded = structuredClone(spec);
  crowded.spawners[0]!.cap = 30;
  crowded.spawners[1]!.cap = 30;
  assert.match(errorOf(crowded), /50/);
  const missing = structuredClone(spec);
  missing.stations[0]!.blueprint = "not_a_bed";
  assert.match(errorOf(missing), /does not exist/);
  const invented = structuredClone(spec);
  invented.spawners[0]!.resource = "moon_milk";
  assert.match(errorOf(invented), /does not exist yet/);
  assert.equal(weatherFor("2026-11-30", "spring"), weatherFor("2026-11-30", "spring"));
  assert.ok(["clear", "cloud", "rain", "snow"].includes(weatherFor("2026-11-30", "winter")));

  const alongside = validateMechanic(
    {
      resources: [{ id: "clay", name: "Clay", icon: "clay" }],
      stations: [
        {
          id: "table",
          name: "Clay table",
          blueprint: "row_marker",
          location: { x: 1, z: 1 },
          capacity: 1,
          recipes: [],
        },
      ],
      spawners: [],
      creatures: [],
      inventory: { slots: 2 },
      stock: { capacity: 4 },
      blueprints: [
        {
          name: "row_marker",
          spec: {
            primitives: [
              { shape: "box", size: [0.4, 0.2, 0.4], position: [0, 0.1, 0], rotation: [0, 0, 0], colour: "#b36a48" },
            ],
          },
        },
      ],
    },
    { blueprints: [] },
  );
  assert.equal("error" in alongside, false, "error" in alongside ? alongside.error : "");

  const known = validateMechanic(
    {
      resources: [],
      stations: [],
      spawners: [
        {
          id: "more_clay",
          name: "More clay",
          resource: "clay",
          every: 2,
          amount: 1,
          cap: 2,
          location: { x: 0, z: 0 },
        },
      ],
      creatures: [],
      inventory: { slots: 2 },
      stock: { capacity: 4 },
    },
    { resources: ["clay"] },
  );
  assert.equal("error" in known, false, "error" in known ? known.error : "");
});

test("seasonal vegetable garden runs without a model", () => {
  const spec = gardenSpec();
  const runs = runOf(spec);
  let world = emptyMechanicWorld();
  const transcript: string[] = ["Vegetable garden"];
  for (const tick of [1, 2, 3]) {
    const stepped = stepMechanics(runs, world, clock(tick, "spring", "clear"));
    world = stepped.world;
    transcript.push(`tick ${tick} spring morning clear`, ...stepped.lines.map((line) => `  ${line}`));
  }
  assert.equal(seeds(world), 2);
  const snail = world.creatures.find((spot) => spot.creature === "snail");
  const bug = world.creatures.find((spot) => spot.creature === "pill_bug");
  assert.ok(snail);
  assert.ok(bug);
  assert.ok(Math.hypot(snail.x - 1.2, snail.z - 0.6) <= 1.4);
  assert.equal(bug.x, 1.4);
  assert.equal(bug.z, 0.8);
  assert.ok(world.spawned.length >= 1);
  assert.ok(world.spawned.length + world.creatures.length <= MAX_SPAWNED);

  let winter = structuredClone(world);
  const seedsBeforeWinter = seeds(winter);
  for (const tick of [4, 5, 6]) {
    const stepped = stepMechanics(runs, winter, clock(tick, "winter", "snow"));
    winter = stepped.world;
    transcript.push(`tick ${tick} winter morning snow`, ...stepped.lines.map((line) => `  ${line}`));
  }
  assert.equal(seeds(winter), seedsBeforeWinter);

  let dry = emptyMechanicWorld();
  dry = stepMechanics(runs, dry, clock(1, "autumn", "clear")).world;
  assert.equal(seeds(dry), 0);
  let wet = emptyMechanicWorld();
  const rained = stepMechanics(runs, wet, clock(1, "autumn", "rain"));
  wet = rained.world;
  transcript.push("tick 1 autumn morning rain", ...rained.lines.map((line) => `  ${line}`));
  assert.equal(seeds(wet), 1);

  const far = beginRecipe(runs, world, 3, "bed", "sow_lettuce", { x: 20, z: 20 });
  assert.equal(far.ok, false);
  assert.match(far.summary, /metres/);
  const started = beginRecipe(runs, world, 3, "bed", "sow_lettuce", { x: 0, z: 0 });
  assert.equal(started.ok, true);
  world = started.world;
  transcript.push(`interact bed sow_lettuce`, `  ${started.summary}`);
  assert.equal(seeds(world), 1);
  assert.equal(world.jobs[0]?.readyTick, 6);

  const diaries: string[] = [];
  for (const tick of [4, 5, 6]) {
    const stepped = stepMechanics(runs, world, clock(tick, "spring", "clear"));
    world = stepped.world;
    diaries.push(...stepped.diaries);
    transcript.push(`tick ${tick} spring morning clear`, ...stepped.lines.map((line) => `  ${line}`));
  }
  assert.equal(world.inventory.find((line) => line.resource === "lettuce")?.count, 1);
  assert.equal(world.jobs.length, 0);
  assert.match(diaries.join("\n"), /Lettuce/);
  assert.match(diaries.join("\n"), /pockets/);
  transcript.push("diary", ...diaries.map((line) => `  ${line}`));

  let again = emptyMechanicWorld();
  let first = emptyMechanicWorld();
  for (const tick of [1, 2, 3]) {
    first = stepMechanics(runs, first, clock(tick, "spring", "clear")).world;
    again = stepMechanics(runs, again, clock(tick, "spring", "clear")).world;
  }
  assert.deepEqual(again, first);
  console.log(transcript.join("\n"));
});

test("a path is finite and a tick stops at the work cap", () => {
  const walked = validateMechanic(
    {
      resources: [],
      stations: [],
      spawners: [],
      creatures: [
        {
          id: "ant",
          name: "Ant",
          icon: "bug",
          behaviour: "follow_path",
          path: [
            { x: 0, z: 0 },
            { x: 1, z: 0 },
            { x: 1, z: 1 },
          ],
        },
      ],
      inventory: { slots: 1 },
      stock: { capacity: 1 },
    },
    {},
  );
  assert.equal("error" in walked, false);
  if ("error" in walked) return;
  let world = emptyMechanicWorld();
  const points = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 0],
  ];
  for (let tick = 1; tick <= 4; tick += 1) {
    world = stepMechanics(runOf(walked.spec, "path"), world, clock(tick, "spring", "clear")).world;
    const ant = world.creatures[0];
    assert.equal(ant?.x, points[tick - 1]?.[0]);
    assert.equal(ant?.z, points[tick - 1]?.[1]);
  }

  const busy = validateMechanic(
    {
      resources: [{ id: "seed", name: "Seed", icon: "seed" }],
      stations: [],
      spawners: [
        {
          id: "seeds",
          name: "Seeds",
          resource: "seed",
          every: 1,
          amount: 1,
          cap: 4,
          location: { x: 0, z: 0 },
        },
      ],
      creatures: [
        { id: "snail", name: "Snail", icon: "bug", behaviour: "wander", home: { x: 0, z: 0 }, radius: 1 },
      ],
      inventory: { slots: 2 },
      stock: { capacity: 4 },
    },
    {},
  );
  assert.equal("error" in busy, false);
  if ("error" in busy) return;
  const capped = stepMechanics(runOf(busy.spec, "busy"), emptyMechanicWorld(), clock(1, "spring", "clear"), 1);
  assert.equal(capped.stoppedEarly, true);
  assert.equal(capped.world.creatures.length, 1);
  assert.equal(capped.world.spawned.length, 0);
  assert.match(capped.lines.join("\n"), /next tick/);
});

function errorOf(value: unknown): string {
  const checked = validateMechanic(value, { blueprints });
  return "error" in checked ? checked.error : "";
}

test("propose saves a draft, and a live garden can be worked by hand", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-mechanic-"));
  process.env.DATA_DIR = dir;
  delete process.env.NTFY_TOPIC;
  delete process.env.VAPID_PRIVATE_KEY;
  const db = await import("./db.js");
  const tools = await import("./tools.js");
  db.openDatabase();
  const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
  const spec = JSON.parse(fs.readFileSync(gardenPath, "utf8")) as Record<string, unknown>;
  const proposed = await tools.executeTool(
    "propose_mechanic",
    { name: "vegetable_garden", spec, reason: "A bed that follows the season." },
    1,
    flags,
  );
  assert.match(proposed.result, /Draft vegetable_garden version 1/);
  assert.equal(proposed.kind, "mechanic");
  const listed = await tools.executeTool("list_mechanics", {}, 1, flags);
  assert.match(listed.result, /vegetable_garden v1 draft/);
  const inspected = await tools.executeTool("inspect_mechanic", { name: "vegetable_garden" }, 1, flags);
  assert.match(inspected.result, /Vegetable bed/);
  assert.match(inspected.result, /garden_bed/);
  assert.match(inspected.result, /Spring seeds/);
  const early = await tools.executeTool("interact", { station: "bed", recipe: "sow_lettuce" }, 1, flags);
  assert.match(early.result, /No live mechanic/);

  db.sqlite().prepare(`UPDATE mechanics SET status = 'live' WHERE name = 'vegetable_garden'`).run();
  const { stepMechanics: step, beginRecipe: start } = await import("@pips/shared");
  const mechanics = await import("./mechanics.js");
  const runs = mechanics.liveRuns();
  assert.equal(runs.length, 1);
  let world = emptyMechanicWorld();
  for (const tick of [1, 2, 3]) world = step(runs, world, clock(tick, "spring", "clear")).world;
  const started = start(runs, world, 3, "bed", "sow_lettuce", { x: 0, z: 0 });
  assert.equal(started.ok, true);
  db.sqlite()
    .prepare(
      `INSERT INTO mechanic_runtime (id, state) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET state = excluded.state`,
    )
    .run(JSON.stringify(started.world));
  const kinds = mechanics.runMechanicsTick(6);
  assert.ok(kinds.includes("diary"));
  const diary = db.listDiary().map((entry) => entry.body).join("\n");
  assert.match(diary, /Lettuce/);
  assert.match(diary, /pockets/);
  console.log(`live garden diary: ${diary}`);
  db.closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});
