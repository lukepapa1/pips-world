import assert from "node:assert/strict";
import test from "node:test";
import { isOverviewTab, overviewMarkup, type OverviewData, type OverviewUi } from "./overviewPanel";
import type { ClientState } from "./state";

test("the learning tab shows the tree, curve, streak, calibration, errors, and handbook", () => {
  const data = {
    learning: {
      goals: [{ title: "Knots", why: "I want a loop that holds.", skills: [{ name: "Bowline", level: "competent", needs: [] }] }],
      curves: [{ name: "Bowline", points: [{ day: 1, level: "novice" }, { day: 1, level: "learning" }, { day: 3, level: "competent" }] }],
      streak: 1,
      calibration: [
        { confidence: 1, total: 0, right: 0 },
        { confidence: 2, total: 0, right: 0 },
        { confidence: 3, total: 0, right: 0 },
        { confidence: 4, total: 0, right: 0 },
        { confidence: 5, total: 1, right: 0 },
      ],
      errors: [{ lesson: "The tail was left outside.", count: 1 }],
      handbook: [{ skill: "Bowline", explanation: "Leave the tail inside.", score: 4 }],
      insights: ["A bowline holds when the tail stays inside the loop."],
    },
  } as unknown as OverviewData;
  const ui: OverviewUi = { tab: "learning", page: 0, blueprint: "", detail: "" };
  const html = overviewMarkup({} as ClientState, data, ui, "");
  assert.match(html, /Learning/);
  assert.match(html, /Bowline/);
  assert.match(html, /competent/);
  assert.match(html, /day 1 novice/);
  assert.match(html, /1 day/);
  assert.match(html, /Confidence 5/);
  assert.match(html, /The tail was left outside/);
  assert.match(html, /Leave the tail inside/);
  assert.match(html, /A bowline holds/);
});

test("the learning tab is a real overview tab and shows an open study", () => {
  assert.equal(isOverviewTab("learning"), true);
  assert.equal(isOverviewTab("now"), true);
  assert.equal(isOverviewTab("missing"), false);
  const ui: OverviewUi = { tab: "learning", page: 0, blueprint: "", detail: "" };
  const html = overviewMarkup(
    { growth: { plans: [{ id: "sun", topic: "Southern sundials", why: "The hour lines.", plannedTicks: 4, ticksDone: 0, notes: "" }] } } as ClientState,
    { learning: { goals: [], curves: [], streak: 0, calibration: [], errors: [], handbook: [], insights: [] } } as unknown as OverviewData,
    ui,
    "",
  );
  assert.match(html, /aria-selected="true"/);
  assert.match(html, /Southern sundials/);
  assert.match(html, /0 of 4 ticks noted/);
  assert.match(html, /No skills recorded yet/);
});
