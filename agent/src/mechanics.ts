import { randomUUID } from "node:crypto";
import {
  beginRecipe,
  emptyMechanicWorld,
  isMechanicName,
  ruleCount,
  stepMechanics,
  validateMechanic,
  viewOf,
  weatherFor,
  WORK_CAP,
  type MechanicRun,
  type MechanicSpec,
  type MechanicView,
  type MechanicWorld,
  type WorldEvent,
} from "@pips/shared";
import { listRequests, makeEvent, saveEvents, sqlite, updateRequestBody } from "./db.js";
import { broadcast } from "./hub.js";
import { landPosition } from "./landStore.js";
import { fileRequest, setMechanicApproval } from "./requests.js";
import { runtimeConfig } from "./runtimeConfig.js";
import { currentWorldState } from "./season.js";
import { writeWorkshopShot } from "./workshopShot.js";

const MAX_LIVE = 10;
const MAX_NEW_PER_WEEK = 3;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TEST_TICKS = 48;

type MechanicStatus = "draft" | "live" | "archived" | "disabled";

type MechanicRow = {
  name: string;
  version: number;
  spec: string;
  status: MechanicStatus;
  reason: string;
  created_at: string;
};

type ToolOutcome = { result: string; kind: string | null };

function rows(): MechanicRow[] {
  return sqlite().prepare(`SELECT name, version, spec, status, reason, created_at FROM mechanics ORDER BY name, version`).all() as MechanicRow[];
}

function latestRows(): MechanicRow[] {
  const byName = new Map<string, MechanicRow>();
  for (const row of rows()) byName.set(row.name, row);
  return [...byName.values()];
}

function liveBlueprintNames(): string[] {
  const found = sqlite()
    .prepare(`SELECT name FROM blueprints WHERE status = 'live' GROUP BY name`)
    .all() as { name: string }[];
  return found.map((row) => row.name);
}

function resourceIdsFrom(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const resources = (value as { resources?: unknown }).resources;
  if (!Array.isArray(resources)) return [];
  return resources.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const id = (item as { id?: unknown }).id;
    return typeof id === "string" ? [id] : [];
  });
}

function knownResourceIds(): string[] {
  const ids = new Set<string>();
  for (const row of latestRows()) {
    try {
      for (const id of resourceIdsFrom(JSON.parse(row.spec) as unknown)) ids.add(id);
    } catch {
      continue;
    }
  }
  return [...ids];
}

function parseStored(row: MechanicRow): unknown {
  try {
    return JSON.parse(row.spec) as unknown;
  } catch {
    return null;
  }
}

function liveRows(): MechanicRow[] {
  const found = new Map<string, MechanicRow>();
  for (const row of rows()) {
    if (row.status === "live") found.set(row.name, row);
  }
  return [...found.values()];
}

export function liveRuns(tick?: number): MechanicRun[] {
  const blueprints = liveBlueprintNames();
  const live = liveRows();
  const resources = live.flatMap((row) => resourceIdsFrom(parseStored(row)));
  const runs: MechanicRun[] = [];
  for (const row of live) {
    const checked = validateMechanic(parseStored(row), { blueprints, resources });
    if ("error" in checked) {
      if (tick === undefined) console.error(`Mechanic ${row.name} was skipped: ${checked.error}`);
      else disableVersion(row, tick, "It could not be read.");
      continue;
    }
    runs.push({ name: row.name, spec: checked.spec });
  }
  runs.sort((left, right) => left.name.localeCompare(right.name));
  if (runs.length <= MAX_LIVE) return runs;
  if (tick !== undefined) {
    for (const extra of runs.slice(MAX_LIVE)) {
      const row = live.find((item) => item.name === extra.name);
      if (row) disableVersion(row, tick, "Ten mechanics are already live.");
    }
  }
  return runs.slice(0, MAX_LIVE);
}

function loadWorld(): MechanicWorld {
  const row = sqlite().prepare(`SELECT state FROM mechanic_runtime WHERE id = 1`).get() as { state: string } | undefined;
  if (!row) return emptyMechanicWorld();
  try {
    const parsed = JSON.parse(row.state) as Partial<MechanicWorld>;
    if (!parsed || !Array.isArray(parsed.inventory) || !Array.isArray(parsed.stock)) return emptyMechanicWorld();
    return {
      inventory: parsed.inventory,
      stock: parsed.stock,
      spawned: Array.isArray(parsed.spawned) ? parsed.spawned : [],
      creatures: Array.isArray(parsed.creatures) ? parsed.creatures : [],
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      spawnedAt: parsed.spawnedAt && typeof parsed.spawnedAt === "object" ? parsed.spawnedAt : {},
    };
  } catch {
    return emptyMechanicWorld();
  }
}

function saveWorld(world: MechanicWorld): void {
  sqlite()
    .prepare(
      `INSERT INTO mechanic_runtime (id, state) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET state = excluded.state`,
    )
    .run(JSON.stringify(world));
}

function publishMechanic(
  tick: number,
  action: "draft" | "step" | "craft",
  name: string,
  summary: string,
  view: MechanicView,
): void {
  const event = makeEvent<Extract<WorldEvent, { kind: "mechanic" }>>("mechanic", {
    action,
    name,
    summary,
    markers: view.markers,
    inventory: view.inventory,
    stock: view.stock,
  }, tick);
  saveEvents([event]);
  broadcast({ type: "event", event });
}

function publishDiary(tick: number, body: string): void {
  const event = makeEvent<Extract<WorldEvent, { kind: "diary" }>>("diary", { entryId: randomUUID(), body }, tick);
  saveEvents([event]);
  broadcast({ type: "event", event });
}

export function mechanicView(): MechanicView {
  const runs = liveRuns();
  if (runs.length === 0) return { markers: [], inventory: [], stock: [] };
  return viewOf(runs, loadWorld());
}

export function mechanicsBrief(): string {
  const latest = latestRows();
  if (latest.length === 0 && liveRows().length === 0) return "";
  const drafts = latest.filter((row) => row.status === "draft").map((row) => `${row.name} v${row.version}`);
  const live = liveRows().map((row) => `${row.name} v${row.version}`);
  const world = loadWorld();
  const pockets = world.inventory.map((line) => `${line.count} ${line.name}`).join(", ");
  const stock = world.stock.map((line) => `${line.count} ${line.name}`).join(", ");
  return [
    drafts.length > 0 ? `Drafts: ${drafts.join(", ")}.` : "",
    live.length > 0 ? `Live: ${live.join(", ")}.` : "",
    pockets ? `Pockets: ${pockets}.` : "",
    stock ? `World stock: ${stock}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function runMechanicsTick(tick: number, workCap = WORK_CAP): string[] {
  if (!workshopOn()) return [];
  try {
    const runs = liveRuns(tick);
    if (runs.length === 0) return [];
    const state = currentWorldState();
    const clock = {
      tick,
      season: state.season,
      period: state.period,
      weather: weatherFor(state.date, state.season),
    };
    let world = loadWorld();
    const lines: string[] = [];
    const diaries: string[] = [];
    const kinds: string[] = [];
    for (const run of runs) {
      const row = liveRows().find((item) => item.name === run.name);
      try {
        const stepped = stepMechanics([run], world, clock, workCap);
        const alive = aliveCount(stepped.world, run.name);
        if (stepped.stoppedEarly || alive > declaredAlive(run.spec)) {
          if (row) {
            disableVersion(row, tick, stepped.stoppedEarly ? "It used more work than its budget." : "It tried to spawn more than its cap.");
            kinds.push("workshop");
          }
          continue;
        }
        world = stepped.world;
        lines.push(...stepped.lines);
        diaries.push(...stepped.diaries);
      } catch (error) {
        const message = error instanceof Error ? error.message : "It stopped on an error.";
        if (row) {
          disableVersion(row, tick, message);
          kinds.push("workshop");
        }
      }
    }
    saveWorld(world);
    if (lines.length > 0) {
      publishMechanic(tick, "step", runs.map((run) => run.name).join(", "), lines.join("\n"), viewOf(liveRuns(), world));
      kinds.push("mechanic");
    }
    for (const body of diaries) {
      publishDiary(tick, body);
      kinds.push("diary");
    }
    return kinds;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Mechanics tick failed.";
    console.error(`Mechanics tick ${tick} skipped: ${message}`);
    return [];
  }
}

function specFrom(args: Record<string, unknown>): unknown {
  if (args.spec && typeof args.spec === "object" && !Array.isArray(args.spec) && Object.keys(args.spec).length > 0) {
    return args.spec;
  }
  if (typeof args.spec_json === "string" && args.spec_json.trim()) {
    return JSON.parse(args.spec_json) as unknown;
  }
  return args.spec;
}

export function proposeMechanic(args: Record<string, unknown>, tick: number): ToolOutcome {
  if (!workshopOn()) return { result: "The workshop is off.", kind: "workshop" };
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (!isMechanicName(name)) return { result: "name must be lowercase letters, numbers, and underscores.", kind: null };
  if (!reason) return { result: "reason is empty.", kind: null };
  if (reason.length > 400) return { result: "reason is too long.", kind: null };
  let value: unknown;
  try {
    value = specFrom(args);
  } catch {
    return { result: "spec_json is not JSON.", kind: null };
  }
  const checked = validateMechanic(value, { blueprints: liveBlueprintNames(), resources: knownResourceIds() });
  if ("error" in checked) return { result: checked.error, kind: null };
  const version = nextVersion(name);
  if (version === 1 && proposedThisWeek() >= MAX_NEW_PER_WEEK) {
    return {
      result: "Three new mechanics this week is the most. You can revise one you already proposed.",
      kind: null,
    };
  }
  sqlite()
    .prepare(
      `INSERT INTO mechanics (name, version, spec, status, reason, created_at)
       VALUES (?, ?, ?, 'draft', ?, ?)`,
    )
    .run(name, version, JSON.stringify(checked.spec), reason, new Date().toISOString());
  const rules = ruleCount(checked.spec);
  const summary = `Draft ${name} version ${version} is saved. ${rules} rules. It does not run while it is a draft.`;
  publishMechanic(tick, "draft", name, summary, mechanicView());
  return { result: summary, kind: "mechanic" };
}

export function listMechanics(): ToolOutcome {
  const names = [...new Set(rows().map((row) => row.name))];
  if (names.length === 0) return { result: "No mechanics yet.", kind: null };
  const text = names
    .map((name) => {
      const versions = rows().filter((row) => row.name === name);
      const live = versions.find((row) => row.status === "live");
      const latest = versions[versions.length - 1];
      const row = live ?? latest;
      if (!row) return "";
      const newer = live && latest && latest.version !== live.version ? ` Latest is v${latest.version} ${latest.status}.` : "";
      return `${row.name} v${row.version} ${row.status} — ${row.reason}${newer}`;
    })
    .filter(Boolean)
    .join("\n");
  return { result: text, kind: null };
}

export function inspectMechanic(args: Record<string, unknown>): ToolOutcome {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!isMechanicName(name)) return { result: "name must be lowercase letters, numbers, and underscores.", kind: null };
  const versions = rows().filter((row) => row.name === name);
  if (versions.length === 0) return { result: `No mechanic named ${name}.`, kind: null };
  const row = versions.find((item) => item.status === "live") ?? versions[versions.length - 1];
  if (!row) return { result: `No mechanic named ${name}.`, kind: null };
  const checked = validateMechanic(parseStored(row), { blueprints: liveBlueprintNames(), resources: knownResourceIds() });
  if ("error" in checked) return { result: `${name} version ${row.version} could not be read. ${checked.error}`, kind: null };
  return { result: describe(row, checked.spec, versions.length), kind: null };
}

export function interactStation(args: Record<string, unknown>, tick: number): ToolOutcome {
  if (!workshopOn()) return { result: "The workshop is off.", kind: "workshop" };
  const station = typeof args.station === "string" ? args.station.trim() : "";
  const recipe = typeof args.recipe === "string" && args.recipe.trim() ? args.recipe.trim() : null;
  if (!station) return { result: "station is empty.", kind: null };
  const runs = liveRuns();
  if (runs.length === 0) return { result: "No live mechanic has a station.", kind: null };
  const here = landPosition();
  const started = beginRecipe(runs, loadWorld(), tick, station, recipe, { x: here.x, z: here.z });
  if (!started.ok) return { result: started.summary, kind: null };
  saveWorld(started.world);
  publishMechanic(tick, "craft", station, started.summary, viewOf(runs, started.world));
  return { result: started.summary, kind: "mechanic" };
}

function nextVersion(name: string): number {
  const row = sqlite().prepare(`SELECT MAX(version) AS version FROM mechanics WHERE name = ?`).get(name) as
    | { version: number | null }
    | undefined;
  return (row?.version ?? 0) + 1;
}

function describe(row: MechanicRow, spec: MechanicSpec, versions: number): string {
  const lines = [
    `${row.name} version ${row.version}, ${row.status}.`,
    versions > 1 ? `${versions} versions. This is the latest.` : "",
    `Reason: ${row.reason}`,
    `Rules: ${ruleCount(spec)}.`,
    spec.resources.length > 0
      ? `Resources: ${spec.resources.map((item) => `${item.name} (${item.icon})`).join(", ")}.`
      : "Resources: none.",
  ];
  for (const station of spec.stations) {
    lines.push(
      `Station ${station.name} (${station.id}) at ${station.location.x}, ${station.location.z}, blueprint ${station.blueprint}, capacity ${station.capacity}.`,
    );
    for (const recipe of station.recipes) {
      const inputs = recipe.inputs.map((item) => `${item.count} ${item.resource}`).join(", ");
      const outputs = recipe.outputs.map((item) => `${item.count} ${item.resource}`).join(", ");
      lines.push(`  ${recipe.name}: ${inputs} -> ${outputs} over ${recipe.ticks} ticks.`);
    }
  }
  for (const spawner of spec.spawners) {
    const when = [spawner.season, spawner.period, spawner.weather].filter(Boolean).join(", ");
    lines.push(
      `Spawner ${spawner.name}: ${spawner.amount} ${spawner.resource} every ${spawner.every} ticks, cap ${spawner.cap}${when ? `, ${when}` : ""}.`,
    );
  }
  for (const creature of spec.creatures) {
    lines.push(`Creature ${creature.name}: ${creature.behaviour}.`);
  }
  if (spec.blueprints && spec.blueprints.length > 0) {
    lines.push(`Proposed blueprints: ${spec.blueprints.map((item) => item.name).join(", ")}.`);
  }
  lines.push(`Inventory slots: ${spec.inventory.slots}. World stock capacity: ${spec.stock.capacity}.`);
  return lines.filter(Boolean).join("\n");
}

function workshopOn(): boolean {
  return runtimeConfig().workshopEnabled;
}

function displayName(name: string): string {
  return name.replaceAll("_", " ");
}

function proposedThisWeek(now = Date.now()): number {
  const names = new Set<string>();
  for (const row of rows()) {
    if (row.version !== 1) continue;
    if (now - Date.parse(row.created_at) <= WEEK_MS) names.add(row.name);
  }
  return names.size;
}

function declaredAlive(spec: MechanicSpec): number {
  return spec.spawners.reduce((sum, spawner) => sum + spawner.cap, 0) + spec.creatures.length;
}

function aliveCount(world: MechanicWorld, name: string): number {
  const spawned = world.spawned.filter((thing) => thing.mechanic === name).length;
  const creatures = world.creatures.filter((spot) => spot.mechanic === name).length;
  return spawned + creatures;
}

function publishWorkshop(
  tick: number,
  action: "test" | "approve" | "rollback" | "disable",
  name: string,
  version: number,
  summary: string,
  rollbackVersion: number | null,
): void {
  const event = makeEvent<Extract<WorldEvent, { kind: "workshop" }>>(
    "workshop",
    { action, name, version, summary, rollbackVersion },
    tick,
  );
  saveEvents([event]);
  broadcast({ type: "event", event });
}

function disableVersion(row: MechanicRow, tick: number, reason: string): void {
  const changed = sqlite()
    .prepare(`UPDATE mechanics SET status = 'disabled' WHERE name = ? AND version = ? AND status = 'live'`)
    .run(row.name, row.version);
  if (changed.changes === 0) return;
  publishWorkshop(tick, "disable", row.name, row.version, `${displayName(row.name)} stopped itself. ${reason}`, null);
}

function loadStaging(name: string, version: number): MechanicWorld {
  const row = sqlite()
    .prepare(`SELECT state FROM mechanic_staging WHERE name = ? AND version = ?`)
    .get(name, version) as { state: string } | undefined;
  if (!row) return emptyMechanicWorld();
  try {
    const parsed = JSON.parse(row.state) as Partial<MechanicWorld>;
    if (!parsed || !Array.isArray(parsed.inventory) || !Array.isArray(parsed.stock)) return emptyMechanicWorld();
    return {
      inventory: parsed.inventory,
      stock: parsed.stock,
      spawned: Array.isArray(parsed.spawned) ? parsed.spawned : [],
      creatures: Array.isArray(parsed.creatures) ? parsed.creatures : [],
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      spawnedAt: parsed.spawnedAt && typeof parsed.spawnedAt === "object" ? parsed.spawnedAt : {},
    };
  } catch {
    return emptyMechanicWorld();
  }
}

function saveStaging(name: string, version: number, world: MechanicWorld, report: string, shot: string): void {
  sqlite()
    .prepare(
      `INSERT INTO mechanic_staging (name, version, state, report, shot, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(name, version) DO UPDATE SET
         state = excluded.state, report = excluded.report, shot = excluded.shot, updated_at = excluded.updated_at`,
    )
    .run(name, version, JSON.stringify(world), report, shot, new Date().toISOString());
}

function stockCounts(world: MechanicWorld): Map<string, number> {
  const counts = new Map<string, number>();
  for (const stack of [...world.inventory, ...world.stock]) {
    counts.set(stack.name, (counts.get(stack.name) ?? 0) + stack.count);
  }
  return counts;
}

function madeLine(before: Map<string, number>, after: Map<string, number>): string {
  const names = [...new Set([...before.keys(), ...after.keys()])].sort();
  const made = names.flatMap((name) => {
    const delta = (after.get(name) ?? 0) - (before.get(name) ?? 0);
    return delta > 0 ? [`${delta} ${name}`] : [];
  });
  return made.length > 0 ? made.join(", ") : "nothing";
}

function askApproval(name: string, version: number, tick: number, report: string): string {
  const title = `Add ${displayName(name)} to the village?`;
  const target = `${name}@${version}`;
  const waiting = listRequests().find((row) => row.status === "waiting" && row.target === target);
  if (waiting) {
    updateRequestBody(waiting.id, report);
    broadcast({ type: "requests", requests: listRequests() });
    return `Updated the waiting request: ${title}.`;
  }
  const filed = fileRequest({ tick, title, body: report, kind: "mechanic", target });
  return filed.result;
}

export function testMechanic(args: Record<string, unknown>, tick: number): ToolOutcome {
  if (!workshopOn()) return { result: "The workshop is off.", kind: "workshop" };
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const ticks = typeof args.ticks === "number" ? args.ticks : Number(args.ticks);
  if (!isMechanicName(name)) return { result: "name must be lowercase letters, numbers, and underscores.", kind: null };
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > MAX_TEST_TICKS) {
    return { result: `ticks must be a whole number from 1 to ${MAX_TEST_TICKS}.`, kind: null };
  }
  const versions = rows().filter((row) => row.name === name);
  const row = versions[versions.length - 1];
  if (!row) return { result: `No mechanic named ${name}.`, kind: null };
  if (row.status !== "draft") return { result: `${name} version ${row.version} is ${row.status}. Test a draft.`, kind: null };
  const checked = validateMechanic(parseStored(row), { blueprints: liveBlueprintNames(), resources: knownResourceIds() });
  if ("error" in checked) return { result: checked.error, kind: null };
  const run: MechanicRun = { name, spec: checked.spec };
  let world = loadStaging(name, row.version);
  const before = stockCounts(world);
  const state = currentWorldState();
  const weather = weatherFor(state.date, state.season);
  const errors: string[] = [];
  const started = Date.now();
  let steps = 0;
  for (let step = 1; step <= ticks; step += 1) {
    try {
      const stepped = stepMechanics([run], world, { tick: step, season: state.season, period: state.period, weather });
      const alive = aliveCount(stepped.world, name);
      if (stepped.stoppedEarly || alive > declaredAlive(checked.spec)) {
        errors.push(stepped.stoppedEarly ? `Tick ${step} exceeded the work budget.` : `Tick ${step} spawned more than its cap.`);
        break;
      }
      world = stepped.world;
      steps += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "It stopped on an error.";
      errors.push(`Tick ${step} stopped: ${message}`);
      break;
    }
  }
  const ms = Date.now() - started;
  const made = madeLine(before, stockCounts(world));
  const shot = writeWorkshopShot(name, row.version, viewOf([run], world).markers);
  const report = [
    `Test of ${displayName(name)} version ${row.version}.`,
    `Ticks: ${steps} of ${ticks} (${state.season}, ${state.period}, ${weather}).`,
    `Resources made: ${made}.`,
    `Errors: ${errors.length > 0 ? errors.join(" ") : "none"}.`,
    `Performance: ${ms} ms, ${steps} ticks${errors.length > 0 ? ", stopped early" : ", inside its work budget"}.`,
    "The draft stayed off the live village.",
  ].join("\n");
  saveStaging(name, row.version, world, report, shot);
  const summary =
    errors.length > 0
      ? `Tested ${displayName(name)} for ${ticks} ticks. It stopped and stayed a draft.`
      : `Tested ${displayName(name)} for ${ticks} ticks. ${made === "nothing" ? "Nothing new." : made}.`;
  publishWorkshop(tick, "test", name, row.version, summary, null);
  if (errors.length > 0) {
    return { result: `${report}\nIt stayed a draft and was not sent for approval.`, kind: "workshop" };
  }
  const asked = askApproval(name, row.version, tick, report);
  return { result: `${report}\n${asked}`, kind: "workshop" };
}

export function activateMechanic(target: string, tick: number): string {
  if (!workshopOn()) return "The workshop is off, so this stayed a draft.";
  const [name, versionText] = target.split("@");
  const version = Number(versionText);
  if (!name || !isMechanicName(name) || !Number.isInteger(version)) return "That mechanic could not be found.";
  const row = rows().find((item) => item.name === name && item.version === version);
  if (!row) return "That mechanic could not be found.";
  if (row.status === "live") return `${displayName(name)} version ${version} is already live.`;
  if (row.status === "disabled") return `${displayName(name)} version ${version} is stopped. Test a new draft.`;
  const others = new Set(rows().filter((item) => item.status === "live" && item.name !== name).map((item) => item.name));
  if (others.size >= MAX_LIVE) return "Ten mechanics are already live. This one stayed a draft.";
  const previous = rows().find((item) => item.name === name && item.status === "live");
  sqlite().prepare(`UPDATE mechanics SET status = 'archived' WHERE name = ? AND status = 'live'`).run(name);
  sqlite().prepare(`UPDATE mechanics SET status = 'live' WHERE name = ? AND version = ?`).run(name, version);
  const summary = `Added ${displayName(name)} to the village.`;
  publishWorkshop(tick, "approve", name, version, summary, previous?.version ?? null);
  return summary;
}

export function rollbackMechanic(name: string, version: number, tick: number): string | null {
  if (!workshopOn()) return "The workshop is off.";
  if (!isMechanicName(name) || !Number.isInteger(version) || version < 1) return "That version is not on file.";
  const versions = rows().filter((row) => row.name === name);
  const target = versions.find((row) => row.version === version);
  if (!target) return "That version is not on file.";
  const current = versions.find((row) => row.status === "live");
  if (!current) return "Nothing live to roll back.";
  if (current.version === version) return "That version is already live.";
  sqlite().prepare(`UPDATE mechanics SET status = 'archived' WHERE name = ? AND status = 'live'`).run(name);
  sqlite().prepare(`UPDATE mechanics SET status = 'live' WHERE name = ? AND version = ?`).run(name, version);
  publishWorkshop(tick, "rollback", name, version, `Rolled ${displayName(name)} back to version ${version}.`, current.version);
  return null;
}

setMechanicApproval(activateMechanic);
