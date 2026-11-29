import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DateTime } from "luxon";
import { readClockConfig } from "./clock.js";
import { diaryBefore, getSetting, setSetting } from "./db.js";
import { redactSecrets, memoryDir } from "./env.js";

export const DIARY_CONTEXT_DAYS = 14;
const WEEKS_PER_RUN = 4;

export type DiaryNote = {
  id: string;
  body: string;
  createdAt: string;
};

export type WeekBucket = {
  stamp: string;
  notes: DiaryNote[];
};

export function contextCutoffIso(now = new Date(), zone = readClockConfig().zone): string {
  return DateTime.fromJSDate(now, { zone }).minus({ days: DIARY_CONTEXT_DAYS }).toUTC().toJSDate().toISOString();
}

export function weekStamp(iso: string, zone: string): string | null {
  const local = DateTime.fromISO(iso, { zone: "utc" }).setZone(zone);
  if (!local.isValid) return null;
  return local.minus({ days: local.weekday - 1 }).startOf("day").toISODate();
}

export function weeksToCompress(notes: DiaryNote[], now: Date, zone: string): WeekBucket[] {
  const cutoff = DateTime.fromISO(contextCutoffIso(now, zone), { zone: "utc" });
  const groups = new Map<string, DiaryNote[]>();
  for (const note of notes) {
    const at = DateTime.fromISO(note.createdAt, { zone: "utc" });
    if (!at.isValid || at >= cutoff) continue;
    const stamp = weekStamp(note.createdAt, zone);
    if (!stamp) continue;
    const list = groups.get(stamp) ?? [];
    list.push(note);
    groups.set(stamp, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([stamp, grouped]) => ({ stamp, notes: grouped }));
}

export function oneParagraph(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 900);
}

export function weekSummaryPath(stamp: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stamp)) throw new Error("Bad week.");
  return path.join(memoryDir(), "journal", `week-${stamp}.md`);
}

export function writeWeekSummary(stamp: string, paragraph: string): void {
  const full = weekSummaryPath(stamp);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const body = paragraph.endsWith("\n") ? paragraph : `${paragraph}\n`;
  const tmp = `${full}.tmp`;
  fs.writeFileSync(tmp, body, "utf8");
  fs.renameSync(tmp, full);
}

export function readWeekSummaries(): { stamp: string; body: string }[] {
  const dir = path.join(memoryDir(), "journal");
  if (!fs.existsSync(dir)) return [];
  const rows: { stamp: string; name: string }[] = [];
  for (const name of fs.readdirSync(dir)) {
    const match = /^week-(\d{4}-\d{2}-\d{2})\.md$/.exec(name);
    const stamp = match?.[1];
    if (stamp) rows.push({ stamp, name });
  }
  return rows
    .sort((a, b) => a.stamp.localeCompare(b.stamp))
    .map((row) => ({
      stamp: row.stamp,
      body: fs.readFileSync(path.join(dir, row.name), "utf8").trim(),
    }));
}

export function earlierWeeksContext(maxChars = 1800): string {
  const weeks = readWeekSummaries();
  if (weeks.length === 0) return "";
  const text = weeks.map((week) => `Week of ${week.stamp}: ${week.body}`).join("\n\n");
  if (text.length <= maxChars) return text;
  return text.slice(text.length - maxChars);
}

function weekSignature(week: WeekBucket): string {
  return createHash("sha256")
    .update(week.notes.map((note) => note.id).join(","))
    .digest("hex");
}

export async function compressOldDiary(
  summarise: (week: WeekBucket) => Promise<string>,
  now = new Date(),
): Promise<number> {
  const zone = readClockConfig().zone;
  const weeks = weeksToCompress(diaryBefore(contextCutoffIso(now, zone)), now, zone);
  const pending = weeks.filter((week) => {
    const key = `week_summary_${week.stamp}`;
    return getSetting(key) !== weekSignature(week) || !fs.existsSync(weekSummaryPath(week.stamp));
  });
  let wrote = 0;
  for (const week of pending) {
    if (wrote >= WEEKS_PER_RUN) {
      console.log(`Diary compression will finish ${pending.length - wrote} older weeks next Sunday.`);
      break;
    }
    let paragraph = "";
    try {
      paragraph = oneParagraph(await summarise(week));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Diary compression failed.";
      console.error(redactSecrets(`Diary compression stopped: ${message}`));
      break;
    }
    if (!paragraph) continue;
    writeWeekSummary(week.stamp, paragraph);
    setSetting(`week_summary_${week.stamp}`, weekSignature(week));
    wrote += 1;
  }
  return wrote;
}
