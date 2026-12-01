import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DateTime } from "luxon";
import { validate } from "node-cron";
import { clockSlot, currentSlotId, daySlots, decideTick, paceCron, slotsInDay, tickInterval } from "./growth.js";
import { clipDiary, joinSections } from "./tickContext.js";
import { loadRuntimeConfig, tickCron } from "./runtimeConfig.js";

const ZONE = "Australia/Melbourne";

function parts(isoUtc: string): { hour: number; minute: number } {
  const dt = DateTime.fromISO(isoUtc, { zone: "utc" }).setZone(ZONE);
  return { hour: dt.hour, minute: dt.minute };
}

test("ticks land on :00 and :30 inside the awake window", () => {
  loadRuntimeConfig();
  assert.equal(tickInterval(), 30);
  assert.equal(tickCron(), "0,30 * * * *");
  assert.equal(paceCron(), "0,30 * * * *");
  assert.equal(validate(paceCron()), true);
  assert.equal(slotsInDay(7, 23, 30), 32);
  const slots = daySlots(7, 23, 30);
  assert.equal(slots[0]?.time, "07:00");
  assert.equal(slots.at(-1)?.time, "22:30");
  assert.equal(slots.every((slot) => slot.time.endsWith(":00") || slot.time.endsWith(":30")), true);
  assert.equal(slots.some((slot) => slot.time.endsWith(":15")), false);
  assert.equal(clockSlot(7, 0, 30), true);
  assert.equal(clockSlot(7, 15, 30), false);
  assert.equal(clockSlot(22, 30, 30), true);
  assert.equal(slotsInDay(0, 24, 30), 48);
});

test("27 November 2026 in Melbourne sleeps outside 07:00–23:00", () => {
  const morning = parts("2026-11-26T20:00:00.000Z");
  const before = parts("2026-11-26T19:30:00.000Z");
  const evening = parts("2026-11-27T11:00:00.000Z");
  const half = parts("2026-11-27T11:30:00.000Z");
  const asleep = parts("2026-11-27T12:00:00.000Z");
  assert.deepEqual(morning, { hour: 7, minute: 0 });
  assert.equal(decideTick(before.hour, before.minute, 30, 7, 23, 0, 500).action, "sleep");
  const wake = decideTick(morning.hour, morning.minute, 30, 7, 23, 0, 500);
  assert.equal(wake.action, "run");
  assert.equal(wake.morning, true);
  assert.equal(wake.slotsToday, 32);
  assert.equal(wake.callShare, 4);
  assert.equal(wake.rounds, 3);
  assert.equal(wake.reduced, false);
  assert.equal(decideTick(evening.hour, evening.minute, 30, 7, 23, 0, 500).action, "run");
  assert.equal(decideTick(half.hour, half.minute, 30, 7, 23, 0, 500).action, "run");
  assert.equal(decideTick(asleep.hour, asleep.minute, 30, 7, 23, 0, 500).action, "sleep");
  const slot = currentSlotId(new Date("2026-11-27T11:30:00.000Z"));
  assert.equal(slot, "2026-11-27 22:30");
  assert.match(currentSlotId(new Date("2026-11-27T11:14:00.000Z")), /22:00$/);
});

test("a tight budget shrinks the tick instead of skipping the diary", () => {
  const blocked = decideTick(8, 0, 30, 7, 23, 500, 500);
  assert.equal(blocked.action, "run");
  assert.equal(blocked.rounds, 0);
  assert.equal(blocked.callShare, 0);
  assert.equal(blocked.reduced, true);
  const tightMorning = decideTick(7, 0, 30, 7, 23, 499, 500);
  assert.equal(tightMorning.action, "run");
  assert.equal(tightMorning.rounds, 0);
  const later = decideTick(12, 0, 30, 7, 23, 412, 500);
  assert.equal(later.action, "run");
  assert.equal(later.rounds, 2);
  assert.equal(later.reduced, true);
  assert.equal(later.callShare, 3);
  assert.equal(decideTick(7, 0, 30, 7, 23, 0, 500).callShare, 4);
});

test("tick context keeps the latest diary and drops empty sections", () => {
  const text = joinSections(
    [
      { title: "Identity file:", body: "(empty)" },
      { title: "Today so far:", body: "Tick 1: diary" },
      { title: "Last diary entries:", body: clipDiary(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"], 8) },
    ],
    2500,
  );
  assert.equal(text.includes("Identity"), false);
  assert.match(text, /Tick 1: diary/);
  assert.equal(text.includes("one"), false);
  assert.match(text, /nine/);
});

test("studies, notes, and the page-read cap", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-growth-"));
  process.env.DATA_DIR = dir;
  const db = await import("./db.js");
  const growth = await import("./growth.js");
  db.openDatabase();
  try {
    assert.equal(growth.startStudy("boats", "I want to know why they float.", 4).result.includes("is open"), true);
    assert.equal(growth.startStudy("paper", "Another question.", 2).result.includes("2 of 2"), true);
    assert.match(growth.startStudy("third", "Too many.", 1).result, /Two studies/);
    const open = db.listStudies().find((row) => row.topic === "boats");
    assert.ok(open);
    assert.match(growth.continueStudy(open.id, "A wide base helps.").result, /1 ticks noted/);
    assert.match(growth.endStudy(open.id, "I might come back to this.").result, /closed/);
    assert.equal(db.listStudies().find((row) => row.id === open.id)?.status, "done");

    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    db.insertNote({
      id: "oldnote",
      topic: "boats",
      body: "A paper boat can float.",
      sources: "a page I read",
      createdAt: old,
      touchedAt: old,
      promptedAt: null,
    });
    const first = growth.growthContext(false);
    assert.match(first, /quiet for 7 days/);
    assert.match(first, /paper boat/);
    const second = growth.growthContext(false);
    assert.equal(second.includes("quiet for 7 days"), false);
    assert.match(growth.searchNotes("boat").result, /paper boat/);
    assert.match(growth.searchNotes("boat").result, /Study/);
    assert.equal((await import("./usage.js")).readCap(), 200);
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.DATA_DIR;
  }
});

test("a stay note is saved as what the open study has learned", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-diary-"));
  process.env.DATA_DIR = dir;
  const db = await import("./db.js");
  const growth = await import("./growth.js");
  const tools = await import("./tools.js");
  db.openDatabase();
  try {
    assert.match(growth.startStudy("southern sundials", "I want to read the hour lines.", 4).result, /is open/);
    growth.keepStudyReading(
      "southern sundials",
      "The gnomon of a horizontal sundial in the southern hemisphere points south, and the hour lines run counterclockwise.",
    );
    const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
    const asked = await tools.executeTool("write_diary", { text: "I stayed where I was." }, 4, flags);
    assert.match(asked.result, /what you learned/);
    assert.equal(flags.wroteDiary, false);
    const saved = await tools.executeTool("write_diary", { text: "I stayed where I was." }, 4, flags);
    assert.match(saved.result, /Diary saved/);
    const body = db.listDiary()[0]?.body ?? "";
    assert.match(body, /southern sundials/);
    assert.match(body, /counterclockwise/);
    assert.equal(body.includes("I stayed where I was"), false);
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.DATA_DIR;
  }
});

test("a matching reading stays on the open study and a repeat does not add another tick", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-study-"));
  process.env.DATA_DIR = dir;
  const db = await import("./db.js");
  const growth = await import("./growth.js");
  db.openDatabase();
  try {
    const opened = growth.startStudy("southern hemisphere horizontal sundials", "I want the hour lines.", 4);
    assert.match(opened.result, /is open/);
    const unrelated = growth.keepStudyReading(
      "paper boats",
      "A paper boat floats when the base is wide enough to sit on the pond.",
    );
    assert.equal(unrelated, "");
    const reading =
      "The gnomon of a horizontal sundial in the southern hemisphere points south, and the hour lines run counterclockwise.";
    const kept = growth.keepStudyReading("horizontal sundial formula southern hemisphere", reading);
    assert.match(kept, /Kept the page on study/);
    assert.match(kept, /diary/);
    const again = growth.keepStudyReading("horizontal sundial southern hemisphere", reading);
    assert.equal(again, "");
    const row = db.listStudies().find((study) => study.topic.startsWith("southern"));
    assert.ok(row);
    assert.equal(row.ticksDone, 0);
    assert.match(row.notes, /counterclockwise/);
    const report = growth.studyDiaryReport();
    assert.match(report, /worked on southern hemisphere horizontal sundials/);
    assert.match(report, /counterclockwise/);
    assert.equal(report.includes("I stayed where I was"), false);
    assert.match(growth.diaryEntry("I stayed where I was.", ""), /gnomon/);
    assert.match(
      growth.diaryEntry("The gnomon points south, and the hour lines run counterclockwise from the noon line.", ""),
      /^The gnomon points south/,
    );
    const found = growth.searchNotes("sundials");
    assert.match(found.result, /Study/);
    assert.match(found.result, /counterclockwise/);
    const byTopic = growth.continueStudy("sundials", "The gnomon angle is the latitude.");
    assert.match(byTopic.result, /1 ticks noted/);
    assert.match(db.listStudies().find((study) => study.id === row.id)?.notes ?? "", /latitude/);

    assert.match(growth.endStudy(row.id, "Enough for today.").result, /closed/);
    db.rememberRecall(
      "page",
      "https://example.com/bowline",
      "A bowline knot holds when the tail stays inside the loop of the rope.",
    );
    assert.match(growth.startStudy("bowline knot", "I want a loop that holds.", 2).result, /is open/);
    const brief = growth.growthContext(false);
    assert.match(brief, /tail stays inside/);
    assert.equal(db.listStudies().find((study) => study.topic === "bowline knot")?.ticksDone, 0);
    const lesson =
      "A bowline holds a loop because the tail stays inside it. Pulling the standing part tightens the knot instead of opening it. I can show that on the fence.";
    const noted = growth.noteStudyLesson(lesson, "2026-12-01 10:00");
    assert.match(noted, /1 ticks noted/);
    assert.match(noted, /half hour/);
    const sameSlot = growth.noteStudyLesson(
      "Tomorrow I will use a short spare rope from the workshop shelf and practise the loop on the fence post by the path.",
      "2026-12-01 10:00",
    );
    assert.match(sameSlot, /1 ticks noted/);
    assert.equal(db.listStudies().find((study) => study.topic === "bowline knot")?.ticksDone, 1);
    const finished = growth.noteStudyLesson(
      "The loop stays the same size under load, which is why it can hold a bucket without pulling tight around it.",
      "2026-12-01 10:30",
    );
    assert.match(finished, /complete/);
    assert.equal(db.listStudies().find((study) => study.topic === "bowline knot")?.status, "done");
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.DATA_DIR;
  }
});

test("while he is arriving he looks around before he searches or studies", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-arrive-"));
  process.env.DATA_DIR = dir;
  const db = await import("./db.js");
  const growth = await import("./growth.js");
  const tools = await import("./tools.js");
  db.openDatabase();
  try {
    db.setSetting("arrived_at", new Date().toISOString());
    assert.equal(growth.lifeStage(), "arriving");
    assert.match(growth.growthContext(false), /just arriving/);
    assert.match(growth.startStudy("music", "I want to know instruments.", 4).result, /still arriving/);
    const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
    const searched = await tools.executeTool("web_search", { query: "what is music" }, 1, flags);
    assert.match(searched.result, /still arriving/);
    db.saveEvents([db.makeEvent("diary", { entryId: "d1", body: "The path by the library is pale in the morning." }, 1)]);
    db.saveEvents([db.makeEvent("diary", { entryId: "d2", body: "The workshop door is shut." }, 2)]);
    db.saveEvents([db.makeEvent("diary", { entryId: "d3", body: "The mailbox flag is down." }, 3)]);
    assert.equal(growth.lifeStage(), "noticing");
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.DATA_DIR;
  }
});
