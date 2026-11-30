import assert from "node:assert/strict";
import test from "node:test";
import type { RequestRow } from "@pips/shared";
import { inboxMarkup } from "./inboxPanel";

const waiting: RequestRow = {
  id: "req-1",
  title: "A small bell",
  body: "A bell by the gate.",
  status: "waiting",
  createdAt: "2026-11-29T00:00:00.000Z",
  decidedAt: null,
  ownerNote: "",
  deliveredAt: null,
  acknowledgedAt: null,
  effect: "",
  kind: "mechanic",
  blocks: "",
  whileWaiting: "",
  target: "",
  remindedAt: "2026-11-29T01:00:00.000Z",
};

const decided: RequestRow = {
  ...waiting,
  id: "req-2",
  title: "A public page",
  status: "denied",
  decidedAt: "2026-11-29T02:00:00.000Z",
  ownerNote: "Not that, try something else",
  deliveredAt: "2026-11-29T03:00:00.000Z",
  acknowledgedAt: "2026-11-29T03:00:00.000Z",
  effect: "It stays in the library.",
  remindedAt: null,
};

test("a publish request links its preview", () => {
  const html = inboxMarkup(
    {
      requests: [
        {
          ...waiting,
          id: "pub-1",
          kind: "publish",
          title: "Publish Tide note?",
          body: "A site called Tide note is ready to go out.\nPreview: /published/tide-note/",
          remindedAt: null,
        },
      ],
      blueprints: [],
      digests: [],
    } as never,
    true,
  );
  assert.match(html, />Publish</);
  assert.match(html, /href="\/published\/tide-note\/"/);
  assert.match(html, /Approve/);
});

test("the inbox shows decisions, notes, and receipts", () => {
  const html = inboxMarkup({ requests: [waiting, decided], blueprints: [], digests: [] } as never, true);
  assert.match(html, /Approve/);
  assert.match(html, /Deny/);
  assert.match(html, /Yes, go ahead/);
  assert.match(html, /Not now/);
  assert.match(html, /Not that, try something else/);
  assert.match(html, /Sent/);
  assert.match(html, /Seen by Pip/);
  assert.match(html, /Acknowledged/);
  assert.match(html, /One reminder is enough/);
});
