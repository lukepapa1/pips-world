import fs from "node:fs";
import path from "node:path";
import { ownerDate } from "./clock.js";
import { saveCreation } from "./creations.js";
import { recordUsageCall, usageCallsForDay } from "./db.js";
import { repoRoot } from "./env.js";
import { resolvePlace } from "./explore.js";
import { broadcast } from "./hub.js";
import { landView } from "./landStore.js";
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

export function photoBrief(): string {
  if (!imagesEnabled()) return "";
  const count = photosToday();
  if (count === 0) return "No photo sent today. Send at least one picture of what you can see. More than one is welcome.";
  return `Photos sent today: ${count}. At least one is done. More are welcome.`;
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

export function imageFileFrom(payload: string): { data: string; fileName: string } | null {
  const marker = "base64,";
  const at = payload.indexOf(marker);
  const raw = (at >= 0 ? payload.slice(at + marker.length) : payload).replace(/\s/g, "");
  if (raw.length < 16) return null;
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { data: raw, fileName: "photo.png" };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { data: raw, fileName: "photo.jpg" };
  }
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    return { data: raw, fileName: "photo.webp" };
  }
  return null;
}

type MadeImage = { file: { data: string; fileName: string } | null; error: string | null; limited: boolean };

function publishLand(): void {
  broadcast({ type: "land", land: landView() });
}

async function geminiImage(prompt: string): Promise<MadeImage> {
  if (process.env.IMAGE_PROVIDER === "fake") {
    noteImageCall(0, "ok fake");
    return { file: imageFileFrom(TINY_PNG), error: null, limited: false };
  }
  const key = imageKey();
  if (!key) return { file: null, error: "No image key is configured.", limited: false };
  const base = (process.env.IMAGE_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/$/, "");
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${base}/models/${imageModel()}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
      }),
    });
  } catch (error) {
    return { file: null, error: error instanceof Error ? error.message : "The image request failed.", limited: false };
  }
  const latency = Date.now() - started;
  if (response.status === 429) {
    noteImageCall(latency, "limited");
    return { file: null, error: "The image service is rate limited.", limited: true };
  }
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string; status?: string };
    candidates?: { content?: { parts?: { inlineData?: { data?: string }; inline_data?: { data?: string } }[] } }[];
  } | null;
  if (!response.ok) {
    const message = body?.error?.message ?? `Image request failed (${response.status}).`;
    const unavailable = response.status === 400 || response.status === 403 || response.status === 404;
    noteImageCall(latency, unavailable ? "unavailable" : "error");
    return { file: null, error: message, limited: false };
  }
  const parts = (body?.candidates ?? []).flatMap((candidate) => candidate.content?.parts ?? []);
  const data = parts.map((part) => part.inlineData?.data ?? part.inline_data?.data).find((item) => item);
  const file = data ? imageFileFrom(data) : null;
  if (!file) {
    noteImageCall(latency, "error");
    return { file: null, error: data ? "The image service returned a picture that could not be read." : "The image service returned no picture.", limited: false };
  }
  noteImageCall(latency, `ok $${imageCostUsd().toFixed(4)}`);
  return { file, error: null, limited: false };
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

function placedVersion(result: string): { id: string; version: number } | null {
  const started = /Creation ([a-f0-9]+) is started:[\s\S]*Version (\d+)/.exec(result);
  if (started?.[1] && started[2]) return { id: started[1], version: Number(started[2]) };
  const updated = /Creation ([a-f0-9]+) version (\d+) is saved/.exec(result);
  if (updated?.[1] && updated[2]) return { id: updated[1], version: Number(updated[2]) };
  return null;
}

function storePostcard(args: {
  tick: number;
  title: string;
  placeName: string;
  caption: string;
  image: { data: string; fileName: string } | null;
  pending: boolean;
}): { id: string; version: number; url: string | null } | null {
  const files: Record<string, string> = { "caption.txt": args.caption || args.title };
  if (args.image) files[args.image.fileName] = args.image.data;
  const saved = saveCreation({
    type: "photo",
    title: args.title.slice(0, 80),
    files,
    notes: `According to Pip. AI-made.${args.pending ? " photo pending." : ""} ${args.caption}`.trim(),
    inspiredBy: args.placeName,
    tick: args.tick,
    status: args.image ? "finished" : "draft",
    allowSameNotes: Boolean(args.image),
  });
  const placed = placedVersion(saved.result);
  if (!placed) {
    console.log(`Photo was not stored: ${saved.result}`);
    return null;
  }
  const url = args.image ? `/creations/${placed.id}/v/${placed.version}/${args.image.fileName}` : null;
  return { ...placed, url };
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
  if (!made.file) {
    const stored = storePostcard({ tick, title, placeName: label, caption, image: null, pending: true });
    const reportId = saveReport({
      placeId: place?.id ?? "trip",
      placeName: label,
      poiId: "photo",
      poiName: title,
      tick,
      text: `${caption || subject} Photo pending.`,
      caption: title,
      creationId: stored?.id ?? null,
      pending: true,
    });
    queuePhoto(reportId, prompt, tick + 1);
    publishLand();
    return {
      result: `The picture was not made (${made.error ?? "unavailable"}). A text postcard is saved, marked photo pending. It will be tried again later. Estimated cost if it succeeds: $${imageCostUsd().toFixed(4)}.`,
      kind: null,
    };
  }
  const stored = storePostcard({ tick, title, placeName: label, caption, image: made.file, pending: false });
  if (!stored?.url) {
    const fallback = storePostcard({ tick, title, placeName: label, caption, image: null, pending: true });
    const reportId = saveReport({
      placeId: place?.id ?? "trip",
      placeName: label,
      poiId: "photo",
      poiName: title,
      tick,
      text: `${caption || subject} Photo pending.`,
      caption: title,
      creationId: fallback?.id ?? null,
      pending: true,
    });
    queuePhoto(reportId, prompt, tick + 1);
    publishLand();
    return {
      result: "The picture came back, but it could not be saved. A text postcard is saved, marked photo pending.",
      kind: null,
    };
  }
  saveReport({
    placeId: place?.id ?? "trip",
    placeName: label,
    poiId: "photo",
    poiName: title,
    tick,
    text: caption || subject,
    caption: title,
    creationId: stored.id,
    pending: false,
    photoUrl: stored.url,
  });
  publishLand();
  console.log(`Photo stored ${stored.url}`);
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
    if (!made.file) {
      postponePhoto(job.id, job.attempts + 1, tick + Math.min(16, 2 ** Math.min(4, job.attempts + 1)));
      return;
    }
    const report = reportCreation(job.reportId);
    if (!report) {
      finishPhotoJob(job.id);
      return;
    }
    const stored = storePostcard({
      tick,
      title: report.caption,
      placeName: report.placeName,
      caption: report.caption,
      image: made.file,
      pending: false,
    });
    if (!stored?.url) {
      postponePhoto(job.id, job.attempts + 1, tick + 2);
      return;
    }
    setReportPhoto(job.reportId, stored.url);
    finishPhotoJob(job.id);
    publishLand();
    console.log(`Photo stored ${stored.url}`);
  } catch (error) {
    postponePhoto(job.id, job.attempts + 1, tick + 2);
    console.error(`Photo retry skipped: ${error instanceof Error ? error.message : "unknown"}`);
  }
}
