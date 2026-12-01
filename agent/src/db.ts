import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import {
  dayFromTick,
  isBuildingId,
  isSeason,
  type BuildingId,
  type ChatMessage,
  type ChatRole,
  type DiaryRow,
  type DigestRow,
  type DigestSections,
  type JournalRow,
  type RequestRow,
  type Season,
  type WorldEvent,
  type WorldObject,
  isDigestRow,
  isPlaceType,
  isWorldObject,
  starterObjects,
  STARTER_BLUEPRINTS,
  PLACES,
  BUILDABLE,
  isBlueprintName,
  isBlueprintRecord,
  validateBlueprint,
  type BlueprintRecord,
  type BlueprintStatus,
  type PathRecord,
  type PlotRecord,
  STARTING_PLOTS,
  VILLAGE_ZONE,
  buildableLand,
  configureIslandFromEnv,
  nearestBuildable,
  cellKey,
  cellOf,
  cellsInRadius,
  footprintInside,
  isPlotRecord,
  isStartingPlot,
  placeName,
  plotId,
  plotNeighbors,
  plotSeed,
  terrainOf,
  seatPlacement,
} from "@pips/shared";
import { dataDir, redactSecrets, sqliteFile } from "./env.js";
import { runtimeConfig } from "./runtimeConfig.js";

let db: Database.Database;
let ready = false;

export function databasePath(): string {
  return sqliteFile();
}

export function rememberTick(at: string): void {
  setSetting("last_tick_at", at);
}

export function lastTickAt(): string | null {
  return getSetting("last_tick_at");
}

export function openDatabase(): void {
  if (ready) return;
  const file = databasePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 3000");
  try {
    migrate();
  } catch (error) {
    db.close();
    throw error;
  }
  ready = true;
}

export function databaseIsOpen(): boolean {
  return ready;
}

/** Copies the open database, or a read-only snapshot when the process has not opened it. */
export async function archiveDatabase(dest: string): Promise<void> {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (ready) {
    await db.backup(dest);
    return;
  }
  if (!fs.existsSync(databasePath())) throw new Error("There is no database to archive.");
  const source = new Database(databasePath(), { readonly: true, fileMustExist: true });
  try {
    await source.backup(dest);
  } finally {
    source.close();
  }
}

export function sqlite(): Database.Database {
  if (!ready) throw new Error("Database is not open.");
  return db;
}

export function closeDatabase(): void {
  if (!ready) return;
  db.pragma("wal_checkpoint(TRUNCATE)");
  db.close();
  ready = false;
}

function migrate(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN (
        'move', 'diary', 'journal', 'request', 'request_decision', 'pause', 'resume', 'season_change', 'chat', 'browse', 'build', 'blueprint', 'creation_started', 'creation_updated', 'creation_finished', 'plot', 'mechanic', 'workshop'
      )),
      tick INTEGER NOT NULL,
      day INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_events_tick ON events(tick);

    CREATE TABLE IF NOT EXISTS diary (
      id TEXT PRIMARY KEY,
      day INTEGER NOT NULL,
      tick INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      read_at TEXT
    );

    CREATE TABLE IF NOT EXISTS journal (
      id TEXT PRIMARY KEY,
      day INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('waiting', 'approved', 'denied', 'expired', 'owner_to_purchase', 'purchased')),
      created_at TEXT NOT NULL,
      decided_at TEXT,
      owner_note TEXT NOT NULL DEFAULT '',
      delivered_at TEXT,
      acknowledged_at TEXT,
      effect TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'request',
      blocks TEXT NOT NULL DEFAULT '',
      while_waiting TEXT NOT NULL DEFAULT '',
      target TEXT NOT NULL DEFAULT '',
      reminded_at TEXT,
      estimated_cost REAL NOT NULL DEFAULT 0,
      link TEXT NOT NULL DEFAULT '',
      flagged INTEGER NOT NULL DEFAULT 0,
      reply_note TEXT NOT NULL DEFAULT '',
      reply_pending INTEGER NOT NULL DEFAULT 0,
      budget_month TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS budget_ledger (
      month TEXT PRIMARY KEY,
      approved REAL NOT NULL DEFAULT 0,
      spent REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS tick_context_log (
      id TEXT PRIMARY KEY,
      tick INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      decisions TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner', 'pip')),
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chats_session ON chats(session_id, created_at);

    CREATE TABLE IF NOT EXISTS chat_summaries (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      seen_at TEXT
    );

    CREATE TABLE IF NOT EXISTS digests (
      id TEXT PRIMARY KEY,
      day INTEGER NOT NULL UNIQUE,
      headline TEXT NOT NULL,
      sections TEXT NOT NULL,
      created_at TEXT NOT NULL,
      read_at TEXT
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS world_objects (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      x REAL NOT NULL,
      z REAL NOT NULL,
      rotation REAL NOT NULL,
      style TEXT NOT NULL,
      created_by TEXT NOT NULL CHECK (created_by IN ('world', 'pip')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blueprints (
      name TEXT NOT NULL,
      version INTEGER NOT NULL,
      spec TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('live', 'pending', 'archived')),
      created_by TEXT NOT NULL CHECK (created_by IN ('world', 'pip')),
      created_at TEXT NOT NULL,
      PRIMARY KEY (name, version)
    );

    CREATE TABLE IF NOT EXISTS paths (
      name TEXT PRIMARY KEY,
      points TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS study_plans (
      id TEXT PRIMARY KEY,
      topic TEXT NOT NULL,
      why TEXT NOT NULL,
      planned_ticks INTEGER NOT NULL,
      ticks_done INTEGER NOT NULL,
      notes TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'done')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      topic TEXT NOT NULL,
      body TEXT NOT NULL,
      sources TEXT NOT NULL,
      created_at TEXT NOT NULL,
      touched_at TEXT NOT NULL,
      prompted_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_notes_touched ON notes(touched_at);

    CREATE TABLE IF NOT EXISTS creations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('art', 'writing', 'design', 'game', 'site', 'mechanic', 'photo')),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      pip_notes TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft', 'finished', 'published')),
      season TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      favourite INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      inspired_by TEXT NOT NULL DEFAULT '',
      diary_ids TEXT NOT NULL DEFAULT '[]',
      domains TEXT NOT NULL DEFAULT '[]',
      source_tick INTEGER
    );

    CREATE TABLE IF NOT EXISTS creation_versions (
      creation_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      files_path TEXT NOT NULL,
      thumbnail_path TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (creation_id, version),
      FOREIGN KEY (creation_id) REFERENCES creations(id)
    );

    CREATE TABLE IF NOT EXISTS interests (
      name TEXT PRIMARY KEY,
      summary TEXT NOT NULL,
      strength INTEGER NOT NULL,
      first_seen TEXT NOT NULL,
      last_active TEXT NOT NULL,
      diary_ids TEXT NOT NULL,
      domains TEXT NOT NULL,
      creation_ids TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS identity_versions (
      version INTEGER PRIMARY KEY,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blueprint_notes (
      name TEXT NOT NULL,
      version INTEGER NOT NULL,
      body TEXT NOT NULL,
      PRIMARY KEY (name, version)
    );

    CREATE TABLE IF NOT EXISTS tick_slots (
      slot_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recall (
      kind TEXT NOT NULL,
      key TEXT NOT NULL,
      summary TEXT NOT NULL,
      at TEXT NOT NULL,
      PRIMARY KEY (kind, key)
    );

    CREATE TABLE IF NOT EXISTS plots (
      id TEXT PRIMARY KEY,
      grid_x INTEGER NOT NULL,
      grid_z INTEGER NOT NULL,
      type TEXT NOT NULL,
      seed INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('mist', 'proposed', 'unlocked')),
      unlocked_at TEXT,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      UNIQUE (grid_x, grid_z)
    );

    CREATE TABLE IF NOT EXISTS tool_calls (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      day INTEGER NOT NULL,
      model TEXT NOT NULL,
      tool TEXT NOT NULL,
      arguments_raw TEXT NOT NULL,
      arguments_parsed TEXT NOT NULL,
      error TEXT
    );

    CREATE TABLE IF NOT EXISTS usage_calls (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      day TEXT NOT NULL,
      slot TEXT NOT NULL,
      purpose TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      latency_ms INTEGER NOT NULL,
      status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS displays (
      creation_id TEXT PRIMARY KEY,
      building TEXT NOT NULL,
      slot TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (building, slot)
    );

    CREATE TABLE IF NOT EXISTS traits_history (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL UNIQUE,
      mood REAL NOT NULL,
      happiness REAL NOT NULL,
      energy REAL NOT NULL,
      curiosity REAL NOT NULL,
      focus REAL NOT NULL,
      confidence REAL NOT NULL,
      connection REAL NOT NULL,
      inspiration REAL NOT NULL,
      reasons TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_traits_history_at ON traits_history(created_at);

    CREATE TABLE IF NOT EXISTS personality_snapshots (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      curious REAL NOT NULL,
      creative REAL NOT NULL,
      patient REAL NOT NULL,
      persistent REAL NOT NULL,
      sociable REAL NOT NULL,
      tidy REAL NOT NULL,
      adventurous REAL NOT NULL,
      reflective REAL NOT NULL,
      notes TEXT NOT NULL,
      habits TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trait_checkins (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      tick INTEGER NOT NULL,
      reading TEXT NOT NULL
    );
  `);
  ensureDiaryHidden();
  ensureDiaryTraits();
  ensureRequestShape();
  ensurePurchaseRequests();
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('paused', '0')
     ON CONFLICT(key) DO NOTHING`,
  ).run();
  widenEventKinds();
  ensurePhotoCreationType();
  ensureMechanicEventKind();
  ensureMechanicTables();
  ensureObjectColumns();
  seedWorld();
  seedBlueprints();
  configureIslandFromEnv(process.env.WORLD_RADIUS);
  seedPlots();
  seedLand();
  relocateStranded();
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('blueprint_approval', '0')
     ON CONFLICT(key) DO NOTHING`,
  ).run();
  db.prepare(
    `INSERT INTO settings (key, value) VALUES
       ('growth_pace', 'calm'),
       ('awake_start', '7'),
       ('awake_end', '23'),
       ('creations_public', '0')
     ON CONFLICT(key) DO NOTHING`,
  ).run();
  ensureProjects();
  reseatPlacedObjects();
}

/** One-off: sit every placed object on the ground using the current seating rule. */
export function reseatPlacedObjects(): { changed: number; kept: number } {
  if (getSetting("ground_seat_v1") === "1") return { changed: 0, kept: 0 };
  let changed = 0;
  let kept = 0;
  for (const object of listWorldObjects()) {
    const live = liveBlueprint(object.blueprint ?? object.type);
    if (!live) {
      kept += 1;
      continue;
    }
    const seated = seatPlacement(live.spec, object.x, object.z, object.rotation, { allowSteep: true });
    if ("error" in seated) {
      kept += 1;
      continue;
    }
    if (Math.abs(seated.y - object.y) < 0.02) {
      kept += 1;
      continue;
    }
    updateWorldObject({ ...object, y: seated.y });
    changed += 1;
  }
  setSetting("ground_seat_v1", "1");
  console.log(`Ground repair: reseated ${changed} objects, left ${kept} where they were.`);
  return { changed, kept };
}

function ensureProjects(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      creation_id TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('site', 'game', 'art')),
      status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'denied')),
      public_url TEXT,
      created_at TEXT NOT NULL,
      published_at TEXT,
      published_day INTEGER
    );
  `);
}

function ensureRequestShape(): void {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'requests'`).get() as
    | { sql: string }
    | undefined;
  if (!row || row.sql.includes("'waiting'")) return;
  const tx = db.transaction(() => {
    db.exec(`
      CREATE TABLE requests_next (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('waiting', 'approved', 'denied', 'expired')),
        created_at TEXT NOT NULL,
        decided_at TEXT,
        owner_note TEXT NOT NULL DEFAULT '',
        delivered_at TEXT,
        acknowledged_at TEXT,
        effect TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'request',
        blocks TEXT NOT NULL DEFAULT '',
        while_waiting TEXT NOT NULL DEFAULT '',
        target TEXT NOT NULL DEFAULT '',
        reminded_at TEXT
      );
      INSERT INTO requests_next (id, title, body, status, created_at, decided_at)
        SELECT id, title, body,
          CASE status WHEN 'pending' THEN 'waiting' ELSE status END,
          created_at, decided_at
        FROM requests;
      DROP TABLE requests;
      ALTER TABLE requests_next RENAME TO requests;
    `);
  });
  tx();
}

function ensurePurchaseRequests(): void {
  const meta = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'requests'`).get() as
    | { sql: string }
    | undefined;
  if (!meta) return;
  const columns = db.prepare(`PRAGMA table_info(requests)`).all() as Array<{ name: string }>;
  const names = new Set(columns.map((column) => column.name));
  const ready =
    meta.sql.includes("'owner_to_purchase'") &&
    meta.sql.includes("'purchased'") &&
    names.has("estimated_cost") &&
    names.has("link") &&
    names.has("flagged") &&
    names.has("reply_note") &&
    names.has("reply_pending") &&
    names.has("budget_month");
  if (ready) return;
  const shared = [
    "id",
    "title",
    "body",
    "created_at",
    "decided_at",
    "owner_note",
    "delivered_at",
    "acknowledged_at",
    "effect",
    "kind",
    "blocks",
    "while_waiting",
    "target",
    "reminded_at",
    "estimated_cost",
    "link",
    "flagged",
    "reply_note",
    "reply_pending",
    "budget_month",
  ].filter((name) => names.has(name));
  const statusSql = names.has("status") ? `CASE status WHEN 'pending' THEN 'waiting' ELSE status END` : `'waiting'`;
  const tx = db.transaction(() => {
    db.exec(`
      CREATE TABLE requests_next (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('waiting', 'approved', 'denied', 'expired', 'owner_to_purchase', 'purchased')),
        created_at TEXT NOT NULL,
        decided_at TEXT,
        owner_note TEXT NOT NULL DEFAULT '',
        delivered_at TEXT,
        acknowledged_at TEXT,
        effect TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'request',
        blocks TEXT NOT NULL DEFAULT '',
        while_waiting TEXT NOT NULL DEFAULT '',
        target TEXT NOT NULL DEFAULT '',
        reminded_at TEXT,
        estimated_cost REAL NOT NULL DEFAULT 0,
        link TEXT NOT NULL DEFAULT '',
        flagged INTEGER NOT NULL DEFAULT 0,
        reply_note TEXT NOT NULL DEFAULT '',
        reply_pending INTEGER NOT NULL DEFAULT 0,
        budget_month TEXT NOT NULL DEFAULT ''
      );
    `);
    db.exec(
      `INSERT INTO requests_next (status, ${shared.join(", ")})
       SELECT ${statusSql}, ${shared.join(", ")} FROM requests`,
    );
    db.exec(`DROP TABLE requests; ALTER TABLE requests_next RENAME TO requests;`);
  });
  tx();
}

const MECHANIC_EVENT_KINDS = `'move', 'diary', 'journal', 'request', 'request_decision', 'request_decided', 'pause', 'resume', 'season_change', 'chat', 'browse', 'build', 'blueprint', 'creation_started', 'creation_updated', 'creation_finished', 'plot', 'mechanic', 'workshop'`;

function ensureMechanicEventKind(): void {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'events'`).get() as
    | { sql: string }
    | undefined;
  if (!row || row.sql.includes("'workshop'")) return;
  const tx = db.transaction(() => {
    db.exec(`
      CREATE TABLE events_next (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN (${MECHANIC_EVENT_KINDS})),
        tick INTEGER NOT NULL,
        day INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      INSERT INTO events_next (id, kind, tick, day, created_at, payload)
        SELECT id, kind, tick, day, created_at, payload FROM events;
      DROP TABLE events;
      ALTER TABLE events_next RENAME TO events;
      CREATE INDEX IF NOT EXISTS idx_events_tick ON events(tick);
    `);
  });
  tx();
}

function ensureMechanicTables(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mechanics (
      name TEXT NOT NULL,
      version INTEGER NOT NULL,
      spec TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft', 'live', 'archived', 'disabled')),
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (name, version)
    );

    CREATE TABLE IF NOT EXISTS mechanic_runtime (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mechanic_staging (
      name TEXT NOT NULL,
      version INTEGER NOT NULL,
      state TEXT NOT NULL,
      report TEXT NOT NULL DEFAULT '',
      shot TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (name, version)
    );
  `);
  ensureMechanicStatus();
}

function ensureMechanicStatus(): void {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'mechanics'`).get() as
    | { sql: string }
    | undefined;
  if (!row || row.sql.includes("'disabled'")) return;
  const tx = db.transaction(() => {
    db.exec(`
      CREATE TABLE mechanics_next (
        name TEXT NOT NULL,
        version INTEGER NOT NULL,
        spec TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'live', 'archived', 'disabled')),
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (name, version)
      );
      INSERT INTO mechanics_next (name, version, spec, status, reason, created_at)
        SELECT name, version, spec, status, reason, created_at FROM mechanics;
      DROP TABLE mechanics;
      ALTER TABLE mechanics_next RENAME TO mechanics;
    `);
  });
  tx();
}

function ensurePhotoCreationType(): void {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'creations'`).get() as
    | { sql: string }
    | undefined;
  if (!row || row.sql.includes("'photo'")) return;
  // PRAGMA foreign_keys is ignored inside a transaction. creation_versions
  // references creations, so the drop has to happen with foreign keys already off.
  db.pragma("foreign_keys = OFF");
  try {
    const tx = db.transaction(() => {
      db.exec(`
        CREATE TABLE creations_next (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL CHECK (type IN ('art', 'writing', 'design', 'game', 'site', 'mechanic', 'photo')),
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          pip_notes TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('draft', 'finished', 'published')),
          season TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          favourite INTEGER NOT NULL DEFAULT 0,
          archived INTEGER NOT NULL DEFAULT 0,
          inspired_by TEXT NOT NULL DEFAULT '',
          diary_ids TEXT NOT NULL DEFAULT '[]',
          domains TEXT NOT NULL DEFAULT '[]',
          source_tick INTEGER
        );
        INSERT INTO creations_next SELECT id, type, title, description, pip_notes, status, season, created_at, updated_at, favourite, archived, inspired_by, diary_ids, domains, source_tick FROM creations;
        DROP TABLE creations;
        ALTER TABLE creations_next RENAME TO creations;
      `);
    });
    tx();
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

function widenEventKinds(): void {
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'events'`).get() as
    | { sql: string }
    | undefined;
  if (!row || row.sql.includes("'request_decided'")) return;
  const tx = db.transaction(() => {
    db.exec(`
      CREATE TABLE events_next (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN (
          'move', 'diary', 'journal', 'request', 'request_decision', 'request_decided', 'pause', 'resume', 'season_change', 'chat', 'browse', 'build', 'blueprint', 'creation_started', 'creation_updated', 'creation_finished', 'plot', 'mechanic', 'workshop'
        )),
        tick INTEGER NOT NULL,
        day INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      INSERT INTO events_next (id, kind, tick, day, created_at, payload)
        SELECT id, kind, tick, day, created_at, payload FROM events;
      DROP TABLE events;
      ALTER TABLE events_next RENAME TO events;
      CREATE INDEX IF NOT EXISTS idx_events_tick ON events(tick);
    `);
  });
  tx();
}

type EventSql = {
  id: string;
  kind: WorldEvent["kind"];
  tick: number;
  day: number;
  created_at: string;
  payload: string;
};

function mapEvent(row: EventSql): WorldEvent {
  return {
    id: row.id,
    kind: row.kind,
    tick: row.tick,
    day: row.day,
    createdAt: row.created_at,
    payload: JSON.parse(row.payload),
  } as WorldEvent;
}

export function listEvents(): WorldEvent[] {
  const rows = db
    .prepare(`SELECT id, kind, tick, day, created_at, payload FROM events ORDER BY rowid ASC`)
    .all() as EventSql[];
  return rows.map(mapEvent);
}

export function eventsOnTick(tick: number): WorldEvent[] {
  const rows = db
    .prepare(
      `SELECT id, kind, tick, day, created_at, payload FROM events WHERE tick = ? ORDER BY rowid ASC`,
    )
    .all(tick) as EventSql[];
  return rows.map(mapEvent);
}

export function maxTick(): number {
  const row = db.prepare(`SELECT COALESCE(MAX(tick), 0) AS tick FROM events`).get() as {
    tick: number;
  };
  return row.tick;
}

export function lastMoveTarget(): BuildingId | null {
  const row = db
    .prepare(
      `SELECT payload FROM events WHERE kind = 'move' ORDER BY rowid DESC LIMIT 1`,
    )
    .get() as { payload: string } | undefined;
  if (!row) return null;
  const payload = JSON.parse(row.payload) as { to?: unknown };
  return isBuildingId(payload.to) ? payload.to : null;
}

function mapDiary(row: {
  id: string;
  day: number;
  tick: number;
  body: string;
  created_at: string;
  read_at: string | null;
}): DiaryRow {
  return {
    id: row.id,
    day: row.day,
    tick: row.tick,
    body: row.body,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

function ensureDiaryHidden(): void {
  const columns = db.prepare(`PRAGMA table_info(diary)`).all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "hidden")) {
    db.exec(`ALTER TABLE diary ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`);
  }
}

function ensureDiaryTraits(): void {
  const columns = db.prepare(`PRAGMA table_info(diary)`).all() as Array<{ name: string }>;
  const names = new Set(columns.map((column) => column.name));
  if (!names.has("mood_word")) db.exec(`ALTER TABLE diary ADD COLUMN mood_word TEXT`);
  if (!names.has("happiness")) db.exec(`ALTER TABLE diary ADD COLUMN happiness INTEGER`);
  if (!names.has("curiosity")) db.exec(`ALTER TABLE diary ADD COLUMN curiosity INTEGER`);
  if (!names.has("energy")) db.exec(`ALTER TABLE diary ADD COLUMN energy INTEGER`);
}

export function hideDiary(id: string): boolean {
  const result = db.prepare(`UPDATE diary SET hidden = 1 WHERE id = ? AND hidden = 0`).run(id);
  return result.changes > 0;
}

export function recentDiary(limit: number, sinceIso?: string): DiaryRow[] {
  const rows = (
    sinceIso
      ? db
          .prepare(
            `SELECT id, day, tick, body, created_at, read_at FROM diary
             WHERE created_at >= ?
             ORDER BY tick DESC, rowid DESC LIMIT ?`,
          )
          .all(sinceIso, limit)
      : db
          .prepare(
            `SELECT id, day, tick, body, created_at, read_at FROM diary
             ORDER BY tick DESC, rowid DESC LIMIT ?`,
          )
          .all(limit)
  ) as Array<{
    id: string;
    day: number;
    tick: number;
    body: string;
    created_at: string;
    read_at: string | null;
  }>;
  return rows.map(mapDiary).reverse();
}

export function diaryFromTick(fromTick: number, toTick: number): DiaryRow[] {
  const rows = db
    .prepare(
      `SELECT id, day, tick, body, created_at, read_at FROM diary
       WHERE tick >= ? AND tick <= ?
       ORDER BY tick ASC, rowid ASC`,
    )
    .all(fromTick, toTick) as Array<{
    id: string;
    day: number;
    tick: number;
    body: string;
    created_at: string;
    read_at: string | null;
  }>;
  return rows.map(mapDiary);
}

export function latestJournal(): JournalRow | null {
  const row = db
    .prepare(
      `SELECT id, day, body, created_at FROM journal
       ORDER BY day DESC, created_at DESC LIMIT 1`,
    )
    .get() as { id: string; day: number; body: string; created_at: string } | undefined;
  if (!row) return null;
  return { id: row.id, day: row.day, body: row.body, createdAt: row.created_at };
}

export function listDiary(): DiaryRow[] {
  const rows = db
    .prepare(
      `SELECT id, day, tick, body, created_at, read_at FROM diary
       WHERE hidden = 0
       ORDER BY day DESC, tick DESC, created_at DESC`,
    )
    .all() as Array<{
    id: string;
    day: number;
    tick: number;
    body: string;
    created_at: string;
    read_at: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    day: row.day,
    tick: row.tick,
    body: row.body,
    createdAt: row.created_at,
    readAt: row.read_at,
  }));
}

export function diaryForDay(day: number): DiaryRow[] {
  const rows = db
    .prepare(
      `SELECT id, day, tick, body, created_at, read_at FROM diary
       WHERE day = ?
       ORDER BY tick ASC, rowid ASC`,
    )
    .all(day) as Array<{
    id: string;
    day: number;
    tick: number;
    body: string;
    created_at: string;
    read_at: string | null;
  }>;
  return rows.map(mapDiary);
}

export function journalForDay(day: number): JournalRow | null {
  const row = db
    .prepare(
      `SELECT id, day, body, created_at FROM journal
       WHERE day = ?
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(day) as { id: string; day: number; body: string; created_at: string } | undefined;
  if (!row) return null;
  return { id: row.id, day: row.day, body: row.body, createdAt: row.created_at };
}

export function eventsForDay(day: number): WorldEvent[] {
  const rows = db
    .prepare(
      `SELECT id, kind, tick, day, created_at, payload FROM events
       WHERE day = ?
       ORDER BY rowid ASC`,
    )
    .all(day) as EventSql[];
  return rows.map(mapEvent);
}

export function latestSourceDay(): number | null {
  const journal = db.prepare(`SELECT MAX(day) AS day FROM journal`).get() as { day: number | null };
  const diary = db.prepare(`SELECT MAX(day) AS day FROM diary`).get() as { day: number | null };
  const day = Math.max(journal.day ?? 0, diary.day ?? 0);
  return day > 0 ? day : null;
}

function mapDigest(row: {
  id: string;
  day: number;
  headline: string;
  sections: string;
  created_at: string;
  read_at: string | null;
}): DigestRow | null {
  let sections: unknown;
  try {
    sections = JSON.parse(row.sections);
  } catch {
    return null;
  }
  const digest: DigestRow = {
    id: row.id,
    day: row.day,
    headline: row.headline,
    sections: sections as DigestSections,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
  return isDigestRow(digest) ? digest : null;
}

export function listDigests(): DigestRow[] {
  const rows = db
    .prepare(
      `SELECT id, day, headline, sections, created_at, read_at FROM digests
       ORDER BY day DESC`,
    )
    .all() as Array<{
    id: string;
    day: number;
    headline: string;
    sections: string;
    created_at: string;
    read_at: string | null;
  }>;
  return rows.flatMap((row) => {
    const digest = mapDigest(row);
    return digest ? [digest] : [];
  });
}

export function digestForDay(day: number): DigestRow | null {
  const row = db
    .prepare(
      `SELECT id, day, headline, sections, created_at, read_at FROM digests WHERE day = ?`,
    )
    .get(day) as
    | {
        id: string;
        day: number;
        headline: string;
        sections: string;
        created_at: string;
        read_at: string | null;
      }
    | undefined;
  return row ? mapDigest(row) : null;
}

export function saveDigest(digest: DigestRow): DigestRow {
  db.prepare(
    `INSERT INTO digests (id, day, headline, sections, created_at, read_at)
     VALUES (?, ?, ?, ?, ?, NULL)
     ON CONFLICT(day) DO UPDATE SET
       id = excluded.id,
       headline = excluded.headline,
       sections = excluded.sections,
       created_at = excluded.created_at,
       read_at = NULL`,
  ).run(digest.id, digest.day, digest.headline, JSON.stringify(digest.sections), digest.createdAt);
  return { ...digest, readAt: null };
}

export function markDigestRead(id: string): { id: string; readAt: string } | null {
  const existing = db.prepare(`SELECT id, read_at FROM digests WHERE id = ?`).get(id) as
    | { id: string; read_at: string | null }
    | undefined;
  if (!existing) return null;
  if (existing.read_at) return { id: existing.id, readAt: existing.read_at };
  const readAt = new Date().toISOString();
  db.prepare(`UPDATE digests SET read_at = ? WHERE id = ? AND read_at IS NULL`).run(readAt, id);
  return { id, readAt };
}

export function listJournal(): JournalRow[] {
  const rows = db
    .prepare(
      `SELECT id, day, body, created_at FROM journal ORDER BY day DESC, created_at DESC`,
    )
    .all() as Array<{ id: string; day: number; body: string; created_at: string }>;
  return rows.map((row) => ({
    id: row.id,
    day: row.day,
    body: row.body,
    createdAt: row.created_at,
  }));
}

type RequestSql = {
  id: string;
  title: string;
  body: string;
  status: string;
  created_at: string;
  decided_at: string | null;
  owner_note: string | null;
  delivered_at: string | null;
  acknowledged_at: string | null;
  effect: string | null;
  kind: string | null;
  blocks: string | null;
  while_waiting: string | null;
  target: string | null;
  reminded_at: string | null;
  estimated_cost: number | null;
  link: string | null;
  flagged: number | null;
  reply_note: string | null;
  reply_pending: number | null;
  budget_month: string | null;
};

const REQUEST_STATUSES = new Set(["waiting", "approved", "denied", "expired", "owner_to_purchase", "purchased"]);

function mapRequest(row: RequestSql): RequestRow {
  const status = row.status === "pending" ? "waiting" : row.status;
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    status: REQUEST_STATUSES.has(status) ? (status as RequestRow["status"]) : "waiting",
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    ownerNote: row.owner_note ?? "",
    deliveredAt: row.delivered_at,
    acknowledgedAt: row.acknowledged_at,
    effect: row.effect ?? "",
    kind: row.kind ?? "request",
    blocks: row.blocks ?? "",
    whileWaiting: row.while_waiting ?? "",
    target: row.target ?? "",
    remindedAt: row.reminded_at,
    estimatedCost: typeof row.estimated_cost === "number" && Number.isFinite(row.estimated_cost) ? row.estimated_cost : 0,
    link: row.link ?? "",
    flagged: row.flagged === 1,
    replyNote: row.reply_note ?? "",
    replyPending: row.reply_pending === 1,
    budgetMonth: row.budget_month ?? "",
  };
}

export function listRequests(): RequestRow[] {
  const rows = db
    .prepare(
      `SELECT id, title, body, status, created_at, decided_at, owner_note, delivered_at, acknowledged_at,
              effect, kind, blocks, while_waiting, target, reminded_at,
              estimated_cost, link, flagged, reply_note, reply_pending, budget_month
       FROM requests ORDER BY created_at DESC`,
    )
    .all() as RequestSql[];
  return rows.map(mapRequest);
}

export function countPending(): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM requests WHERE status = 'waiting'`)
    .get() as { n: number };
  return row.n;
}

export function logTickContext(tick: number, ids: string[]): void {
  db.prepare(
    `INSERT INTO tick_context_log (id, tick, created_at, decisions) VALUES (?, ?, ?, ?)`,
  ).run(randomUUID(), tick, new Date().toISOString(), JSON.stringify(ids));
}

export function tickContextDecisions(tick: number): string[] {
  const row = db
    .prepare(`SELECT decisions FROM tick_context_log WHERE tick = ? ORDER BY rowid DESC LIMIT 1`)
    .get(tick) as { decisions: string } | undefined;
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.decisions) as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function updateRequestBody(id: string, body: string): void {
  sqlite().prepare(`UPDATE requests SET body = ? WHERE id = ? AND status = 'waiting'`).run(body.slice(0, 2000), id);
}

export function patchRequest(
  id: string,
  patch: {
    deliveredAt?: string | null;
    acknowledgedAt?: string | null;
    remindedAt?: string | null;
    blocks?: string;
    whileWaiting?: string;
    target?: string;
    kind?: string;
  },
): void {
  const current = listRequests().find((row) => row.id === id);
  if (!current) return;
  db.prepare(
    `UPDATE requests
     SET delivered_at = ?, acknowledged_at = ?, reminded_at = ?, blocks = ?, while_waiting = ?, target = ?, kind = ?
     WHERE id = ?`,
  ).run(
    patch.deliveredAt === undefined ? current.deliveredAt : patch.deliveredAt,
    patch.acknowledgedAt === undefined ? current.acknowledgedAt : patch.acknowledgedAt,
    patch.remindedAt === undefined ? current.remindedAt : patch.remindedAt,
    patch.blocks ?? current.blocks,
    patch.whileWaiting ?? current.whileWaiting,
    patch.target ?? current.target,
    patch.kind ?? current.kind,
    id,
  );
}

export function isPaused(): boolean {
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'paused'`).get() as
    | { value: string }
    | undefined;
  return row?.value === "1";
}

export function getSetting(key: string): string | null {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export type PushKind = "digest" | "request" | "project" | "quiet" | "cost";

export type PushPrefs = Record<PushKind, boolean>;

const PUSH_KINDS: PushKind[] = ["digest", "request", "project", "quiet", "cost"];

export function pushPrefs(): PushPrefs {
  const prefs: PushPrefs = { digest: true, request: true, project: true, quiet: true, cost: true };
  const raw = getSetting("push_prefs");
  if (!raw) return prefs;
  try {
    const parsed = JSON.parse(raw) as Partial<PushPrefs>;
    for (const kind of PUSH_KINDS) {
      if (typeof parsed[kind] === "boolean") prefs[kind] = parsed[kind];
    }
  } catch {
    return prefs;
  }
  return prefs;
}

export function pushEnabled(kind: PushKind): boolean {
  return runtimeConfig().alerts[kind];
}

export function savePushPrefs(patch: Partial<PushPrefs>): PushPrefs {
  const prefs = pushPrefs();
  for (const kind of PUSH_KINDS) {
    if (typeof patch[kind] === "boolean") prefs[kind] = patch[kind];
  }
  setSetting("push_prefs", JSON.stringify(prefs));
  return prefs;
}

export type PushSubscriptionRow = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export function listPushSubscriptions(): PushSubscriptionRow[] {
  return db
    .prepare(`SELECT endpoint, p256dh, auth FROM push_subscriptions ORDER BY created_at`)
    .all() as PushSubscriptionRow[];
}

export function savePushSubscription(row: PushSubscriptionRow): void {
  db.prepare(
    `INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
  ).run(randomUUID(), row.endpoint, row.p256dh, row.auth, new Date().toISOString());
}

export function deletePushSubscription(endpoint: string): void {
  db.prepare(`DELETE FROM push_subscriptions WHERE endpoint = ?`).run(endpoint);
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

export function lastRecordedSeason(): Season | null {
  const row = db
    .prepare(`SELECT payload FROM events WHERE kind = 'season_change' ORDER BY rowid DESC LIMIT 1`)
    .get() as { payload: string } | undefined;
  if (!row) return null;
  try {
    const payload = JSON.parse(row.payload) as { to?: unknown };
    return isSeason(payload.to) ? payload.to : null;
  } catch {
    return null;
  }
}

export function makeEvent<T extends WorldEvent>(
  kind: T["kind"],
  payload: T["payload"],
  tick: number,
): T {
  return {
    id: randomUUID(),
    kind,
    tick,
    day: dayFromTick(tick),
    createdAt: new Date().toISOString(),
    payload,
  } as T;
}

function persist(event: WorldEvent): void {
  db.prepare(
    `INSERT INTO events (id, kind, tick, day, created_at, payload)
     VALUES (@id, @kind, @tick, @day, @createdAt, @payload)`,
  ).run({
    id: event.id,
    kind: event.kind,
    tick: event.tick,
    day: event.day,
    createdAt: event.createdAt,
    payload: JSON.stringify(event.payload),
  });

  switch (event.kind) {
    case "diary":
      db.prepare(
        `INSERT INTO diary (id, day, tick, body, created_at, read_at, mood_word, happiness, curiosity, energy)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
      ).run(
        event.payload.entryId,
        event.day,
        event.tick,
        event.payload.body,
        event.createdAt,
        event.payload.moodWord ?? null,
        event.payload.happiness ?? null,
        event.payload.curiosity ?? null,
        event.payload.energy ?? null,
      );
      attachDiaryToCreations(event.tick, event.payload.entryId);
      break;
    case "journal":
      db.prepare(
        `INSERT INTO journal (id, day, body, created_at) VALUES (?, ?, ?, ?)`,
      ).run(event.payload.entryId, event.day, event.payload.body, event.createdAt);
      break;
    case "request":
      db.prepare(
        `INSERT INTO requests (
           id, title, body, status, created_at, decided_at, owner_note, delivered_at, acknowledged_at,
           effect, kind, blocks, while_waiting, target, reminded_at,
           estimated_cost, link, flagged, reply_note, reply_pending, budget_month
         ) VALUES (?, ?, ?, 'waiting', ?, NULL, '', NULL, NULL, '', ?, ?, ?, ?, NULL, ?, ?, ?, '', 0, ?)`,
      ).run(
        event.payload.requestId,
        event.payload.title,
        event.payload.body,
        event.createdAt,
        event.payload.kind ?? "request",
        event.payload.blocks ?? "",
        event.payload.whileWaiting ?? "",
        event.payload.target ?? "",
        event.payload.estimatedCost ?? 0,
        event.payload.link ?? "",
        event.payload.flagged ? 1 : 0,
        event.payload.budgetMonth ?? "",
      );
      break;
    case "request_decision":
      db.prepare(
        `UPDATE requests SET status = ?, decided_at = ? WHERE id = ? AND status = 'waiting'`,
      ).run(event.payload.decision, event.createdAt, event.payload.requestId);
      break;
    case "request_decided":
      db.prepare(
        `UPDATE requests SET status = ?, decided_at = ?, owner_note = ?, effect = ?
         WHERE id = ? AND status = 'waiting'`,
      ).run(
        event.payload.decision,
        event.createdAt,
        event.payload.note,
        event.payload.effect,
        event.payload.requestId,
      );
      break;
    case "pause":
      db.prepare(`UPDATE settings SET value = '1' WHERE key = 'paused'`).run();
      break;
    case "resume":
      db.prepare(`UPDATE settings SET value = '0' WHERE key = 'paused'`).run();
      break;
    case "move":
    case "season_change":
    case "chat":
    case "browse":
    case "build":
    case "blueprint":
    case "creation_started":
    case "creation_updated":
    case "creation_finished":
    case "plot":
    case "mechanic":
    case "workshop":
      break;
  }
}

export function saveEvents(events: WorldEvent[]): void {
  const tx = db.transaction(() => {
    for (const event of events) persist(event);
  });
  tx();
  for (const event of events) {
    if (event.kind !== "request") continue;
    const title = event.payload.title;
    queueMicrotask(() => {
      void import("./notify.js").then(({ digestLink, notifyOwner }) =>
        notifyOwner("request", {
          title: "New request in the mailbox",
          body: title,
          url: digestLink(),
        }),
      );
    });
  }
}

export function decideRequest(
  requestId: string,
  decision: "approved" | "denied" | "expired" | "owner_to_purchase" | "purchased",
  tick: number,
  extra: { note?: string; effect?: string } = {},
): WorldEvent | null {
  const existing = db
    .prepare(`SELECT id, title, status FROM requests WHERE id = ?`)
    .get(requestId) as { id: string; title: string; status: string } | undefined;
  const waiting = existing?.status === "waiting" || existing?.status === "pending";
  if (!existing || !waiting) return null;

  const event = makeEvent<Extract<WorldEvent, { kind: "request_decided" }>>(
    "request_decided",
    {
      requestId,
      decision,
      title: existing.title,
      note: (extra.note ?? "").slice(0, 200),
      effect: (extra.effect ?? "").slice(0, 300),
    },
    tick,
  );

  let written = false;
  const tx = db.transaction(() => {
    const row = db
      .prepare(`SELECT status FROM requests WHERE id = ?`)
      .get(requestId) as { status: string } | undefined;
    if (!row || (row.status !== "waiting" && row.status !== "pending")) return;
    persist(event);
    written = true;
  });
  tx();
  return written ? event : null;
}

export function setRequestReply(id: string, note: string): boolean {
  const result = db
    .prepare(`UPDATE requests SET reply_note = ?, reply_pending = 1 WHERE id = ? AND status = 'waiting'`)
    .run(note, id);
  return result.changes > 0;
}

export function clearRequestReply(id: string): void {
  db.prepare(`UPDATE requests SET reply_pending = 0 WHERE id = ?`).run(id);
}

export function fulfillPurchase(id: string, effect: string): boolean {
  const result = db
    .prepare(
      `UPDATE requests
       SET status = 'purchased', effect = ?, delivered_at = NULL, acknowledged_at = NULL
       WHERE id = ? AND status = 'owner_to_purchase'`,
    )
    .run(effect, id);
  return result.changes > 0;
}

export function readLedger(month: string): { approved: number; spent: number } {
  const row = db.prepare(`SELECT approved, spent FROM budget_ledger WHERE month = ?`).get(month) as
    | { approved: number; spent: number }
    | undefined;
  const approved = typeof row?.approved === "number" && Number.isFinite(row.approved) ? row.approved : 0;
  const spent = typeof row?.spent === "number" && Number.isFinite(row.spent) ? row.spent : 0;
  return { approved, spent };
}

export function addLedger(month: string, field: "approved" | "spent", amount: number): void {
  if (!month || !Number.isFinite(amount) || amount <= 0) return;
  const approved = field === "approved" ? amount : 0;
  const spent = field === "spent" ? amount : 0;
  const column = field === "approved" ? "approved" : "spent";
  db.prepare(
    `INSERT INTO budget_ledger (month, approved, spent) VALUES (?, ?, ?)
     ON CONFLICT(month) DO UPDATE SET ${column} = ${column} + excluded.${column}`,
  ).run(month, approved, spent);
}

export function toolUsageSince(iso: string): { tool: string; calls: number; errors: number }[] {
  const rows = db.prepare(`SELECT tool, error FROM tool_calls WHERE created_at >= ?`).all(iso) as Array<{
    tool: string;
    error: string | null;
  }>;
  const map = new Map<string, { calls: number; errors: number }>();
  for (const row of rows) {
    const current = map.get(row.tool) ?? { calls: 0, errors: 0 };
    current.calls += 1;
    if (row.error) current.errors += 1;
    map.set(row.tool, current);
  }
  return [...map.entries()]
    .map(([tool, stats]) => ({ tool, calls: stats.calls, errors: stats.errors }))
    .sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool));
}

export function setPausedFlag(paused: boolean, tick: number): WorldEvent | null {
  if (isPaused() === paused) return null;
  const event = paused
    ? makeEvent<Extract<WorldEvent, { kind: "pause" }>>("pause", { paused: true }, tick)
    : makeEvent<Extract<WorldEvent, { kind: "resume" }>>("resume", { paused: false }, tick);
  saveEvents([event]);
  return event;
}

export function recordSeasonChange(from: Season | null, to: Season, tick: number): WorldEvent {
  const event = makeEvent<Extract<WorldEvent, { kind: "season_change" }>>(
    "season_change",
    { from, to },
    tick,
  );
  saveEvents([event]);
  return event;
}

const TICK_LOCK = "tick_lock";
const TICK_LOCK_MS = 10 * 60 * 1000;

export function acquireTickLock(): boolean {
  const now = Date.now();
  let acquired = false;
  const run = db.transaction(() => {
    const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(TICK_LOCK) as
      | { value: string }
      | undefined;
    const heldAt = row ? Number(row.value) : 0;
    if (Number.isFinite(heldAt) && heldAt > 0 && now - heldAt < TICK_LOCK_MS) return;
    db.prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run(TICK_LOCK, String(now));
    acquired = true;
  });
  run.immediate();
  return acquired;
}

export function releaseTickLock(): void {
  db.prepare(`DELETE FROM settings WHERE key = ?`).run(TICK_LOCK);
}

export function claimSlot(slotId: string): "claimed" | "running" | "done" {
  let result: "claimed" | "running" | "done" = "done";
  const run = db.transaction(() => {
    const row = db.prepare(`SELECT status FROM tick_slots WHERE slot_id = ?`).get(slotId) as
      | { status: string }
      | undefined;
    if (row?.status === "running") {
      result = "running";
      return;
    }
    if (row) {
      result = "done";
      return;
    }
    db.prepare(`INSERT INTO tick_slots (slot_id, status, started_at) VALUES (?, 'running', ?)`).run(
      slotId,
      new Date().toISOString(),
    );
    result = "claimed";
  });
  run.immediate();
  return result;
}

export function finishSlot(slotId: string, status: "done" | "skipped"): void {
  db.prepare(`UPDATE tick_slots SET status = ? WHERE slot_id = ?`).run(status, slotId);
}

export function slotStatus(slotId: string): string | null {
  const row = db.prepare(`SELECT status FROM tick_slots WHERE slot_id = ?`).get(slotId) as
    | { status: string }
    | undefined;
  return row?.status ?? null;
}

export function rememberRecall(kind: string, key: string, summary: string, at = new Date().toISOString()): void {
  db.prepare(
    `INSERT INTO recall (kind, key, summary, at) VALUES (?, ?, ?, ?)
     ON CONFLICT(kind, key) DO UPDATE SET summary = excluded.summary, at = excluded.at`,
  ).run(kind, key, summary.slice(0, 1500), at);
}

export function recentRecall(limit = 12): { kind: string; key: string; summary: string; at: string }[] {
  return db
    .prepare(`SELECT kind, key, summary, at FROM recall ORDER BY at DESC LIMIT ?`)
    .all(limit) as { kind: string; key: string; summary: string; at: string }[];
}

export function recallWithin(kind: string, key: string, sinceMs: number, now = Date.now()): string | null {
  const row = db.prepare(`SELECT summary, at FROM recall WHERE kind = ? AND key = ?`).get(kind, key) as
    | { summary: string; at: string }
    | undefined;
  if (!row) return null;
  const at = Date.parse(row.at);
  if (!Number.isFinite(at) || now - at > sinceMs) return null;
  return row.summary;
}

export function recentNotes(limit: number): NoteRow[] {
  const rows = db
    .prepare(
      `SELECT id, topic, body, sources, created_at, touched_at, prompted_at FROM notes
       ORDER BY touched_at DESC LIMIT ?`,
    )
    .all(limit) as NoteSql[];
  return rows.map(mapNote);
}

export function recentTickSummaries(limit: number): string[] {
  const rows = db
    .prepare(`SELECT tick, kind, payload FROM events ORDER BY tick DESC, rowid DESC LIMIT 400`)
    .all() as Array<{ tick: number; kind: string; payload: string }>;
  const lines: string[] = [];
  let current = -1;
  let parts: string[] = [];
  const push = () => {
    if (current < 0) return;
    lines.push(`Tick ${current}: ${parts.join(", ") || "quiet"}`);
  };
  for (const row of rows) {
    if (lines.length >= limit) break;
    if (row.tick !== current) {
      push();
      if (lines.length >= limit) break;
      current = row.tick;
      parts = [];
    }
    parts.push(eventBit(row.kind, row.payload));
  }
  if (lines.length < limit) push();
  return lines.slice(0, limit).reverse();
}

function eventBit(kind: string, payload: string): string {
  try {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    if (kind === "browse") {
      const query = typeof parsed.query === "string" ? parsed.query : "";
      const url = typeof parsed.url === "string" ? parsed.url : "";
      return query ? `search ${clipBit(query)}` : `read ${clipBit(url)}`;
    }
    if (kind === "build") return `build ${String(parsed.type ?? parsed.action ?? "object")}`;
    if (kind === "diary") return "diary";
    if (kind === "move") return `move ${String(parsed.to ?? "")}`.trim();
    if (typeof parsed.title === "string") return `${kind} ${clipBit(parsed.title)}`;
    if (typeof parsed.topic === "string") return `${kind} ${clipBit(parsed.topic)}`;
    return kind;
  } catch {
    return kind;
  }
}

function clipBit(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= 60 ? trimmed : `${trimmed.slice(0, 60)}…`;
}

type ChatSql = {
  id: string;
  session_id: string;
  role: ChatRole;
  text: string;
  created_at: string;
};

function mapChat(row: ChatSql): ChatMessage {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    text: row.text,
    createdAt: row.created_at,
  };
}

export function insertChat(sessionId: string, role: ChatRole, text: string): ChatMessage {
  const row: ChatSql = {
    id: randomUUID(),
    session_id: sessionId,
    role,
    text,
    created_at: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO chats (id, session_id, role, text, created_at)
     VALUES (@id, @session_id, @role, @text, @created_at)`,
  ).run(row);
  return mapChat(row);
}

export function listChat(sessionId: string): ChatMessage[] {
  const rows = db
    .prepare(
      `SELECT id, session_id, role, text, created_at FROM chats
       WHERE session_id = ? ORDER BY created_at ASC, rowid ASC`,
    )
    .all(sessionId) as ChatSql[];
  return rows.map(mapChat);
}

export function recentChat(sessionId: string, limit: number): ChatMessage[] {
  const rows = db
    .prepare(
      `SELECT id, session_id, role, text, created_at FROM chats
       WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    )
    .all(sessionId, limit) as ChatSql[];
  return rows.map(mapChat).reverse();
}

export function latestPipReply(): string | null {
  const row = db
    .prepare(
      `SELECT text FROM chats WHERE role = 'pip' ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get() as { text: string } | undefined;
  return row?.text ?? null;
}

export function idleChatSessions(idleBefore: string): string[] {
  const rows = db
    .prepare(
      `SELECT session_id, MAX(created_at) AS last_at FROM chats GROUP BY session_id`,
    )
    .all() as Array<{ session_id: string; last_at: string }>;
  return rows.filter((row) => row.last_at <= idleBefore).map((row) => row.session_id);
}

export function chatSince(sessionId: string, after: string | null): ChatMessage[] {
  const rows = db
    .prepare(
      `SELECT id, session_id, role, text, created_at FROM chats
       WHERE session_id = ? AND (? IS NULL OR created_at > ?)
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(sessionId, after, after) as ChatSql[];
  return rows.map(mapChat);
}

export function latestSummaryAt(sessionId: string): string | null {
  const row = db
    .prepare(
      `SELECT created_at FROM chat_summaries WHERE session_id = ? ORDER BY created_at DESC LIMIT 1`,
    )
    .get(sessionId) as { created_at: string } | undefined;
  return row?.created_at ?? null;
}

export function insertChatSummary(sessionId: string, text: string): void {
  db.prepare(
    `INSERT INTO chat_summaries (id, session_id, text, created_at, seen_at)
     VALUES (?, ?, ?, ?, NULL)`,
  ).run(randomUUID(), sessionId, text, new Date().toISOString());
}

export function recentChatSummaries(limit: number): string[] {
  const rows = db
    .prepare(`SELECT text FROM chat_summaries ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as Array<{ text: string }>;
  return rows.map((row) => row.text).reverse();
}

export function consumeUnseenChatSummaries(): string {
  const rows = db
    .prepare(
      `SELECT id, text FROM chat_summaries WHERE seen_at IS NULL ORDER BY created_at ASC`,
    )
    .all() as Array<{ id: string; text: string }>;
  if (rows.length === 0) return "";
  const seenAt = new Date().toISOString();
  const mark = db.prepare(`UPDATE chat_summaries SET seen_at = ? WHERE id = ?`);
  for (const row of rows) mark.run(seenAt, row.id);
  return rows.map((row) => row.text).join("\n\n");
}

type ObjectSql = {
  id: string;
  type: string;
  x: number;
  z: number;
  y: number | null;
  rotation: number;
  style: string;
  blueprint: string | null;
  path: string | null;
  created_by: string;
  created_at: string;
};

function mapObject(row: ObjectSql): WorldObject | null {
  if (!isBlueprintName(row.type) && !isPlaceType(row.type)) return null;
  if (row.created_by !== "world" && row.created_by !== "pip") return null;
  const blueprint = row.blueprint && isBlueprintName(row.blueprint) ? row.blueprint : null;
  const path = row.path && isBlueprintName(row.path) ? row.path : null;
  const object: WorldObject = {
    id: row.id,
    type: row.type,
    x: row.x,
    z: row.z,
    rotation: row.rotation,
    style: row.style,
    blueprint,
    path,
    y: typeof row.y === "number" ? row.y : 0,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
  if (!isWorldObject(object)) return null;
  return object;
}

function ensureObjectColumns(): void {
  const columns = db.prepare(`PRAGMA table_info(world_objects)`).all() as { name: string }[];
  const names = new Set(columns.map((column) => column.name));
  if (!names.has("blueprint")) db.exec(`ALTER TABLE world_objects ADD COLUMN blueprint TEXT`);
  if (!names.has("path")) db.exec(`ALTER TABLE world_objects ADD COLUMN path TEXT`);
  if (!names.has("y")) db.exec(`ALTER TABLE world_objects ADD COLUMN y REAL NOT NULL DEFAULT 0`);
  const catalogue = BUILDABLE.map((type) => `'${type}'`).join(", ");
  db.exec(`UPDATE world_objects SET blueprint = type WHERE blueprint IS NULL AND type IN (${catalogue})`);
}

function reviveStarterBlueprints(): void {
  db.prepare(`DELETE FROM blueprint_notes`).run();
  db.prepare(`DELETE FROM blueprints WHERE created_by = 'pip'`).run();
  const find = db.prepare(
    `SELECT 1 AS ok FROM blueprints WHERE name = ? AND version = 1 AND created_by = 'world'`,
  );
  const insert = db.prepare(
    `INSERT INTO blueprints (name, version, spec, status, created_by, created_at)
     VALUES (?, 1, ?, 'live', 'world', ?)`,
  );
  const revive = db.prepare(
    `UPDATE blueprints SET spec = ?, status = 'live' WHERE name = ? AND version = 1 AND created_by = 'world'`,
  );
  const tx = db.transaction(() => {
    for (const item of STARTER_BLUEPRINTS) {
      const checked = validateBlueprint(item.spec);
      if ("error" in checked) throw new Error(checked.error);
      const spec = JSON.stringify(checked.spec);
      if (find.get(item.name)) revive.run(spec, item.name);
      else insert.run(item.name, spec, "2020-01-01T00:00:00.000Z");
    }
  });
  tx();
}

function seedBlueprints(): void {
  const exists = db.prepare(`SELECT 1 AS ok FROM blueprints WHERE name = ? LIMIT 1`);
  const insert = db.prepare(
    `INSERT INTO blueprints (name, version, spec, status, created_by, created_at)
     VALUES (?, 1, ?, 'live', 'world', ?)`,
  );
  const refreshStarter = db.prepare(
    `UPDATE blueprints SET spec = ? WHERE name = ? AND version = 1 AND created_by = 'world' AND status = 'live'`,
  );
  const tx = db.transaction(() => {
    for (const item of STARTER_BLUEPRINTS) {
      const checked = validateBlueprint(item.spec);
      if ("error" in checked) throw new Error(checked.error);
      const spec = JSON.stringify(checked.spec);
      if (item.name === "path_tile" || item.name === "studio" || item.name === "gallery" || item.name === "home" || item.name === "library" || item.name === "mailbox") {
        refreshStarter.run(spec, item.name);
      }
      if (exists.get(item.name)) continue;
      insert.run(item.name, spec, "2020-01-01T00:00:00.000Z");
    }
  });
  tx();
}

function seedWorld(): void {
  const count = db.prepare(`SELECT COUNT(*) AS n FROM world_objects`).get() as { n: number };
  if (count.n > 0) return;
  const insert = db.prepare(
    `INSERT INTO world_objects (id, type, x, z, y, rotation, style, blueprint, path, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const tx = db.transaction(() => {
    for (const object of starterObjects()) {
      insert.run(
        object.id,
        object.type,
        object.x,
        object.z,
        object.y,
        object.rotation,
        object.style,
        object.blueprint,
        object.path,
        object.createdBy,
        object.createdAt,
      );
    }
  });
  tx();
}

type PlotSql = {
  id: string;
  grid_x: number;
  grid_z: number;
  type: string;
  seed: number;
  status: string;
  unlocked_at: string | null;
  name: string;
  notes: string;
};

function mapPlot(row: PlotSql): PlotRecord | null {
  const plot = {
    id: row.id,
    gridX: row.grid_x,
    gridZ: row.grid_z,
    type: row.type,
    seed: row.seed,
    status: row.status,
    unlockedAt: row.unlocked_at,
    name: row.name,
    notes: row.notes,
  };
  return isPlotRecord(plot) ? plot : null;
}

function insertPlot(plot: PlotRecord): void {
  db.prepare(
    `INSERT INTO plots (id, grid_x, grid_z, type, seed, status, unlocked_at, name, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    plot.id,
    plot.gridX,
    plot.gridZ,
    plot.type,
    plot.seed,
    plot.status,
    plot.unlockedAt,
    plot.name,
    plot.notes,
  );
}

function mistRow(gridX: number, gridZ: number): PlotRecord {
  const seed = plotSeed(gridX, gridZ);
  const type = isStartingPlot(gridX, gridZ) ? "meadow" : terrainOf(seed);
  return {
    id: plotId(gridX, gridZ),
    gridX,
    gridZ,
    type,
    seed,
    status: "mist",
    unlockedAt: null,
    name: placeName(gridX, gridZ, type),
    notes: "",
  };
}

function ensureMistFrontier(): void {
  const rows = listPlots();
  const have = new Set(rows.map((plot) => plot.id));
  for (const plot of rows) {
    if (plot.status !== "unlocked") continue;
    for (const [gridX, gridZ] of plotNeighbors(plot.gridX, plot.gridZ)) {
      const id = plotId(gridX, gridZ);
      if (have.has(id)) continue;
      insertPlot(mistRow(gridX, gridZ));
      have.add(id);
    }
  }
}

function markShippedDiscovery(): void {
  const mark = db.prepare(`INSERT OR IGNORE INTO discovered (cell) VALUES (?)`);
  const tx = db.transaction(() => {
    for (const key of cellsInRadius(0, 0, VILLAGE_ZONE)) mark.run(key);
    for (const plot of listPlots()) {
      if (plot.status !== "unlocked") continue;
      const reach = 12;
      const origin = cellOf(plot.gridX * 24, plot.gridZ * 24);
      for (let cz = origin.cz - 1; cz <= origin.cz + 1; cz += 1) {
        for (let cx = origin.cx - 1; cx <= origin.cx + 1; cx += 1) {
          const px = (cx + 0.5) * 20;
          const pz = (cz + 0.5) * 20;
          if (Math.abs(px - plot.gridX * 24) <= reach && Math.abs(pz - plot.gridZ * 24) <= reach) mark.run(cellKey(cx, cz));
        }
      }
    }
  });
  tx();
}

function insertBuiltinPlaces(): void {
  const insertPlace = db.prepare(
    `INSERT INTO place_bible (id, name, biome, x, z, radius, description, seed, points_json, builtin)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(id) DO NOTHING`,
  );
  for (const place of PLACES) {
    insertPlace.run(
      place.id,
      place.name,
      place.biome,
      place.x,
      place.z,
      place.radius,
      place.description,
      place.seed,
      JSON.stringify(place.points),
    );
  }
}

function seedLand(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS discovered (
      cell TEXT PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS places_visited (
      place_id TEXT PRIMARY KEY,
      first_tick INTEGER NOT NULL,
      last_tick INTEGER NOT NULL,
      visits INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS discoveries (
      id TEXT PRIMARY KEY,
      place_id TEXT NOT NULL,
      poi_id TEXT NOT NULL,
      tick INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS place_names (
      place_id TEXT PRIMARY KEY,
      note TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS journeys (
      id TEXT PRIMARY KEY,
      place_id TEXT NOT NULL,
      from_x REAL NOT NULL,
      from_z REAL NOT NULL,
      to_x REAL NOT NULL,
      to_z REAL NOT NULL,
      ticks_total INTEGER NOT NULL,
      ticks_done INTEGER NOT NULL,
      status TEXT NOT NULL,
      started_tick INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS journey_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tick INTEGER NOT NULL,
      place_id TEXT NOT NULL,
      text TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS claims (
      place_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      x REAL NOT NULL,
      z REAL NOT NULL,
      radius REAL NOT NULL,
      request_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS place_bible (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      biome TEXT NOT NULL,
      x REAL NOT NULL,
      z REAL NOT NULL,
      radius REAL NOT NULL,
      description TEXT NOT NULL,
      seed INTEGER NOT NULL,
      points_json TEXT NOT NULL,
      builtin INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      place_id TEXT NOT NULL,
      place_name TEXT NOT NULL,
      poi_id TEXT NOT NULL,
      poi_name TEXT NOT NULL,
      tick INTEGER NOT NULL,
      text TEXT NOT NULL,
      caption TEXT NOT NULL,
      creation_id TEXT,
      photo_url TEXT,
      pending INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS photo_jobs (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL,
      prompt TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      next_tick INTEGER NOT NULL,
      status TEXT NOT NULL
    );
  `);
  markShippedDiscovery();
  if (getSetting("land_x") === null) setSetting("land_x", "0");
  if (getSetting("land_z") === null) setSetting("land_z", "0");
  if (getSetting("land_place") === null) setSetting("land_place", "village");
  if (getSetting("land_energy") === null) setSetting("land_energy", "100");
  insertBuiltinPlaces();
}

/** Puts the village, starter blueprints, and undiscovered places back to the shipped world. */
export function restoreShippedVillage(): void {
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM world_objects`).run();
    db.prepare(`DELETE FROM paths`).run();
    db.prepare(`DELETE FROM plots`).run();
    db.prepare(`DELETE FROM discovered`).run();
    db.prepare(`DELETE FROM places_visited`).run();
    db.prepare(`DELETE FROM discoveries`).run();
    db.prepare(`DELETE FROM place_names`).run();
    db.prepare(`DELETE FROM journeys`).run();
    db.prepare(`DELETE FROM journey_log`).run();
    db.prepare(`DELETE FROM claims`).run();
    db.prepare(`DELETE FROM place_bible WHERE builtin = 0`).run();
  });
  tx();
  reviveStarterBlueprints();
  seedWorld();
  seedPlots();
  insertBuiltinPlaces();
  markShippedDiscovery();
  db.prepare(`DELETE FROM settings WHERE key = 'ground_seat_v1'`).run();
  reseatPlacedObjects();
  setSetting("land_x", "0");
  setSetting("land_z", "0");
  setSetting("land_place", "village");
  setSetting("land_energy", "100");
  setSetting("stay_out", "0");
  setSetting("away_since_tick", "");
  setSetting("return_pose", "0");
  setSetting("away_minutes", "0");
}

function relocateStranded(): void {
  const rows = listWorldObjects();
  let moved = 0;
  for (const object of rows) {
    if (buildableLand(object.x, object.z, 0.5)) continue;
    const next = nearestBuildable(object.x, object.z);
    if (Math.hypot(next.x - object.x, next.z - object.z) < 0.2) continue;
    updateWorldObject({ ...object, x: next.x, z: next.z });
    moved += 1;
  }
  if (moved > 0) console.log(`Moved ${moved} object${moved === 1 ? "" : "s"} onto buildable island land.`);
}

function seedPlots(): void {
  const count = db.prepare(`SELECT COUNT(*) AS n FROM plots`).get() as { n: number };
  if (count.n > 0) return;
  const tx = db.transaction(() => {
    for (const [gridX, gridZ] of STARTING_PLOTS) {
      const row = mistRow(gridX, gridZ);
      insertPlot({ ...row, status: "unlocked", unlockedAt: "2020-01-01T00:00:00.000Z", name: "Village" });
    }
    ensureMistFrontier();
  });
  tx();
}

export function listPlots(): PlotRecord[] {
  const rows = db
    .prepare(
      `SELECT id, grid_x, grid_z, type, seed, status, unlocked_at, name, notes
       FROM plots ORDER BY grid_z, grid_x`,
    )
    .all() as PlotSql[];
  return rows.flatMap((row) => {
    const plot = mapPlot(row);
    return plot ? [plot] : [];
  });
}

export function savePlot(plot: PlotRecord): void {
  db.prepare(
    `UPDATE plots SET type = ?, status = ?, unlocked_at = ?, name = ?, notes = ? WHERE id = ?`,
  ).run(plot.type, plot.status, plot.unlockedAt, plot.name, plot.notes, plot.id);
}

export type ToolCallRow = {
  id: string;
  createdAt: string;
  day: number;
  model: string;
  tool: string;
  argumentsRaw: string;
  argumentsParsed: string;
  error: string | null;
};

export function recordToolCall(row: {
  model: string;
  tool: string;
  raw: string;
  parsed: unknown;
  error: string | null;
  day: number;
}): void {
  const parsedText = redactSecrets(typeof row.parsed === "string" ? row.parsed : JSON.stringify(row.parsed));
  const error = row.error ? redactSecrets(row.error).slice(0, 800) : null;
  db.prepare(
    `INSERT INTO tool_calls (id, created_at, day, model, tool, arguments_raw, arguments_parsed, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    new Date().toISOString(),
    row.day,
    row.model.slice(0, 80),
    row.tool.slice(0, 80),
    redactSecrets(row.raw).slice(0, 2000),
    parsedText.slice(0, 2000),
    error,
  );
  const detail = error ? `error=${error}` : "ok";
  console.log(
    `Tool ${row.tool} model=${row.model} raw=${redactSecrets(row.raw).slice(0, 500)} parsed=${parsedText.slice(0, 500)} ${detail}`,
  );
}

export type UsageCallRow = {
  id: string;
  createdAt: string;
  day: string;
  slot: string;
  purpose: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: string;
};

export function recordUsageCall(row: {
  day: string;
  slot: string;
  purpose: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: string;
}): void {
  db.prepare(
    `INSERT INTO usage_calls (
      id, created_at, day, slot, purpose, provider, model, input_tokens, output_tokens, latency_ms, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    new Date().toISOString(),
    row.day.slice(0, 40),
    row.slot.slice(0, 40),
    row.purpose.slice(0, 40),
    row.provider.slice(0, 40),
    row.model.slice(0, 80),
    Math.max(0, Math.round(row.inputTokens)),
    Math.max(0, Math.round(row.outputTokens)),
    Math.max(0, Math.round(row.latencyMs)),
    row.status.slice(0, 20),
  );
}

export function usageCallsForDay(day: string): UsageCallRow[] {
  const rows = db
    .prepare(
      `SELECT id, created_at, day, slot, purpose, provider, model, input_tokens, output_tokens, latency_ms, status
       FROM usage_calls WHERE day = ? ORDER BY created_at ASC`,
    )
    .all(day) as Array<{
    id: string;
    created_at: string;
    day: string;
    slot: string;
    purpose: string;
    provider: string;
    model: string;
    input_tokens: number;
    output_tokens: number;
    latency_ms: number;
    status: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    day: row.day,
    slot: row.slot,
    purpose: row.purpose,
    provider: row.provider,
    model: row.model,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    latencyMs: row.latency_ms,
    status: row.status,
  }));
}

export function toolFailureCount(): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM tool_calls WHERE error IS NOT NULL`).get() as { n: number };
  return row.n;
}

export function recentToolFailures(limit = 10): ToolCallRow[] {
  const rows = db
    .prepare(
      `SELECT id, created_at, day, model, tool, arguments_raw, arguments_parsed, error
       FROM tool_calls WHERE error IS NOT NULL
       ORDER BY created_at DESC LIMIT ?`,
    )
    .all(limit) as Array<{
    id: string;
    created_at: string;
    day: number;
    model: string;
    tool: string;
    arguments_raw: string;
    arguments_parsed: string;
    error: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    day: row.day,
    model: row.model,
    tool: row.tool,
    argumentsRaw: row.arguments_raw,
    argumentsParsed: row.arguments_parsed,
    error: row.error,
  }));
}

export function toolFailuresForDay(day: number): ToolCallRow[] {
  const rows = db
    .prepare(
      `SELECT id, created_at, day, model, tool, arguments_raw, arguments_parsed, error
       FROM tool_calls WHERE error IS NOT NULL AND day = ?
       ORDER BY created_at DESC LIMIT 10`,
    )
    .all(day) as Array<{
    id: string;
    created_at: string;
    day: number;
    model: string;
    tool: string;
    arguments_raw: string;
    arguments_parsed: string;
    error: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    day: row.day,
    model: row.model,
    tool: row.tool,
    argumentsRaw: row.arguments_raw,
    argumentsParsed: row.arguments_parsed,
    error: row.error,
  }));
}

export type DisplayRow = { creationId: string; building: string; slot: string };

export function listDisplays(): DisplayRow[] {
  const rows = db.prepare(`SELECT creation_id, building, slot FROM displays ORDER BY created_at`).all() as {
    creation_id: string;
    building: string;
    slot: string;
  }[];
  return rows.map((row) => ({ creationId: row.creation_id, building: row.building, slot: row.slot }));
}

export function saveDisplay(creationId: string, building: string, slot: string): void {
  db.prepare(
    `INSERT INTO displays (creation_id, building, slot, created_at) VALUES (?, ?, ?, ?)`,
  ).run(creationId, building, slot, new Date().toISOString());
}

export function latestToolRaw(tool: string): string {
  const row = db
    .prepare(
      `SELECT arguments_raw FROM tool_calls WHERE tool = ? ORDER BY created_at DESC LIMIT 1`,
    )
    .get(tool) as { arguments_raw: string } | undefined;
  return row?.arguments_raw ?? "";
}

export function openFrontier(): void {
  ensureMistFrontier();
}

/** Drop every plot that was not part of the village, and anything Pip built outside it. */
export function resetLaunchPlots(): void {
  const tx = db.transaction(() => {
    const keep = STARTING_PLOTS.map(([gridX, gridZ]) => plotId(gridX, gridZ));
    db.prepare(`DELETE FROM plots WHERE id NOT IN (${keep.map(() => "?").join(", ")})`).run(...keep);
    ensureMistFrontier();
    db.prepare(`DELETE FROM discovered`).run();
    db.prepare(`DELETE FROM places_visited`).run();
    db.prepare(`DELETE FROM discoveries`).run();
    db.prepare(`DELETE FROM place_names`).run();
    db.prepare(`DELETE FROM journeys`).run();
    db.prepare(`DELETE FROM journey_log`).run();
    db.prepare(`DELETE FROM claims`).run();
    db.prepare(`DELETE FROM reports`).run();
    db.prepare(`DELETE FROM photo_jobs`).run();
    const photos = db.prepare(`SELECT id FROM creations WHERE type = 'photo'`).all() as { id: string }[];
    for (const photo of photos) {
      fs.rmSync(path.join(dataDir(), "creations", photo.id), { recursive: true, force: true });
    }
    db.prepare(`DELETE FROM creation_versions WHERE creation_id IN (SELECT id FROM creations WHERE type = 'photo')`).run();
    db.prepare(`DELETE FROM creations WHERE type = 'photo'`).run();
    setSetting("land_x", "0");
    setSetting("land_z", "0");
    setSetting("land_place", "village");
    setSetting("land_energy", "100");
    setSetting("stay_out", "0");
    setSetting("away_since_tick", "");
    setSetting("return_pose", "0");
  });
  tx();
}

export function listWorldObjects(): WorldObject[] {
  const rows = db
    .prepare(
      `SELECT id, type, x, z, y, rotation, style, blueprint, path, created_by, created_at FROM world_objects ORDER BY created_at, id`,
    )
    .all() as ObjectSql[];
  return rows.flatMap((row) => {
    const object = mapObject(row);
    return object ? [object] : [];
  });
}

export function insertWorldObject(object: WorldObject): void {
  db.prepare(
    `INSERT INTO world_objects (id, type, x, z, y, rotation, style, blueprint, path, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    object.id,
    object.type,
    object.x,
    object.z,
    object.y,
    object.rotation,
    object.style,
    object.blueprint,
    object.path,
    object.createdBy,
    object.createdAt,
  );
}

export function updateWorldObject(object: WorldObject): void {
  db.prepare(
    `UPDATE world_objects SET x = ?, z = ?, y = ?, rotation = ?, style = ?, blueprint = ?, path = ? WHERE id = ?`,
  ).run(object.x, object.z, object.y, object.rotation, object.style, object.blueprint, object.path, object.id);
}

export function deleteWorldObject(id: string): void {
  db.prepare(`DELETE FROM world_objects WHERE id = ?`).run(id);
}

export function blueprintApprovalRequired(): boolean {
  return runtimeConfig().blueprintApproval;
}

export function setBlueprintApproval(required: boolean): void {
  setSetting("blueprint_approval", required ? "1" : "0");
}

type BlueprintSql = {
  name: string;
  version: number;
  spec: string;
  status: string;
  created_by: string;
  created_at: string;
};

function mapBlueprint(row: BlueprintSql): BlueprintRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.spec);
  } catch {
    return null;
  }
  const checked = validateBlueprint(parsed);
  if ("error" in checked) return null;
  if (row.status !== "live" && row.status !== "pending" && row.status !== "archived") return null;
  if (row.created_by !== "world" && row.created_by !== "pip") return null;
  const record: BlueprintRecord = {
    name: row.name,
    version: row.version,
    spec: checked.spec,
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
  return isBlueprintRecord(record) ? record : null;
}

export function listBlueprints(): BlueprintRecord[] {
  const rows = db
    .prepare(
      `SELECT name, version, spec, status, created_by, created_at FROM blueprints ORDER BY name, version`,
    )
    .all() as BlueprintSql[];
  return rows.flatMap((row) => {
    const record = mapBlueprint(row);
    return record ? [record] : [];
  });
}

export function blueprintNamed(name: string, version: number): BlueprintRecord | null {
  const row = db
    .prepare(
      `SELECT name, version, spec, status, created_by, created_at FROM blueprints WHERE name = ? AND version = ?`,
    )
    .get(name, version) as BlueprintSql | undefined;
  return row ? mapBlueprint(row) : null;
}

export function latestBlueprint(name: string): BlueprintRecord | null {
  const row = db
    .prepare(
      `SELECT name, version, spec, status, created_by, created_at FROM blueprints
       WHERE name = ? ORDER BY version DESC LIMIT 1`,
    )
    .get(name) as BlueprintSql | undefined;
  return row ? mapBlueprint(row) : null;
}

export function liveBlueprint(name: string): BlueprintRecord | null {
  const row = db
    .prepare(
      `SELECT name, version, spec, status, created_by, created_at FROM blueprints
       WHERE name = ? AND status = 'live' ORDER BY version DESC LIMIT 1`,
    )
    .get(name) as BlueprintSql | undefined;
  return row ? mapBlueprint(row) : null;
}

export function insertBlueprint(
  name: string,
  version: number,
  spec: string,
  status: BlueprintStatus,
  createdBy: "world" | "pip",
  createdAt: string,
): void {
  db.prepare(
    `INSERT INTO blueprints (name, version, spec, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(name, version, spec, status, createdBy, createdAt);
}

export function archiveLiveBlueprint(name: string): void {
  db.prepare(`UPDATE blueprints SET status = 'archived' WHERE name = ? AND status = 'live'`).run(name);
}

export function setBlueprintStatus(name: string, version: number, status: BlueprintStatus): void {
  db.prepare(`UPDATE blueprints SET status = ? WHERE name = ? AND version = ?`).run(status, name, version);
}

export function listPaths(): PathRecord[] {
  const rows = db.prepare(`SELECT name, points FROM paths ORDER BY name`).all() as { name: string; points: string }[];
  const paths: PathRecord[] = [];
  for (const row of rows) {
    if (!isBlueprintName(row.name)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.points);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    const points = parsed.flatMap((point) => {
      if (!point || typeof point !== "object") return [];
      const rowPoint = point as { x?: unknown; z?: unknown };
      if (typeof rowPoint.x !== "number" || typeof rowPoint.z !== "number") return [];
      return [{ x: rowPoint.x, z: rowPoint.z }];
    });
    if (points.length >= 2) paths.push({ name: row.name, points });
  }
  return paths;
}

export function savePath(name: string, points: { x: number; z: number }[]): void {
  db.prepare(
    `INSERT INTO paths (name, points, created_at) VALUES (?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET points = excluded.points, created_at = excluded.created_at`,
  ).run(name, JSON.stringify(points), new Date().toISOString());
}

export type StudyRow = {
  id: string;
  topic: string;
  why: string;
  plannedTicks: number;
  ticksDone: number;
  notes: string;
  status: "active" | "done";
  createdAt: string;
  updatedAt: string;
};

type StudySql = {
  id: string;
  topic: string;
  why: string;
  planned_ticks: number;
  ticks_done: number;
  notes: string;
  status: string;
  created_at: string;
  updated_at: string;
};

function mapStudy(row: StudySql): StudyRow | null {
  if (row.status !== "active" && row.status !== "done") return null;
  return {
    id: row.id,
    topic: row.topic,
    why: row.why,
    plannedTicks: row.planned_ticks,
    ticksDone: row.ticks_done,
    notes: row.notes,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listStudies(): StudyRow[] {
  const rows = db
    .prepare(
      `SELECT id, topic, why, planned_ticks, ticks_done, notes, status, created_at, updated_at
       FROM study_plans ORDER BY updated_at DESC`,
    )
    .all() as StudySql[];
  return rows.flatMap((row) => {
    const mapped = mapStudy(row);
    return mapped ? [mapped] : [];
  });
}

export function activeStudyCount(): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM study_plans WHERE status = 'active'`).get() as { n: number };
  return row.n;
}

export function insertStudy(row: StudyRow): void {
  db.prepare(
    `INSERT INTO study_plans (id, topic, why, planned_ticks, ticks_done, notes, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(row.id, row.topic, row.why, row.plannedTicks, row.ticksDone, row.notes, row.status, row.createdAt, row.updatedAt);
}

export function saveStudy(row: StudyRow): void {
  db.prepare(
    `UPDATE study_plans SET notes = ?, ticks_done = ?, status = ?, updated_at = ? WHERE id = ?`,
  ).run(row.notes, row.ticksDone, row.status, row.updatedAt, row.id);
}

export type NoteRow = {
  id: string;
  topic: string;
  body: string;
  sources: string;
  createdAt: string;
  touchedAt: string;
  promptedAt: string | null;
};

export function insertNote(row: NoteRow): void {
  db.prepare(
    `INSERT INTO notes (id, topic, body, sources, created_at, touched_at, prompted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(row.id, row.topic, row.body, row.sources, row.createdAt, row.touchedAt, row.promptedAt);
  db.prepare(`UPDATE notes SET touched_at = ? WHERE lower(topic) = lower(?)`).run(row.touchedAt, row.topic);
}

export function countNotes(): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM notes`).get() as { n: number };
  return row.n;
}

export function searchNoteRows(topic: string): NoteRow[] {
  const like = `%${topic.slice(0, 80).replaceAll("%", "").replaceAll("_", "")}%`;
  const rows = db
    .prepare(
      `SELECT id, topic, body, sources, created_at, touched_at, prompted_at FROM notes
       WHERE topic LIKE ? OR body LIKE ? ORDER BY touched_at DESC LIMIT 8`,
    )
    .all(like, like) as NoteSql[];
  return rows.map(mapNote);
}

type NoteSql = {
  id: string;
  topic: string;
  body: string;
  sources: string;
  created_at: string;
  touched_at: string;
  prompted_at: string | null;
};

function mapNote(row: NoteSql): NoteRow {
  return {
    id: row.id,
    topic: row.topic,
    body: row.body,
    sources: row.sources,
    createdAt: row.created_at,
    touchedAt: row.touched_at,
    promptedAt: row.prompted_at,
  };
}

export function notesMatchingTopics(topics: string[]): NoteRow[] {
  if (topics.length === 0) return [];
  const rows = db
    .prepare(`SELECT id, topic, body, sources, created_at, touched_at, prompted_at FROM notes ORDER BY touched_at DESC LIMIT 40`)
    .all() as NoteSql[];
  const wanted = topics.map((topic) => topic.toLowerCase());
  return rows
    .map(mapNote)
    .filter((note) => {
      const topic = note.topic.toLowerCase();
      return wanted.some((item) => topic.includes(item) || item.includes(topic));
    })
    .slice(0, 5);
}

export function staleNotes(untouchedBefore: string, promptedBefore: string): NoteRow[] {
  const rows = db
    .prepare(
      `SELECT id, topic, body, sources, created_at, touched_at, prompted_at FROM notes
       WHERE touched_at <= ? AND (prompted_at IS NULL OR prompted_at <= ?)
       ORDER BY touched_at ASC LIMIT 3`,
    )
    .all(untouchedBefore, promptedBefore) as NoteSql[];
  return rows.map(mapNote);
}

export function markNotesPrompted(ids: string[], at: string): void {
  if (ids.length === 0) return;
  const statement = db.prepare(`UPDATE notes SET prompted_at = ? WHERE id = ?`);
  const tx = db.transaction(() => {
    for (const id of ids) statement.run(at, id);
  });
  tx();
}

export function noteTopicsSince(iso: string): string[] {
  const rows = db.prepare(`SELECT DISTINCT topic FROM notes WHERE created_at >= ?`).all(iso) as { topic: string }[];
  return rows.map((row) => row.topic);
}

export function studyTopicsSince(iso: string): string[] {
  const rows = db.prepare(`SELECT DISTINCT topic FROM study_plans WHERE updated_at >= ?`).all(iso) as { topic: string }[];
  return rows.map((row) => row.topic);
}

export function browseQueriesSince(iso: string): string[] {
  const rows = db
    .prepare(`SELECT payload FROM events WHERE kind = 'browse' AND created_at >= ? ORDER BY created_at DESC`)
    .all(iso) as { payload: string }[];
  const queries: string[] = [];
  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payload) as { query?: unknown };
      if (typeof payload.query === "string" && payload.query.trim()) queries.push(payload.query.trim());
    } catch {
      continue;
    }
  }
  return queries;
}

export function diaryBetween(startIso: string, endIso: string): { tick: number; body: string }[] {
  return db
    .prepare(`SELECT tick, body FROM diary WHERE created_at >= ? AND created_at < ? ORDER BY created_at`)
    .all(startIso, endIso) as { tick: number; body: string }[];
}

export function diaryBefore(iso: string): { id: string; body: string; createdAt: string }[] {
  return db
    .prepare(
      `SELECT id, body, created_at AS createdAt FROM diary
       WHERE created_at < ? AND hidden = 0
       ORDER BY created_at ASC`,
    )
    .all(iso) as { id: string; body: string; createdAt: string }[];
}

export function journalBetween(startIso: string, endIso: string): JournalRow[] {
  const rows = db
    .prepare(
      `SELECT id, day, body, created_at FROM journal
       WHERE created_at >= ? AND created_at < ?
       ORDER BY created_at ASC`,
    )
    .all(startIso, endIso) as Array<{ id: string; day: number; body: string; created_at: string }>;
  return rows.map((row) => ({
    id: row.id,
    day: row.day,
    body: row.body,
    createdAt: row.created_at,
  }));
}

export function setDigestReflection(day: number, reflection: string): DigestRow | null {
  const existing = digestForDay(day);
  if (!existing) return null;
  const sections = { ...existing.sections, reflection };
  db.prepare(`UPDATE digests SET sections = ?, read_at = NULL WHERE day = ?`).run(JSON.stringify(sections), day);
  return digestForDay(day);
}

export type CreationRow = {
  id: string;
  type: string;
  title: string;
  description: string;
  pipNotes: string;
  status: string;
  season: string;
  createdAt: string;
  updatedAt: string;
  favourite: boolean;
  archived: boolean;
  inspiredBy: string;
  diaryIds: string[];
  domains: string[];
  sourceTick: number | null;
};

export type CreationVersionRow = {
  creationId: string;
  version: number;
  filesPath: string;
  thumbnailPath: string | null;
  createdAt: string;
};

type CreationSql = {
  id: string;
  type: string;
  title: string;
  description: string;
  pip_notes: string;
  status: string;
  season: string;
  created_at: string;
  updated_at: string;
  favourite: number;
  archived: number;
  inspired_by: string;
  diary_ids: string;
  domains: string;
  source_tick: number | null;
};

function jsonList(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function mapCreation(row: CreationSql): CreationRow {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    description: row.description,
    pipNotes: row.pip_notes,
    status: row.status,
    season: row.season,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    favourite: row.favourite === 1,
    archived: row.archived === 1,
    inspiredBy: row.inspired_by,
    diaryIds: jsonList(row.diary_ids),
    domains: jsonList(row.domains),
    sourceTick: row.source_tick,
  };
}

const CREATION_SELECT = `SELECT id, type, title, description, pip_notes, status, season, created_at, updated_at, favourite, archived, inspired_by, diary_ids, domains, source_tick FROM creations`;

export function listCreationRows(): CreationRow[] {
  const rows = db.prepare(`${CREATION_SELECT} ORDER BY updated_at DESC`).all() as CreationSql[];
  return rows.map(mapCreation);
}

export function creationRow(id: string): CreationRow | null {
  const row = db.prepare(`${CREATION_SELECT} WHERE id = ?`).get(id) as CreationSql | undefined;
  return row ? mapCreation(row) : null;
}

export function findOpenDraft(type: string, title: string): CreationRow | null {
  const row = db
    .prepare(
      `${CREATION_SELECT} WHERE type = ? AND lower(title) = lower(?) AND status = 'draft' AND archived = 0 ORDER BY updated_at DESC LIMIT 1`,
    )
    .get(type, title) as CreationSql | undefined;
  return row ? mapCreation(row) : null;
}

export function insertCreation(row: CreationRow): void {
  db.prepare(
    `INSERT INTO creations (
      id, type, title, description, pip_notes, status, season, created_at, updated_at,
      favourite, archived, inspired_by, diary_ids, domains, source_tick
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.type,
    row.title,
    row.description,
    row.pipNotes,
    row.status,
    row.season,
    row.createdAt,
    row.updatedAt,
    row.favourite ? 1 : 0,
    row.archived ? 1 : 0,
    row.inspiredBy,
    JSON.stringify(row.diaryIds),
    JSON.stringify(row.domains),
    row.sourceTick,
  );
}

export function saveCreationRow(row: CreationRow): void {
  db.prepare(
    `UPDATE creations SET
      description = ?, pip_notes = ?, status = ?, updated_at = ?, favourite = ?, archived = ?,
      inspired_by = ?, diary_ids = ?, domains = ?, source_tick = ?
     WHERE id = ?`,
  ).run(
    row.description,
    row.pipNotes,
    row.status,
    row.updatedAt,
    row.favourite ? 1 : 0,
    row.archived ? 1 : 0,
    row.inspiredBy,
    JSON.stringify(row.diaryIds),
    JSON.stringify(row.domains),
    row.sourceTick,
    row.id,
  );
}

export function listVersionRows(creationId: string): CreationVersionRow[] {
  const rows = db
    .prepare(
      `SELECT creation_id, version, files_path, thumbnail_path, created_at FROM creation_versions WHERE creation_id = ? ORDER BY version ASC`,
    )
    .all(creationId) as {
    creation_id: string;
    version: number;
    files_path: string;
    thumbnail_path: string | null;
    created_at: string;
  }[];
  return rows.map((row) => ({
    creationId: row.creation_id,
    version: row.version,
    filesPath: row.files_path,
    thumbnailPath: row.thumbnail_path,
    createdAt: row.created_at,
  }));
}

export function insertVersion(row: CreationVersionRow): void {
  db.prepare(
    `INSERT INTO creation_versions (creation_id, version, files_path, thumbnail_path, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).run(row.creationId, row.version, row.filesPath, row.thumbnailPath, row.createdAt);
}

export function updateVersionThumbnail(creationId: string, version: number, thumbnailPath: string): void {
  db.prepare(`UPDATE creation_versions SET thumbnail_path = ? WHERE creation_id = ? AND version = ?`).run(
    thumbnailPath,
    creationId,
    version,
  );
}

export function attachDiaryToCreations(tick: number, diaryId: string): void {
  const rows = db.prepare(`SELECT id, diary_ids FROM creations WHERE source_tick = ?`).all(tick) as {
    id: string;
    diary_ids: string;
  }[];
  for (const row of rows) {
    const ids = jsonList(row.diary_ids);
    if (ids.includes(diaryId)) continue;
    ids.push(diaryId);
    db.prepare(`UPDATE creations SET diary_ids = ? WHERE id = ?`).run(JSON.stringify(ids), row.id);
  }
}

export function diaryIdForTick(tick: number): string | null {
  const row = db.prepare(`SELECT id FROM diary WHERE tick = ? ORDER BY created_at DESC LIMIT 1`).get(tick) as
    | { id: string }
    | undefined;
  return row?.id ?? null;
}

export function browseUrlsForTick(tick: number): string[] {
  const rows = db.prepare(`SELECT payload FROM events WHERE kind = 'browse' AND tick = ?`).all(tick) as {
    payload: string;
  }[];
  const urls: string[] = [];
  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payload) as { url?: unknown };
      if (typeof payload.url === "string" && payload.url.trim()) urls.push(payload.url.trim());
    } catch {
      continue;
    }
  }
  return urls;
}

export function markAllDiaryRead(): string | null {
  const pending = db.prepare(`SELECT COUNT(*) AS n FROM diary WHERE read_at IS NULL`).get() as {
    n: number;
  };
  if (pending.n === 0) return null;
  const readAt = new Date().toISOString();
  db.prepare(`UPDATE diary SET read_at = ? WHERE read_at IS NULL`).run(readAt);
  return readAt;
}

export type InterestRecord = {
  name: string;
  summary: string;
  strength: number;
  firstSeen: string;
  lastActive: string;
  diaryIds: string[];
  domains: string[];
  creationIds: string[];
};

export function replaceInterests(rows: InterestRecord[]): void {
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM interests`).run();
    const insert = db.prepare(
      `INSERT INTO interests (name, summary, strength, first_seen, last_active, diary_ids, domains, creation_ids, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      insert.run(
        row.name,
        row.summary,
        row.strength,
        row.firstSeen,
        row.lastActive,
        JSON.stringify(row.diaryIds),
        JSON.stringify(row.domains),
        JSON.stringify(row.creationIds),
        now,
      );
    }
  });
  tx();
}

export function listInterestRecords(): InterestRecord[] {
  const rows = db
    .prepare(
      `SELECT name, summary, strength, first_seen, last_active, diary_ids, domains, creation_ids FROM interests ORDER BY name`,
    )
    .all() as {
    name: string;
    summary: string;
    strength: number;
    first_seen: string;
    last_active: string;
    diary_ids: string;
    domains: string;
    creation_ids: string;
  }[];
  return rows.map((row) => ({
    name: row.name,
    summary: row.summary,
    strength: row.strength,
    firstSeen: row.first_seen,
    lastActive: row.last_active,
    diaryIds: jsonList(row.diary_ids),
    domains: jsonList(row.domains),
    creationIds: jsonList(row.creation_ids),
  }));
}

export function rememberIdentity(before: string, next: string): void {
  const count = db.prepare(`SELECT COUNT(*) AS n FROM identity_versions`).get() as { n: number };
  const latest = db.prepare(`SELECT body FROM identity_versions ORDER BY version DESC LIMIT 1`).get() as
    | { body: string }
    | undefined;
  const insert = db.prepare(`INSERT INTO identity_versions (version, body, created_at) VALUES (?, ?, ?)`);
  const now = new Date().toISOString();
  if (count.n === 0 && before.trim() && before.trim() !== next.trim()) {
    insert.run(1, before.endsWith("\n") ? before : `${before}\n`, now);
  }
  if (latest && latest.body.trim() === next.trim()) return;
  const version = (db.prepare(`SELECT COALESCE(MAX(version), 0) AS v FROM identity_versions`).get() as { v: number }).v + 1;
  insert.run(version, next.endsWith("\n") ? next : `${next}\n`, now);
}

export function listIdentityVersions(): { version: number; body: string; createdAt: string }[] {
  const rows = db
    .prepare(`SELECT version, body, created_at FROM identity_versions ORDER BY version DESC`)
    .all() as { version: number; body: string; created_at: string }[];
  return rows.map((row) => ({ version: row.version, body: row.body, createdAt: row.created_at }));
}

export function saveBlueprintNote(name: string, version: number, body: string): void {
  db.prepare(
    `INSERT INTO blueprint_notes (name, version, body) VALUES (?, ?, ?)
     ON CONFLICT(name, version) DO UPDATE SET body = excluded.body`,
  ).run(name, version, body);
}

export function listBlueprintNotes(): { name: string; version: number; body: string }[] {
  return db.prepare(`SELECT name, version, body FROM blueprint_notes`).all() as {
    name: string;
    version: number;
    body: string;
  }[];
}

export function overviewFacts(): {
  daysAlive: number;
  ticks: number;
  diary: number;
  builds: number;
  creations: number;
  pagesRead: number;
  activity: { day: number; count: number }[];
} {
  const days = db.prepare(`SELECT COUNT(DISTINCT day) AS n FROM events`).get() as { n: number };
  const ticks = db.prepare(`SELECT COALESCE(MAX(tick), 0) AS n FROM events`).get() as { n: number };
  const diary = db.prepare(`SELECT COUNT(*) AS n FROM diary`).get() as { n: number };
  const builds = db.prepare(`SELECT COUNT(*) AS n FROM events WHERE kind = 'build'`).get() as { n: number };
  const creations = db.prepare(`SELECT COUNT(*) AS n FROM creations WHERE archived = 0`).get() as { n: number };
  const reads = db
    .prepare(`SELECT COUNT(*) AS n FROM events WHERE kind = 'browse' AND json_extract(payload, '$.tool') = 'read_page'`)
    .get() as { n: number };
  const activity = db
    .prepare(`SELECT day, COUNT(*) AS n FROM events GROUP BY day ORDER BY day DESC LIMIT 14`)
    .all() as { day: number; n: number }[];
  return {
    daysAlive: days.n,
    ticks: ticks.n,
    diary: diary.n,
    builds: builds.n,
    creations: creations.n,
    pagesRead: reads.n,
    activity: activity.map((row) => ({ day: row.day, count: row.n })).reverse(),
  };
}

export type ProjectStatus = "draft" | "published" | "denied";

export type ProjectRow = {
  id: string;
  creationId: string;
  slug: string;
  name: string;
  type: "site" | "game" | "art";
  status: ProjectStatus;
  publicUrl: string | null;
  createdAt: string;
  publishedAt: string | null;
  publishedDay: number | null;
};

type ProjectSql = {
  id: string;
  creation_id: string;
  slug: string;
  name: string;
  type: "site" | "game" | "art";
  status: ProjectStatus;
  public_url: string | null;
  created_at: string;
  published_at: string | null;
  published_day: number | null;
};

function mapProject(row: ProjectSql): ProjectRow {
  return {
    id: row.id,
    creationId: row.creation_id,
    slug: row.slug,
    name: row.name,
    type: row.type,
    status: row.status,
    publicUrl: row.public_url,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    publishedDay: row.published_day,
  };
}

const PROJECT_SELECT = `SELECT id, creation_id, slug, name, type, status, public_url, created_at, published_at, published_day FROM projects`;

export function insertProject(row: ProjectRow): void {
  db.prepare(
    `INSERT INTO projects (
      id, creation_id, slug, name, type, status, public_url, created_at, published_at, published_day
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.creationId,
    row.slug,
    row.name,
    row.type,
    row.status,
    row.publicUrl,
    row.createdAt,
    row.publishedAt,
    row.publishedDay,
  );
}

export function saveProject(row: ProjectRow): void {
  db.prepare(
    `UPDATE projects SET
      creation_id = ?, slug = ?, name = ?, type = ?, status = ?, public_url = ?,
      published_at = ?, published_day = ?
     WHERE id = ?`,
  ).run(
    row.creationId,
    row.slug,
    row.name,
    row.type,
    row.status,
    row.publicUrl,
    row.publishedAt,
    row.publishedDay,
    row.id,
  );
}

export function deleteProject(id: string): void {
  db.prepare(`DELETE FROM projects WHERE id = ?`).run(id);
}

export function projectById(id: string): ProjectRow | null {
  const row = db.prepare(`${PROJECT_SELECT} WHERE id = ?`).get(id) as ProjectSql | undefined;
  return row ? mapProject(row) : null;
}

export function projectBySlug(slug: string): ProjectRow | null {
  const row = db.prepare(`${PROJECT_SELECT} WHERE slug = ?`).get(slug) as ProjectSql | undefined;
  return row ? mapProject(row) : null;
}

export function projectByCreation(creationId: string): ProjectRow | null {
  const row = db
    .prepare(`${PROJECT_SELECT} WHERE creation_id = ? ORDER BY created_at DESC LIMIT 1`)
    .get(creationId) as ProjectSql | undefined;
  return row ? mapProject(row) : null;
}

export function projectsPublishedOn(day: number): ProjectRow[] {
  const rows = db
    .prepare(`${PROJECT_SELECT} WHERE status = 'published' AND published_day = ? ORDER BY published_at ASC`)
    .all(day) as ProjectSql[];
  return rows.map(mapProject);
}
