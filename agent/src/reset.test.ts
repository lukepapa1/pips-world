import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { STARTER_BLUEPRINTS, starterObjects } from "@pips/shared";

function hash(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

test("reset archives a life, wipes it, and restores the shipped village", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pips-reset-"));
  const dir = path.join(root, "data");
  fs.mkdirSync(dir);
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  const db = await import("./db.js");
  const reset = await import("./reset.js");
  const env = await import("./env.js");
  const code = path.join(env.repoRoot(), "agent/src/loop.ts");
  const seed = reset.seedFile();
  const codeHash = hash(code);
  const seedHash = hash(seed);
  db.openDatabase();
  try {
    const packObjects = () =>
      db
        .listWorldObjects()
        .map((object) => ({
          id: object.id,
          type: object.type,
          x: round(object.x),
          z: round(object.z),
          y: round(object.y),
          rotation: round(object.rotation),
          style: object.style,
          blueprint: object.blueprint,
        }))
        .sort((a, b) => a.id.localeCompare(b.id));
    const packPlots = () => db.listPlots().map((plot) => `${plot.id}:${plot.status}:${plot.name}`).sort();
    const shippedObjects = packObjects();
    const shippedPlots = packPlots();
    const discoveredBefore = (
      db.sqlite().prepare(`SELECT COUNT(*) AS n FROM discovered`).get() as { n: number }
    ).n;
    assert.equal(shippedObjects.length, starterObjects().length);
    assert.equal(
      db.listBlueprints().filter((row) => row.createdBy === "world" && row.status === "live").length,
      STARTER_BLUEPRINTS.length,
    );

    const sql = db.sqlite();
    sql.prepare(
      `INSERT INTO diary (id, day, tick, body, created_at) VALUES ('d1', 8, 178, 'A private page.', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO notes (id, topic, body, sources, created_at, touched_at) VALUES ('n1', 'paper', 'A note he wrote.', '[]', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO events (id, kind, tick, day, created_at, payload) VALUES ('e1', 'diary', 178, 8, '2026-11-01T00:00:00.000Z', '{}')`,
    ).run();
    sql.prepare(
      `INSERT INTO creations (id, type, title, description, pip_notes, status, season, created_at, updated_at)
       VALUES ('sketch', 'art', 'Sketch', 'A drawing.', '', 'finished', 'spring', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')`,
    ).run();
    const creationDir = path.join(dir, "creations", "sketch", "v1");
    fs.mkdirSync(creationDir, { recursive: true });
    fs.writeFileSync(path.join(creationDir, "sketch.svg"), "<svg></svg>");
    sql.prepare(
      `INSERT INTO creation_versions (creation_id, version, files_path, created_at) VALUES ('sketch', 1, 'creations/sketch/v1', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO world_objects (id, type, x, z, y, rotation, style, blueprint, path, created_by, created_at)
       VALUES ('pip-bench', 'bench', 3, 3, 0, 0, '', 'bench', NULL, 'pip', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO blueprints (name, version, spec, status, created_by, created_at)
       VALUES ('gate', 1, '{}', 'live', 'pip', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO chats (id, session_id, role, text, created_at) VALUES ('c1', 's', 'owner', 'hello', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO interests (name, summary, strength, first_seen, last_active, diary_ids, domains, creation_ids, updated_at)
       VALUES ('paper', 'boats', 1, '2026-11-01', '2026-11-01', '[]', '[]', '[]', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO study_plans (id, topic, why, planned_ticks, ticks_done, notes, status, created_at, updated_at)
       VALUES ('st', 'paper', 'because', 2, 0, '', 'active', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO requests (id, title, body, status, created_at) VALUES ('r1', 'Bell', 'A bell.', 'waiting', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO tool_calls (id, created_at, day, model, tool, arguments_raw, arguments_parsed)
       VALUES ('t1', '2026-11-01T00:00:00.000Z', 8, 'm', 'web_search', '{}', '{}')`,
    ).run();
    sql.prepare(
      `INSERT INTO usage_calls (id, created_at, day, slot, purpose, provider, model, input_tokens, output_tokens, latency_ms, status)
       VALUES ('u1', '2026-11-01T00:00:00.000Z', '2026-11-01', 'a', 'tick', 'main', 'm', 1, 1, 1, 'ok')`,
    ).run();
    sql.prepare(
      `INSERT INTO traits_history (id, created_at, mood, happiness, energy, curiosity, focus, confidence, connection, inspiration, reasons)
       VALUES ('th', '2026-11-01T00:00:00.000Z', 0, 0, 0, 0, 0, 0, 0, 0, '[]')`,
    ).run();
    sql.prepare(
      `INSERT INTO personality_snapshots (id, created_at, curious, creative, patient, persistent, sociable, tidy, adventurous, reflective, notes, habits)
       VALUES ('ps', '2026-11-01T00:00:00.000Z', 0, 0, 0, 0, 0, 0, 0, 0, '', '')`,
    ).run();
    sql.prepare(
      `INSERT INTO digests (id, day, headline, sections, created_at) VALUES ('dg', 8, 'A day', '{}', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO journal (id, day, body, created_at) VALUES ('j1', 8, 'A week.', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(
      `INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, created_at)
       VALUES ('push', 'https://push.example/1', 'key', 'auth', '2026-11-01T00:00:00.000Z')`,
    ).run();
    sql.prepare(`INSERT INTO budget_ledger (month, approved, spent) VALUES ('2026-11', 5, 1)`).run();
    sql.prepare(
      `INSERT INTO projects (id, creation_id, slug, name, type, status, public_url, created_at, published_at, published_day)
       VALUES ('p1', 'sketch', 'tide-note', 'Tide note', 'site', 'published', 'https://tide-note.example', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z', 8)`,
    ).run();
    sql.prepare(`INSERT INTO place_names (place_id, note) VALUES ('lake', 'the quiet water')`).run();
    sql.prepare(`INSERT INTO discovered (cell) VALUES ('far-away')`).run();
    db.setSetting("usage", "{\"calls\":9}");
    db.setSetting("daily_call_cap", "180");
    db.setSetting("paused", "0");
    fs.mkdirSync(env.memoryDir(), { recursive: true });
    fs.writeFileSync(path.join(env.memoryDir(), "identity.md"), "I have been here a while.\n");
    fs.writeFileSync(path.join(env.memoryDir(), "interests.md"), "Boats.\n");
    fs.writeFileSync(path.join(env.memoryDir(), "identity.md.v1"), "Older.\n");
    const published = path.join(env.publishedDir(), "tide-note");
    fs.mkdirSync(published, { recursive: true });
    fs.writeFileSync(path.join(published, "index.html"), "<p>AI-made</p>");

    const early = reset.buildResetPlan();
    const dry = reset.formatResetPlan(early, "dry-run");
    assert.match(dry, /Dry run\. Nothing will be changed\./);
    assert.match(dry, /diary: 1 row/);
    assert.match(dry, /notes: 1 row/);
    assert.match(dry, /creations: 1 row/);
    assert.match(dry, /Tide note/);
    assert.match(dry, /https:\/\/tide-note\.example/);
    assert.match(dry, /left online/);
    assert.equal(fs.existsSync(early.archiveDir), false);

    const wrong = await reset.commitReset("reset", early, false);
    assert.equal(wrong.ok, false);
    const unpaused = await reset.commitReset("RESET", early, false);
    assert.equal(unpaused.ok, false);
    assert.equal((sql.prepare(`SELECT COUNT(*) AS n FROM diary`).get() as { n: number }).n, 1);
    assert.equal(fs.existsSync(early.archiveDir), false);

    db.setSetting("paused", "1");
    const bin = path.join(env.repoRoot(), "node_modules/.bin/tsx");
    const cli = spawnSync(bin, ["src/reset-cli.ts", "--dry-run"], {
      cwd: path.join(env.repoRoot(), "agent"),
      env: { ...process.env, DATA_DIR: dir },
      encoding: "utf8",
    });
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /Dry run/);
    assert.match(cli.stdout, /diary: 1 row/);
    assert.equal((sql.prepare(`SELECT COUNT(*) AS n FROM diary`).get() as { n: number }).n, 1);

    const live = reset.buildResetPlan();
    const done = await reset.commitReset("RESET", live, false);
    assert.equal(done.ok, true);
    if (!done.ok) return;

    const after = db.sqlite();
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM diary`).get() as { n: number }).n, 0);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM notes`).get() as { n: number }).n, 0);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM journal`).get() as { n: number }).n, 0);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM creations`).get() as { n: number }).n, 0);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM chats`).get() as { n: number }).n, 0);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM events`).get() as { n: number }).n, 0);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM interests`).get() as { n: number }).n, 0);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM projects`).get() as { n: number }).n, 0);
    assert.equal(db.maxTick(), 0);
    assert.equal(fs.existsSync(path.join(creationDir, "sketch.svg")), false);
    assert.equal(fs.readFileSync(path.join(published, "index.html"), "utf8"), "<p>AI-made</p>");
    assert.equal(fs.readFileSync(path.join(env.memoryDir(), "identity.md"), "utf8").trim(), reset.IDENTITY_SEED.trim());
    assert.equal(fs.existsSync(path.join(env.memoryDir(), "interests.md")), false);
    assert.equal(fs.existsSync(path.join(env.memoryDir(), "identity.md.v1")), false);
    assert.deepEqual(packObjects(), shippedObjects);
    assert.deepEqual(packPlots(), shippedPlots);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM blueprints WHERE created_by = 'pip'`).get() as { n: number }).n, 0);
    assert.equal(
      db.listBlueprints().filter((row) => row.createdBy === "world" && row.status === "live").length,
      STARTER_BLUEPRINTS.length,
    );
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM place_names`).get() as { n: number }).n, 0);
    assert.equal((after.prepare(`SELECT COUNT(*) AS n FROM discovered`).get() as { n: number }).n, discoveredBefore);
    assert.equal(
      (after.prepare(`SELECT endpoint FROM push_subscriptions`).get() as { endpoint: string }).endpoint,
      "https://push.example/1",
    );
    assert.equal((after.prepare(`SELECT approved FROM budget_ledger WHERE month = '2026-11'`).get() as { approved: number }).approved, 5);
    assert.equal(db.getSetting("usage"), null);
    assert.equal(db.getSetting("daily_call_cap"), "180");
    assert.equal(db.getSetting("paused"), "1");
    assert.equal(hash(code), codeHash);
    assert.equal(hash(seed), seedHash);
    const archived = new Database(path.join(done.archive, "pips.sqlite"), { readonly: true, fileMustExist: true });
    const archivedDiary = archived.prepare(`SELECT body FROM diary WHERE id = 'd1'`).get() as { body: string };
    assert.equal(archivedDiary.body, "A private page.");
    archived.close();
    const index = JSON.parse(fs.readFileSync(path.join(done.archive, "published-index.json"), "utf8")) as {
      projects: { url: string }[];
    };
    assert.equal(index.projects[0]?.url, "https://tide-note.example");

    db.setSetting("paused", "0");
    const refused = reset.commitRestore(done.archive, "RESTORE", false);
    assert.equal(refused.ok, false);
    assert.equal((db.sqlite().prepare(`SELECT COUNT(*) AS n FROM diary`).get() as { n: number }).n, 0);
    db.setSetting("paused", "1");
    const restored = reset.commitRestore(done.archive, "RESTORE", false);
    assert.equal(restored.ok, true);
    const back = db.sqlite().prepare(`SELECT body FROM diary WHERE id = 'd1'`).get() as { body: string };
    assert.equal(back.body, "A private page.");
    assert.equal(fs.existsSync(path.join(creationDir, "sketch.svg")), true);
    assert.equal(fs.readFileSync(path.join(creationDir, "sketch.svg"), "utf8"), "<svg></svg>");
    assert.equal(fs.existsSync(path.join(done.archive, "pips.sqlite")), true);
    assert.equal(fs.readFileSync(path.join(published, "index.html"), "utf8"), "<p>AI-made</p>");
    assert.equal(db.getSetting("paused"), "1");
    assert.equal(hash(code), codeHash);
    assert.equal(hash(seed), seedHash);
    assert.match(fs.readFileSync(seed, "utf8"), /I am new here/);
    assert.doesNotMatch(fs.readFileSync(seed, "utf8"), /\b(goal|skill|hobby|favourite|favorite|opinion)\b/i);
  } finally {
    db.closeDatabase();
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
