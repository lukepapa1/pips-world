import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { galleryPicks, type CreationView } from "@pips/shared";

function view(id: string, status: CreationView["status"], updatedAt: string, favourite = false): CreationView {
  return {
    id,
    type: "art",
    title: id,
    description: "",
    pipNotes: "",
    status,
    season: "spring",
    createdAt: updatedAt,
    updatedAt,
    favourite,
    archived: false,
    inspiredBy: "",
    diaryIds: [],
    domains: [],
    versions: [],
    publicUrl: null,
  };
}

test("the gallery shows starred and newest finished work, and at most 40", () => {
  const items = [
    view("old", "finished", "2026-01-01T00:00:00.000Z"),
    view("new", "finished", "2026-06-01T00:00:00.000Z"),
    view("star", "published", "2026-02-01T00:00:00.000Z", true),
    view("draft", "draft", "2026-07-01T00:00:00.000Z", true),
  ];
  for (let index = 0; index < 45; index += 1) {
    items.push(view(`n${index}`, "finished", `2026-03-${String((index % 28) + 1).padStart(2, "0")}T00:00:00.000Z`));
  }
  const picks = galleryPicks(items);
  assert.equal(picks.length, 40);
  assert.equal(picks[0]?.id, "star");
  assert.equal(picks.some((item) => item.id === "draft"), false);
  assert.equal(picks.some((item) => item.id === "new"), true);
});

test("a creation can gain a version, finish, and be archived without deleting its files", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-creations-"));
  process.env.DATA_DIR = dir;
  const db = await import("./db.js");
  const creations = await import("./creations.js");
  db.openDatabase();
  try {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#88aa66"/></svg>`;
    const started = creations.saveCreation({
      type: "art",
      title: "Sample sketch",
      files: { "sketch.svg": svg },
      notes: "A first mark.",
      inspiredBy: "https://example.com/windows",
      tick: 3,
    });
    assert.match(started.result, /is started/);
    assert.equal(started.events[0]?.kind, "creation_started");
    const id = started.events[0]?.kind === "creation_started" ? started.events[0].payload.creationId : "";
    const again = creations.saveCreation({
      type: "art",
      title: "Sample sketch",
      files: { "sketch.svg": svg.replace("#88aa66", "#355c7d") },
      notes: "A second pass.",
      inspiredBy: "",
      tick: 4,
    });
    assert.match(again.result, /version 2/);
    assert.match(creations.openCreation(id), /second pass/);
    assert.match(creations.openCreation(id), /example.com/);
    const finished = creations.finishCreation(id, 4);
    assert.equal(finished.events[0]?.kind, "creation_finished");
    const folder = path.join(dir, "creations", id, "v1", "sketch.svg");
    assert.equal(fs.existsSync(folder), true);
    assert.equal(creations.archiveCreation(id), null);
    assert.equal(fs.existsSync(folder), true);
    assert.equal(creations.libraryView().items.find((item) => item.id === id)?.archived, true);
    assert.equal(galleryPicks(creations.libraryView().items).some((item) => item.id === id), false);
    process.env.CREATION_MAX_MB = String(40 / (1024 * 1024));
    const { loadRuntimeConfig } = await import("./runtimeConfig.js");
    loadRuntimeConfig();
    const tooBig = creations.saveCreation({
      type: "writing",
      title: "Too big",
      files: { "note.md": "x".repeat(80) },
      notes: "",
      inspiredBy: "",
      tick: 5,
    });
    assert.match(tooBig.result, /size limit/);
    assert.equal(creations.publicPage(), null);
    creations.publishCreation(id);
    process.env.CREATIONS_PUBLIC = "1";
    const { loadRuntimeConfig: reloadPublic } = await import("./runtimeConfig.js");
    reloadPublic();
    const page = creations.publicPage() ?? "";
    assert.equal(page.includes("Sample sketch"), false);
    const other = creations.saveCreation({
      type: "writing",
      title: "A page",
      files: { "page.md": "hello" },
      notes: "words",
      inspiredBy: "",
      tick: 6,
    });
    const writingId = other.events[0]?.kind === "creation_started" ? other.events[0].payload.creationId : "";
    creations.finishCreation(writingId, 6);
    creations.publishCreation(writingId);
    assert.match(creations.publicPage() ?? "", /A page/);
    assert.equal((creations.publicPage() ?? "").includes("Sample sketch"), false);
    const zip = creations.zipVersion(writingId, 1);
    assert.ok(zip && zip.length > 30);
  } finally {
    delete process.env.CREATION_MAX_MB;
    delete process.env.CREATIONS_PUBLIC;
    const { loadRuntimeConfig: restoreConfig } = await import("./runtimeConfig.js");
    restoreConfig();
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.DATA_DIR;
  }
});

test("an older creations table can gain the photo type while versions still point at it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-photo-migrate-"));
  process.env.DATA_DIR = dir;
  const file = path.join(dir, "pips.sqlite");
  const older = new Database(file);
  older.exec(`
    CREATE TABLE creations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('art', 'writing', 'design', 'game', 'site', 'mechanic')),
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
    CREATE TABLE creation_versions (
      creation_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      files_path TEXT NOT NULL,
      thumbnail_path TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (creation_id, version),
      FOREIGN KEY (creation_id) REFERENCES creations(id)
    );
    INSERT INTO creations (
      id, type, title, description, pip_notes, status, season, created_at, updated_at
    ) VALUES (
      'sketch-1', 'art', 'Window', '', '', 'draft', 'spring', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
    );
    INSERT INTO creation_versions (creation_id, version, files_path, created_at)
      VALUES ('sketch-1', 1, 'creations/sketch-1/v1', '2026-01-01T00:00:00.000Z');
  `);
  older.close();
  const db = await import("./db.js");
  db.openDatabase();
  try {
    const live = db.sqlite();
    const schema = live.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'creations'`).get() as {
      sql: string;
    };
    assert.match(schema.sql, /'photo'/);
    const creation = live.prepare(`SELECT id, type FROM creations WHERE id = 'sketch-1'`).get() as {
      id: string;
      type: string;
    };
    assert.equal(creation.type, "art");
    const version = live.prepare(`SELECT creation_id, version FROM creation_versions WHERE creation_id = 'sketch-1'`).get() as {
      creation_id: string;
      version: number;
    };
    assert.equal(version.version, 1);
    assert.equal(live.pragma("foreign_keys", { simple: true }), 1);
    live.prepare(`INSERT INTO creations (id, type, title, description, pip_notes, status, season, created_at, updated_at) VALUES ('shot-1', 'photo', 'Reeds', '', '', 'draft', 'spring', '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z')`).run();
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.DATA_DIR;
  }
});
