import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("a purchase is flagged, bought by the owner, and the spend cap holds", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-budget-"));
  process.env.DATA_DIR = dir;
  process.env.MONTHLY_BUDGET = "20";
  process.env.DAILY_REQUEST_CAP = "8";
  process.env.DAILY_SPEND_CAP = "1";
  process.env.USD_PER_MILLION_TOKENS = "1";
  process.env.TOOL_CALLS_PER_TICK = "2";
  process.env.TOOL_CALLS_PER_DAY = "20";
  delete process.env.NTFY_TOPIC;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const config = await import("./runtimeConfig.js");
  config.loadRuntimeConfig();
  const db = await import("./db.js");
  const requests = await import("./requests.js");
  const tools = await import("./tools.js");
  const usage = await import("./usage.js");
  const admin = await import("./admin.js");
  db.openDatabase();
  const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
  try {
    const filed = await tools.executeTool(
      "request",
      {
        item: "A brass bell",
        reason: "For the gate.",
        estimated_cost: 12,
        link: "https://user:pass@example.com/bell",
      },
      1,
      flags,
    );
    assert.match(filed.result, /Filed/);
    assert.match(filed.result, /\$12\.00/);
    const bell = db.listRequests().find((row) => row.title === "A brass bell");
    assert.ok(bell);
    if (!bell) return;
    assert.equal(bell.flagged, false);
    assert.equal(bell.link.includes("pass"), false);
    assert.match(bell.link, /^https:\/\/example\.com\/bell/);

    const second = requests.fileRequest({
      tick: 1,
      title: "A blue kettle",
      body: "For tea.",
      kind: "request",
      estimatedCost: 15,
    });
    assert.equal(second.ok, true);

    const approved = requests.settleRequest(bell.id, "approved", 2, "I will buy the bell");
    assert.equal(approved?.kind, "request_decided");
    assert.equal(db.listRequests().find((row) => row.id === bell.id)?.status, "owner_to_purchase");
    const told = requests.takeAnswers(2);
    assert.match(told.text, /owner to purchase/);
    assert.match(told.text, /I will buy the bell/);
    assert.match(told.text, /no payment details/i);

    const pricey = requests.fileRequest({
      tick: 2,
      title: "A glass jar",
      body: "For seeds.",
      kind: "request",
      estimatedCost: 9,
    });
    assert.equal(pricey.ok, true);
    if (!pricey.ok) return;
    const jar = db.listRequests().find((row) => row.id === pricey.id);
    assert.equal(jar?.flagged, true);

    const bought = requests.completePurchase(bell.id, 3);
    assert.equal(bought?.kind, "request_decided");
    const done = requests.takeAnswers(3);
    assert.match(done.text, /purchased/);
    assert.match(done.text, /bought it/);
    const ledger = admin.adminReport().ledger;
    assert.equal(ledger.approved, 12);
    assert.equal(ledger.spent, 12);
    assert.equal(ledger.remaining, 8);

    assert.equal(requests.replyToRequest(pricey.id, "Can you find a cheaper one?"), null);
    const reply = requests.takeAnswers(4);
    assert.match(reply.text, /cheaper/);
    assert.match(reply.text, /still waiting/);
    assert.deepEqual(reply.ids, []);
    assert.equal(db.listRequests().find((row) => row.id === pricey.id)?.status, "waiting");
    assert.equal(requests.takeAnswers(5).text, "");

    const denied = requests.settleRequest(pricey.id, "denied", 6, "Not now");
    assert.equal(denied?.kind, "request_decided");
    const answer = requests.takeAnswers(6);
    assert.match(answer.text, /denied/);
    assert.match(answer.text, /Not now/);

    const rate = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
    assert.doesNotMatch((await tools.executeTool("my_requests", {}, 7, rate)).result, /rate limited/);
    assert.doesNotMatch((await tools.executeTool("my_requests", {}, 7, rate)).result, /rate limited/);
    assert.match((await tools.executeTool("my_requests", {}, 7, rate)).result, /rate limited for this tick/);

    usage.noteTokens(900_000);
    assert.match(db.getSetting("spend_alert_day") ?? "", /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(usage.spendLeft(), true);
    usage.noteTokens(200_000);
    assert.equal(usage.spendLeft(), false);

    db.recordToolCall({ model: "test", tool: "web_search", raw: "{}", parsed: {}, error: null, day: 1 });
    const page = admin.adminPage();
    assert.match(page, /web_search/);
    assert.match(page, /API spend/);
    assert.match(page, /past 80%/);
    assert.match(page, /\$1\.10/);
    assert.match(page, /Purchase budget/);
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
