process.env.IMAGE_ENABLED = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const BUILD_RAW = '{"action":"add","type":"garden_bed","x":1,"z":1}';
const DESIGN_RAW =
  '{"spec":{"primitives":[{"type":"box","colour":"gray","size":{"z":0.5,"x":1,"y":0.5},"position":{"x":0,"y":0,"z":0}}]},"name":"stone_seat"}';

const FORBIDDEN = ["$ref", "oneOf", "anyOf", "additionalProperties", "default", "nullable"];

test("tool schemas stay flat and every description has an example", async () => {
  const { PIP_TOOLS } = await import("./tools.js");
  for (const tool of PIP_TOOLS) {
    assert.match(tool.description, /Example:/, tool.name);
    walk(tool.parameters, tool.name);
  }
  const build = PIP_TOOLS.find((tool) => tool.name === "build");
  const design = PIP_TOOLS.find((tool) => tool.name === "design_blueprint");
  const props = (build?.parameters as { properties: Record<string, { type?: string }> }).properties;
  assert.equal(props.x?.type, "number");
  assert.equal(props.z?.type, "number");
  const designProps = (design?.parameters as { properties: Record<string, { type?: string }> }).properties;
  assert.equal(designProps.spec?.type, "object");
  assert.equal(designProps.spec_json?.type, "string");
});

test("build and design accept the shapes the model returned, plus the aliases", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-tools-"));
  process.env.DATA_DIR = dir;
  process.env.DAILY_BUILD_CAP = "20";
  delete process.env.BLUEPRINT_APPROVAL;
  delete process.env.NTFY_TOPIC;
  delete process.env.VAPID_PRIVATE_KEY;
  const db = await import("./db.js");
  const tools = await import("./tools.js");
  const args = await import("./toolArgs.js");
  const loop = await import("./loop.js");
  db.openDatabase();
  (await import("./runtimeConfig.js")).runtimeConfig().dailyRequestCap = 8;
  const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
  const build = tools.PIP_TOOLS.find((tool) => tool.name === "build");
  const design = tools.PIP_TOOLS.find((tool) => tool.name === "design_blueprint");
  assert.ok(build);
  assert.ok(design);

  const placed = await run(tools, args, build, BUILD_RAW, flags);
  assert.match(placed.result, /Placed a garden bed/);
  console.log(`build: ${placed.result}`);

  const designed = await run(tools, args, design, DESIGN_RAW, flags);
  assert.match(designed.result, /stone_seat version \d+ is live/);
  console.log(`design_blueprint: ${designed.result}`);

  const strings = await run(tools, args, build, { action: "add", type: "bench", x: "-2", z: "-3" }, flags);
  assert.match(strings.result, /Placed a bench/);

  const position = await run(
    tools,
    args,
    build,
    { action: "add", type: "lamp", position: { x: 3, z: 3 } },
    flags,
  );
  assert.match(position.result, /Placed a lamp/);

  const pair = await run(tools, args, build, { action: "add", type: "shelf", position: [2, -4] }, flags);
  assert.match(pair.result, /Placed a shelf/);

  const fenced = [
    "```json",
    '{"primitives":[{"shape":"box","size":[1,0.4,0.5],"position":[0,0.2,0],"rotation":[0,0,0],"colour":"#8d8680",}]}',
    "```",
  ].join("\n");
  const fromJson = await run(tools, args, design, { name: "low_wall", spec_json: fenced }, flags);
  assert.match(fromJson.result, /low_wall version \d+ is live/);

  const emptySpec =
    '{"name":"hedge_seat","spec":{},"why":"Create a simple gray stone seat using a box primitive.","spec_json":"{\\"primitives\\":[{\\"shape\\":\\"box\\",\\"size\\":[1,0.4,0.5],\\"position\\":[0,0.2,0],\\"rotation\\":[0,0,0],\\"colour\\":\\"#8d8680\\"}]}"}';
  const fromEmpty = await run(tools, args, design, emptySpec, flags);
  assert.match(fromEmpty.result, /hedge_seat version \d+ is live/);
  console.log(`design_blueprint empty spec + spec_json: ${fromEmpty.result}`);

  const missing = args.acceptToolCall(build, { action: "add", type: "garden_bed" });
  assert.ok("error" in missing);
  assert.match(missing.error, /Received/);
  assert.match(missing.error, /x is missing/);
  assert.match(missing.error, /Example: build\(action="add", type="garden_bed", x=1, z=1\)/);

  db.recordToolCall({
    model: "gemini-3.1-flash-lite",
    tool: "build",
    raw: BUILD_RAW,
    parsed: { action: "add", type: "garden_bed", x: 1, z: 1 },
    error: missing.error,
    day: 1,
  });
  assert.equal(db.toolFailureCount(), 1);
  const logged = db.recentToolFailures(10);
  assert.equal(logged[0]?.tool, "build");
  assert.match(logged[0]?.argumentsRaw ?? "", /garden_bed/);
  assert.match(logged[0]?.model ?? "", /gemini-3.1-flash-lite/);

  const reported = await tools.executeTool(
    "report_problem",
    { tool: "build", what_happened: "build failed twice after the example call." },
    1,
    flags,
  );
  assert.match(reported.result, /Filed for the owner: Tool problem: build/);
  const request = db.listRequests().find((row) => row.title === "Tool problem: build");
  assert.ok(request);
  assert.match(request.body, /garden_bed/);
  assert.match(request.body, /build failed twice/);

  const lines = (await import("./status.js")).statusLines();
  assert.ok(lines.some((line) => line.includes("Tool errors: 1")));
  assert.ok(lines.some((line) => line.startsWith("Tool failure build:")));

  const overview = (await import("./overview.js")).overviewPayload(false);
  assert.equal(overview.stats.toolErrors, 1);
  assert.equal(overview.stats.toolFailures.length, 1);

  const designBuilding = tools.PIP_TOOLS.find((tool) => tool.name === "design_building");
  const display = tools.PIP_TOOLS.find((tool) => tool.name === "display_creation");
  assert.ok(designBuilding);
  assert.ok(display);
  const made = await run(
    tools,
    args,
    designBuilding,
    {
      name: "reading_nook",
      template: "cottage",
      params: JSON.stringify({
        size: 9,
        wall_colour: "#c4a574",
        roof_colour: "#6d4034",
        roof_style: "gable",
        window_count: 3,
        door_side: "front",
        chimney: true,
      }),
    },
    flags,
  );
  assert.match(made.result, /reading_nook version 1 is live/);
  const nook = db.liveBlueprint("reading_nook");
  assert.ok(nook?.spec.building);
  assert.ok(nook.spec.building.footprint.width <= 8);
  assert.ok(nook.spec.building.footprint.depth <= 8);
  const placedNook = await run(tools, args, build, { action: "add", type: "reading_nook", x: -6, z: 6 }, flags);
  assert.match(placedNook.result, /reading nook/);

  const { villageBuilding } = await import("@pips/shared");
  const frame = villageBuilding("gallery").interior.find((slot) => slot.accepts.includes("art"));
  assert.ok(frame);
  const saved = await tools.executeTool(
    "save_creation",
    { type: "art", title: "Red square", files: { "sketch.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>" } },
    1,
    flags,
  );
  const idMatch = saved.result.match(/Creation ([0-9a-f]{12})/);
  assert.ok(idMatch, saved.result);
  const creationId = idMatch[1] ?? "";
  await tools.executeTool("finish_creation", { id: creationId }, 1, flags);
  const shown = await run(tools, args, display, { creation_id: creationId, building: "gallery", slot: frame.id }, flags);
  assert.match(shown.result, /Red square/);
  const again = await tools.executeTool(
    "display_creation",
    { creation_id: creationId, building: "gallery", slot: frame.id },
    1,
    flags,
  );
  assert.match(again.result, /already on display/);

  const shapes: { name: string; raw: string; expect: RegExp }[] = [
    { name: "move_to", raw: '{"place":"library"}', expect: /Library/ },
    { name: "write_diary", raw: '{"text":"The path is well-worn."}', expect: /Diary saved/ },
    { name: "write_journal", raw: '{"text":"A quiet day."}', expect: /Journal saved/ },
    { name: "update_identity", raw: '{"text":"I live in a small village."}', expect: /Identity file replaced/ },
    { name: "update_interests", raw: '{"text":"Paper boats."}', expect: /Interests file replaced/ },
    { name: "lay_path", raw: '{"name":"lane","points":[{"x":0,"z":0},{"x":2,"z":1}]}', expect: /Path lane has 2 points/ },
    {
      name: "start_study",
      raw: '{"planned_ticks":2,"topic":"clouds","why":"I want to see how they form."}',
      expect: /Study .+ is open/,
    },
    { name: "save_note", raw: '{"topic":"clouds","text":"A wide base stays up."}', expect: /Note saved under clouds/ },
    { name: "search_notes", raw: '{"topic":"clouds"}', expect: /clouds/ },
    { name: "list_creations", raw: '{"filter":""}', expect: /Red square|No creations/ },
    { name: "look_around", raw: "{}", expect: /island|dock|boat/ },
    { name: "travel_to", raw: '{"place":"Mirror Lake"}', expect: /boat for Mirror Lake/ },
    {
      name: "propose_mechanic",
      raw: '{"name":"spring_seeds","reason":"Seeds in spring.","spec":{"resources":[{"id":"seed","name":"Seed","icon":"seed"}],"stations":[],"spawners":[{"id":"spring_seeds","name":"Spring seeds","resource":"seed","every":2,"amount":1,"cap":4,"season":"spring","location":{"x":1,"z":1}}],"creatures":[],"inventory":{"slots":4},"stock":{"capacity":8}}}',
      expect: /Draft spring_seeds version 1/,
    },
    {
      name: "take_photo",
      raw: '{"subject":"reeds","place":"Mirror Lake","caption":"Tall reeds."}',
      expect: /Photos are off|Photo saved/,
    },
    {
      name: "report_problem",
      raw: '{"what_happened":"preview failed twice after the example.","tool":"preview_blueprint"}',
      expect: /Tool problem: preview_blueprint/,
    },
    { name: "design_building", raw: '{"name":"gate_cottage","template":"cottage"}', expect: /gate_cottage version 1 is live/ },
  ];
  let studyResult = "";
  for (const shape of shapes) {
    const spec = tools.PIP_TOOLS.find((tool) => tool.name === shape.name);
    assert.ok(spec, shape.name);
    const outcome = await run(tools, args, spec, shape.raw, flags);
    assert.match(outcome.result, shape.expect, `${shape.name}: ${outcome.result}`);
    if (shape.name === "travel_to") {
      db.sqlite().prepare(`DELETE FROM journeys`).run();
      db.setSetting("away_since_tick", "");
      db.setSetting("away_minutes", "0");
      db.setSetting("land_place", "village");
      db.setSetting("land_x", "0");
      db.setSetting("land_z", "0");
    }
    if (shape.name === "start_study") studyResult = outcome.result;
  }

  const parsedOnly = [
    ["web_search", '{"query":"low poly village trees"}', "query"],
    ["read_page", '{"url":"https://example.com"}', "url"],
    ["view_image", '{"url":"https://example.com/pic.png"}', "url"],
  ] as const;
  for (const [name, raw, key] of parsedOnly) {
    const spec = tools.PIP_TOOLS.find((tool) => tool.name === name);
    assert.ok(spec);
    const accepted = args.acceptToolCall(spec, raw);
    assert.equal("error" in accepted, false);
    if (!("error" in accepted)) assert.equal(typeof accepted.args[key], "string");
  }

  const study = await run(
    tools,
    args,
    tools.PIP_TOOLS.find((tool) => tool.name === "continue_study")!,
    '{"notes":"Continuing the study.","id":"study-1"}',
    flags,
  );
  assert.match(study.result, /No study with that id/);
  const studyId = studyResult.match(/Study (\S+) is open/)?.[1];
  assert.ok(studyId, studyResult);
  const continued = await tools.executeTool("continue_study", { id: studyId, notes: "They pile up." }, 1, flags);
  assert.match(continued.result, /Study/);
  const ended = await tools.executeTool("end_study", { id: studyId, summary: "Clouds pile up." }, 1, flags);
  assert.match(ended.result, /closed/);
  const missingStudy = await tools.executeTool(
    "end_study",
    { id: "study-1", summary: "Done." },
    1,
    flags,
  );
  assert.match(missingStudy.result, /No study with that id/);

  const save = tools.PIP_TOOLS.find((tool) => tool.name === "save_creation");
  assert.ok(save);
  const written = await run(
    tools,
    args,
    save,
    { type: "writing", title: "Boat note", body: "A wide base stays up." },
    flags,
  );
  assert.match(written.result, /Creation [0-9a-f]{12}/);
  const writingId = written.result.match(/Creation ([0-9a-f]{12})/)?.[1] ?? "";
  const openedCreation = await tools.executeTool("open_creation", { id: writingId }, 1, flags);
  assert.match(openedCreation.result, /Boat note/);
  const missingCreation = await tools.executeTool("open_creation", { id: "abc123" }, 1, flags);
  assert.match(missingCreation.result, /No creation/);
  const finishedWriting = await tools.executeTool("finish_creation", { id: writingId }, 1, flags);
  assert.match(finishedWriting.result, /finished|Finished|gallery/i);
  const emptyFiles = await tools.executeTool(
    "save_creation",
    { type: "writing", title: "Boat note", files: {} },
    1,
    flags,
  );
  assert.match(emptyFiles.result, /body/);
  assert.match(emptyFiles.result, /Example:/);

  const previousPort = process.env.PORT;
  process.env.PORT = "9";
  const preview = tools.PIP_TOOLS.find((tool) => tool.name === "preview_blueprint");
  assert.ok(preview);
  const drawn = await run(tools, args, preview, '{"name":"hedge_seat"}', flags);
  assert.match(drawn.result, /Preview of hedge_seat/);
  assert.equal(drawn.image?.mediaType, "image/png");
  const png = Buffer.from(drawn.image?.data ?? "", "base64");
  assert.equal(png[0], 0x89);
  assert.equal(png[1], 0x50);
  console.log(`preview_blueprint: ${drawn.result} (${png.length} bytes)`);
  if (previousPort === undefined) delete process.env.PORT;
  else process.env.PORT = previousPort;

  const http = await import("node:http");
  const { captureBlueprint, servePreview } = await import("./preview.js");
  const seat = {
    primitives: [
      {
        shape: "box" as const,
        size: [1, 0.4, 0.5] as [number, number, number],
        position: [0, 0.2, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        colour: "#8d8680",
      },
    ],
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (servePreview(req, res, url.pathname)) return;
    if (url.pathname === "/api/blueprint-spec") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ spec: seat }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const port = await new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
  try {
    const shot = await captureBlueprint(port, "hedge_seat");
    assert.equal(shot[0], 0x89);
    assert.ok(shot.length > 1000);
    console.log(`preview browser: ${shot.length} bytes`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  const notice = loop.toolFixNotice();
  assert.equal(notice, "The build and design tools had a bug that has now been fixed. You can try them again.");
  assert.equal(loop.toolFixNotice(), "");

  (await import("./runtimeConfig.js")).runtimeConfig().dailyRequestCap = 2;
  db.closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function run(
  tools: typeof import("./tools.js"),
  args: typeof import("./toolArgs.js"),
  spec: import("./llm.js").ToolSpec,
  raw: unknown,
  flags: import("./tools.js").ToolFlags,
) {
  const accepted = args.acceptToolCall(spec, raw);
  assert.equal("error" in accepted, false, "error" in accepted ? accepted.error : "");
  if ("error" in accepted) throw new Error(accepted.error);
  return tools.executeTool(spec.name, accepted.args, 1, flags);
}

function walk(value: unknown, at: string): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${at}[${index}]`));
    return;
  }
  const row = value as Record<string, unknown>;
  for (const key of FORBIDDEN) {
    assert.equal(key in row, false, `${at} uses ${key}`);
  }
  for (const [key, child] of Object.entries(row)) walk(child, `${at}.${key}`);
}
