import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import type { GrowthPace, GrowthSlot, GrowthView } from "@pips/shared";
import { readClockConfig, type ClockConfig } from "./clock.js";
import { isStayNote, nearDuplicate, noteDuplicate } from "./duplicates.js";
import { hasWaiting, isParked } from "./requests.js";
import {
  activeStudyCount,
  browseQueriesSince,
  countNotes,
  getSetting,
  insertNote,
  insertStudy,
  listCreationRows,
  listStudies,
  markNotesPrompted,
  noteTopicsSince,
  notesMatchingTopics,
  recentDiary,
  recentNotes,
  recentRecall,
  saveStudy,
  searchNoteRows,
  setSetting,
  staleNotes,
  studyTopicsSince,
  type NoteRow,
  type StudyRow,
} from "./db.js";
import { broadcast } from "./hub.js";
import { runtimeConfig, tickCron } from "./runtimeConfig.js";
import { callsToday, caps, readCap, searchCap } from "./usage.js";
import type { ToolOutcome } from "./tools.js";

export type TickDecision = {
  action: "sleep" | "run";
  morning: boolean;
  callShare: number;
  rounds: number;
  contextTokens: number;
  reduced: boolean;
  slotsLeft: number;
  slotsToday: number;
  interval: number;
  awakeStart: number;
  awakeEnd: number;
};

function reserveCalls(budget: number): number {
  return Math.max(8, Math.floor(budget * 0.08)) + 4;
}

const DAY_KEY = "growth_days";

export function tickInterval(): number {
  return runtimeConfig().tickIntervalMinutes;
}

export function paceCron(): string {
  return tickCron(tickInterval());
}

export function readAwake(): { start: number; end: number } {
  const config = runtimeConfig();
  return { start: config.awakeStart, end: config.awakeEnd };
}

export function slotsInDay(start: number, end: number, interval = tickInterval()): number {
  if (end <= start || interval <= 0) return 0;
  return ((end - start) * 60) / interval;
}

export function decideTick(
  hour: number,
  minute: number,
  interval: number,
  start: number,
  end: number,
  callsUsed: number,
  callCap: number,
): TickDecision {
  const slotsToday = slotsInDay(start, end, interval);
  const asleep = hour < start || hour >= end;
  const morning = hour === start && minute < interval;
  const config = runtimeConfig();
  const base = {
    morning,
    interval,
    awakeStart: start,
    awakeEnd: end,
    slotsToday,
    callShare: 0,
    rounds: 0,
    contextTokens: config.contextTokenBudget,
    reduced: false,
    slotsLeft: 0,
  };
  if (asleep) return { ...base, action: "sleep" };
  const elapsed = (hour - start) * 60 + minute;
  const windowMinutes = (end - start) * 60;
  const slotsLeft = Math.max(1, Math.ceil((windowMinutes - elapsed) / interval));
  const remaining = Math.max(0, callCap - callsUsed);
  const held = Math.min(reserveCalls(callCap), remaining);
  const available = remaining - held;
  const share = Math.floor(available / slotsLeft);
  const rounds = share >= 1 ? Math.min(config.tickMaxRounds, share) : 0;
  const reduced = rounds < config.tickMaxRounds;
  const contextTokens = reduced ? Math.max(600, Math.floor(config.contextTokenBudget / 2)) : config.contextTokenBudget;
  // Two calls past the rounds: the daily photo, and the diary if it was not written in the rounds.
  const callShare = rounds === 0 ? 0 : rounds + 2;
  return { ...base, action: "run", slotsLeft, callShare, rounds, contextTokens, reduced };
}

export function daySlots(start: number, end: number, interval = tickInterval()): GrowthSlot[] {
  const slots: GrowthSlot[] = [];
  for (let minute = start * 60; minute < end * 60; minute += interval) {
    const hour = Math.floor(minute / 60);
    const rest = minute % 60;
    slots.push({
      time: `${String(hour).padStart(2, "0")}:${String(rest).padStart(2, "0")}`,
      morning: slots.length === 0,
    });
  }
  return slots;
}

export function clockSlot(hour: number, minute: number, interval = tickInterval()): boolean {
  return minute % interval === 0;
}

export function describeDecision(decision: TickDecision, callsUsed: number, callCap: number): string {
  const window = `${pad(decision.awakeStart)}:00–${decision.awakeEnd === 24 ? "24:00" : `${pad(decision.awakeEnd)}:00`}`;
  const pace = `every ${decision.interval} min, awake ${window}`;
  if (decision.action === "sleep") return `Schedule ${pace}. Pip is asleep. Calls ${callsUsed}/${callCap}.`;
  const mode = decision.reduced ? ` Reduced to ${decision.rounds} rounds and ${decision.contextTokens} context tokens.` : "";
  return `Schedule ${pace}. Calls ${callsUsed}/${callCap}. This tick may use ${decision.callShare}.${mode} Slots left ${decision.slotsLeft} of ${decision.slotsToday}.`;
}

function pad(hour: number): string {
  return String(hour).padStart(2, "0");
}

export function currentSlotId(instant = new Date()): string {
  const config = readClockConfig();
  const interval = tickInterval();
  let dt = DateTime.fromJSDate(instant, { zone: config.zone });
  const minute = Math.floor(dt.minute / interval) * interval;
  dt = dt.set({ minute, second: 0, millisecond: 0 });
  return `${dt.toFormat("yyyy-MM-dd")} ${dt.toFormat("HH:mm")}`;
}

export function currentDecision(instant = new Date()): TickDecision {
  const config = readClockConfig();
  const dt = DateTime.fromJSDate(instant, { zone: config.zone });
  const awake = readAwake();
  const limits = caps();
  return decideTick(dt.hour, dt.minute, tickInterval(), awake.start, awake.end, callsToday(), limits.calls);
}

export function setPace(_pace: GrowthPace): void {
  publishGrowth();
}

export function setAwakeHours(_start: number, _end: number): string | null {
  return "Awake hours are read from the environment at startup.";
}

export function setReadCap(_cap: number): string | null {
  return "The page-read cap is read from the environment at startup.";
}

type DayLog = {
  date: string;
  pace: GrowthPace;
  calls: number;
  cap: number;
  ticks: number;
  skipped: number;
};

export function noteGrowthDay(action: TickDecision["action"], instant = new Date()): void {
  const config = readClockConfig();
  const date = ownerDateOnly(instant, config);
  const limits = caps();
  const logs = readLogs();
  const current = logs.find((row) => row.date === date) ?? {
    date,
    pace: "active",
    calls: 0,
    cap: limits.calls,
    ticks: 0,
    skipped: 0,
  };
  current.pace = "active";
  current.calls = callsToday();
  current.cap = limits.calls;
  if (action === "run") current.ticks += 1;
  const next = [current, ...logs.filter((row) => row.date !== date)].slice(0, 14);
  setSetting(DAY_KEY, JSON.stringify(next));
}

function readLogs(): DayLog[] {
  const raw = getSetting(DAY_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as DayLog[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function ownerDateOnly(instant: Date, config: ClockConfig): string {
  let dt = DateTime.fromJSDate(instant, { zone: config.zone });
  if (dt.hour < config.dayStartHour) dt = dt.minus({ days: 1 });
  return dt.toISODate() ?? "";
}

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max)}…`;
}

export type LifeStage = "arriving" | "noticing" | "further";

export function lifeStage(): LifeStage {
  const since = getSetting("arrived_at");
  if (!since) return "further";
  const diaries = recentDiary(20, since).length;
  if (diaries < 3) return "arriving";
  if (diaries < 8) return "noticing";
  return "further";
}

export function startStudy(topic: unknown, why: unknown, planned: unknown): ToolOutcome {
  if (lifeStage() === "arriving") {
    return { result: "You are still arriving. Look around the village and write what you see before you start a study.", kind: null };
  }
  const name = clean(topic, 80);
  const reason = clean(why, 400);
  if (!name) return { result: "A study needs a topic you choose.", kind: null };
  if (!reason) return { result: "Say why this topic is worth your time.", kind: null };
  if (typeof planned !== "number" || !Number.isInteger(planned) || planned < 1 || planned > 12) {
    return { result: "planned_ticks must be a whole number from 1 to 12.", kind: null };
  }
  if (activeStudyCount() >= 2) return { result: "Two studies are already open. End one before starting another.", kind: null };
  const same = listStudies().find((study) => nearDuplicate(study.topic, name));
  if (same) {
    noteDuplicate();
    return {
      result: `Study ${same.id} already covers ${same.topic} (${same.status}). Continue it or end it instead of starting another.`,
      kind: null,
    };
  }
  const now = new Date().toISOString();
  const row: StudyRow = {
    id: randomUUID().slice(0, 8),
    topic: name,
    why: reason,
    plannedTicks: planned,
    ticksDone: 0,
    notes: "",
    status: "active",
    createdAt: now,
    updatedAt: now,
  };
  insertStudy(row);
  publishGrowth();
  return { result: `Study ${row.id} is open: ${row.topic}. ${activeStudyCount()} of 2 studies are active.`, kind: null };
}

export function continueStudy(id: unknown, notes: unknown): ToolOutcome {
  if (lifeStage() === "arriving") {
    return { result: "You are still arriving. The study can wait until you have looked around and written what you see.", kind: null };
  }
  const row = findActive(id);
  if (typeof row === "string") return { result: row, kind: null };
  const text = clean(notes, 2000);
  if (!text) return { result: "notes are empty.", kind: null };
  const slot = currentSlotId();
  const stamp = new Date().toISOString();
  const counted = lessonNotedThisSlot(row.notes, slot);
  row.notes = row.notes ? `${row.notes}\n${stamp} ${slotMark(slot)} ${text}` : `${stamp} ${slotMark(slot)} ${text}`;
  if (!counted) row.ticksDone += 1;
  row.updatedAt = stamp;
  const progress = studyProgress(row);
  saveStudy(row);
  publishGrowth();
  return { result: `Study ${row.id} updated. ${progress}`, kind: null };
}

export function keepStudyReading(hint: string, excerpt: string): string {
  const plain = plainReading(excerpt);
  if (plain.length < 40) return "";
  const clue = `${hint}\n${plain.slice(0, 400)}`;
  const lines: string[] = [];
  for (const study of listStudies()) {
    if (study.status !== "active" || isParked(study.topic)) continue;
    if (!studyMatches(study.topic, clue)) continue;
    const kept = fileReading(study, plain);
    if (kept) lines.push(kept);
  }
  return lines.join(" ");
}

export function endStudy(id: unknown, summary: unknown): ToolOutcome {
  const row = findActive(id);
  if (typeof row === "string") return { result: row, kind: null };
  const text = clean(summary, 2000);
  if (!text) return { result: "A summary is needed to end a study.", kind: null };
  const stamp = new Date().toISOString();
  row.notes = row.notes ? `${row.notes}\nEnded ${stamp}: ${text}` : text;
  row.status = "done";
  row.updatedAt = stamp;
  saveStudy(row);
  publishGrowth();
  return { result: `Study ${row.id} is closed.`, kind: null };
}

function plainReading(excerpt: string): string {
  return excerpt
    .replace(/<\/?\s*web_content\s*>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wordsOf(text: string): string[] {
  return [...new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 5))];
}

function studyMatches(topic: string, clue: string): boolean {
  const words = wordsOf(topic);
  if (words.length === 0) return false;
  const hay = clue.toLowerCase();
  const hits = words.filter((word) => {
    const stem = word.endsWith("s") ? word.slice(0, -1) : word;
    return hay.includes(word) || (stem.length >= 4 && hay.includes(stem));
  });
  return hits.length >= (words.length === 1 ? 1 : 2);
}

function namesStudy(topic: string, label: string): boolean {
  return studyMatches(topic, label) || studyMatches(label, topic);
}

function slotMark(slot: string): string {
  return `slot:${slot}`;
}

function lessonNotedThisSlot(notes: string, slot: string): boolean {
  return notes.includes(slotMark(slot));
}

function studyProgress(study: StudyRow): string {
  if (study.ticksDone >= study.plannedTicks) {
    study.status = "done";
    return `Study ${study.id} is complete: ${study.ticksDone} of ${study.plannedTicks} ticks.`;
  }
  const left = study.plannedTicks - study.ticksDone;
  return `Study ${study.id} noted this tick. ${study.ticksDone} ticks noted, ${left} of the plan still unused.`;
}

function alreadyFiled(notes: string, excerpt: string): boolean {
  if (!notes) return false;
  if (notes.includes(excerpt) || nearDuplicate(notes, excerpt)) return true;
  return notes.split("\n").some((line) => nearDuplicate(plainReading(line), excerpt));
}

function fileReading(study: StudyRow, excerpt: string): string | null {
  const body = clip(excerpt, 500);
  if (body.length < 40 || alreadyFiled(study.notes, body)) return null;
  const stamp = new Date().toISOString();
  const line = `Reading ${stamp}: <web_content>${body}</web_content>`;
  study.notes = study.notes ? `${study.notes}\n${line}` : line;
  study.updatedAt = stamp;
  saveStudy(study);
  publishGrowth();
  return `Kept the page on study ${study.id} (${study.topic}). Teach what you learned in the diary. That diary is this tick's study tick.`;
}

export function noteStudyLesson(text: string, slot = currentSlotId()): string {
  const lesson = clean(text, 1600);
  if (!lesson) return "";
  const open = listStudies().filter((study) => study.status === "active" && !isParked(study.topic));
  if (open.length === 0) return "";
  const named = open.filter((study) => studyMatches(study.topic, lesson));
  const study = named[0] ?? open[0];
  if (!study) return "";
  if (lessonNotedThisSlot(study.notes, slot)) {
    return `Study ${study.id} already noted this tick. ${study.ticksDone} ticks noted of ${study.plannedTicks}.`;
  }
  const stamp = new Date().toISOString();
  study.notes = study.notes ? `${study.notes}\n${stamp} ${slotMark(slot)} ${lesson}` : `${stamp} ${slotMark(slot)} ${lesson}`;
  study.ticksDone += 1;
  study.updatedAt = stamp;
  const progress = studyProgress(study);
  saveStudy(study);
  publishGrowth();
  return progress;
}

function lessonText(line: string): string {
  return line.replace(/^\S+\s+slot:\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+/, "").trim();
}

function latestReading(notes: string): string {
  const line = notes
    .split("\n")
    .map((item) => item.trim())
    .filter((item) => item.startsWith("Reading "))
    .at(-1);
  if (!line) return "";
  return clip(plainReading(line.replace(/^Reading\s+\S+:\s*/, "")), 380);
}

function latestLesson(notes: string): string {
  const line = notes
    .split("\n")
    .map((item) => lessonText(item.trim()))
    .filter((item) => item && !item.startsWith("Reading ") && !item.startsWith("Ended ") && !item.startsWith("This half hour I worked on") && !item.startsWith("This hour I worked on") && !isStayNote(item))
    .at(-1);
  return line ? clip(line, 380) : "";
}

export function studyDiaryReport(): string {
  const studies = listStudies().filter((study) => study.status === "active" && !isParked(study.topic));
  if (studies.length === 0) return "";
  return studies
    .map((study) => {
      const reading = latestReading(study.notes);
      const lesson = latestLesson(study.notes);
      const parts = [`This hour I worked on ${study.topic}.`];
      if (lesson) parts.push(`What I have learned: ${lesson}`);
      if (reading) parts.push(`The page I kept says: ${reading}`);
      if (!lesson && !reading) parts.push(`I have started on ${study.topic}, and I still have to write the point I learn.`);
      return parts.join(" ");
    })
    .join(" ");
}

export function diaryNudge(): string {
  const studies = listStudies().filter((study) => study.status === "active" && !isParked(study.topic));
  if (studies.length === 0) return "";
  const topics = studies.map((study) => study.topic).join("; ");
  const page = studies.map((study) => latestReading(study.notes)).find(Boolean);
  const kept = page ? ` Page you kept: ${page}` : "";
  return `The diary has to say what you did and what you learned. Open study: ${topics}.${kept} Write a few sentences that teach the new point in your own words. Do not write only that you stayed.`;
}

export function diaryEntry(proposed: string, actions = ""): string {
  if (!isStayNote(proposed)) return proposed;
  const report = studyDiaryReport();
  const doing = actions && !isStayNote(actions) && actions !== "I stayed where I was." ? actions : "";
  const body = [doing, report].filter(Boolean).join(" ");
  return body || proposed;
}

export function openStudyLessonPrompt(): string {
  const studies = listStudies().filter((study) => study.status === "active" && !isParked(study.topic));
  if (studies.length === 0) return "";
  const topics = studies.map((study) => `${study.topic} (${study.ticksDone} of ${study.plannedTicks})`).join("; ");
  const page = studies.map((study) => latestReading(study.notes)).find(Boolean);
  const kept = page ? ` Page you kept: ${page}` : "";
  return `Open study: ${topics}.${kept} The diary for this tick must say what you did and teach what you learned, in your own words. Do not write only that you stayed. The study is complete when the planned ticks are filled.`;
}

function catchUpStudyReadings(): void {
  const studies = listStudies().filter((study) => study.status === "active" && !study.notes.trim() && !isParked(study.topic));
  if (studies.length === 0) return;
  const rows = recentRecall(16);
  for (const study of studies) {
    const hit = rows.find((row) => studyMatches(study.topic, `${row.key}\n${row.summary}`));
    if (!hit) continue;
    fileReading(study, plainReading(hit.summary));
  }
}

function findActive(id: unknown): StudyRow | string {
  if (typeof id !== "string" || !id.trim()) return "Pass the study id.";
  const needle = id.trim();
  const rows = listStudies();
  const exact = rows.find((study) => study.id === needle);
  if (exact) return exact.status === "active" ? exact : "That study is already closed.";
  const hits = rows.filter((study) => study.status === "active" && namesStudy(study.topic, needle));
  if (hits.length === 1) return hits[0]!;
  if (hits.length > 1) {
    const listed = hits.map((study) => `${study.id} ${study.topic}`).join("; ");
    return `More than one open study matches. Pass an id: ${listed}.`;
  }
  return "No study with that id.";
}

export function saveNote(topic: unknown, text: unknown, sources: unknown): ToolOutcome {
  const name = clean(topic, 80);
  const body = clean(text, 2000);
  if (!name) return { result: "A note needs a topic.", kind: null };
  if (!body) return { result: "A note needs text.", kind: null };
  const same = recentNotes(40).find((note) => nearDuplicate(note.topic, name) || nearDuplicate(note.body, body));
  if (same) {
    noteDuplicate();
    return {
      result: `Note ${same.id} already says this under ${same.topic}: ${clip(same.body, 400)}. Extend that note instead of saving another.`,
      kind: null,
    };
  }
  const sourceText = sourcesText(sources);
  const now = new Date().toISOString();
  insertNote({
    id: randomUUID().slice(0, 8),
    topic: name,
    body,
    sources: sourceText,
    createdAt: now,
    touchedAt: now,
    promptedAt: null,
  });
  publishGrowth();
  return { result: `Note saved under ${name}.`, kind: null };
}

export function searchNotes(topic: unknown): ToolOutcome {
  const name = clean(topic, 80);
  if (!name) return { result: "Say which topic to search.", kind: null };
  const rows = searchNoteRows(name);
  const studies = listStudies().filter(
    (study) => namesStudy(study.topic, name) || (study.notes.length > 0 && studyMatches(name, study.notes)),
  );
  if (rows.length === 0 && studies.length === 0) return { result: `No notes match ${name}.`, kind: null };
  const lines: string[] = [];
  for (const study of studies) {
    const learned = study.notes ? clip(study.notes, 400) : "Nothing written on this study yet.";
    lines.push(`- Study ${study.id} (${study.status}): ${study.topic}. ${learned} ${study.ticksDone} of ${study.plannedTicks} ticks noted.`);
  }
  for (const row of rows) lines.push(`- ${row.topic}: ${clip(row.body, 400)}${row.sources ? ` Sources: ${row.sources}` : ""}`);
  return { result: lines.join("\n"), kind: null };
}

function sourcesText(sources: unknown): string {
  if (Array.isArray(sources)) {
    return sources
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 6)
      .join(", ")
      .slice(0, 500);
  }
  if (typeof sources === "string") return sources.trim().slice(0, 500);
  return "";
}

function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

export function growthContext(morning: boolean): string {
  const stage = lifeStage();
  if (stage === "arriving") {
    const waiting = waitingLines();
    const lines = ["You are just arriving. Look at the village and write what you see. Searching and studies wait."];
    if (waiting.length > 0) {
      lines.push("Already open, and fine to leave for now:");
      lines.push(...waiting);
    }
    return lines.join("\n");
  }
  catchUpStudyReadings();
  const studies = listStudies().filter((study) => study.status === "active");
  const lines: string[] = [];
  const decision = currentDecision();
  lines.push(`Model calls used today: ${callsToday()} of ${caps().calls}.`);
  lines.push(`A study tick is this tick, about ${tickInterval()} minutes. It is noted when the diary teaches something new.`);
  const waiting = waitingLines();
  if (waiting.length > 0) {
    lines.push("Unfinished or waiting:");
    lines.push(...waiting);
  }
  if (studies.length === 0) {
    lines.push("No study is open.");
  } else {
    lines.push(
      stage === "noticing"
        ? "Open studies. You are beginning to learn. One short question from your diary is enough. Do not repeat a search."
        : "Open studies. Suggested next step: continue from what you already learned, or end the study. The next step is yours.",
    );
    for (const study of studies.filter((row) => !isParked(row.topic))) {
      const learned = study.notes ? clip(study.notes, 800) : "Nothing written down yet.";
      lines.push(
        `- ${study.id}: ${study.topic}. Why: ${study.why}. On the study: ${learned} Ticks noted ${study.ticksDone} of ${study.plannedTicks}. The diary teaches the new point. That is this tick.`,
      );
    }
    const related = notesMatchingTopics(studies.map((study) => study.topic)).slice(0, 3);
    if (related.length > 0) {
      lines.push("Notes related to those studies:");
      for (const note of related) lines.push(noteLine(note));
    }
  }
  const revisit = takeRevisits();
  if (hasWaiting()) lines.push(openOptions(studies, revisit));
  if (revisit.length > 0) {
    lines.push("These notes have been quiet for 7 days. Revisit or extend one if you still care. Leaving them is fine.");
    for (const note of revisit) lines.push(noteLine(note));
  }
  const recent = recentTopics().filter((topic) => !isParked(topic));
  if (recent.length > 0) {
    lines.push(`Topics you already touched: ${recent.join("; ")}.`);
    lines.push(
      stage === "noticing"
        ? "Do not search these again. A new question has to be smaller and come from your diary."
        : "Go further only on something you have already written about. Do not repeat the same search.",
    );
  }
  return lines.join("\n");
}

function waitingLines(): string[] {
  const lines: string[] = [];
  for (const study of listStudies().filter((row) => row.status === "active" && !isParked(row.topic))) {
    lines.push(`- Study ${study.id}: ${study.topic}. ${study.ticksDone} of ${study.plannedTicks} ticks noted.`);
  }
  for (const creation of listCreationRows().filter((row) => row.status === "draft" && !row.archived && !isParked(row.title))) {
    lines.push(`- Draft creation ${creation.id}: ${creation.title}.`);
  }
  return lines;
}

function openOptions(studies: { topic: string }[], notes: { topic: string }[]): string {
  const options: string[] = [];
  for (const study of studies) {
    if (!isParked(study.topic)) options.push(`Active study: ${study.topic}.`);
  }
  for (const note of notes) {
    if (!isParked(note.topic)) options.push(`Note to revisit: ${note.topic}.`);
  }
  for (const creation of listCreationRows().filter((row) => row.status === "draft" && !row.archived && !isParked(row.title))) {
    options.push(`Draft creation: ${creation.title}.`);
  }
  const fillers = [
    "Stay with something already on the island.",
    "Look again at a place you already know.",
    "Look at something you have already made.",
  ];
  for (const filler of fillers) {
    if (options.length >= 3) break;
    options.push(filler);
  }
  return ["Other things to do while a request waits:", ...options.slice(0, 6).map((line) => `- ${line}`)].join("\n");
}

function noteLine(note: NoteRow): string {
  const sources = note.sources ? ` Sources: ${note.sources}` : "";
  return `- ${note.topic}: ${clip(note.body, 400)}${sources}`;
}

function takeRevisits(): NoteRow[] {
  const week = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const rows = staleNotes(week, week).filter((note) => !isParked(note.topic));
  if (rows.length > 0) markNotesPrompted(rows.map((row) => row.id), new Date().toISOString());
  return rows;
}

function recentTopics(): string[] {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const values = [...browseQueriesSince(since), ...noteTopicsSince(since), ...studyTopicsSince(since)];
  const seen = new Set<string>();
  const topics: string[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    topics.push(value);
    if (topics.length >= 12) break;
  }
  return topics;
}

export function weekTopics(): string[] {
  const config = readClockConfig();
  const start = DateTime.now()
    .setZone(config.zone)
    .minus({ days: 6 })
    .set({ hour: config.dayStartHour, minute: 0, second: 0, millisecond: 0 });
  return recentWindow(start.toUTC().toISO() ?? new Date(0).toISOString());
}

function recentWindow(since: string): string[] {
  const values = [...browseQueriesSince(since), ...noteTopicsSince(since), ...studyTopicsSince(since)];
  const seen = new Set<string>();
  const topics: string[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    topics.push(value);
  }
  return topics.slice(0, 20);
}

export function growthView(instant = new Date()): GrowthView {
  const awake = readAwake();
  const interval = tickInterval();
  const decision = currentDecision(instant);
  const limits = caps();
  const plans = listStudies()
    .filter((study) => study.status === "active")
    .map((study) => ({
      id: study.id,
      topic: study.topic,
      why: study.why,
      plannedTicks: study.plannedTicks,
      ticksDone: study.ticksDone,
      notes: clip(study.notes, 240),
    }));
  return {
    pace: interval === 60 ? "calm" : interval <= 15 ? "fast" : "active",
    awakeStart: awake.start,
    awakeEnd: awake.end,
    intervalMinutes: interval,
    callsUsed: callsToday(),
    callCap: limits.calls,
    callShare: decision.callShare,
    slotsToday: decision.slotsToday,
    asleep: decision.action === "sleep",
    morning: decision.morning && decision.action === "run",
    readsUsed: readsUsed(),
    readCap: readCap(),
    searchesUsed: searchesUsed(),
    searchCap: searchCap(),
    notesCount: countNotes(),
    topicsThisWeek: weekTopics(),
    plans,
    slots: daySlots(awake.start, awake.end, interval),
    reflectModel: process.env.LLM_MODEL_REFLECT?.trim() || process.env.LLM_MODEL || "",
    tickModel: process.env.LLM_MODEL ?? "",
  };
}

function readsUsed(): number {
  return usageCount("reads");
}

function searchesUsed(): number {
  return usageCount("searches");
}

function usageCount(key: "reads" | "searches"): number {
  const raw = getSetting("usage");
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw) as { date?: string; reads?: number; searches?: number };
    const config = readClockConfig();
    const today = ownerDateOnly(new Date(), config);
    if (parsed.date !== today) return 0;
    const value = parsed[key];
    return typeof value === "number" && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

export function publishGrowth(): void {
  broadcast({ type: "growth", growth: growthView() });
}

export function startupLine(): string {
  const view = growthView();
  return `Ticks every ${view.intervalMinutes} min at the clock. Awake ${pad(view.awakeStart)}:00–${view.awakeEnd === 24 ? "24:00" : `${pad(view.awakeEnd)}:00`}, ${view.slotsToday} slots. Calls ${view.callsUsed}/${view.callCap}. Page reads ${view.readCap} a day. Searches ${view.searchCap} a day. Tick model ${view.tickModel}. Reflect model ${view.reflectModel}.`;
}
