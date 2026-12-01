import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("chat keeps studies and earlier talks, and does not tell him to plead ignorance", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pips-chat-"));
  process.env.DATA_DIR = dir;
  const db = await import("./db.js");
  const growth = await import("./growth.js");
  const chat = await import("./chat.js");
  db.openDatabase();
  try {
    const opened = growth.startStudy("southern sundials", "I want to read the sun from the island.", 4);
    assert.match(opened.result, /is open/);
    db.insertChatSummary("session-1", "The friend asked about the lake and Pip said he had walked there.");
    const context = chat.chatContext();
    assert.match(context, /southern sundials/);
    assert.match(context, /walked there/);
    assert.match(chat.chatInstructions, /conversation/);
    assert.doesNotMatch(chat.chatInstructions, /do not know/);
    assert.equal(db.recentChatSummaries(8).length, 1);
  } finally {
    db.closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
