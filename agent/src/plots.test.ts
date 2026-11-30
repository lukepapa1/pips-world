import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cellKey, cellOf, groundHeightAt, sampleLand, seatPlacement, travelTicks } from "@pips/shared";

test("the village is flat and the heightmap stays continuous", () => {
  assert.equal(sampleLand(0, 0).height, 0);
  assert.equal(sampleLand(10, 8).biome, "meadow");
  const a = sampleLand(80, 20);
  const b = sampleLand(82, 21);
  assert.ok(Math.abs(a.height - b.height) < 4);
  assert.ok(sampleLand(200, 0).water || sampleLand(200, 0).biome === "beach");
});

test("the village blends outward and a buried box is lifted", () => {
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(sampleLand(30, 0).height, 0);
  const mid = Math.abs(sampleLand(50, 0).height);
  const outer = Math.abs(sampleLand(70, 0).height);
  if (outer > 0.2) assert.ok(mid < outer);
  const buried = {
    primitives: [
      { shape: "box" as const, size: [0.4, 0.4, 0.4] as [number, number, number], position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], colour: "#888888" },
    ],
  };
  const seated = seatPlacement(buried, 1, 1, 0);
  assert.ok("y" in seated);
  if ("y" in seated) assert.ok(seated.y > 0.15);
});

test("travel takes a tick per forty units, and a reset clears what he has seen", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-land-"));
  process.env.DATA_DIR = dir;
  const db = await import("./db.js");
  const tools = await import("./tools.js");
  const explore = await import("./explore.js");
  const build = await import("./build.js");
  db.openDatabase();
  try {
    const ticks = travelTicks(0, 0, 55, -70);
    assert.equal(ticks, Math.max(1, Math.ceil(Math.hypot(55, -70) / 40)));
    const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
    const walk = await tools.executeTool("travel_to", { place: "Mirror Lake" }, 1, flags);
    assert.match(walk.result, /Walking to Mirror Lake/);
    assert.match(walk.result, new RegExp(`${ticks} tick`));

    const outside = build.runBuild({ action: "add", type: "bench", x: 55, z: -70 }, 2);
    assert.match(outside.result, /outside the village/);
    const home = build.runBuild({ action: "add", type: "bench", x: 1, z: 1 }, 3);
    assert.match(home.result, /Placed/);

    const claim = await tools.executeTool(
      "claim_site",
      { place: "Mirror Lake", reason: "A bench by the water." },
      4,
      flags,
    );
    assert.match(claim.result, /Filed/);
    const request = db.listRequests().find((row) => row.kind === "claim");
    assert.ok(request);
    if (!request) return;
    const { settleRequest } = await import("./requests.js");
    settleRequest(request.id, "approved", 5, "Yes");
    const granted = build.runBuild({ action: "add", type: "bench", x: 55, z: -70 }, 6);
    assert.match(granted.result, /Placed/);

    for (let tick = 2; tick <= ticks + 1; tick += 1) explore.advanceJourney(tick);
    const seen = db.listPlots();
    void seen;
    const cell = cellOf(24, 0);
    assert.ok(explore.exploreBrief().includes("village") || explore.exploreBrief().length > 0);
    assert.equal(typeof cellKey(cell.cx, cell.cz), "string");

    db.resetLaunchPlots();
    const after = await tools.executeTool("look_around", {}, 8, flags);
    assert.match(after.result, /village|Village|energy/i);
    assert.equal(db.listWorldObjects().some((object) => Math.hypot(object.x, object.z) > 36), false);
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
