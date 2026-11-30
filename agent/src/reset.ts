import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { STARTER_BLUEPRINTS, dayFromTick, starterObjects } from "@pips/shared";
import { creationsRoot } from "./creations.js";
import {
  archiveDatabase,
  closeDatabase,
  databaseIsOpen,
  isPaused,
  openDatabase,
  restoreShippedVillage,
  setSetting,
  sqlite,
} from "./db.js";
import { dataDir, memoryDir, publishedDir, repoRoot, serverPidFile, sqliteFile } from "./env.js";

export const IDENTITY_SEED =
  "I am new here. I do not know anything about myself or this world. I do not yet know what I like. I learn by exploring, reading, and trying things.\n";

export const REFUSED_PAUSED =
  "Refused: PAUSED is off. Pause Pip, then run reset again. Nothing was changed.";
export const REFUSED_CONFIRM = "Refused: type RESET to confirm. Nothing was changed.";
export const REFUSED_BUSY = "Refused: a tick is still running. Nothing was changed.";
export const REFUSED_SERVER =
  "Refused: the agent is running with this database. Use the admin page, or stop the agent first. Nothing was changed.";

const KEPT_SETTINGS = new Set([
  "paused",
  "push_prefs",
  "blueprint_approval",
  "growth_pace",
  "awake_start",
  "awake_end",
  "creations_public",
  "ground_seat_v1",
  "season_preview",
  "storage_budget_bytes",
  "creation_max_bytes",
  "tool_fix_notice",
  "daily_call_cap",
  "daily_chat_cap",
  "daily_read_cap",
  "daily_search_cap",
  "daily_tick_cap",
  "daily_token_cap",
]);

const WIPE_TABLES = [
  "events",
  "diary",
  "journal",
  "chats",
  "chat_summaries",
  "notes",
  "study_plans",
  "interests",
  "identity_versions",
  "traits_history",
  "personality_snapshots",
  "trait_checkins",
  "requests",
  "tick_context_log",
  "tool_calls",
  "usage_calls",
  "creations",
  "creation_versions",
  "displays",
  "projects",
  "mechanics",
  "mechanic_runtime",
  "mechanic_staging",
  "digests",
  "recall",
  "tick_slots",
  "reports",
  "photo_jobs",
  "learning_goals",
  "learning_skills",
  "learning_prereq",
  "learning_evidence",
  "learning_practice",
  "learning_checks",
  "learning_reviews",
  "learning_errors",
  "learning_predictions",
  "learning_notes",
  "learning_links",
  "learning_insights",
  "learning_handbook",
  "learning_levels",
] as const;

const WORLD_TABLES = [
  "world_objects",
  "paths",
  "plots",
  "discovered",
  "places_visited",
  "discoveries",
  "place_names",
  "journeys",
  "journey_log",
  "claims",
] as const;

const SKIP_NAMES = new Set([".gitkeep", ".DS_Store"]);
const DATA_SKIP = new Set([
  "creations",
  "memory",
  "published",
  "archive",
  "pips.sqlite",
  "pips.sqlite-wal",
  "pips.sqlite-shm",
  "server.pid",
  ".gitkeep",
]);

export type PublishedNote = { name: string; slug: string; url: string; where: string };

export type ResetPlan = {
  archiveDir: string;
  paused: boolean;
  database: string | null;
  memoryFiles: string[];
  creationFiles: string[];
  cacheRoots: string[];
  cacheFiles: string[];
  published: PublishedNote[];
  tables: { name: string; rows: number }[];
  worldTables: { name: string; rows: number }[];
  pipBlueprints: string[];
  settingsWipe: string[];
  settingsKeep: string[];
  pushSubscriptions: number;
  budgetRows: number;
  starterBlueprints: number;
  starterObjects: number;
  maxTick: number;
  maxDay: number;
  identitySeed: string;
  seedFile: string;
  seedMissing: boolean;
  existingArchives: string[];
};

export function seedFile(): string {
  return path.join(repoRoot(), "memory", "seed", "identity.md");
}

export function readIdentitySeed(): string {
  const file = seedFile();
  if (!fs.existsSync(file)) return IDENTITY_SEED;
  const text = fs.readFileSync(file, "utf8");
  return text.endsWith("\n") ? text : `${text}\n`;
}

export function archiveRoot(): string {
  const data = path.resolve(dataDir());
  if (data === path.resolve(repoRoot(), "data")) return path.join(repoRoot(), "archive");
  return path.join(data, "archive");
}

function stamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function safeTable(name: string): string {
  if (!/^[a-z_]+$/.test(name)) throw new Error(`Unexpected table ${name}`);
  return name;
}

function tableExists(db: Database.Database, table: string): boolean {
  return Boolean(db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(safeTable(table)));
}

function countOf(db: Database.Database, table: string): number {
  if (!tableExists(db, table)) return 0;
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${safeTable(table)}`).get() as { n: number };
  return row.n;
}

function probe<T>(fn: (db: Database.Database | null) => T): T {
  if (databaseIsOpen()) return fn(sqlite());
  const file = sqliteFile();
  if (!fs.existsSync(file)) return fn(null);
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    db.pragma("query_only = ON");
    return fn(db);
  } finally {
    db.close();
  }
}

function walk(dir: string, skipDir?: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_NAMES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (skipDir && path.resolve(full) === path.resolve(skipDir)) continue;
      out.push(...walk(full, skipDir));
      continue;
    }
    out.push(full);
  }
  return out.sort();
}

function rel(file: string): string {
  const relative = path.relative(repoRoot(), file);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return file;
  return relative;
}

function cacheRoots(): string[] {
  const root = dataDir();
  if (!fs.existsSync(root)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (DATA_SKIP.has(entry.name) || entry.name.startsWith("pips.sqlite")) continue;
    if (SKIP_NAMES.has(entry.name)) continue;
    out.push(path.join(root, entry.name));
  }
  return out.sort();
}

function publishedIndex(db: Database.Database | null): PublishedNote[] {
  const items: PublishedNote[] = [];
  if (db && tableExists(db, "projects")) {
    const rows = db
      .prepare(
        `SELECT name, slug, public_url FROM projects
         WHERE status = 'published' OR (public_url IS NOT NULL AND public_url != '')
         ORDER BY name`,
      )
      .all() as { name: string; slug: string; public_url: string | null }[];
    for (const row of rows) {
      items.push({
        name: row.name,
        slug: row.slug,
        url: row.public_url ?? "",
        where: row.public_url ? "left online" : "left in the published folder",
      });
    }
  }
  const root = publishedDir();
  if (fs.existsSync(root)) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (!fs.existsSync(path.join(root, entry.name, "index.html"))) continue;
      if (items.some((item) => item.slug === entry.name)) continue;
      items.push({ name: entry.name, slug: entry.name, url: "", where: "left in the published folder" });
    }
  }
  return items;
}

function pausedNow(db: Database.Database | null): boolean {
  if (!db || !tableExists(db, "settings")) return false;
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'paused'`).get() as { value: string } | undefined;
  return row?.value === "1";
}

export function buildResetPlan(now = new Date()): ResetPlan {
  const facts = probe((db) => {
    const tables = WIPE_TABLES.map((name) => ({ name, rows: db ? countOf(db, name) : 0 }));
    const world = WORLD_TABLES.map((name) => ({ name, rows: db ? countOf(db, name) : 0 }));
    const pipBlueprints =
      db && tableExists(db, "blueprints")
        ? (
            db.prepare(`SELECT name, version FROM blueprints WHERE created_by = 'pip' ORDER BY name, version`).all() as {
              name: string;
              version: number;
            }[]
          ).map((row) => `${row.name} v${row.version}`)
        : [];
    const keys =
      db && tableExists(db, "settings")
        ? (db.prepare(`SELECT key FROM settings ORDER BY key`).all() as { key: string }[]).map((row) => row.key)
        : [];
    const max =
      db && tableExists(db, "events")
        ? (db.prepare(`SELECT COALESCE(MAX(tick), 0) AS tick, COALESCE(MAX(day), 0) AS day FROM events`).get() as {
            tick: number;
            day: number;
          })
        : { tick: 0, day: 0 };
    return {
      paused: pausedNow(db),
      tables,
      world,
      pipBlueprints,
      settingsWipe: keys.filter((key) => !KEPT_SETTINGS.has(key)),
      settingsKeep: keys.filter((key) => KEPT_SETTINGS.has(key)),
      pushSubscriptions: db ? countOf(db, "push_subscriptions") : 0,
      budgetRows: db ? countOf(db, "budget_ledger") : 0,
      maxTick: max.tick,
      maxDay: max.day,
      published: publishedIndex(db),
    };
  });
  const root = archiveRoot();
  const existingArchives = fs.existsSync(root)
    ? fs
        .readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];
  let archiveDir = path.join(root, stamp(now));
  if (fs.existsSync(archiveDir)) archiveDir = `${archiveDir}-${process.pid}`;
  const seed = seedFile();
  return {
    archiveDir,
    paused: facts.paused,
    database: fs.existsSync(sqliteFile()) ? sqliteFile() : null,
    memoryFiles: walk(memoryDir(), path.join(memoryDir(), "seed")),
    creationFiles: walk(creationsRoot()),
    cacheRoots: cacheRoots(),
    cacheFiles: cacheRoots().flatMap((root) => (fs.statSync(root).isDirectory() ? walk(root) : [root])),
    published: facts.published,
    tables: facts.tables,
    worldTables: facts.world,
    pipBlueprints: facts.pipBlueprints,
    settingsWipe: facts.settingsWipe,
    settingsKeep: facts.settingsKeep,
    pushSubscriptions: facts.pushSubscriptions,
    budgetRows: facts.budgetRows,
    starterBlueprints: STARTER_BLUEPRINTS.length,
    starterObjects: starterObjects().length,
    maxTick: facts.maxTick,
    maxDay: facts.maxDay,
    identitySeed: readIdentitySeed().trim(),
    seedFile: seed,
    seedMissing: !fs.existsSync(seed),
    existingArchives,
  };
}

function lines(label: string, files: string[]): string[] {
  if (files.length === 0) return [`  ${label}: (none)`];
  return [`  ${label}: ${files.length}`, ...files.map((file) => `    ${rel(file)}`)];
}

export function formatResetPlan(plan: ResetPlan, mode: "dry-run" | "confirm"): string {
  const head =
    mode === "dry-run"
      ? "Dry run. Nothing will be changed."
      : "Nothing has been changed yet.";
  const published =
    plan.published.length === 0
      ? ["  (none). Nothing published online is on record."]
      : plan.published.map((item) => `  ${item.name}  ${item.url || item.slug}  ${item.where}`);
  const wipedTables = [...plan.tables, ...plan.worldTables]
    .filter((row) => row.rows > 0)
    .map((row) => `  ${row.name}: ${row.rows} rows`);
  const zero = [...plan.tables, ...plan.worldTables].filter((row) => row.rows === 0).map((row) => row.name);
  return [
    "Reset to day 1",
    head,
    `Paused: ${plan.paused ? "yes" : "no"}`,
    plan.paused ? "" : "Reset will refuse until Pip is paused.",
    "",
    "Archive",
    `  ${plan.archiveDir}`,
    `  database: ${plan.database ? rel(plan.database) : "(none)"}`,
    ...lines("memory files", plan.memoryFiles),
    ...lines("creation files", plan.creationFiles),
    ...lines("cache files", plan.cacheFiles),
    "  published index (these stay where they are; reset does not take them down):",
    ...published,
    "",
    "Wipe",
    ...(wipedTables.length > 0
      ? wipedTables.map((line) => line.replace(/: (\d+) rows$/, (_all, count: string) => `: ${count} ${count === "1" ? "row" : "rows"}`))
      : ["  (no rows)"]),
    zero.length > 0 ? `  empty: ${zero.join(", ")}` : "",
    plan.pipBlueprints.length > 0
      ? `  blueprints Pip designed: ${plan.pipBlueprints.join(", ")}`
      : "  blueprints Pip designed: (none)",
    plan.settingsWipe.length > 0
      ? `  settings cleared: ${plan.settingsWipe.join(", ")}`
      : "  settings cleared: (none)",
    ...lines("memory files removed, other than the seed", plan.memoryFiles),
    "",
    "Restore",
    `  identity from ${rel(plan.seedFile)}${plan.seedMissing ? " (the file is missing, so a reset would write it)" : ""}`,
    `  ${plan.identitySeed}`,
    `  starter blueprints: ${plan.starterBlueprints}`,
    `  village objects: ${plan.starterObjects}`,
    "  places he visited, named, or discovered go back to undiscovered, except the shipped village",
    `  day counter: 1. The latest tick now is ${plan.maxTick} (day ${plan.maxDay || 1}). The next tick is 1, day ${dayFromTick(1)}.`,
    "",
    "Keep",
    "  code, configuration in the environment, and the owner password",
    plan.settingsKeep.length > 0 ? `  settings: ${plan.settingsKeep.join(", ")}` : "  settings: (none stored)",
    `  push subscriptions: ${plan.pushSubscriptions}`,
    `  purchase ledger rows: ${plan.budgetRows}`,
    "  shipped landmarks, terrain, starter catalogue, and props",
    "  published files and live sites",
    plan.existingArchives.length > 0
      ? `  archives left in place: ${plan.existingArchives.join(", ")}`
      : "  archives left in place: (none yet)",
    "",
    mode === "dry-run" ? "Nothing was changed." : "Type RESET to archive and wipe. This does not run by itself.",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function ensureIdentitySeed(): void {
  const file = seedFile();
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, IDENTITY_SEED, "utf8");
}

function copyIfPresent(from: string, to: string): void {
  if (!fs.existsSync(from)) return;
  fs.cpSync(from, to, { recursive: true, dereference: false });
}

async function writeArchive(plan: ResetPlan): Promise<void> {
  if (fs.existsSync(plan.archiveDir)) throw new Error(`Archive already exists: ${plan.archiveDir}`);
  fs.mkdirSync(plan.archiveDir, { recursive: true });
  if (plan.database) await archiveDatabase(path.join(plan.archiveDir, "pips.sqlite"));
  copyIfPresent(memoryDir(), path.join(plan.archiveDir, "memory"));
  copyIfPresent(creationsRoot(), path.join(plan.archiveDir, "creations"));
  for (const root of plan.cacheRoots) {
    copyIfPresent(root, path.join(plan.archiveDir, path.basename(root)));
  }
  const index = {
    note: "Reset left these where they are. Nothing published online was changed.",
    projects: plan.published,
  };
  fs.writeFileSync(path.join(plan.archiveDir, "published-index.json"), `${JSON.stringify(index, null, 2)}\n`);
  fs.writeFileSync(path.join(plan.archiveDir, "summary.txt"), `${formatResetPlan(plan, "confirm")}\n`);
}

function wipeRows(): void {
  const db = sqlite();
  db.pragma("foreign_keys = OFF");
  try {
    const tx = db.transaction(() => {
      for (const table of WIPE_TABLES) {
        if (!tableExists(db, table)) continue;
        db.prepare(`DELETE FROM ${safeTable(table)}`).run();
      }
      if (!tableExists(db, "settings")) return;
      const keys = db.prepare(`SELECT key FROM settings`).all() as { key: string }[];
      for (const row of keys) {
        if (KEPT_SETTINGS.has(row.key)) continue;
        db.prepare(`DELETE FROM settings WHERE key = ?`).run(row.key);
      }
    });
    tx();
  } finally {
    db.pragma("foreign_keys = ON");
  }
  restoreShippedVillage();
  setSetting("paused", "1");
}

function wipeFiles(plan: ResetPlan): void {
  for (const file of plan.memoryFiles) fs.rmSync(file, { force: true });
  const body = readIdentitySeed();
  fs.mkdirSync(memoryDir(), { recursive: true });
  fs.writeFileSync(path.join(memoryDir(), "identity.md"), body.endsWith("\n") ? body : `${body}\n`);
  fs.rmSync(creationsRoot(), { recursive: true, force: true });
  fs.mkdirSync(creationsRoot(), { recursive: true });
  const data = path.resolve(dataDir());
  for (const root of plan.cacheRoots) {
    const resolved = path.resolve(root);
    if (resolved !== data && !resolved.startsWith(`${data}${path.sep}`)) continue;
    if (path.basename(resolved) === "archive") continue;
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}

export async function commitReset(
  confirm: string,
  plan: ResetPlan,
  busy = false,
): Promise<{ ok: true; archive: string } | { ok: false; reason: string }> {
  if (confirm !== "RESET") return { ok: false, reason: REFUSED_CONFIRM };
  if (busy) return { ok: false, reason: REFUSED_BUSY };
  if (!probe(pausedNow)) return { ok: false, reason: REFUSED_PAUSED };
  ensureIdentitySeed();
  await writeArchive(plan);
  openDatabase();
  if (!isPaused()) {
    return {
      ok: false,
      reason: `${REFUSED_PAUSED} An archive was still saved at ${plan.archiveDir}.`,
    };
  }
  wipeRows();
  wipeFiles(plan);
  fs.appendFileSync(path.join(plan.archiveDir, "summary.txt"), "\nWipe finished. This archive was kept.\n");
  return { ok: true, archive: plan.archiveDir };
}

export function resolveArchive(arg: string): string {
  const candidates = [path.resolve(arg), path.join(archiveRoot(), arg), path.join(archiveRoot(), path.basename(arg))];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "pips.sqlite"))) return candidate;
  }
  throw new Error(`No archive database at ${arg}.`);
}

export function commitRestore(
  archive: string,
  confirm: string,
  busy = false,
): { ok: true } | { ok: false; reason: string } {
  if (confirm !== "RESTORE") return { ok: false, reason: "Refused: type RESTORE to confirm. Nothing was changed." };
  if (busy) return { ok: false, reason: REFUSED_BUSY };
  if (!probe(pausedNow)) {
    return { ok: false, reason: "Refused: PAUSED is off. Pause Pip, then run restore again. Nothing was changed." };
  }
  const sqliteSrc = path.join(archive, "pips.sqlite");
  if (!fs.existsSync(sqliteSrc)) return { ok: false, reason: `No archive database at ${archive}.` };
  closeDatabase();
  const dest = sqliteFile();
  const tmp = `${dest}.restore`;
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(sqliteSrc, tmp);
    fs.rmSync(`${dest}-wal`, { force: true });
    fs.rmSync(`${dest}-shm`, { force: true });
    fs.renameSync(tmp, dest);
    const memory = path.join(archive, "memory");
    if (fs.existsSync(memory)) fs.cpSync(memory, memoryDir(), { recursive: true });
    const creations = path.join(archive, "creations");
    fs.rmSync(creationsRoot(), { recursive: true, force: true });
    if (fs.existsSync(creations)) fs.cpSync(creations, creationsRoot(), { recursive: true });
    else fs.mkdirSync(creationsRoot(), { recursive: true });
    if (fs.existsSync(archive)) {
      for (const entry of fs.readdirSync(archive, { withFileTypes: true })) {
        if (entry.name === "memory" || entry.name === "creations" || entry.name === "pips.sqlite") continue;
        if (entry.name === "published-index.json" || entry.name === "summary.txt" || entry.name === "server.pid") continue;
        const from = path.join(archive, entry.name);
        const to = path.join(dataDir(), entry.name);
        fs.rmSync(to, { recursive: true, force: true });
        fs.cpSync(from, to, { recursive: true });
      }
    }
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  } finally {
    openDatabase();
  }
  setSetting("paused", "1");
  return { ok: true };
}

export function pidFileIsLive(): boolean {
  const file = serverPidFile();
  if (!fs.existsSync(file)) return false;
  const pid = Number(fs.readFileSync(file, "utf8").trim());
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function runningAgentHoldsThisData(): Promise<boolean> {
  if (pidFileIsLive()) return true;
  if (path.resolve(sqliteFile()) !== path.resolve(repoRoot(), "data", "pips.sqlite")) return false;
  const port = Number(process.env.PORT) || 3001;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 400);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: ctrl.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
