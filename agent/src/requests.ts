import { randomUUID } from "node:crypto";
import { placeByQuery, type RequestRow, type WorldEvent } from "@pips/shared";
import { approveBlueprint } from "./blueprints.js";
import { ownerDate } from "./clock.js";
import { DeployFailed, holdDraft, releaseDraft } from "./deploy.js";
import { budgetMonth, cents, commitApproved, commitSpent, ledgerView, money, overBudget } from "./budget.js";
import {
  clearRequestReply,
  decideRequest,
  fulfillPurchase,
  listRequests,
  logTickContext,
  makeEvent,
  patchRequest,
  saveEvents,
  setRequestReply,
} from "./db.js";
import { nearDuplicate } from "./duplicates.js";
import { broadcast } from "./hub.js";
import { digestLink, notifyOwner } from "./notify.js";
import { landView, saveClaim } from "./landStore.js";
import { runtimeConfig } from "./runtimeConfig.js";

let activateMechanic: (target: string, tick: number) => string = () => "That mechanic could not be found.";

export function setMechanicApproval(fn: (target: string, tick: number) => string): void {
  activateMechanic = fn;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export type RequestKind = "expansion" | "claim" | "mechanic" | "blueprint" | "publish" | "request" | "problem";

export function ageOf(iso: string, now = Date.now()): string {
  const ms = Math.max(0, now - Date.parse(iso));
  const hours = Math.floor(ms / HOUR);
  if (hours < 1) return "under an hour";
  if (hours < 48) return hours === 1 ? "1 hour" : `${hours} hours`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

function publishRequests(): void {
  broadcast({ type: "requests", requests: listRequests(), budget: ledgerView() });
}

function filedToday(now = new Date()): number {
  const day = ownerDate(now);
  return listRequests().filter((row) => ownerDate(new Date(row.createdAt)) === day).length;
}

function waitingRows(): RequestRow[] {
  return listRequests().filter((row) => row.status === "waiting");
}

function publish(event: WorldEvent): void {
  saveEvents([event]);
  broadcast({ type: "event", event });
  publishRequests();
}

export function fileRequest(input: {
  tick: number;
  title: string;
  body: string;
  kind: RequestKind;
  blocks?: string;
  whileWaiting?: string;
  target?: string;
  estimatedCost?: number;
  link?: string;
}): { ok: true; id: string; result: string } | { ok: false; result: string } {
  const title = input.title.trim().slice(0, 120);
  const body = input.body.trim().slice(0, 2000);
  if (!title) return { ok: false, result: "A title is needed." };
  if (!body) return { ok: false, result: "Say what you want considered." };
  const waiting = waitingRows();
  const same = waiting.find(
    (row) => nearDuplicate(row.title, title) || nearDuplicate(row.body, body) || nearDuplicate(row.title, body),
  );
  if (same) {
    return {
      ok: false,
      result: `Request ${same.id} is already waiting (${ageOf(same.createdAt)}): ${same.title}. ${same.body}`,
    };
  }
  const caps = runtimeConfig();
  if (waiting.length >= caps.pendingRequestCap) {
    return { ok: false, result: `${caps.pendingRequestCap} requests are already waiting. This one was not sent.` };
  }
  if (filedToday() >= caps.dailyRequestCap) {
    return { ok: false, result: `${caps.dailyRequestCap} requests were already filed today. This one was not sent.` };
  }
  const estimatedCost = input.estimatedCost ?? 0;
  const link = (input.link ?? "").trim().slice(0, 300);
  const flagged = overBudget(estimatedCost);
  const event = makeEvent<Extract<WorldEvent, { kind: "request" }>>(
    "request",
    {
      requestId: randomUUID(),
      title,
      body,
      kind: input.kind,
      blocks: (input.blocks ?? "").trim().slice(0, 300),
      whileWaiting: (input.whileWaiting ?? "").trim().slice(0, 300),
      target: (input.target ?? "").trim().slice(0, 120),
      estimatedCost,
      link,
      flagged,
      budgetMonth: budgetMonth(),
    },
    input.tick,
  );
  publish(event);
  const costLine = cents(estimatedCost) > 0 ? ` Estimated cost ${money(estimatedCost)}.` : "";
  const flagLine = flagged ? " It is over the remaining budget, so it is flagged." : "";
  return {
    ok: true,
    id: event.payload.requestId,
    result: `Filed for the owner: ${title}.${costLine} Remaining budget ${money(ledgerView().remaining)}.${flagLine}`,
  };
}

function effectFor(row: RequestRow, decision: "approved" | "denied" | "expired", tick: number): string {
  if (decision === "expired") return "No answer. Carry on without it.";
  if (row.kind === "claim") return "The island is already open to build. This claim changes nothing.";
  if (row.kind === "expansion") {
    const place = placeByQuery(row.target);
    if (!place) return decision === "approved" ? "The site is open to build." : "The site was not granted.";
    saveClaim({
      placeId: place.id,
      status: decision === "approved" ? "approved" : "denied",
      x: place.x,
      z: place.z,
      radius: 18,
      requestId: row.id,
    });
    broadcast({ type: "land", land: landView() });
    if (decision === "denied") return `${place.name} stays as it is.`;
    return `${place.name} is open as a building site.`;
  }
  if (row.kind === "blueprint") {
    const [name, versionText] = row.target.split("@");
    const version = Number(versionText);
    if (decision === "approved" && name && Number.isInteger(version)) {
      const error = approveBlueprint(name, version, tick);
      return error ? error : `${name} version ${version} is live.`;
    }
    return "That version stays off the live village.";
  }
  if (row.kind === "publish") {
    if (decision === "approved" && row.target) {
      const released = releaseDraft(row.target, tick);
      if (!released.ok) throw new DeployFailed(released.error);
      return released.effect;
    }
    if (decision === "denied" && row.target) holdDraft(row.target);
    return "It stays a draft.";
  }
  if (row.kind === "mechanic") {
    if (decision !== "approved") return "It stays a draft.";
    return activateMechanic(row.target, tick);
  }
  if (decision === "approved") return "The owner agreed. Nothing else in the village was changed.";
  return "The owner said no. Nothing in the village was changed.";
}

export function settleRequest(
  requestId: string,
  decision: "approved" | "denied",
  tick: number,
  note = "",
): WorldEvent | null {
  const row = listRequests().find((item) => item.id === requestId);
  if (!row || row.status !== "waiting") return null;
  if (decision === "approved" && cents(row.estimatedCost) > 0) {
    const effect = "Marked owner to purchase. The owner will buy this. Pip has no payment details.";
    const event = decideRequest(requestId, "owner_to_purchase", tick, { note, effect });
    if (event) {
      commitApproved(row.budgetMonth, row.estimatedCost);
      publishRequests();
    }
    return event;
  }
  const effect = effectFor(row, decision, tick);
  const event = decideRequest(requestId, decision, tick, { note, effect });
  if (event) publishRequests();
  return event;
}

export function sweepRequests(tick: number, now = Date.now()): void {
  let changed = false;
  for (const row of waitingRows()) {
    const age = now - Date.parse(row.createdAt);
    if (age >= 14 * DAY) {
      const effect = effectFor(row, "expired", tick);
      decideRequest(row.id, "expired", tick, { note: "", effect });
      changed = true;
      continue;
    }
    if (age < DAY) continue;
    const sinceReminder = row.remindedAt ? now - Date.parse(row.remindedAt) : DAY * 4;
    if (row.remindedAt && sinceReminder < 3 * DAY) continue;
    patchRequest(row.id, { remindedAt: new Date(now).toISOString() });
    changed = true;
    console.log(`Inbox reminder: ${row.title} has been waiting ${ageOf(row.createdAt, now)}.`);
    void notifyOwner("request", {
      title: "A request is still waiting",
      body: `${row.title} has been waiting ${ageOf(row.createdAt, now)}.`,
      url: digestLink(),
    });
  }
  if (changed) publishRequests();
}

export function replyToRequest(id: string, note: string): string | null {
  const text = note.trim().slice(0, 200);
  if (!text) return "A note is needed.";
  if (!setRequestReply(id, text)) return "That request is no longer waiting.";
  publishRequests();
  return null;
}

export function completePurchase(id: string, tick: number): WorldEvent | null {
  const row = listRequests().find((item) => item.id === id);
  if (!row || row.status !== "owner_to_purchase") return null;
  const effect = "The owner bought it and marked it done.";
  if (!fulfillPurchase(id, effect)) return null;
  commitSpent(row.budgetMonth, row.estimatedCost);
  const event = makeEvent<Extract<WorldEvent, { kind: "request_decided" }>>(
    "request_decided",
    {
      requestId: id,
      decision: "purchased",
      title: row.title,
      note: row.ownerNote,
      effect,
    },
    tick,
  );
  saveEvents([event]);
  publishRequests();
  return event;
}

function decisionLabel(status: string): string {
  if (status === "owner_to_purchase") return "owner to purchase";
  if (status === "purchased") return "purchased";
  return status;
}

export function takeAnswers(tick: number): { text: string; ids: string[] } {
  const rows = listRequests().filter(
    (row) => row.decidedAt && !row.deliveredAt && row.status !== "waiting",
  );
  const replies = listRequests().filter((row) => row.status === "waiting" && row.replyPending);
  const ids = rows.map((row) => row.id);
  logTickContext(tick, ids);
  if (rows.length === 0 && replies.length === 0) return { text: "", ids: [] };
  if (rows.length > 0) {
    console.log(
      `Tick ${tick} delivered ${rows.length} decision(s): ${rows.map((row) => `${row.status} “${row.title}”`).join("; ")}.`,
    );
  }
  const now = new Date().toISOString();
  const lines = rows.map((row) => {
    patchRequest(row.id, { deliveredAt: now });
    const note = row.ownerNote.trim() || "none";
    const effect = row.effect.trim() || "nothing else changed";
    return `- ${row.id}: You asked “${row.title}”. Decision: ${decisionLabel(row.status)}. Note: ${note}. What changed: ${effect}. Call acknowledge_decision once, with your own plan.`;
  });
  const replyLines = replies.map((row) => {
    clearRequestReply(row.id);
    const note = row.replyNote.trim() || "none";
    return `- ${row.id}: You asked “${row.title}”. The owner replied, and this request is still waiting. Note: ${note}.`;
  });
  const parts: string[] = [];
  if (lines.length > 0) {
    parts.push(["Answers to your requests:", ...lines, "Each decision is told once. Do not ask again."].join("\n"));
  }
  if (replyLines.length > 0) {
    parts.push(["Notes from the owner:", ...replyLines, "These requests are still waiting. Carry on, and do not re-ask."].join("\n"));
  }
  publishRequests();
  return { text: parts.join("\n\n"), ids };
}

export function finishAcknowledgements(ids: string[]): void {
  if (ids.length === 0) return;
  const now = new Date().toISOString();
  for (const id of ids) {
    const row = listRequests().find((item) => item.id === id);
    if (!row || row.acknowledgedAt) continue;
    patchRequest(id, { acknowledgedAt: now });
  }
  publishRequests();
}

export function acknowledgeDecision(id: string, plan: string): string {
  const row = listRequests().find((item) => item.id === id);
  if (!row) return "No request with that id.";
  if (row.status === "waiting") return "That request is still waiting. Carry on with other work.";
  if (row.acknowledgedAt) return `Already acknowledged ${row.id}.`;
  const text = plan.trim();
  if (!text) return "A plan is needed.";
  patchRequest(id, { acknowledgedAt: new Date().toISOString(), deliveredAt: row.deliveredAt ?? new Date().toISOString() });
  publishRequests();
  return `Acknowledged ${row.id}.`;
}

export function myRequestsText(): string {
  const rows = listRequests().slice(0, 12);
  if (rows.length === 0) return "You have no requests.";
  return rows
    .map((row) => {
      const age = ageOf(row.createdAt);
      const cost = cents(row.estimatedCost) > 0 ? ` Cost ${money(row.estimatedCost)}.` : "";
      const flag = row.flagged ? " Flagged: over the remaining budget." : "";
      if (row.status === "waiting") {
        const reply = row.replyNote.trim() ? ` Owner note: ${row.replyNote.trim()}.` : "";
        return `- ${row.id} waiting ${age}: ${row.title}.${cost}${flag}${reply}`;
      }
      const note = row.ownerNote.trim() ? ` Note: ${row.ownerNote.trim()}` : "";
      const effect = row.effect.trim() ? ` What changed: ${row.effect.trim()}` : "";
      return `- ${row.id} ${decisionLabel(row.status)} (filed ${age} ago): ${row.title}.${cost}${note}${effect}`;
    })
    .join("\n");
}

export function waitingSection(): string {
  const rows = waitingRows();
  if (rows.length === 0) return "";
  const lines = rows.map((row) => {
    const meanwhile = row.whileWaiting.trim() ? ` Meanwhile you wrote: ${row.whileWaiting.trim()}` : "";
    const blocked = row.blocks.trim() ? ` Work that depends on it stays parked: ${row.blocks.trim()}` : "";
    return `- ${row.id} ${row.title}, waiting ${ageOf(row.createdAt)}.${blocked}${meanwhile}`;
  });
  return [
    "Waiting on me:",
    ...lines,
    "Waiting is not an activity. Carry on with other work. Do not re-ask or restate a pending request unless something new has happened. I will answer in my own time.",
  ].join("\n");
}

export function isParked(label: string): boolean {
  const needle = label.trim().toLowerCase();
  if (needle.length < 4) return false;
  return waitingRows().some((row) => {
    const blocks = row.blocks.trim().toLowerCase();
    if (blocks.length < 4) return false;
    return blocks.includes(needle) || needle.includes(blocks);
  });
}

export function hasWaiting(): boolean {
  return waitingRows().length > 0;
}
