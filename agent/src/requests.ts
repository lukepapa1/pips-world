import { randomUUID } from "node:crypto";
import { placeByQuery, type RequestRow, type WorldEvent } from "@pips/shared";
import { approveBlueprint } from "./blueprints.js";
import { ownerDate } from "./clock.js";
import { DeployFailed, holdDraft, releaseDraft } from "./deploy.js";
import {
  decideRequest,
  listRequests,
  logTickContext,
  makeEvent,
  patchRequest,
  saveEvents,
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
  broadcast({ type: "requests", requests: listRequests() });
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
    },
    input.tick,
  );
  publish(event);
  return { ok: true, id: event.payload.requestId, result: `Filed for the owner: ${title}.` };
}

function effectFor(row: RequestRow, decision: "approved" | "denied" | "expired", tick: number): string {
  if (decision === "expired") return "No answer. Carry on without it.";
  if (row.kind === "claim" || row.kind === "expansion") {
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

export function takeAnswers(tick: number): { text: string; ids: string[] } {
  const rows = listRequests().filter(
    (row) => row.decidedAt && !row.deliveredAt && row.status !== "waiting",
  );
  const ids = rows.map((row) => row.id);
  logTickContext(tick, ids);
  if (rows.length === 0) return { text: "", ids: [] };
  console.log(
    `Tick ${tick} delivered ${rows.length} decision(s): ${rows.map((row) => `${row.status} “${row.title}”`).join("; ")}.`,
  );
  const now = new Date().toISOString();
  const lines = rows.map((row) => {
    patchRequest(row.id, { deliveredAt: now });
    const note = row.ownerNote.trim() || "none";
    const effect = row.effect.trim() || "nothing else changed";
    return `- ${row.id}: You asked “${row.title}”. Decision: ${row.status}. Note: ${note}. What changed: ${effect}. Call acknowledge_decision once, with your own plan.`;
  });
  publishRequests();
  return {
    text: ["Answers to your requests:", ...lines, "Each decision is told once. Do not ask again."].join("\n"),
    ids,
  };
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
      if (row.status === "waiting") return `- ${row.id} waiting ${age}: ${row.title}`;
      const note = row.ownerNote.trim() ? ` Note: ${row.ownerNote.trim()}` : "";
      const effect = row.effect.trim() ? ` What changed: ${row.effect.trim()}` : "";
      return `- ${row.id} ${row.status} (filed ${age} ago): ${row.title}.${note}${effect}`;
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
