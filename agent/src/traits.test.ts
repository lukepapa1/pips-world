import assert from "node:assert/strict";
import test from "node:test";
import {
  moodBand,
  observePersonality,
  personalityNotes,
  reportsDiffer,
  restingScores,
  rollVitals,
  sampleTraitsView,
  signatureHabits,
  smoothPersonality,
  stepVitals,
  utcFromZoned,
  type Evidence,
  type SelfMark,
} from "@pips/shared";

const ZONE = "UTC";

function evidence(at: string, kind: Evidence["kind"], text: string, key = ""): Evidence {
  return { id: `${kind}-${at}`, at, kind, text, key };
}

test("a quiet night restores energy and a build spends it", () => {
  const seen = new Map<string, number>();
  const asleep = stepVitals(restingScores(), [], null, Date.parse("2026-11-30T02:00:00Z"), ZONE, 7, 23, seen, undefined as never);
  assert.ok(asleep.scores.energy > 50);
  assert.match(asleep.reasons.energy.map((reason) => reason.text).join(" "), /Asleep/);
  const awake = stepVitals(
    restingScores(),
    [evidence("2026-11-30T10:00:00Z", "build", "Built a bench", "build:1")],
    null,
    Date.parse("2026-11-30T10:00:00Z"),
    ZONE,
    7,
    23,
    seen,
    undefined as never,
  );
  assert.ok(awake.scores.energy < 50);
});

test("a new page lifts curiosity and a repeat eases it", () => {
  const steps = rollVitals({
    evidence: [
      evidence("2026-11-30T10:00:00Z", "read", "Read example.com", "read:https://example.com/a"),
      evidence("2026-11-30T10:20:00Z", "read", "Read example.com", "read:https://example.com/a"),
    ],
    marks: [],
    fromMs: Date.parse("2026-11-30T10:00:00Z"),
    toMs: Date.parse("2026-11-30T10:30:00Z"),
    zone: ZONE,
    awakeStart: 7,
    awakeEnd: 23,
  });
  const first = steps.find((step) => step.reasons.curiosity.some((reason) => /new page/i.test(reason.text)));
  const second = steps.find((step) => step.reasons.curiosity.some((reason) => /already seen/i.test(reason.text)));
  assert.ok(first);
  assert.ok(second);
  assert.ok(first.scores.curiosity > 50);
});

test("staying with a study lifts focus and switching drops it", () => {
  const seen = new Map<string, number>();
  const focused = stepVitals(
    restingScores(),
    [evidence("2026-11-30T10:00:00Z", "study_continue", "Continued boats", "study:boats")],
    null,
    Date.parse("2026-11-30T10:00:00Z"),
    ZONE,
    7,
    23,
    seen,
    undefined as never,
  );
  assert.ok(focused.scores.focus > 50);
  const scattered = stepVitals(
    restingScores(),
    [
      evidence("2026-11-30T11:00:00Z", "read", "Read a page", "read:1"),
      evidence("2026-11-30T11:05:00Z", "build", "Built a seat", "build:1"),
      evidence("2026-11-30T11:10:00Z", "chat", "Chatted", "chat:1"),
    ],
    null,
    Date.parse("2026-11-30T11:00:00Z"),
    ZONE,
    7,
    23,
    new Map(),
    undefined as never,
  );
  assert.ok(scattered.scores.focus < 50);
  assert.ok(scattered.scores.connection > 50);
  assert.ok(scattered.scores.inspiration > 50);
});

test("a failure lowers confidence and finished work raises it", () => {
  const seen = new Map<string, number>();
  const failed = stepVitals(
    restingScores(),
    [evidence("2026-11-30T12:00:00Z", "tool_fail", "build failed")],
    null,
    Date.parse("2026-11-30T12:00:00Z"),
    ZONE,
    7,
    23,
    seen,
    undefined as never,
  );
  assert.ok(failed.scores.confidence < 50);
  const done = stepVitals(
    restingScores(),
    [evidence("2026-11-30T12:15:00Z", "creation_finished", "Finished a kite", "creation:kite")],
    null,
    Date.parse("2026-11-30T12:15:00Z"),
    ZONE,
    7,
    23,
    seen,
    undefined as never,
  );
  assert.ok(done.scores.confidence > 50);
  assert.ok(done.scores.inspiration > 50);
});

test("his rating pulls happiness, and a tired word can differ from the reading", () => {
  const mark: SelfMark = {
    at: "2026-11-30T18:00:00Z",
    moodWord: "tired",
    happiness: 2,
    curiosity: null,
    energy: null,
    sentence: "A long afternoon.",
  };
  const step = stepVitals(
    restingScores(),
    [evidence("2026-11-30T18:00:00Z", "chat", "Chatted", "chat:1")],
    mark,
    Date.parse("2026-11-30T18:00:00Z"),
    ZONE,
    7,
    23,
    new Map(),
    undefined as never,
  );
  assert.match(step.reasons.happiness.map((reason) => reason.text).join(" "), /rated happiness 2/);
  assert.equal(reportsDiffer(80, mark), true);
  assert.equal(reportsDiffer(30, { ...mark, moodWord: "tired", happiness: 2 }), false);
  assert.equal(moodBand(80), "bright");
});

test("personality moves slowly and a morning habit is named", () => {
  const low = observePersonality([
    evidence("2026-11-01T10:00:00Z", "read", "Read", "read:1"),
    evidence("2026-11-02T10:00:00Z", "read", "Read", "read:2"),
    evidence("2026-11-03T10:00:00Z", "read", "Read", "read:3"),
    evidence("2026-11-04T10:00:00Z", "diary", "Wrote", "diary:1"),
    evidence("2026-11-05T10:00:00Z", "diary", "Wrote", "diary:2"),
    evidence("2026-11-06T10:00:00Z", "move", "Walked", "move:1"),
  ]);
  const high = { ...low, persistent: 90 };
  const next = smoothPersonality(low, high, 0.15);
  assert.ok(next.persistent - low.persistent < 20);
  assert.ok(next.persistent > low.persistent);
  const notes = personalityNotes(next, low, 4);
  assert.ok(notes.some((note) => /persistent/i.test(note)));
  const reads: Evidence[] = [];
  for (let day = 1; day <= 8; day += 1) {
    const stamp = `2026-11-${String(day).padStart(2, "0")}T08:10:00Z`;
    reads.push(evidence(stamp, "read", "Read", `read:${day}`));
  }
  const habits = signatureHabits(reads, ZONE);
  assert.ok(habits.some((habit) => habit.phrase === "Reads in the morning"));
});

test("Melbourne buckets stay on the local quarter hour", () => {
  const ms = utcFromZoned("Australia/Melbourne", 2026, 11, 30, 18, 30);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Australia/Melbourne",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(ms));
  assert.equal(parts, "18:30");
});

test("the sample month has habits, a gap between his word and the reading, and a week to compare", () => {
  const view = sampleTraitsView();
  assert.equal(view.differ, true);
  assert.equal(view.self?.moodWord, "tired");
  assert.ok(view.day.length >= 90);
  assert.ok(view.personality.habits.some((habit) => habit.phrase === "Reads in the morning"));
  assert.ok(view.personality.habits.some((habit) => habit.phrase === "Builds at dusk"));
  assert.ok(view.personality.weekAgo);
  assert.ok(view.personality.monthAgo);
  assert.ok(view.journey.moments.length > 0);
  assert.ok(view.journey.calendar.length >= 30);
  assert.ok(view.whys.curiosity.length > 0);
});
