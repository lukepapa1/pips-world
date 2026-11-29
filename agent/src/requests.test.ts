import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";

test("a decision is delivered once, and a waiting request does not get re-filed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-requests-"));
  process.env.DATA_DIR = dir;
  process.env.DAILY_REQUEST_CAP = "3";
  delete process.env.NTFY_TOPIC;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const db = await import("./db.js");
  const requests = await import("./requests.js");
  const tools = await import("./tools.js");
  const growth = await import("./growth.js");
  const { sqliteFile } = await import("./env.js");
  db.openDatabase();
  const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
  try {
    const bell = requests.fileRequest({
      tick: 1,
      title: "A small bell",
      body: "A bell by the gate.",
      kind: "mechanic",
      blocks: "string resonator",
      whileWaiting: "Keep sketching the bridge.",
    });
    assert.equal(bell.ok, true);
    if (!bell.ok) return;
    const again = requests.fileRequest({ tick: 2, title: "A small bell", body: "A bell by the gate.", kind: "mechanic" });
    assert.equal(again.ok, false);
    if (again.ok) return;
    assert.match(again.result, new RegExp(bell.id));
    assert.match(again.result, /already waiting/);

    const sqlite = new Database(sqliteFile());
    sqlite.prepare(`UPDATE requests SET created_at = ? WHERE id = ?`).run(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(), bell.id);
    sqlite.close();
    requests.sweepRequests(3);
    assert.ok(db.listRequests().find((row) => row.id === bell.id)?.remindedAt);
    requests.sweepRequests(3);
    assert.equal(db.listRequests().find((row) => row.id === bell.id)?.status, "waiting");

    growth.startStudy("string resonator", "How a string might sound.", 3);
    const nudge = growth.growthContext(false);
    assert.equal(nudge.includes("Wish waiting"), false);
    assert.equal(nudge.includes("string resonator"), false);
    assert.match(nudge, /Free exploration of land that is already open/);
    assert.ok((nudge.match(/^- /gm) ?? []).length >= 3);

    const older = new Database(sqliteFile());
    older.prepare(`UPDATE requests SET created_at = ? WHERE id = ?`).run(new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString(), bell.id);
    older.close();
    requests.sweepRequests(4);
    const expired = requests.takeAnswers(4);
    assert.deepEqual(expired.ids, [bell.id]);
    assert.match(expired.text, /Answers to your requests/);
    assert.match(expired.text, /No answer. Carry on without it/);
    assert.equal(db.tickContextDecisions(4)[0], bell.id);

    const filed = await tools.executeTool(
      "propose_expansion",
      { plot: "1,1", reason: "The trees are the next edge.", blocks: "a bench out there", while_waiting: "Draw the bench." },
      5,
      flags,
    );
    assert.match(filed.result, /Filed/);
    const expansion = db.listRequests().find((row) => row.status === "waiting");
    assert.ok(expansion);
    if (!expansion) return;
    const event = requests.settleRequest(expansion.id, "approved", 6, "Yes, go ahead");
    assert.equal(event?.kind, "request_decided");
    if (event?.kind === "request_decided") {
      assert.equal(event.payload.note, "Yes, go ahead");
      assert.match(event.payload.effect, /open/);
    }
    const land = db.listPlots().find((plot) => plot.gridX === 1 && plot.gridZ === 1);
    assert.equal(land?.status, "unlocked");
    const answers = requests.takeAnswers(6);
    assert.deepEqual(answers.ids, [expansion.id]);
    assert.match(answers.text, /Yes, go ahead/);
    assert.match(answers.text, /approved/);
    assert.match(requests.acknowledgeDecision(expansion.id, "I will walk the new edge."), /Acknowledged/);
    assert.match(requests.acknowledgeDecision(expansion.id, "Again."), /Already acknowledged/);

    const page = requests.fileRequest({ tick: 7, title: "A public page", body: "I would like a page.", kind: "request" });
    assert.equal(page.ok, true);
    if (!page.ok) return;
    const denial = requests.settleRequest(page.id, "denied", 8, "Not that, try something else");
    assert.equal(denial?.kind, "request_decided");
    if (denial?.kind === "request_decided") assert.equal(denial.payload.note, "Not that, try something else");
    const told = requests.takeAnswers(8);
    assert.deepEqual(told.ids, [page.id]);
    assert.match(told.text, /denied/);
    assert.match(told.text, /Not that, try something else/);
    assert.match(requests.acknowledgeDecision(page.id, "I will leave the page and draw instead."), /Acknowledged/);

    const extras = ["North road stones", "A blue kettle", "Paper boats on the pond", "A glass jar", "The stone path"];
    let rejected = "";
    for (const title of extras) {
      const extra = requests.fileRequest({ tick: 9, title, body: title, kind: "request" });
      if (!extra.ok) {
        rejected = extra.result;
        break;
      }
    }
    assert.match(rejected, /already filed today/);

    const seen = db.listRequests().find((row) => row.id === expansion.id);
    const refused = db.listRequests().find((row) => row.id === page.id);
    assert.ok(seen?.deliveredAt && seen.acknowledgedAt);
    assert.equal(refused?.ownerNote, "Not that, try something else");
    assert.ok(refused?.acknowledgedAt);
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
