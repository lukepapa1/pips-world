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
  estimatedCost: 0,
  link: "",
  flagged: false,
  replyNote: "",
  replyPending: false,
  budgetMonth: "",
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
  assert.match(html, /Reply/);
  assert.match(html, /Today's cost/);
});

test("a purchase shows the cost, the flag, and the buy step", () => {
  const html = inboxMarkup(
    {
      requests: [
        {
          ...waiting,
          id: "bell",
          title: "A brass bell",
          body: "For the gate.",
          kind: "request",
          remindedAt: null,
          estimatedCost: 12,
          link: "https://example.com/bell",
          flagged: true,
          status: "waiting",
        },
        {
          ...waiting,
          id: "kettle",
          title: "A blue kettle",
          body: "For tea.",
          kind: "request",
          remindedAt: null,
          estimatedCost: 8,
          status: "owner_to_purchase",
          effect: "Marked owner to purchase. The owner will buy this. Pip has no payment details.",
        },
      ],
      blueprints: [],
      digests: [],
      budget: { month: "2026-11", budget: 20, approved: 8, spent: 0, remaining: 12 },
    } as never,
    true,
  );
  assert.match(html, /Estimated cost \$12\.00/);
  assert.match(html, /Over the remaining budget/);
  assert.match(html, /You buy this yourself/);
  assert.match(html, /https:\/\/example\.com\/bell/);
  assert.match(html, /I bought this/);
  assert.match(html, /Owner to purchase/);
  assert.match(html, /Set aside \$20\.00/);
  assert.match(html, /Remaining \$12\.00/);
});
