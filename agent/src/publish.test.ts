import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { dayFromTick } from "@pips/shared";
import { readProjectFiles } from "./publishCheck.js";

const page = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Tide note</title></head><body><p>The tide is in.</p></body></html>`;

test("a project page cannot call another site or submit a form", () => {
  assert.equal(Array.isArray(readProjectFiles("site", { "index.html": page })), true);
  const linked = page.replace("</body>", `<p><a href="https://example.com/tide">More</a></p></body>`);
  assert.equal(Array.isArray(readProjectFiles("site", { "index.html": linked })), true);
  const allowed = page.replace("</body>", `<script src="https://cdn.jsdelivr.net/npm/x"></script></body>`);
  assert.equal(Array.isArray(readProjectFiles("site", { "index.html": allowed })), true);
  const evil = page.replace("</body>", `<script src="https://evil.example/a.js"></script></body>`);
  assert.match(String(readProjectFiles("site", { "index.html": evil })), /Scripts can only load/);
  const fetchRemote = `<!DOCTYPE html><html><body><script>fetch("https://evil.example/x")</script></body></html>`;
  assert.match(String(readProjectFiles("game", { "index.html": fetchRemote })), /another site/);
  const fetchLocal = `<!DOCTYPE html><html><body><script>fetch("./level.json")</script></body></html>`;
  assert.equal(Array.isArray(readProjectFiles("game", { "index.html": fetchLocal })), true);
  const form = `<!DOCTYPE html><html><body><form action="/send"><input></form></body></html>`;
  assert.match(String(readProjectFiles("site", { "index.html": form })), /form/);
  const style = `body{background:url(https://evil.example/a.png)}`;
  assert.match(String(readProjectFiles("site", { "index.html": page, "a.css": style })), /another site/);
  assert.match(String(readProjectFiles("site", { "index.html": `<p>${"x".repeat(2 * 1024 * 1024 + 1)}</p>` })), /2 MB/);
  assert.match(String(readProjectFiles("note", { "index.html": page })), /site, game, or art/);
});

test("one page stays a draft until approval, then keeps a public link", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-publish-"));
  process.env.DATA_DIR = dir;
  process.env.DAILY_REQUEST_CAP = "5";
  process.env.VERCEL_TOKEN = "super-secret-token";
  delete process.env.NTFY_TOPIC;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const db = await import("./db.js");
  const { loadRuntimeConfig } = await import("./runtimeConfig.js");
  loadRuntimeConfig();
  const tools = await import("./tools.js");
  const requests = await import("./requests.js");
  const deploy = await import("./deploy.js");
  const creations = await import("./creations.js");
  const digest = await import("./digest.js");
  db.openDatabase();
  deploy.setDeployRunner(() => "https://tide-note.example/");
  const flags = { wroteDiary: false, wroteJournal: false, webCalls: 0, diaryAsked: false };
  try {
    const made = await tools.executeTool(
      "create_project",
      { type: "site", name: "Tide note", files: { "index.html": page } },
      3,
      flags,
    );
    assert.match(made.result, /Publish Tide note\?/);
    assert.match(made.result, /\/published\/tide-note\//);
    assert.equal(made.result.includes("super-secret-token"), false);
    const html = fs.readFileSync(path.join(dir, "published", "tide-note", "index.html"), "utf8");
    assert.match(html, /AI-made by Pip/);
    assert.match(html, /The tide is in/);
    const row = db.listRequests().find((item) => item.title === "Publish Tide note?");
    assert.ok(row);
    if (!row) return;
    assert.equal(row.kind, "publish");
    assert.equal(row.status, "waiting");
    assert.match(row.body, /Preview: \/published\/tide-note\//);
    assert.equal(db.projectById(row.target)?.status, "draft");
    assert.equal(db.projectById(row.target)?.publicUrl, null);
    const draft = creations.libraryView().items.find((item) => item.title === "Tide note");
    assert.equal(draft?.status, "finished");
    assert.equal(draft?.publicUrl, null);

    const event = requests.settleRequest(row.id, "approved", 3, "Yes, go ahead");
    assert.equal(event?.kind, "request_decided");
    const live = db.projectById(row.target);
    assert.equal(live?.status, "published");
    assert.equal(live?.publicUrl, "https://tide-note.example/");
    const shown = creations.libraryView().items.find((item) => item.title === "Tide note");
    assert.equal(shown?.status, "published");
    assert.equal(shown?.publicUrl, "https://tide-note.example/");
    const section = digest.withPublished({ built: [], learnt: [], made: [], wants: [] }, dayFromTick(3));
    assert.equal(section.made[0]?.text, "Published “Tide note”.");
    assert.equal(section.made[0]?.url, "https://tide-note.example/");
    assert.equal(JSON.stringify(section).includes("super-secret-token"), false);

    const art = await tools.executeTool(
      "create_project",
      {
        type: "art",
        name: "Red square",
        files: { "square.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"></svg>` },
      },
      4,
      flags,
    );
    assert.match(art.result, /Publish Red square\?/);
    const artHtml = fs.readFileSync(path.join(dir, "published", "red-square", "index.html"), "utf8");
    assert.match(artHtml, /AI-made by Pip/);
    assert.match(artHtml, /square\.svg/);
    const artRequest = db.listRequests().find((item) => item.title === "Publish Red square?");
    assert.ok(artRequest);
    if (!artRequest) return;
    requests.settleRequest(artRequest.id, "denied", 4, "Not now");
    assert.equal(db.projectById(artRequest.target)?.status, "denied");
    assert.equal(db.projectById(artRequest.target)?.publicUrl, null);

    deploy.setDeployRunner(() => {
      throw new deploy.DeployFailed("Publishing is not configured.");
    });
    const quiet = await tools.executeTool(
      "create_project",
      { type: "site", name: "Quiet page", files: { "index.html": page } },
      5,
      flags,
    );
    assert.match(quiet.result, /Publish Quiet page\?/);
    const waiting = db.listRequests().find((item) => item.title === "Publish Quiet page?");
    assert.ok(waiting);
    if (!waiting) return;
    assert.throws(
      () => requests.settleRequest(waiting.id, "approved", 5, ""),
      (error: unknown) => error instanceof deploy.DeployFailed,
    );
    assert.equal(db.listRequests().find((item) => item.id === waiting.id)?.status, "waiting");
    assert.equal(db.projectById(waiting.target)?.status, "draft");
    assert.equal(db.projectById(waiting.target)?.publicUrl, null);
  } finally {
    deploy.setDeployRunner(null);
    delete process.env.VERCEL_TOKEN;
    delete process.env.DAILY_REQUEST_CAP;
    loadRuntimeConfig();
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.DATA_DIR;
  }
});
