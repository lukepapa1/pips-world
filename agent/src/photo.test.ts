import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { mintPlace, sampleLand, islandRadius, buildableLand } from "@pips/shared";

test("the island is bounded and the village stays flat", () => {
  assert.equal(islandRadius(), 160);
  assert.equal(sampleLand(0, 0).height, 0);
  assert.equal(sampleLand(0, 0).water, false);
  assert.equal(sampleLand(220, 0).water, true);
  assert.equal(buildableLand(1, 1, 0.4), true);
  assert.equal(buildableLand(220, 0, 0.4), false);
});

test("a new place name stays the same", () => {
  const a = mintPlace("Quiet Cove");
  const b = mintPlace("Quiet Cove");
  assert.equal(a.id, b.id);
  assert.equal(a.description, b.description);
  assert.equal(a.points[0]?.name, b.points[0]?.name);
  assert.notEqual(a.id, mintPlace("Other Cove").id);
});

test("a fake photo is stored as Pip's account and a failure stays pending", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-photo-"));
  process.env.DATA_DIR = dir;
  process.env.IMAGE_PROVIDER = "fake";
  process.env.IMAGE_ENABLED = "1";
  const db = await import("./db.js");
  const tools = await import("./tools.js");
  const reports = await import("./reports.js");
  db.openDatabase();
  try {
    const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
    const blocked = await tools.executeTool(
      "take_photo",
      { subject: "a knife", place: "Mirror Lake", caption: "sharp" },
      3,
      flags,
    );
    assert.match(blocked.result, /will not make|cannot contain/);
    const imagesEarly = await import("./images.js");
    assert.match(imagesEarly.photoBrief(), /at least one/);
    const made = await tools.executeTool(
      "take_photo",
      { subject: "reeds at the water", place: "Mirror Lake", caption: "The reeds were taller than me." },
      4,
      flags,
    );
    assert.match(made.result, /Photo saved/);
    assert.match(imagesEarly.photoBrief(), /Photos sent today: 1/);
    assert.match(imagesEarly.photoBrief(), /More are welcome/);
    assert.match(made.result, /According to Pip/);
    const rows = reports.listReports();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.pending, false);
    assert.match(rows[0]?.photoUrl ?? "", /\/creations\//);
    process.env.IMAGE_PROVIDER = "gemini";
    process.env.IMAGE_ENABLED = "1";
    process.env.IMAGE_API_KEY = "test-image-key";
    process.env.IMAGE_BASE_URL = "http://127.0.0.1:9";
    const pending = await tools.executeTool(
      "take_photo",
      { subject: "a pale shell", place: "Driftwood Beach", caption: "It was warm." },
      5,
      flags,
    );
    assert.match(pending.result, /photo pending/);
    assert.equal(reports.listReports().some((row) => row.pending), true);
    const images = await import("./images.js");
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).toString("base64");
    assert.equal(images.imageFileFrom(jpeg)?.fileName, "photo.jpg");
    process.env.IMAGE_PROVIDER = "fake";
    await images.retryPendingPhotos(6);
    const warmed = reports.listReports().find((row) => row.caption === "It was warm.");
    assert.equal(warmed?.pending, false);
    assert.match(warmed?.photoUrl ?? "", /\/creations\/[a-f0-9]+\/v\/2\/photo\.png$/);
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
    process.env.IMAGE_PROVIDER = "fake";
  }
});
