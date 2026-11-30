import assert from "node:assert/strict";
import test from "node:test";
import type { CreationView } from "@pips/shared";
import { creationsMarkup } from "./creationsPanel";

const filters = { type: "", season: "", status: "", starred: false };

function item(publicUrl: string | null): CreationView {
  return {
    id: "abc12345",
    type: "site",
    title: "Tide note",
    description: "",
    pipNotes: "",
    status: publicUrl ? "published" : "finished",
    season: "spring",
    createdAt: "2026-11-30T00:00:00.000Z",
    updatedAt: "2026-11-30T00:00:00.000Z",
    favourite: false,
    archived: false,
    inspiredBy: "",
    diaryIds: [],
    domains: [],
    versions: [],
    publicUrl,
  };
}

test("a published creation shows a badge and a public link", () => {
  const library = {
    items: [item("https://tide-note.example/")],
    usedBytes: 1,
    budgetBytes: 100,
    maxCreationBytes: 10,
    publicEnabled: false,
  };
  const card = creationsMarkup({ creations: library, diary: [] } as never, filters, null);
  assert.match(card, /class="published-badge"/);
  assert.match(card, />Published</);
  const detail = creationsMarkup({ creations: library, diary: [] } as never, filters, "abc12345");
  assert.match(detail, /href="https:\/\/tide-note.example\/"/);
  assert.match(detail, /Open public page/);
  const draft = creationsMarkup(
    { creations: { ...library, items: [item(null)] }, diary: [] } as never,
    filters,
    "abc12345",
  );
  assert.equal(draft.includes("published-badge"), false);
  assert.equal(draft.includes("Open public page"), false);
});
