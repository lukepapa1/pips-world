import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("a skill is practiced, judged, reviewed, and consolidated", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-learning-"));
  process.env.DATA_DIR = dir;
  delete process.env.NTFY_TOPIC;
  delete process.env.VAPID_PRIVATE_KEY;
  const db = await import("./db.js");
  const tools = await import("./tools.js");
  const learning = await import("./learning.js");
  db.openDatabase();
  const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
  let reviews = 0;
  learning.setLearningSpeaker(async (which, _system, user) => {
    if (which === "reflect") {
      return JSON.stringify({
        insights: [
          "A bowline holds when the tail stays inside the loop.",
          "The miss was leaving the tail outside.",
          "A drawing of the loop would help.",
          "The fence practice matched the rubric.",
        ],
        conflicts: [],
      });
    }
    if (user.startsWith("Review question")) {
      reviews += 1;
      if (reviews === 1) return JSON.stringify({ score: 2, feedback: "The tail was left outside." });
      return JSON.stringify({ score: 5, feedback: "The tail is inside the loop." });
    }
    if (user.startsWith("Teach-back")) return JSON.stringify({ score: 4, feedback: "Clear for a beginner." });
    return JSON.stringify({ score: 4, feedback: "The loop holds and the tail is inside." });
  });

  const goal = await tools.executeTool("set_goal", { title: "Knots", why: "I want a loop that holds." }, 1, flags);
  assert.match(goal.result, /Goal/);
  const again = await tools.executeTool("set_goal", { title: "Knots", why: "The same wish." }, 1, flags);
  assert.match(again.result, /already open/);
  const skill = await tools.executeTool("add_skill", { name: "Bowline", goal: "Knots", prerequisites: "" }, 1, flags);
  assert.match(skill.result, /novice/);
  const claim = await tools.executeTool("update_skill_evidence", { skill: "Bowline", evidence: "I am an expert." }, 1, flags);
  assert.match(claim.result, /stays novice/);

  const practiced = await tools.executeTool(
    "practice",
    {
      skill: "Bowline",
      task: "Tie a loop that can hold a bucket",
      rubric: "The loop holds and the tail is inside.",
      attempt: "I made a loop around the post and dressed the tail inside.",
    },
    1,
    flags,
  );
  assert.match(practiced.result, /scored 4\/5/);
  assert.match(practiced.result, /learning/);
  const scheduled = await tools.executeTool(
    "write_check",
    { skill: "Bowline", question: "Where does the tail go?", answer: "Inside the loop." },
    1,
    flags,
  );
  const reviewId = /Review ([a-z0-9]+)/.exec(scheduled.result)?.[1];
  assert.ok(reviewId);
  assert.match(scheduled.result, /due on day 2/);

  const prediction = await tools.executeTool(
    "predict",
    { prediction: "The loop holds a bucket.", confidence: 5, skill: "Bowline" },
    1,
    flags,
  );
  const predictionId = /Prediction ([a-z0-9]+)/.exec(prediction.result)?.[1];
  assert.ok(predictionId);
  const outcome = await tools.executeTool("record_outcome", { id: predictionId, happened: "no", note: "The tail slipped." }, 1, flags);
  assert.match(outcome.result, /surprise/);
  await tools.executeTool(
    "add_learning_note",
    { body: "The tail stays inside the loop.", confidence: 3, sources: "the fence", links: "supports Bowline" },
    1,
    flags,
  );
  const taught = await tools.executeTool(
    "teach",
    { skill: "Bowline", explanation: "Make a small loop, pass the end around, and leave the tail inside." },
    1,
    flags,
  );
  assert.match(taught.result, /Kept in the handbook/);

  const missed = await tools.executeTool("answer_review", { id: reviewId, response: "Outside the loop." }, 25, flags);
  assert.match(missed.result, /scored 2\/5/);
  assert.match(missed.result, /day 3/);
  const passed = await tools.executeTool("answer_review", { id: reviewId, response: "Inside the loop." }, 49, flags);
  assert.match(passed.result, /scored 5\/5/);
  assert.match(passed.result, /day 6/);
  assert.match(passed.result, /competent/);

  const insight = await learning.consolidateLearning(1);
  assert.match(insight, /bowline holds/i);
  const progress = await tools.executeTool("check_progress", {}, 49, flags);
  assert.match(progress.result, /Measurements, not targets/);
  assert.match(progress.result, /Bowline: competent/);
  assert.equal(/you should|aim for|try to reach/i.test(progress.result), false);
  const view = learning.learningView();
  assert.equal(view.goals[0]?.skills[0]?.level, "competent");
  assert.ok(view.curves[0]?.points.some((point) => point.level === "learning"));
  assert.ok(view.handbook.length >= 1);
  assert.ok(view.errors.some((row) => /tail was left outside/i.test(row.lesson)));
  assert.ok(view.insights.length >= 3);
  const brief = learning.learningBrief(3);
  assert.match(brief, /Knots/);
  assert.match(brief, /Recent miss/);

  const config = (await import("./runtimeConfig.js")).runtimeConfig();
  config.judgeCallsPerDay = 0;
  const capped = await tools.executeTool(
    "practice",
    { skill: "Bowline", task: "Tie it again in the dark", rubric: "The loop holds.", attempt: "I tied it by feel." },
    49,
    flags,
  );
  assert.match(capped.result, /judge cap/);
  config.judgeCallsPerDay = 8;

  console.log("--- learning example ---");
  console.log(goal.result);
  console.log(skill.result);
  console.log(claim.result);
  console.log(practiced.result);
  console.log(scheduled.result);
  console.log(missed.result);
  console.log(passed.result);
  console.log(`insight: ${insight}`);
  console.log(progress.result);

  learning.setLearningSpeaker(null);
  db.closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});
