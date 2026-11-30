import assert from "node:assert/strict";
import test from "node:test";
import type { RequestRow, WorldEvent } from "@pips/shared";
import { eventClass, eventLabel, eventText } from "./describe";
import { inboxMarkup } from "./inboxPanel";
import type { ClientState } from "./state";

function request(partial: Pick<RequestRow, "title" | "body" | "status" | "target" | "kind">): RequestRow {
  return {
    id: "req-1",
    createdAt: "2026-11-30T00:00:00.000Z",
    decidedAt: partial.status === "waiting" ? null : "2026-11-30T01:00:00.000Z",
    ownerNote: "",
    deliveredAt: null,
    acknowledgedAt: null,
    effect: "",
    blocks: "",
    whileWaiting: "",
    remindedAt: null,
    estimatedCost: 0,
    link: "",
    flagged: false,
    replyNote: "",
    replyPending: false,
    budgetMonth: "",
    ...partial,
  };
}

function state(requests: RequestRow[]): ClientState {
  return {
    connected: true,
    requests,
    blueprints: [],
    digests: [],
  } as unknown as ClientState;
}

test("the mailbox shows the staging picture and a one-tap rollback", () => {
  const waiting = inboxMarkup(
    state([
      request({
        title: "Add vegetable garden to the village?",
        body: "Resources made: 3 Seed.",
        status: "waiting",
        target: "vegetable_garden@1",
        kind: "mechanic",
      }),
    ]),
    true,
  );
  assert.match(waiting, /Workshop/);
  assert.match(waiting, /Add vegetable garden to the village\?/);
  assert.match(waiting, /workshop-shot/);
  assert.match(waiting, /\/api\/workshop-shot\?name=vegetable_garden&version=1/);
  assert.doesNotMatch(waiting, /data-rollback-mechanic/);

  const approved = inboxMarkup(
    state([
      request({
        title: "Add vegetable garden to the village?",
        body: "Resources made: 3 Seed.",
        status: "approved",
        target: "vegetable_garden@2",
        kind: "mechanic",
      }),
    ]),
    true,
  );
  assert.match(approved, /data-rollback-mechanic="vegetable_garden"/);
  assert.match(approved, /data-version="1"/);
  assert.match(approved, /Roll back to version 1/);
});

test("workshop events use the Workshop chip", () => {
  const event: WorldEvent = {
    id: "evt-1",
    tick: 1,
    day: 1,
    createdAt: "2026-11-30T00:00:00.000Z",
    kind: "workshop",
    payload: {
      action: "approve",
      name: "vegetable_garden",
      version: 2,
      summary: "Added vegetable garden to the village.",
      rollbackVersion: 1,
    },
  };
  assert.equal(eventLabel(event), "Workshop");
  assert.equal(eventClass(event), "workshop");
  assert.equal(eventText(event), "Added vegetable garden to the village.");
});
