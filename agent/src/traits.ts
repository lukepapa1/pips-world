import { randomUUID } from "node:crypto";
import {
  VITALS,
  calendarDays,
  checkInText,
  floorBucket,
  journeyMoments,
  moodColor,
  moodPictogram,
  observePersonality,
  personalityNotes,
  reportsDiffer,
  rollVitals,
  signatureHabits,
  smoothPersonality,
  whysFrom,
  type Evidence,
  type EvidenceKind,
  type PersonalityScores,
  type SelfMark,
  type TraitReason,
  type TraitsFace,
  type TraitsView,
  type VitalStep,
} from "@pips/shared";
import { readClockConfig } from "./clock.js";
import { getSetting, setSetting, sqlite } from "./db.js";
import { runtimeConfig } from "./runtimeConfig.js";
import { traitsConfig } from "./traitsConfig.js";

type PersonalityRow = {
  id: string;
  created_at: string;
  scores: PersonalityScores;
  notes: string;
  habits: string;
};

let timer: ReturnType<typeof setTimeout> | null = null;

function clip(text: string, max: number): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function asRecord(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw) as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function gatherEvidence(sinceIso: string): { evidence: Evidence[]; marks: SelfMark[] } {
  const db = sqlite();
  const evidence: Evidence[] = [];
  const events = db
    .prepare(`SELECT id, kind, created_at, payload FROM events WHERE created_at >= ? ORDER BY created_at ASC`)
    .all(sinceIso) as Array<{ id: string; kind: string; created_at: string; payload: string }>;
  for (const row of events) {
    const payload = asRecord(row.payload);
    const item = eventEvidence(row.id, row.kind, row.created_at, payload);
    if (item) evidence.push(item);
  }
  const notes = db
    .prepare(`SELECT id, topic, created_at FROM notes WHERE created_at >= ? ORDER BY created_at ASC`)
    .all(sinceIso) as Array<{ id: string; topic: string; created_at: string }>;
  for (const note of notes) {
    evidence.push({
      id: `note:${note.id}`,
      at: note.created_at,
      kind: "note",
      text: `Noted ${clip(note.topic, 60)}`,
      key: `note:${note.topic.toLowerCase()}`,
    });
  }
  const tools = db
    .prepare(
      `SELECT id, created_at, tool, error, arguments_parsed FROM tool_calls WHERE created_at >= ? ORDER BY created_at ASC`,
    )
    .all(sinceIso) as Array<{ id: string; created_at: string; tool: string; error: string | null; arguments_parsed: string }>;
  for (const call of tools) {
    if (call.tool === "check_in") continue;
    const args = asRecord(call.arguments_parsed);
    const topic = typeof args.topic === "string" ? args.topic : "";
    if (call.error) {
      evidence.push({
        id: `fail:${call.id}`,
        at: call.created_at,
        kind: "tool_fail",
        text: `${call.tool} failed`,
        key: "",
      });
      continue;
    }
    const mapped = toolEvidence(call.id, call.tool, call.created_at, topic);
    if (mapped) evidence.push(mapped);
    if (call.tool !== "check_in") {
      evidence.push({
        id: `ok:${call.id}`,
        at: call.created_at,
        kind: "tool_ok",
        text: `${call.tool} worked`,
        key: "",
      });
    }
  }
  const diaries = db
    .prepare(
      `SELECT id, body, created_at, mood_word, happiness, curiosity, energy FROM diary
       WHERE created_at >= ? AND hidden = 0 ORDER BY created_at ASC`,
    )
    .all(sinceIso) as Array<{
    id: string;
    body: string;
    created_at: string;
    mood_word: string | null;
    happiness: number | null;
    curiosity: number | null;
    energy: number | null;
  }>;
  const marks: SelfMark[] = diaries.map((row) => ({
    at: row.created_at,
    moodWord: row.mood_word,
    happiness: row.happiness,
    curiosity: row.curiosity,
    energy: row.energy,
    sentence: clip(row.body, 280),
  }));
  return { evidence, marks };
}

function toolEvidence(id: string, tool: string, at: string, topic: string): Evidence | null {
  const key = topic ? `study:${topic.toLowerCase()}` : "";
  if (tool === "start_study") {
    return { id: `study:${id}`, at, kind: "study_start", text: topic ? `Started a study of ${clip(topic, 60)}` : "Started a study", key };
  }
  if (tool === "continue_study") {
    return { id: `study:${id}`, at, kind: "study_continue", text: topic ? `Continued ${clip(topic, 60)}` : "Continued a study", key };
  }
  if (tool === "end_study") {
    return { id: `study:${id}`, at, kind: "study_end", text: topic ? `Closed the study of ${clip(topic, 60)}` : "Closed a study", key };
  }
  if (tool === "update_identity" || tool === "update_interests") {
    return { id: `reflect:${id}`, at, kind: "reflect", text: tool === "update_identity" ? "Rewrote his identity note" : "Rewrote his interests", key: tool };
  }
  return null;
}

function eventEvidence(id: string, kind: string, at: string, payload: Record<string, unknown>): Evidence | null {
  const text = (value: string, key = ""): Evidence => ({ id, at, kind: kind as EvidenceKind, text: value, key });
  if (kind === "browse") {
    const tool = payload.tool;
    const url = typeof payload.url === "string" ? payload.url : "";
    const query = typeof payload.query === "string" ? payload.query : "";
    if (tool === "web_search") {
      return { id, at, kind: "search", text: query ? `Searched for ${clip(query, 80)}` : "Searched the web", key: `search:${query.toLowerCase()}` };
    }
    if (tool === "view_image") {
      return { id, at, kind: "view", text: "Looked at an image", key: `view:${url}` };
    }
    const host = hostOf(url);
    return { id, at, kind: "read", text: host ? `Read ${host}` : "Read a page", key: `read:${url}` };
  }
  if (kind === "build") {
    const action = payload.action === "remove" ? "Removed" : payload.action === "move" ? "Moved" : "Built";
    const type = typeof payload.type === "string" ? payload.type.replace(/_/g, " ") : "something";
    return { id, at, kind: "build", text: `${action} ${type}`, key: `build:${String(payload.objectId ?? id)}` };
  }
  if (kind === "move") {
    const place = typeof payload.to === "string" ? payload.to : "somewhere";
    return { id, at, kind: "move", text: `Walked to the ${place}`, key: `move:${place}` };
  }
  if (kind === "chat") return text("Chatted", `chat:${String(payload.sessionId ?? "")}`);
  if (kind === "diary") return { id, at, kind: "diary", text: "Wrote a diary note", key: `diary:${id}` };
  if (kind === "journal") return { id, at, kind: "journal", text: "Wrote a journal entry", key: `journal:${id}` };
  if (kind === "creation_started" || kind === "creation_updated" || kind === "creation_finished") {
    const title = typeof payload.title === "string" && payload.title ? clip(payload.title, 60) : "";
    const label = kind === "creation_finished" ? "Finished" : kind === "creation_updated" ? "Worked on" : "Started";
    const evidenceKind = kind === "creation_finished" ? "creation_finished" : "creation";
    return {
      id,
      at,
      kind: evidenceKind,
      text: title ? `${label} ${title}` : `${label} a creation`,
      key: `creation:${String(payload.creationId ?? id)}`,
    };
  }
  if (kind === "blueprint") return { id, at, kind: "blueprint", text: "Worked on a blueprint", key: `blueprint:${String(payload.name ?? id)}` };
  if (kind === "plot") {
    const name = typeof payload.name === "string" && payload.name ? payload.name : "a place";
    const action = payload.action === "unlocked" ? `Unlocked ${name}` : `Explored ${name}`;
    return { id, at, kind: "explore", text: action, key: `plot:${String(payload.plotId ?? id)}` };
  }
  return null;
}

function latestSelf(marks: SelfMark[]): SelfMark | null {
  if (marks.length === 0) return null;
  return marks[marks.length - 1] ?? null;
}

type StoredReading = {
  at: string;
  scores: VitalStep["scores"];
  reasons: VitalStep["reasons"];
};

function insertReadings(steps: VitalStep[]): number {
  if (steps.length === 0) return 0;
  const db = sqlite();
  const insert = db.prepare(
    `INSERT INTO traits_history (
       id, created_at, mood, happiness, energy, curiosity, focus, confidence, connection, inspiration, reasons
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(created_at) DO UPDATE SET
       mood = excluded.mood,
       happiness = excluded.happiness,
       energy = excluded.energy,
       curiosity = excluded.curiosity,
       focus = excluded.focus,
       confidence = excluded.confidence,
       connection = excluded.connection,
       inspiration = excluded.inspiration,
       reasons = excluded.reasons`,
  );
  const tx = db.transaction((rows: VitalStep[]) => {
    for (const step of rows) {
      const scores = step.scores;
      insert.run(
        randomUUID(),
        step.at,
        scores.mood,
        scores.happiness,
        scores.energy,
        scores.curiosity,
        scores.focus,
        scores.confidence,
        scores.connection,
        scores.inspiration,
        JSON.stringify(step.reasons),
      );
    }
  });
  tx(steps);
  return steps.length;
}

export function catchUpTraits(now = new Date()): number {
  const config = traitsConfig();
  const clock = readClockConfig();
  const db = sqlite();
  const latest = db.prepare(`SELECT created_at FROM traits_history ORDER BY created_at DESC LIMIT 1`).get() as
    | { created_at: string }
    | undefined;
  const end = floorBucket(now.getTime(), clock.zone, config.intervalMinutes);
  const backfill = config.backfillDays * 24 * 60 * 60 * 1000;
  const replay = config.replayDays * 24 * 60 * 60 * 1000;
  const from = latest ? Date.parse(latest.created_at) + config.intervalMinutes * 60 * 1000 : end - backfill;
  if (from > end) return 0;
  const { evidence, marks } = gatherEvidence(new Date(Math.min(from, end) - replay).toISOString());
  const awake = runtimeConfig();
  const steps = rollVitals({
    evidence,
    marks,
    fromMs: Math.min(from, end) - replay,
    toMs: end,
    zone: clock.zone,
    awakeStart: awake.awakeStart,
    awakeEnd: awake.awakeEnd,
    config,
  });
  const fresh = steps.filter((step) => Date.parse(step.at) >= from);
  const count = insertReadings(fresh);
  if (count > 0) console.log(`Traits history stored ${count} reading${count === 1 ? "" : "s"}.`);
  return count;
}

function loadHistory(sinceIso: string): StoredReading[] {
  const rows = sqlite()
    .prepare(
      `SELECT created_at, mood, happiness, energy, curiosity, focus, confidence, connection, inspiration, reasons
       FROM traits_history WHERE created_at >= ? ORDER BY created_at ASC`,
    )
    .all(sinceIso) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    at: String(row.created_at),
    scores: {
      mood: Number(row.mood),
      happiness: Number(row.happiness),
      energy: Number(row.energy),
      curiosity: Number(row.curiosity),
      focus: Number(row.focus),
      confidence: Number(row.confidence),
      connection: Number(row.connection),
      inspiration: Number(row.inspiration),
    },
    reasons: parseReasons(row.reasons),
  }));
}

function parseReasons(raw: unknown): VitalStep["reasons"] {
  const empty = {
    mood: [],
    happiness: [],
    energy: [],
    curiosity: [],
    focus: [],
    confidence: [],
    connection: [],
    inspiration: [],
  } as VitalStep["reasons"];
  if (typeof raw !== "string") return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<VitalStep["reasons"]>;
    for (const name of VITALS) {
      const list = parsed[name];
      empty[name] = Array.isArray(list) ? list.filter(isReason) : [];
    }
  } catch {
    return empty;
  }
  return empty;
}

function isReason(value: unknown): value is TraitReason {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<TraitReason>;
  return typeof row.at === "string" && typeof row.text === "string" && typeof row.delta === "number";
}

function loadSnapshots(): PersonalityRow[] {
  const rows = sqlite()
    .prepare(
      `SELECT id, created_at, curious, creative, patient, persistent, sociable, tidy, adventurous, reflective, notes, habits
       FROM personality_snapshots ORDER BY created_at ASC`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    created_at: String(row.created_at),
    notes: String(row.notes ?? "[]"),
    habits: String(row.habits ?? "[]"),
    scores: {
      curious: Number(row.curious),
      creative: Number(row.creative),
      patient: Number(row.patient),
      persistent: Number(row.persistent),
      sociable: Number(row.sociable),
      tidy: Number(row.tidy),
      adventurous: Number(row.adventurous),
      reflective: Number(row.reflective),
    },
  }));
}

export function recordPersonalityIfDue(now = new Date()): boolean {
  const config = traitsConfig();
  const snapshots = loadSnapshots();
  const latest = snapshots[snapshots.length - 1];
  const weekMs = 6 * 24 * 60 * 60 * 1000;
  if (latest && now.getTime() - Date.parse(latest.created_at) < weekMs) return false;
  const clock = readClockConfig();
  const since = new Date(now.getTime() - config.personalityDays * 24 * 60 * 60 * 1000).toISOString();
  const habitSince = new Date(now.getTime() - config.habitDays * 24 * 60 * 60 * 1000).toISOString();
  const { evidence } = gatherEvidence(habitSince);
  const week = evidence.filter((item) => item.at >= since);
  const observed = observePersonality(week, config);
  const scores = smoothPersonality(latest?.scores ?? null, observed, config.personalityAlpha);
  const notes = personalityNotes(scores, latest?.scores ?? null, config.noteDelta);
  const habits = signatureHabits(evidence, clock.zone, config);
  sqlite()
    .prepare(
      `INSERT INTO personality_snapshots (
         id, created_at, curious, creative, patient, persistent, sociable, tidy, adventurous, reflective, notes, habits
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      randomUUID(),
      now.toISOString(),
      scores.curious,
      scores.creative,
      scores.patient,
      scores.persistent,
      scores.sociable,
      scores.tidy,
      scores.adventurous,
      scores.reflective,
      JSON.stringify(notes),
      JSON.stringify(habits),
    );
  console.log("Personality snapshot stored.");
  return true;
}

function pickSnapshot(rows: PersonalityRow[], targetMs: number, minAgeMs: number, maxAgeMs: number, now: number): PersonalityRow | null {
  let best: PersonalityRow | null = null;
  let bestGap = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const age = now - Date.parse(row.created_at);
    if (age < minAgeMs || age > maxAgeMs) continue;
    const gap = Math.abs(Date.parse(row.created_at) - targetMs);
    if (gap < bestGap) {
      best = row;
      bestGap = gap;
    }
  }
  return best;
}

function faceFrom(mood: number, notable: boolean): TraitsFace {
  return { mood, color: moodColor(mood), pictogram: moodPictogram(mood), notable };
}

export function traitsFace(now = new Date()): TraitsFace {
  const row = sqlite().prepare(`SELECT mood, created_at FROM traits_history ORDER BY created_at DESC LIMIT 1`).get() as
    | { mood: number; created_at: string }
    | undefined;
  if (!row) return faceFrom(50, false);
  return faceFrom(row.mood, notableNow(now));
}

function notableNow(now: Date): boolean {
  const config = traitsConfig();
  const seen = getSetting("traits_seen_at");
  const history = loadHistory(new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString());
  const latest = history[history.length - 1];
  if (!latest) return false;
  const baselineAt = seen ? Date.parse(seen) : now.getTime() - 24 * 60 * 60 * 1000;
  const baseline = [...history].reverse().find((row) => Date.parse(row.at) <= baselineAt) ?? history[0];
  if (!baseline) return false;
  const moved = VITALS.some((name) => Math.abs(latest.scores[name] - baseline.scores[name]) >= config.notableDelta);
  if (!seen) return moved;
  return moved && Date.parse(latest.at) > Date.parse(seen);
}

export function markTraitsSeen(now = new Date()): void {
  setSetting("traits_seen_at", now.toISOString());
}

export function traitsView(now = new Date()): TraitsView {
  catchUpTraits(now);
  recordPersonalityIfDue(now);
  const config = traitsConfig();
  const clock = readClockConfig();
  const history = loadHistory(new Date(now.getTime() - 21 * 24 * 60 * 60 * 1000).toISOString());
  const dayCutoff = now.getTime() - 24 * 60 * 60 * 1000;
  const day = history.filter((row) => Date.parse(row.at) >= dayCutoff);
  const latest = history[history.length - 1] ?? {
    at: now.toISOString(),
    scores: {
      mood: 50,
      happiness: 50,
      energy: 50,
      curiosity: 50,
      focus: 50,
      confidence: 50,
      connection: 50,
      inspiration: 50,
    },
    reasons: {
      mood: [],
      happiness: [],
      energy: [],
      curiosity: [],
      focus: [],
      confidence: [],
      connection: [],
      inspiration: [],
    },
  };
  const steps: VitalStep[] = history.map((row) => ({ at: row.at, scores: row.scores, reasons: row.reasons }));
  const { evidence, marks } = gatherEvidence(new Date(now.getTime() - config.habitDays * 24 * 60 * 60 * 1000).toISOString());
  const self = latestSelf(marks);
  const snapshots = loadSnapshots();
  const current = snapshots[snapshots.length - 1];
  const week = pickSnapshot(snapshots, now.getTime() - 7 * 24 * 60 * 60 * 1000, 5 * 24 * 60 * 60 * 1000, 12 * 24 * 60 * 60 * 1000, now.getTime());
  const month = pickSnapshot(snapshots, now.getTime() - 30 * 24 * 60 * 60 * 1000, 20 * 24 * 60 * 60 * 1000, 45 * 24 * 60 * 60 * 1000, now.getTime());
  const scores = current?.scores ?? smoothPersonality(null, observePersonality(evidence, config), config.personalityAlpha);
  const notes = current ? parseStringList(current.notes) : personalityNotes(scores, null);
  const habits = signatureHabits(evidence, clock.zone, config);
  const calendar = calendarDays(steps, clock.zone, 35, now.getTime());
  return {
    generatedAt: now.toISOString(),
    face: faceFrom(latest.scores.mood, notableNow(now)),
    latest: { at: latest.at, scores: latest.scores, reasons: latest.reasons },
    day: (day.length > 0 ? day : [latest]).map((row) => ({ at: row.at, scores: row.scores })),
    whys: whysFrom(steps.length > 0 ? steps : [latest as VitalStep], config.whyHours, config),
    self,
    differ: reportsDiffer(latest.scores.mood, self, config),
    personality: {
      current: { at: current?.created_at ?? now.toISOString(), scores },
      weekAgo: week ? { at: week.created_at, scores: week.scores } : null,
      monthAgo: month ? { at: month.created_at, scores: month.scores } : null,
      notes,
      habits,
    },
    journey: {
      moments: journeyMoments(evidence, steps, clock.zone),
      calendar,
    },
  };
}

function parseStringList(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function logCheckIn(tick: number, scores: TraitsView["latest"]["scores"]): string {
  const text = checkInText(scores);
  sqlite()
    .prepare(`INSERT INTO trait_checkins (id, created_at, tick, reading) VALUES (?, ?, ?, ?)`)
    .run(randomUUID(), new Date().toISOString(), tick, text);
  console.log(`Pip used check_in on tick ${tick}.`);
  return text;
}

export function currentCheckIn(tick: number): string {
  catchUpTraits();
  const row = sqlite()
    .prepare(
      `SELECT mood, happiness, energy, curiosity, focus, confidence, connection, inspiration
       FROM traits_history ORDER BY created_at DESC LIMIT 1`,
    )
    .get() as Record<string, number> | undefined;
  const scores = {
    mood: row?.mood ?? 50,
    happiness: row?.happiness ?? 50,
    energy: row?.energy ?? 50,
    curiosity: row?.curiosity ?? 50,
    focus: row?.focus ?? 50,
    confidence: row?.confidence ?? 50,
    connection: row?.connection ?? 50,
    inspiration: row?.inspiration ?? 50,
  };
  return logCheckIn(tick, scores);
}

function msUntilNext(now: number, minutes: number): number {
  const step = minutes * 60 * 1000;
  const next = Math.floor(now / step) * step + step;
  return Math.max(1000, next - now + 500);
}

export function startTraitsClock(): void {
  stopTraitsClock();
  try {
    catchUpTraits();
    recordPersonalityIfDue();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Traits startup failed.";
    console.error(`Traits startup failed: ${message}`);
  }
  const tick = () => {
    try {
      catchUpTraits();
      recordPersonalityIfDue();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Traits reading failed.";
      console.error(`Traits reading failed: ${message}`);
    }
    const minutes = traitsConfig().intervalMinutes;
    timer = setTimeout(tick, msUntilNext(Date.now(), minutes));
  };
  timer = setTimeout(tick, msUntilNext(Date.now(), traitsConfig().intervalMinutes));
}

export function stopTraitsClock(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}

