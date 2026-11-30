import assert from "node:assert/strict";
import test from "node:test";
import type { WorldEvent } from "@pips/shared";
import { diaryForRecord, type TickRecord } from "./tickAccount.js";

const tick = 102;

function blank(): TickRecord {
  return { log: [], journey: null, reports: [], events: [] };
}

function walk(): WorldEvent {
  return {
    id: "move-1",
    kind: "move",
    tick,
    day: 5,
    createdAt: "2026-11-30T04:00:00.000Z",
    payload: { from: "gallery", to: "mailbox" },
  };
}

test("a quiet tick says he stayed", () => {
  assert.equal(diaryForRecord(tick, blank()), "I stayed where I was.");
});

test("a trip, a look, and a pending photo are the diary note", () => {
  const record = blank();
  record.log.push({ tick, text: "Left by boat for Mirror Lake." });
  record.reports.push(
    {
      tick,
      placeName: "Mirror Lake",
      poiId: "reeds",
      poiName: "Reed bed",
      caption: "Reed bed",
      photoUrl: null,
      pending: false,
    },
    {
      tick,
      placeName: "Mirror Lake",
      poiId: "photo",
      poiName: "The reeds were taller than me.",
      caption: "The reeds were taller than me.",
      photoUrl: null,
      pending: true,
    },
  );
  record.events.push({
    id: "creation-1",
    kind: "creation_started",
    tick,
    day: 5,
    createdAt: "2026-11-30T04:00:01.000Z",
    payload: { creationId: "abc", type: "photo", title: "The reeds were taller than me.", version: 1 },
  });
  assert.equal(
    diaryForRecord(tick, record),
    "I left by boat for Mirror Lake. I looked at Reed bed at Mirror Lake. I tried for a photo at Mirror Lake: The reeds were taller than me. The picture is still pending.",
  );
});

test("a saved photo is named, and a photo without a file stays pending", () => {
  const saved = blank();
  saved.reports.push({
    tick,
    placeName: "Mirror Lake",
    poiId: "photo",
    poiName: "The reeds were taller than me.",
    caption: "The reeds were taller than me.",
    photoUrl: "/creations/abc/v/1/photo.png",
    pending: false,
  });
  assert.equal(
    diaryForRecord(tick, saved),
    "I took a photo at Mirror Lake: The reeds were taller than me.",
  );
  const missing = blank();
  missing.reports.push({ ...saved.reports[0]!, photoUrl: null });
  assert.match(diaryForRecord(tick, missing), /still pending/);
});

test("the boat's progress is the note when nothing else was saved", () => {
  const record = blank();
  record.journey = {
    placeId: "mirror-lake",
    placeName: "Mirror Lake",
    status: "traveling",
    ticksDone: 2,
    ticksTotal: 5,
    startedTick: tick,
  };
  assert.equal(
    diaryForRecord(tick, record),
    "I am on the boat toward Mirror Lake, 2 of 5 ticks along.",
  );
});

test("arrival and a walk are both kept", () => {
  const record = blank();
  record.journey = {
    placeId: "mirror-lake",
    placeName: "Mirror Lake",
    status: "arrived",
    ticksDone: 5,
    ticksTotal: 5,
    startedTick: tick,
  };
  record.events.push(walk());
  assert.equal(
    diaryForRecord(tick, record),
    "I arrived at Mirror Lake. I went from the gallery to the mailbox.",
  );
});
