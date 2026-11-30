import fs from "node:fs";
import path from "node:path";
import { ownerDate } from "./clock.js";
import { saveCreation } from "./creations.js";
import { recordUsageCall, usageCallsForDay } from "./db.js";
import { repoRoot } from "./env.js";
import { resolvePlace } from "./explore.js";
import {
  finishPhotoJob,
  nextPhotoJob,
  postponePhoto,
  queuePhoto,
  reportCreation,
  saveReport,
  setReportPhoto,
} from "./reports.js";
import { currentWorldState } from "./season.js";
import type { ToolOutcome } from "./tools.js";

const DEFAULT_MODEL = "gemini-3.1-flash-lite-image";
const DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_COST = 0.0336;
const TOKENS_PER_IMAGE = 1120;

const TINY_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADz5uX0AAAAI0lEQVR4nGNgYGD4z4AHMOH/DBgYGBj+MzAwMDD8Z2BgYGD4DwAAD/0CAc2n0lQAAAAASUVORK5CYII=";

const BLOCKED =
  /\b(nude|naked|nsfw|porn|sex|gore|blood|kill|murder|weapon|gun|knife|logo|brand|trademark|nike|adidas|coca-cola|mcdonald|celebrity|president)\b/i;
const ASKS_FOR_TEXT = /\b(text|words?|letters?|caption|sign that says|write)\b/i;

export function imageModel(): string {
  return process.env.IMAGE_MODEL?.trim() || DEFAULT_MODEL;
}

export function imageCostUsd(): number {
  const raw = Number(process.env.IMAGE_COST_USD);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_COST;
}

export function imageDailyCap(): number {
  const raw = Number(process.env.IMAGE_DAILY_CAP);
  if (!Number.isFinite(raw) || raw < 0) return 4;
  return Math.floor(raw);
}

function imageKey(): string {
  return process.env.IMAGE_API_KEY?.trim() || process.env.LLM_API_KEY?.trim() || "";
}

export function imagesEnabled(): boolean {
  if (process.env.IMAGE_PROVIDER === "fake") return true;
  const flag = process.env.IMAGE_ENABLED?.trim().toLowerCase();
  if (flag === "0" || flag === "false") return false;
  const dedicated = Boolean(process.env.IMAGE_API_KEY?.trim());
  if (flag === "1" || flag === "true") return dedicated || Boolean(process.env.LLM_API_KEY?.trim());
  return dedicated;
}

export function photosToday(): number {
  return usageCallsForDay(ownerDate(new Date())).filter((row) => row.purpose === "photo" && row.status.startsWith("ok")).length;
}

export function photoSpendToday(): number {
  return Math.round(photosToday() * imageCostUsd() * 10000) / 10000;
}

function styleGuide(): string {
  const file = path.join(repoRoot(), "docs", "IMAGE_STYLE.md");
  if (!fs.existsSync(file)) return "Cosy storybook illustration, warm palette, soft light, no text.";
  return fs.readFileSync(file, "utf8").slice(0, 2000);
}

export function screenPhotoPrompt(subject: string, caption: string): string | null {
  const text = `${subject}\n${caption}`;
  if (BLOCKED.test(text)) return "That picture would include something the camera will not make.";
  if (ASKS_FOR_TEXT.test(text)) return "Pictures cannot contain text, logos, or brands.";
  if (subject.trim().length < 2) return "Say what the picture is of.";
  return null;
}

function buildPrompt(subject: string, placeName: string, placeText: string, caption: string): string {
  const world = currentWorldState();
  return [
    styleGuide(),
    `Season: ${world.season}. Time of day: ${world.period}.`,
    `Place: ${placeName}. ${placeText}`,
    `Subject: ${subject}`,
    caption ? `Mood of the caption: ${caption}` : "",
    "No real people, no brands, no logos, no letters, no violence, no explicit content.",
  ]
    .filter(Boolean)
    .join("\n");
}

async function geminiImage(prompt: string): Promise<{ png: string | null; error: string | null; limited: boolean }> {
  if (process.env.IMAGE_PROVIDER === "fake") return { png: TINY_PNG, error: null, limited: false };
  const key = imageKey();
  if (!key) return { png: null, error: "No image key is configured.", limited: false };
  const base = (process.env.IMAGE_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/$/, "");
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${base}/models/${imageModel()}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      }),
    });
  } catch (error) {
    return { png: null, error: error instanceof Error ? error.message : "The image request failed.", limited: false };
  }
  const latency = Date.now() - started;
  if (response.status === 429) {
    noteImageCall(latency, "limited");
    return { png: null, error: "The image service is rate limited.", limited: true };
  }
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string; status?: string };
    candidates?: { content?: { parts?: { inlineData?: { data?: string }; inline_data?: { data?: string } }[] } }[];
  } | null;
  if (!response.ok) {
    const message = body?.error?.message ?? `Image request failed (${response.status}).`;
    const unavailable = response.status === 400 || response.status === 403 || response.status === 404;
    noteImageCall(latency, unavailable ? "unavailable" : "error");
    return { png: null, error: message, limited: false };
  }
  const parts = body?.candidates?.[0]?.content?.parts ?? [];
  const data = parts.map((part) => part.inlineData?.data ?? part.inline_data?.data).find((item) => item);
  if (!data) {
    noteImageCall(latency, "error");
    return { png: null, error: "The image service returned no picture.", limited: false };
  }
  noteImageCall(latency, `ok $${imageCostUsd().toFixed(4)}`);
  return { png: data, error: null, limited: false };
}

function noteImageCall(latency: number, status: string): void {
  recordUsageCall({
    day: ownerDate(new Date()),
    slot: "image",
    purpose: "photo",
    provider: "gemini",
    model: imageModel(),
    inputTokens: 0,
    outputTokens: status.startsWith("ok") ? TOKENS_PER_IMAGE : 0,
    latencyMs: latency,
    status,
  });
  if (status.startsWith("ok")) {
    console.log(`Photo cost estimate $${imageCostUsd().toFixed(4)} on ${imageModel()} (${TOKENS_PER_IMAGE} image tokens).`);
  }
}

function creationIdFrom(result: string): string | null {
  const match = /Creation ([a-z0-9]+) /.exec(result);
  return match?.[1] ?? null;
}

function storePostcard(args: {
  tick: number;
  title: string;
  placeName: string;
  caption: string;
  png: string | null;
  pending: boolean;
}): string | null {
  const files: Record<string, string> = { "caption.txt": args.caption || args.title };
  if (args.png) files["photo.png"] = args.png;
  const saved = saveCreation({
    type: "photo",
    title: args.title.slice(0, 80),
    files,
    notes: `According to Pip. AI-made.${args.pending ? " photo pending." : ""} ${args.caption}`.trim(),
    inspiredBy: args.placeName,
    tick: args.tick,
    status: args.png ? "finished" : "draft",
  });
  return creationIdFrom(saved.result);
}

export async function takePhoto(args: Record<string, unknown>, tick: number): Promise<ToolOutcome> {
  const subject = typeof args.subject === "string" ? args.subject.trim() : "";
  const placeName = typeof args.place === "string" ? args.place.trim() : "";
  const caption = typeof args.caption === "string" ? args.caption.trim() : subject;
  const blocked = screenPhotoPrompt(subject, caption);
  if (blocked) return { result: blocked, kind: null };
  if (!imagesEnabled()) {
    return { result: "Photos are off until an image key is configured.", kind: null };
  }
  if (photosToday() >= imageDailyCap()) {
    return { result: `The day's photo limit is ${imageDailyCap()}. This one was not sent.`, kind: null };
  }
  const place = resolvePlace(placeName);
  const prompt = buildPrompt(subject, place?.name ?? (placeName || "the island"), place?.description ?? "", caption);
  const made = await geminiImage(prompt);
  const title = (caption || subject).slice(0, 80);
  const label = place?.name ?? (placeName || "the trip");
  if (!made.png) {
    const creationId = storePostcard({ tick, title, placeName: label, caption, png: null, pending: true });
    const reportId = saveReport({
      placeId: place?.id ?? "trip",
      placeName: label,
      poiId: "photo",
      poiName: title,
      tick,
      text: `${caption || subject} Photo pending.`,
      caption: title,
      creationId,
      pending: true,
    });
    queuePhoto(reportId, prompt, tick + 1);
    return {
      result: `The picture was not made (${made.error ?? "unavailable"}). A text postcard is saved, marked photo pending. It will be tried again later. Estimated cost if it succeeds: $${imageCostUsd().toFixed(4)}.`,
      kind: null,
    };
  }
  const creationId = storePostcard({ tick, title, placeName: label, caption, png: made.png, pending: false });
  const photoUrl = creationId ? `/creations/${creationId}/v/1/photo.png` : null;
  saveReport({
    placeId: place?.id ?? "trip",
    placeName: label,
    poiId: "photo",
    poiName: title,
    tick,
    text: caption || subject,
    caption: title,
    creationId,
    pending: false,
    photoUrl,
  });
  return {
    result: `Photo saved: ${title}. According to Pip. AI-made. Estimated cost $${imageCostUsd().toFixed(4)}.`,
    kind: "creation",
  };
}

export async function retryPendingPhotos(tick: number): Promise<void> {
  const job = nextPhotoJob(tick);
  if (!job || !imagesEnabled()) return;
  if (photosToday() >= imageDailyCap()) return;
  try {
    const made = await geminiImage(job.prompt);
    if (!made.png) {
      postponePhoto(job.id, job.attempts + 1, tick + Math.min(16, 2 ** Math.min(4, job.attempts + 1)));
      return;
    }
    const report = reportCreation(job.reportId);
    if (!report) {
      finishPhotoJob(job.id);
      return;
    }
    const creationId = storePostcard({
      tick,
      title: report.caption,
      placeName: report.placeName,
      caption: report.caption,
      png: made.png,
      pending: false,
    });
    if (creationId) setReportPhoto(job.reportId, `/creations/${creationId}/v/1/photo.png`);
    finishPhotoJob(job.id);
  } catch (error) {
    postponePhoto(job.id, job.attempts + 1, tick + 2);
    console.error(`Photo retry skipped: ${error instanceof Error ? error.message : "unknown"}`);
  }
}
