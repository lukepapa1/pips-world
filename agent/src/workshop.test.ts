import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { validateMechanic } from "@pips/shared";

const gardenPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../shared/vegetable-garden.json");
const enginePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../shared/src/mechanicEngine.ts");

const tiny = {
  resources: [],
  stations: [],
  spawners: [],
  creatures: [{ id: "ant", name: "Ant", icon: "bug", behaviour: "rest", home: { x: 0, z: 0 } }],
  inventory: { slots: 1 },
  stock: { capacity: 1 },
};

const busy = {
  resources: [{ id: "seed", name: "Seed", icon: "seed" }],
  stations: [],
  spawners: [
    {
      id: "seeds",
      name: "Seeds",
      resource: "seed",
      every: 1,
      amount: 1,
      cap: 4,
      location: { x: 0, z: 0 },
    },
  ],
  creatures: [{ id: "snail", name: "Snail", icon: "bug", behaviour: "wander", home: { x: 0, z: 0 }, radius: 1 }],
  inventory: { slots: 2 },
  stock: { capacity: 4 },
};

test("a workshop mechanic is tested, approved, and then goes live", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-workshop-"));
  process.env.DATA_DIR = dir;
  process.env.WORKSHOP_ENABLED = "1";
  delete process.env.NTFY_TOPIC;
  delete process.env.VAPID_PRIVATE_KEY;
  const db = await import("./db.js");
  const tools = await import("./tools.js");
  const mechanics = await import("./mechanics.js");
  const requests = await import("./requests.js");
  const digest = await import("./digest.js");
  db.openDatabase();
  const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
  const garden = JSON.parse(fs.readFileSync(gardenPath, "utf8")) as Record<string, unknown>;

  const blocked = validateMechanic({ money: 1, resources: [], stations: [], spawners: [], creatures: [], inventory: { slots: 1 }, stock: { capacity: 1 } }, {});
  assert.equal("error" in blocked, true);
  if ("error" in blocked) assert.match(blocked.error, /cannot touch money/);
  const engine = fs.readFileSync(enginePath, "utf8");
  assert.equal(engine.includes("requests.js"), false);
  assert.equal(engine.includes("web.js"), false);
  assert.equal(engine.includes("creations.js"), false);
  const toolNames = tools.PIP_TOOLS.map((tool) => tool.name);
  assert.equal(toolNames.includes("test_mechanic"), true);
  assert.equal(toolNames.includes("approve_mechanic"), false);
  assert.equal(toolNames.includes("set_workshop"), false);

  const overworked = await tools.executeTool("propose_mechanic", { name: "busy_corner", spec: busy, reason: "A corner that does too much." }, 1, flags);
  assert.match(overworked.result, /Draft busy_corner version 1/);
  db.sqlite().prepare(`UPDATE mechanics SET status = 'live' WHERE name = 'busy_corner' AND version = 1`).run();
  mechanics.runMechanicsTick(1, 1);
  const stopped = db.sqlite().prepare(`SELECT status FROM mechanics WHERE name = 'busy_corner' AND version = 1`).get() as { status: string };
  assert.equal(stopped.status, "disabled");
  const afterStop = db.sqlite().prepare(`SELECT state FROM mechanic_runtime WHERE id = 1`).get() as { state: string };
  const stoppedWorld = JSON.parse(afterStop.state) as { spawned: unknown[]; creatures: unknown[]; stock: { name: string }[] };
  assert.equal(stoppedWorld.spawned.length, 0);
  assert.equal(stoppedWorld.creatures.length, 0);
  assert.equal(stoppedWorld.stock.length, 0);
  const runtimeBefore = afterStop.state;

  const proposed = await tools.executeTool(
    "propose_mechanic",
    { name: "vegetable_garden", spec: garden, reason: "A bed that follows the season." },
    2,
    flags,
  );
  assert.match(proposed.result, /Draft vegetable_garden version 1/);
  const tested = await tools.executeTool("test_mechanic", { name: "vegetable_garden", ticks: 6 }, 3, flags);
  assert.equal(tested.kind, "workshop");
  assert.match(tested.result, /Add vegetable garden to the village\?/);
  assert.match(tested.result, /Seed/);
  assert.match(tested.result, /Errors: none/);
  const runtimeAfterTest = db.sqlite().prepare(`SELECT state FROM mechanic_runtime WHERE id = 1`).get() as { state: string };
  assert.equal(runtimeAfterTest.state, runtimeBefore);
  const staged = db.sqlite().prepare(`SELECT state, shot FROM mechanic_staging WHERE name = 'vegetable_garden' AND version = 1`).get() as {
    state: string;
    shot: string;
  };
  const stagedWorld = JSON.parse(staged.state) as { stock: { name: string; count: number }[] };
  assert.ok((stagedWorld.stock.find((stack) => stack.name === "Seed")?.count ?? 0) >= 1);
  const png = fs.readFileSync(staged.shot);
  assert.equal(png.subarray(0, 4).toString("hex"), "89504e47");
  const waiting = db.listRequests().find((row) => row.status === "waiting" && row.target === "vegetable_garden@1");
  assert.ok(waiting);
  assert.equal(waiting.title, "Add vegetable garden to the village?");
  assert.match(waiting.body, /Resources made:/);
  assert.match(waiting.body, /Seed/);

  const third = await tools.executeTool("propose_mechanic", { name: "moss_seat", spec: tiny, reason: "A soft place to sit." }, 3, flags);
  assert.match(third.result, /Draft moss_seat version 1/);
  const fourth = await tools.executeTool("propose_mechanic", { name: "extra_bell", spec: tiny, reason: "One bell too many." }, 3, flags);
  assert.match(fourth.result, /Three new mechanics this week/);

  const now = new Date().toISOString();
  for (let index = 0; index < 10; index += 1) {
    db.sqlite()
      .prepare(
        `INSERT INTO mechanics (name, version, spec, status, reason, created_at) VALUES (?, 1, '{}', 'live', 'cap', ?)`,
      )
      .run(`cap_${index}`, now);
  }
  const held = mechanics.activateMechanic("vegetable_garden@1", 4);
  assert.match(held, /Ten mechanics are already live/);
  const stillDraft = db.sqlite().prepare(`SELECT status FROM mechanics WHERE name = 'vegetable_garden' AND version = 1`).get() as { status: string };
  assert.equal(stillDraft.status, "draft");
  db.sqlite().prepare(`DELETE FROM mechanics WHERE name LIKE 'cap_%'`).run();

  const decided = requests.settleRequest(waiting.id, "approved", 4, "Yes, go ahead");
  assert.ok(decided);
  const approved = db.listRequests().find((row) => row.id === waiting.id);
  assert.equal(approved?.status, "approved");
  assert.match(approved?.effect ?? "", /Added vegetable garden to the village/);
  const live = db.sqlite().prepare(`SELECT status FROM mechanics WHERE name = 'vegetable_garden' AND version = 1`).get() as { status: string };
  assert.equal(live.status, "live");
  const runtimeAtApproval = db.sqlite().prepare(`SELECT state FROM mechanic_runtime WHERE id = 1`).get() as { state: string };
  assert.equal(runtimeAtApproval.state, runtimeBefore);

  mechanics.runMechanicsTick(1);
  const runtimeLive = db.sqlite().prepare(`SELECT state FROM mechanic_runtime WHERE id = 1`).get() as { state: string };
  const liveWorld = JSON.parse(runtimeLive.state) as { stock: { name: string; count: number }[] };
  assert.ok((liveWorld.stock.find((stack) => stack.name === "Seed")?.count ?? 0) >= 1);
  const stagedAfter = db.sqlite().prepare(`SELECT state FROM mechanic_staging WHERE name = 'vegetable_garden' AND version = 1`).get() as { state: string };
  assert.equal(stagedAfter.state, staged.state);
  assert.notEqual(runtimeLive.state, staged.state);

  const revision = await tools.executeTool(
    "propose_mechanic",
    { name: "vegetable_garden", spec: garden, reason: "The same bed, with a second look." },
    5,
    flags,
  );
  assert.match(revision.result, /version 2/);
  const retested = await tools.executeTool("test_mechanic", { name: "vegetable_garden", ticks: 4 }, 5, flags);
  assert.match(retested.result, /Add vegetable garden to the village\?/);
  const waitingTwo = db.listRequests().find((row) => row.status === "waiting" && row.target === "vegetable_garden@2");
  assert.ok(waitingTwo);
  const second = requests.settleRequest(waitingTwo.id, "approved", 6, "Yes, go ahead");
  assert.ok(second);
  const rolled = mechanics.rollbackMechanic("vegetable_garden", 1, 7);
  assert.equal(rolled, null);
  const listed = await tools.executeTool("list_mechanics", {}, 7, flags);
  assert.match(listed.result, /vegetable_garden v1 live/);

  db.sqlite()
    .prepare(
      `INSERT INTO mechanics (name, version, spec, status, reason, created_at) VALUES ('busy_corner', 2, '{', 'live', 'broken', ?)`,
    )
    .run(now);
  mechanics.runMechanicsTick(2);
  const broken = db.sqlite().prepare(`SELECT status FROM mechanics WHERE name = 'busy_corner' AND version = 2`).get() as { status: string };
  assert.equal(broken.status, "disabled");
  const gardenStill = db.sqlite().prepare(`SELECT status FROM mechanics WHERE name = 'vegetable_garden' AND version = 1`).get() as { status: string };
  assert.equal(gardenStill.status, "live");

  const sections = digest.workshopBuilt({ built: [], learnt: [], made: [], wants: [] }, db.eventsForDay(1));
  assert.ok(sections.built.some((item) => item.text === "Added vegetable garden to the village."));
  const workshopEvents = db.listEvents().filter((event) => event.kind === "workshop");
  assert.ok(workshopEvents.some((event) => event.payload.action === "test"));
  assert.ok(workshopEvents.some((event) => event.payload.action === "approve"));
  assert.ok(workshopEvents.some((event) => event.payload.action === "rollback"));
  assert.ok(workshopEvents.some((event) => event.payload.action === "disable"));
  const approvedEvent = workshopEvents.find((event) => event.payload.action === "approve" && event.payload.version === 2);
  assert.ok(approvedEvent);
  assert.equal(approvedEvent.payload.rollbackVersion, 1);

  const config = (await import("./runtimeConfig.js")).runtimeConfig();
  config.workshopEnabled = false;
  const refused = await tools.executeTool("propose_mechanic", { name: "quiet_pond", spec: tiny, reason: "A pond." }, 8, flags);
  assert.match(refused.result, /workshop is off/);
  assert.equal(mechanics.runMechanicsTick(8).length, 0);
  config.workshopEnabled = true;

  console.log("--- workshop example ---");
  console.log(tested.result);
  console.log(`mailbox: ${waiting.title}`);
  console.log(`approved: ${approved?.effect}`);
  console.log(`live stock: ${liveWorld.stock.map((stack) => `${stack.count} ${stack.name}`).join(", ")}`);
  console.log("rolled back to vegetable_garden version 1");
  console.log(`digest built: ${sections.built.map((item) => item.text).join(" | ")}`);
  console.log("feed: Workshop");

  db.closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});
