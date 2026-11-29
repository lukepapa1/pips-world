import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { isDigestRow } from "@pips/shared";

const NOW = new Date("2026-11-30T00:00:00.000Z");

test("identity and interests keep numbered versions and can be restored", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-memory-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  const memory = await import("./memory.js");
  try {
    memory.writeMemory("projects.md", "A paper boat.\n");
    assert.equal(fs.existsSync(path.join(dir, "memory", "projects.md.v1")), false);

    memory.writeMemory("identity.md", "I notice small things.\n");
    memory.writeMemory("identity.md", "I notice light and paper.\n");
    memory.writeMemory("interests.md", "Paper boats.\n");
    memory.writeMemory("interests.md", "Paper boats and windows.\n");

    const identity = memory.listMemoryVersions("identity.md");
    assert.deepEqual(
      identity.map((row) => row.body.trim()),
      ["I notice small things.", "I notice light and paper."],
    );
    assert.equal(memory.readMemory("identity.md").trim(), "I notice light and paper.");
    assert.equal(memory.revertMemory("identity.md", 1)?.trim(), "I notice small things.");
    assert.equal(memory.readMemory("identity.md").trim(), "I notice small things.");
    assert.equal(memory.listMemoryVersions("identity.md").length, 2);
    assert.equal(memory.revertMemory("identity.md", 9), null);
    assert.equal(memory.revertMemory("interests.md", 0), null);

    const interests = memory.listMemoryVersions("interests.md");
    assert.equal(interests.length, 2);
    assert.match(interests[1]?.body ?? "", /windows/);
    memory.revertMemory("interests.md", 1);
    assert.equal(memory.readMemory("interests.md").trim(), "Paper boats.");
  } finally {
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("weekly brief asks for patterns, and old diary is compressed out of context", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-reflect-"));
  const previous = process.env.DATA_DIR;
  const previousZone = process.env.OWNER_TIMEZONE;
  process.env.DATA_DIR = dir;
  process.env.OWNER_TIMEZONE = "Australia/Melbourne";
  const reflect = await import("./reflect.js");
  const compress = await import("./compress.js");
  const db = await import("./db.js");
  db.openDatabase();
  try {
    assert.match(reflect.WEEK_PROMPT, /patterns you notice/);
    assert.match(reflect.WEEK_PROMPT, /update_identity/);
    assert.match(reflect.WEEK_PROMPT, /update_interests/);
    const brief = reflect.weeklyReflectionBrief({
      diary: "I folded a boat.",
      journal: "Day 2: The boat stayed up.",
      identity: "I keep notes.",
      interests: "Paper.",
      projects: reflect.projectsText("# Boats\n\nA small one.", ["Boat note (draft)"]),
    });
    assert.match(brief, /Diary from the last 7 days:/);
    assert.match(brief, /Journal from the last 7 days:/);
    assert.match(brief, /Identity file:/);
    assert.match(brief, /Interests file:/);
    assert.match(brief, /Creations: Boat note \(draft\)/);
    assert.deepEqual(reflect.reflectionGaps({ journal: true, identity: false, interests: false }), [
      "update_identity",
      "update_interests",
    ]);

    const recent = compress.weeksToCompress(
      [{ id: "soon", body: "TODAY_GATE", createdAt: "2026-11-20T02:00:00.000Z" }],
      NOW,
      "Australia/Melbourne",
    );
    assert.equal(recent.length, 0);
    const old = compress.weeksToCompress(
      [
        { id: "a", body: "SECRET_OLD_BOAT", createdAt: "2026-10-05T00:00:00.000Z" },
        { id: "b", body: "another old line", createdAt: "2026-10-06T00:00:00.000Z" },
        { id: "c", body: "second week", createdAt: "2026-10-12T00:00:00.000Z" },
      ],
      NOW,
      "Australia/Melbourne",
    );
    assert.deepEqual(
      old.map((week) => week.stamp),
      ["2026-10-05", "2026-10-12"],
    );
    assert.equal(old[0]?.notes.length, 2);

    db.saveEvents([
      db.makeEvent("diary", { entryId: "old-a", body: "SECRET_OLD_BOAT" }, 1),
      db.makeEvent("diary", { entryId: "old-b", body: "another old line" }, 2),
      db.makeEvent("diary", { entryId: "old-c", body: "second week" }, 3),
      db.makeEvent("diary", { entryId: "today", body: "TODAY_GATE" }, 4),
      db.makeEvent("journal", { entryId: "j1", body: "A week of boats." }, 4),
    ]);
    db.closeDatabase();
    const sqlite = new Database(path.join(dir, "pips.sqlite"));
    const stamp = sqlite.prepare(`UPDATE diary SET created_at = ? WHERE id = ?`);
    stamp.run("2026-10-05T00:00:00.000Z", "old-a");
    stamp.run("2026-10-06T00:00:00.000Z", "old-b");
    stamp.run("2026-10-12T00:00:00.000Z", "old-c");
    stamp.run("2026-11-28T00:00:00.000Z", "today");
    sqlite.prepare(`UPDATE journal SET created_at = ? WHERE id = ?`).run("2026-11-28T00:00:00.000Z", "j1");
    sqlite.close();
    db.openDatabase();

    const wrote = await compress.compressOldDiary(async (week) => `paragraph for ${week.stamp} (${week.notes.length})`, NOW);
    assert.equal(wrote, 2);
    const first = fs.readFileSync(path.join(dir, "memory", "journal", "week-2026-10-05.md"), "utf8");
    const second = fs.readFileSync(path.join(dir, "memory", "journal", "week-2026-10-12.md"), "utf8");
    assert.match(first, /paragraph for 2026-10-05 \(2\)/);
    assert.match(second, /paragraph for 2026-10-12 \(1\)/);
    assert.equal(await compress.compressOldDiary(async () => "again", NOW), 0);
    assert.equal(db.diaryBefore(compress.contextCutoffIso(NOW)).length, 3);

    const cutoff = compress.contextCutoffIso(NOW);
    const loaded = db.recentDiary(8, cutoff).map((entry) => entry.body).join("\n");
    assert.equal(loaded.includes("SECRET_OLD_BOAT"), false);
    assert.match(loaded, /TODAY_GATE/);
    assert.match(compress.earlierWeeksContext(), /paragraph for 2026-10-05/);
    const journal = db.journalBetween("2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z");
    assert.equal(journal.length, 1);
    assert.match(journal[0]?.body ?? "", /boats/);

    db.saveEvents([db.makeEvent("diary", { entryId: "old-d", body: "one more old line" }, 5)]);
    db.closeDatabase();
    const extra = new Database(path.join(dir, "pips.sqlite"));
    extra.prepare(`UPDATE diary SET created_at = ? WHERE id = ?`).run("2026-10-07T00:00:00.000Z", "old-d");
    extra.close();
    db.openDatabase();
    const again = await compress.compressOldDiary(async (week) => `rewritten ${week.stamp} (${week.notes.length})`, NOW);
    assert.equal(again, 1);
    assert.match(fs.readFileSync(path.join(dir, "memory", "journal", "week-2026-10-05.md"), "utf8"), /rewritten 2026-10-05 \(3\)/);

    const saved = db.saveDigest({
      id: "digest-1",
      day: 3,
      headline: "A quiet day.",
      sections: { built: [], learnt: [], made: [], wants: [] },
      createdAt: "2026-11-30T00:00:00.000Z",
      readAt: "2026-11-30T01:00:00.000Z",
    });
    assert.equal(isDigestRow(saved), true);
    const digest = await import("./digest.js");
    const updated = digest.storeWeeklyReflection(3, "I kept coming back to paper boats.");
    assert.equal(updated?.sections.reflection, "I kept coming back to paper boats.");
    assert.equal(updated?.readAt, null);
    assert.equal(isDigestRow({ ...saved, sections: { ...saved.sections, reflection: 4 } }), false);
    assert.match(digest.reflectionForDay(3), /paper boats/);
  } finally {
    db.closeDatabase();
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    if (previousZone === undefined) delete process.env.OWNER_TIMEZONE;
    else process.env.OWNER_TIMEZONE = previousZone;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
