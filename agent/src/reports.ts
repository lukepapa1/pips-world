import { randomUUID } from "node:crypto";
import type { TravelReport } from "@pips/shared";
import { sqlite } from "./db.js";

export type ReportInput = {
  placeId: string;
  placeName: string;
  poiId: string;
  poiName: string;
  tick: number;
  text: string;
  caption: string;
  creationId: string | null;
  pending: boolean;
  photoUrl?: string | null;
};

export function saveReport(input: ReportInput): string {
  const id = randomUUID();
  sqlite()
    .prepare(
      `INSERT INTO reports (id, place_id, place_name, poi_id, poi_name, tick, text, caption, creation_id, photo_url, pending, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.placeId,
      input.placeName,
      input.poiId,
      input.poiName,
      input.tick,
      input.text.slice(0, 2000),
      input.caption.slice(0, 180),
      input.creationId,
      input.photoUrl ?? null,
      input.pending ? 1 : 0,
      new Date().toISOString(),
    );
  return id;
}

export function listReports(limit = 40): TravelReport[] {
  const rows = sqlite()
    .prepare(
      `SELECT id, place_id, place_name, poi_id, poi_name, tick, text, caption, photo_url, pending
       FROM reports ORDER BY tick DESC, created_at DESC LIMIT ?`,
    )
    .all(limit) as {
    id: string;
    place_id: string;
    place_name: string;
    poi_id: string;
    poi_name: string;
    tick: number;
    text: string;
    caption: string;
    photo_url: string | null;
    pending: number;
  }[];
  return rows
    .map((row) => ({
      id: row.id,
      placeId: row.place_id,
      placeName: row.place_name,
      poiId: row.poi_id,
      poiName: row.poi_name,
      tick: row.tick,
      text: row.text,
      caption: row.caption,
      photoUrl: row.photo_url,
      pending: row.pending === 1,
    }))
    .reverse();
}

export function setReportPhoto(id: string, photoUrl: string): void {
  sqlite().prepare(`UPDATE reports SET photo_url = ?, pending = 0 WHERE id = ?`).run(photoUrl, id);
}

export function queuePhoto(reportId: string, prompt: string, tick: number): void {
  sqlite()
    .prepare(
      `INSERT INTO photo_jobs (id, report_id, prompt, attempts, next_tick, status) VALUES (?, ?, ?, 0, ?, 'pending')`,
    )
    .run(randomUUID(), reportId, prompt, tick);
}

export function nextPhotoJob(tick: number): { id: string; reportId: string; prompt: string; attempts: number } | null {
  const row = sqlite()
    .prepare(
      `SELECT id, report_id, prompt, attempts FROM photo_jobs
       WHERE status = 'pending' AND next_tick <= ? ORDER BY next_tick LIMIT 1`,
    )
    .get(tick) as { id: string; report_id: string; prompt: string; attempts: number } | undefined;
  if (!row) return null;
  return { id: row.id, reportId: row.report_id, prompt: row.prompt, attempts: row.attempts };
}

export function postponePhoto(id: string, attempts: number, nextTick: number): void {
  sqlite().prepare(`UPDATE photo_jobs SET attempts = ?, next_tick = ? WHERE id = ?`).run(attempts, nextTick, id);
}

export function finishPhotoJob(id: string): void {
  sqlite().prepare(`UPDATE photo_jobs SET status = 'done' WHERE id = ?`).run(id);
}

export function reportCreation(id: string): { creationId: string | null; placeName: string; caption: string; tick: number } | null {
  const row = sqlite()
    .prepare(`SELECT creation_id, place_name, caption, tick FROM reports WHERE id = ?`)
    .get(id) as { creation_id: string | null; place_name: string; caption: string; tick: number } | undefined;
  if (!row) return null;
  return { creationId: row.creation_id, placeName: row.place_name, caption: row.caption, tick: row.tick };
}
