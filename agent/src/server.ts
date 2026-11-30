import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocketServer, type RawData } from "ws";
import type { ClientMessage, SeasonPreview, SnapshotMessage } from "@pips/shared";
import { isGrowthPace } from "@pips/shared";
import { approveBlueprint, latestPreviewBody, rollbackBlueprint, setApproval } from "./blueprints.js";
import { blueprintApprovalRequired, listBlueprints, listPaths } from "./db.js";
import { servePreview } from "./preview.js";
import { isSeason } from "@pips/shared";
import {
  authRequired,
  authorized,
  checkPassword,
  clearCookie,
  clientAddress,
  loginPage,
  sessionCookie,
} from "./auth.js";
import { lastTickAt } from "./db.js";
import { redactSecrets, publishedDir, worldDistDir } from "./env.js";
import {
  decideRequest,
  hideDiary,
  isPaused,
  listDiary,
  listDigests,
  listEvents,
  listJournal,
  listDisplays,
  listRequests,
  listPlots,
  listWorldObjects,
  markAllDiaryRead,
  markDigestRead,
  maxTick,
  rememberIdentity,
  setPausedFlag,
} from "./db.js";
import { readMemory, revertMemory } from "./memory.js";
import { dayFromTick } from "@pips/shared";
import { chatEnabled, chatHistory, replyToChat } from "./chat.js";
import { demoMode } from "./env.js";
import { addSocket, broadcast, removeSocket } from "./hub.js";
import { generateDailyDigest, resolveDigestDay } from "./digest.js";
import { statusReport } from "./status.js";
import { markTraitsSeen, traitsFace, traitsView } from "./traits.js";
import { handlePush } from "./push.js";
import { tickInProgress, runAgentTick } from "./loop.js";
import { currentWorldState, setSeasonPreview } from "./season.js";
import { overviewPayload, publicOverviewEnabled } from "./overview.js";
import { currentTick, initTickFromDb } from "./tickState.js";
import { buildResetPlan, commitReset, formatResetPlan } from "./reset.js";
import { landView } from "./landStore.js";
import { adminPage, adminReport } from "./admin.js";
import { ledgerView } from "./budget.js";
import { completePurchase, replyToRequest, settleRequest } from "./requests.js";
import { DeployFailed } from "./deploy.js";
import { endStudy, growthView, setAwakeHours, setPace, setReadCap } from "./growth.js";
import {
  archiveCreation,
  libraryView,
  publicCreationsEnabled,
  publicPage,
  publishCreation,
  resolveCreationFile,
  saveThumbnailPng,
  setCreationMaxMb,
  setPublicCreations,
  setStorageBudgetMb,
  starCreation,
  unpublishCreation,
  zipVersion,
} from "./creations.js";
import { rescheduleTick } from "./schedule.js";
import { mechanicView, rollbackMechanic } from "./mechanics.js";
import { workshopShotFile } from "./workshopShot.js";

function snapshot(): SnapshotMessage {
  const tick = Math.max(currentTick(), maxTick());
  return {
    type: "snapshot",
    events: listEvents(),
    diary: listDiary(),
    journal: listJournal(),
    requests: listRequests(),
    digests: listDigests(),
    paused: isPaused(),
    tick,
    day: dayFromTick(tick),
    world: currentWorldState(),
    objects: listWorldObjects(),
    blueprints: listBlueprints(),
    paths: listPaths(),
    blueprintApproval: blueprintApprovalRequired(),
    growth: growthView(),
    creations: libraryView(),
    plots: [],
    land: landView(),
    displays: listDisplays(),
    mechanics: mechanicView(),
    budget: ledgerView(),
  };
}

function textOf(data: RawData): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data).toString("utf8");
}

function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > 8_000) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const message = value as {
    type?: unknown;
    requestId?: unknown;
    decision?: unknown;
    paused?: unknown;
    season?: unknown;
    id?: unknown;
    required?: unknown;
    name?: unknown;
    version?: unknown;
    pace?: unknown;
    start?: unknown;
    end?: unknown;
    cap?: unknown;
    favourite?: unknown;
    enabled?: unknown;
    megabytes?: unknown;
    note?: unknown;
    file?: unknown;
  };
  if (message.type === "hide_diary" && typeof message.id === "string" && message.id.trim()) {
    return { type: "hide_diary", id: message.id };
  }
  if (message.type === "mark_diary_read") return { type: "mark_diary_read" };
  if (message.type === "mark_digest_read" && typeof message.id === "string" && message.id.trim()) {
    return { type: "mark_digest_read", id: message.id };
  }
  if (message.type === "set_season_preview" && isPreview(message.season)) {
    return { type: "set_season_preview", season: message.season };
  }
  if (message.type === "set_paused" && typeof message.paused === "boolean") {
    return { type: "set_paused", paused: message.paused };
  }
  if (message.type === "set_blueprint_approval" && typeof message.required === "boolean") {
    return { type: "set_blueprint_approval", required: message.required };
  }
  if (
    message.type === "revert_memory" &&
    (message.file === "identity" || message.file === "interests") &&
    typeof message.version === "number" &&
    Number.isInteger(message.version)
  ) {
    return { type: "revert_memory", file: message.file, version: message.version };
  }
  if (
    message.type === "rollback_mechanic" &&
    typeof message.name === "string" &&
    typeof message.version === "number" &&
    Number.isInteger(message.version)
  ) {
    return { type: "rollback_mechanic", name: message.name, version: message.version };
  }
  if (
    (message.type === "rollback_blueprint" || message.type === "approve_blueprint") &&
    typeof message.name === "string" &&
    typeof message.version === "number" &&
    Number.isInteger(message.version)
  ) {
    return { type: message.type, name: message.name, version: message.version };
  }
  if (message.type === "set_growth_pace" && isGrowthPace(message.pace)) {
    return { type: "set_growth_pace", pace: message.pace };
  }
  if (message.type === "set_awake_hours" && typeof message.start === "number" && typeof message.end === "number") {
    return { type: "set_awake_hours", start: message.start, end: message.end };
  }
  if (message.type === "set_read_cap" && typeof message.cap === "number") {
    return { type: "set_read_cap", cap: message.cap };
  }
  if (message.type === "end_study" && typeof message.id === "string" && message.id.trim()) {
    return { type: "end_study", id: message.id };
  }
  if (
    (message.type === "archive_creation" || message.type === "publish_creation" || message.type === "unpublish_creation") &&
    typeof message.id === "string" &&
    message.id.trim()
  ) {
    return { type: message.type, id: message.id };
  }
  if (message.type === "star_creation" && typeof message.id === "string" && typeof message.favourite === "boolean") {
    return { type: "star_creation", id: message.id, favourite: message.favourite };
  }
  if (message.type === "set_creations_public" && typeof message.enabled === "boolean") {
    return { type: "set_creations_public", enabled: message.enabled };
  }
  if (message.type === "set_storage_budget" && typeof message.megabytes === "number") {
    return { type: "set_storage_budget", megabytes: message.megabytes };
  }
  if (message.type === "set_creation_max" && typeof message.megabytes === "number") {
    return { type: "set_creation_max", megabytes: message.megabytes };
  }
  if (
    message.type === "decide_request" &&
    typeof message.requestId === "string" &&
    (message.decision === "approved" || message.decision === "denied")
  ) {
    return {
      type: "decide_request",
      requestId: message.requestId,
      decision: message.decision,
      note: typeof message.note === "string" ? message.note.slice(0, 200) : "",
    };
  }
  if (message.type === "reply_request" && typeof message.requestId === "string" && typeof message.note === "string") {
    return { type: "reply_request", requestId: message.requestId, note: message.note.slice(0, 200) };
  }
  if (message.type === "complete_purchase" && typeof message.requestId === "string") {
    return { type: "complete_purchase", requestId: message.requestId };
  }
  return null;
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 20_000) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function isLocal(req: http.IncomingMessage): boolean {
  const address = req.socket.remoteAddress ?? "";
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function isPreview(value: unknown): value is SeasonPreview {
  return value === "auto" || isSeason(value);
}

function pathnameOf(url: string | undefined): string {
  if (!url) return "/";
  try {
    return new URL(url, "http://127.0.0.1").pathname;
  } catch {
    return "/";
  }
}

const FILE_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
  ".map": "application/json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
};

function sendHtml(res: http.ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(html);
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function loggedOut(req: http.IncomingMessage, res: http.ServerResponse): void {
  res.writeHead(303, { Location: "/login", "set-cookie": clearCookie(req) });
  res.end();
}

async function postedPassword(req: http.IncomingMessage): Promise<string> {
  const raw = await readBody(req);
  const type = req.headers["content-type"] ?? "";
  if (type.includes("application/json")) {
    const body = JSON.parse(raw) as { password?: unknown };
    return typeof body.password === "string" ? body.password : "";
  }
  return new URLSearchParams(raw).get("password") ?? "";
}

function serveWorld(pathname: string, res: http.ServerResponse): boolean {
  const root = worldDistDir();
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const file = path.resolve(root, relative);
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403, { "content-type": "text/plain" });
    res.end("Forbidden");
    return true;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  const ext = path.extname(file).toLowerCase();
  const cache =
    ext === ".html" || file.endsWith("sw.js") || ext === ".webmanifest" ? "no-store" : "public, max-age=86400";
  res.writeHead(200, {
    "content-type": FILE_TYPES[ext] ?? "application/octet-stream",
    "cache-control": cache,
  });
  fs.createReadStream(file).pipe(res);
  return true;
}

function publicAsset(pathname: string): boolean {
  return (
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname === "/offline.html" ||
    pathname.startsWith("/icons/")
  );
}

function servePublished(pathname: string, res: http.ServerResponse): boolean {
  if (pathname !== "/published" && !pathname.startsWith("/published/")) return false;
  const root = publishedDir();
  let relative = "";
  try {
    relative = decodeURIComponent(pathname.slice("/published/".length));
  } catch {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("Bad path");
    return true;
  }
  if (!relative || relative.endsWith("/")) relative += "index.html";
  const file = path.resolve(root, relative);
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return true;
  }
  let target = file;
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) target = path.join(file, "index.html");
  if (!target.startsWith(root + path.sep) || path.basename(target).startsWith(".")) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return true;
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return true;
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    "content-type": FILE_TYPES[ext] ?? "application/octet-stream",
    "cache-control": "no-store",
  });
  fs.createReadStream(target).pipe(res);
  return true;
}

function serveCreation(pathname: string, res: http.ServerResponse): boolean {
  if (pathname === "/public") {
    const html = publicPage();
    if (!html) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("This page is off.");
      return true;
    }
    sendHtml(res, 200, html);
    return true;
  }
  const zip = pathname.match(/^\/creations\/([a-f0-9]{8,36})\/v\/(\d+)\.zip$/);
  if (zip?.[1] && zip[2]) {
    const body = zipVersion(zip[1], Number(zip[2]));
    if (!body) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return true;
    }
    res.writeHead(200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${zip[1]}-v${zip[2]}.zip"`,
      "cache-control": "no-store",
    });
    res.end(body);
    return true;
  }
  const file = pathname.match(/^\/(?:public\/)?creations\/([a-f0-9]{8,36})\/v\/(\d+)\/([^/]+)$/);
  if (!file?.[1] || !file[2] || !file[3]) return false;
  const found = resolveCreationFile(file[1], Number(file[2]), decodeURIComponent(file[3]), pathname.startsWith("/public/"));
  if (!found) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return true;
  }
  const ext = path.extname(found.file).toLowerCase();
  res.writeHead(200, {
    "content-type": FILE_TYPES[ext] ?? "application/octet-stream",
    "cache-control": "no-store",
  });
  fs.createReadStream(found.file).pipe(res);
  return true;
}

function operatorRoute(method: string | undefined, pathname: string): boolean {
  return method === "POST" && (pathname === "/api/tick" || pathname === "/api/digest");
}

export function startServer(): http.Server {
  const port = Number(process.env.PORT) || 3001;
  const server = http.createServer((req, res) => {
    const pathname = pathnameOf(req.url);
    if (req.method === "GET" && pathname === "/health") {
      sendJson(res, 200, { ok: true, lastTickAt: lastTickAt() });
      return;
    }
    if (isLocal(req) && req.method === "GET" && servePreview(req, res, pathname)) return;
    if (isLocal(req) && req.method === "GET" && pathname === "/api/blueprint-spec") {
      const name = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("name") ?? "";
      const body = latestPreviewBody(name);
      if (!body) {
        sendJson(res, 404, { ok: false, message: "No blueprint." });
        return;
      }
      sendJson(res, 200, body);
      return;
    }
    if (pathname === "/login" && (req.method === "GET" || req.method === "POST")) {
      if (!authRequired()) {
        sendHtml(res, 200, loginPage("off"));
        return;
      }
      if (req.method === "GET") {
        if (authorized(req)) {
          res.writeHead(303, { Location: "/" });
          res.end();
          return;
        }
        sendHtml(res, 200, loginPage("form"));
        return;
      }
      postedPassword(req)
        .then((password) => {
          const result = checkPassword(password, clientAddress(req));
          if (result === "ok") {
            res.writeHead(303, { Location: "/", "set-cookie": sessionCookie(req) });
            res.end();
            console.log("Owner logged in.");
            return;
          }
          if (result === "limited") {
            console.log("Login rate limited.");
            sendHtml(res, 429, loginPage("limited"));
            return;
          }
          console.log("Login failed.");
          sendHtml(res, 401, loginPage("bad"));
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Login failed.";
          console.error(redactSecrets(`Login failed: ${message}`));
          sendHtml(res, 400, loginPage("bad"));
        });
      return;
    }
    if (req.method === "POST" && pathname === "/logout") {
      loggedOut(req, res);
      return;
    }
    if (
      authRequired() &&
      !operatorRoute(req.method, pathname) &&
      !authorized(req) &&
      !publicAsset(pathname) &&
      !(publicCreationsEnabled() && (pathname === "/public" || pathname.startsWith("/public/"))) &&
      !(publicOverviewEnabled() && pathname === "/public/overview")
    ) {
      if (pathname === "/") {
        sendHtml(res, 200, loginPage("form"));
        return;
      }
      sendJson(res, 401, { ok: false, message: "Login required." });
      return;
    }
    if (req.method === "GET" && pathname === "/api/workshop-shot") {
      const params = new URL(req.url ?? "/", "http://127.0.0.1").searchParams;
      const file = workshopShotFile(params.get("name") ?? "", Number(params.get("version")));
      if (!file) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (req.method === "POST" && pathname === "/api/creation-thumb") {
      readBody(req)
        .then((raw) => {
          const body = JSON.parse(raw) as { id?: unknown; version?: unknown; png?: unknown };
          const id = typeof body.id === "string" ? body.id : "";
          const version = typeof body.version === "number" ? body.version : Number(body.version);
          const pngField = typeof body.png === "string" ? body.png : "";
          const marker = "base64,";
          const at = pngField.indexOf(marker);
          const rawPng = at >= 0 ? pngField.slice(at + marker.length) : pngField;
          const png = Buffer.from(rawPng.replace(/\s/g, ""), "base64");
          const error = saveThumbnailPng(id, version, png);
          if (error) sendJson(res, 400, { ok: false, message: error });
          else sendJson(res, 200, { ok: true });
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Thumbnail upload failed.";
          console.log(`Creation thumbnail upload failed: ${message}`);
          sendJson(res, 400, { ok: false, message: "Thumbnail upload failed." });
        });
      return;
    }
    if (req.method === "GET" && servePublished(pathname, res)) return;
    if (req.method === "GET" && serveCreation(pathname, res)) return;
    if (req.method === "GET" && (pathname === "/api/overview" || pathname === "/public/overview")) {
      if (pathname === "/public/overview" && !publicOverviewEnabled()) {
        sendJson(res, 404, { ok: false, message: "Not found" });
        return;
      }
      sendJson(res, 200, overviewPayload(pathname === "/api/overview"));
      return;
    }
    if (req.method === "GET" && pathname === "/admin") {
      sendHtml(res, 200, adminPage());
      return;
    }
    if (req.method === "GET" && pathname === "/api/admin") {
      sendJson(res, 200, adminReport());
      return;
    }
    if (req.method === "POST" && pathname === "/api/admin/reset") {
      const type = req.headers["content-type"] ?? "";
      readBody(req)
        .then(async (raw) => {
          let confirm = "";
          if (type.includes("application/json")) {
            const body = JSON.parse(raw) as { confirm?: unknown };
            confirm = typeof body.confirm === "string" ? body.confirm.trim() : "";
          } else {
            confirm = (new URLSearchParams(raw).get("confirm") ?? "").trim();
          }
          const plan = buildResetPlan();
          console.log(formatResetPlan(plan, "confirm"));
          const result = await commitReset(confirm, plan, tickInProgress());
          if (!result.ok) {
            const status = result.reason.includes("PAUSED") || result.reason.includes("tick") ? 409 : 400;
            if (type.includes("application/json")) sendJson(res, status, result);
            else sendHtml(res, status, adminPage(new Date(), { ok: false, text: result.reason }));
            return;
          }
          initTickFromDb();
          broadcast(snapshot());
          broadcast({ type: "plots", plots: listPlots() });
          const text = `Reset complete. Archive: ${result.archive}. Pip stays paused. The next tick is his first.`;
          console.log(text);
          if (type.includes("application/json")) sendJson(res, 200, { ok: true, archive: result.archive });
          else sendHtml(res, 200, adminPage(new Date(), { ok: true, text }));
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Reset failed.";
          console.error(redactSecrets(message));
          if (type.includes("application/json")) sendJson(res, 400, { ok: false, reason: "Reset failed." });
          else sendHtml(res, 400, adminPage(new Date(), { ok: false, text: "Reset failed." }));
        });
      return;
    }
    if (req.method === "GET" && pathname === "/api/status") {
      sendJson(res, 200, statusReport());
      return;
    }
    if (req.method === "GET" && pathname === "/api/traits") {
      const part = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("part");
      sendJson(res, 200, part === "face" ? { face: traitsFace() } : traitsView());
      return;
    }
    if (req.method === "POST" && pathname === "/api/traits/seen") {
      markTraitsSeen();
      sendJson(res, 200, { ok: true, face: traitsFace() });
      return;
    }
    if (req.method === "GET" && pathname === "/api/health") {
      const snap = snapshot();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          tick: snap.tick,
          day: snap.day,
          paused: snap.paused,
          events: snap.events.length,
          season: snap.world.season,
          preview: snap.world.preview,
          mode: demoMode() ? "demo" : "agent",
          chat: chatEnabled(),
        }),
      );
      return;
    }
    if (req.method === "GET" && req.url?.startsWith("/api/chat")) {
      const session = new URL(req.url, "http://127.0.0.1").searchParams.get("session");
      const history = chatHistory(session);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(history));
      return;
    }
    if (req.method === "POST" && req.url === "/api/chat") {
      readBody(req)
        .then((raw) => {
          const body = JSON.parse(raw) as { sessionId?: unknown; text?: unknown };
          const text = typeof body.text === "string" ? body.text : "";
          return replyToChat(body.sessionId, text);
        })
        .then((result) => {
          res.writeHead(result.status, { "content-type": "application/json" });
          res.end(JSON.stringify(result));
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Chat failed.";
          console.error(redactSecrets(`Chat failed: ${message}`));
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, message: "Could not read that message." }));
        });
      return;
    }
    if (req.method === "POST" && req.url === "/api/digest") {
      if (!isLocal(req)) {
        res.writeHead(403, { "content-type": "text/plain" });
        res.end("Local only");
        return;
      }
      if (tickInProgress()) {
        res.writeHead(409, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, message: "A tick is already running." }));
        return;
      }
      readBody(req)
        .then((raw) => {
          let requested: number | undefined;
          if (raw.trim()) {
            const body = JSON.parse(raw) as { day?: unknown };
            if (body.day !== undefined) {
              if (typeof body.day !== "number") throw new Error("Day must be a number.");
              requested = body.day;
            }
          }
          const day = resolveDigestDay(requested);
          return generateDailyDigest(day, true).then((result) => ({ day, result }));
        })
        .then(({ day, result }) => {
          if (result) broadcast({ type: "digest", digest: result.digest });
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true, day, digest: result?.digest ?? null, channels: result?.channels ?? [] }));
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Digest failed.";
          console.error(redactSecrets(`Digest failed: ${message}`));
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, message }));
        });
      return;
    }
    if (req.method === "POST" && req.url === "/api/tick") {
      if (!isLocal(req)) {
        res.writeHead(403, { "content-type": "text/plain" });
        res.end("Local only");
        return;
      }
      if (demoMode()) {
        res.writeHead(409, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, message: "DEMO_MODE is on. Unset it to run a real tick." }));
        return;
      }
      runAgentTick()
        .then((result) => {
          res.writeHead(result.ok ? 200 : 409, { "content-type": "application/json" });
          res.end(JSON.stringify(result));
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Tick failed.";
          console.error(redactSecrets(`Tick failed: ${message}`));
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, message: "Tick failed." }));
        });
      return;
    }
    if (pathname.startsWith("/api/push")) {
      const method = req.method ?? "GET";
      const incoming = method === "GET" || method === "HEAD" ? Promise.resolve("") : readBody(req);
      incoming
        .then((raw) => handlePush(method, pathname, raw))
        .then((result) => {
          if (!result) {
            res.writeHead(404, { "content-type": "text/plain" });
            res.end("Not found");
            return;
          }
          sendJson(res, result.status, result.body);
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Push failed.";
          console.error(redactSecrets(`Push failed: ${message}`));
          sendJson(res, 400, { ok: false, message: "Could not read that." });
        });
      return;
    }
    if ((req.method === "GET" || req.method === "HEAD") && serveWorld(pathname, res)) return;
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    if (pathnameOf(req.url) !== "/ws") {
      socket.destroy();
      return;
    }
    if (authRequired() && !authorized(req)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });
  wss.on("connection", (socket) => {
    addSocket(socket);
    socket.send(JSON.stringify(snapshot()));

    socket.on("message", (data) => {
      const message = parseClientMessage(textOf(data));
      if (!message) return;

      if (message.type === "hide_diary") {
        hideDiary(message.id);
        broadcast(snapshot());
        return;
      }

      if (message.type === "mark_diary_read") {
        const readAt = markAllDiaryRead();
        if (readAt) broadcast({ type: "diary_read", readAt });
        return;
      }

      if (message.type === "mark_digest_read") {
        const marked = markDigestRead(message.id);
        if (marked) broadcast({ type: "digest_read", id: marked.id, readAt: marked.readAt });
        return;
      }

      if (message.type === "set_season_preview") {
        setSeasonPreview(message.season);
        return;
      }

      const tick = Math.max(currentTick(), maxTick());
      if (
        message.type === "set_blueprint_approval" ||
        message.type === "set_growth_pace" ||
        message.type === "set_awake_hours" ||
        message.type === "set_read_cap" ||
        message.type === "set_creations_public" ||
        message.type === "set_storage_budget" ||
        message.type === "set_creation_max"
      ) {
        return;
      }
      if (message.type === "archive_creation") {
        const error = archiveCreation(message.id);
        if (error) socket.send(JSON.stringify({ type: "error", message: error }));
        return;
      }
      if (message.type === "star_creation") {
        const error = starCreation(message.id, message.favourite);
        if (error) socket.send(JSON.stringify({ type: "error", message: error }));
        return;
      }
      if (message.type === "publish_creation" || message.type === "unpublish_creation") {
        const error =
          message.type === "publish_creation" ? publishCreation(message.id) : unpublishCreation(message.id);
        if (error) socket.send(JSON.stringify({ type: "error", message: error }));
        return;
      }
      if (message.type === "end_study") {
        const outcome = endStudy(message.id, "Ended from the Growth panel.");
        if (!outcome.result.endsWith("is closed.")) {
          socket.send(JSON.stringify({ type: "error", message: outcome.result }));
        }
        return;
      }
      if (message.type === "revert_memory") {
        const file = message.file === "interests" ? "interests.md" : "identity.md";
        const before = readMemory(file);
        const body = revertMemory(file, message.version);
        if (!body) {
          socket.send(JSON.stringify({ type: "error", message: "That version is not on file." }));
          return;
        }
        if (file === "identity.md") rememberIdentity(before, body);
        broadcast({ type: "memory_reverted", file: message.file, version: message.version });
        return;
      }
      if (message.type === "rollback_mechanic") {
        const error = rollbackMechanic(message.name, message.version, tick);
        if (error) socket.send(JSON.stringify({ type: "error", message: error }));
        return;
      }
      if (message.type === "rollback_blueprint" || message.type === "approve_blueprint") {
        const error =
          message.type === "rollback_blueprint"
            ? rollbackBlueprint(message.name, message.version, tick)
            : approveBlueprint(message.name, message.version, tick);
        if (error) socket.send(JSON.stringify({ type: "error", message: error }));
        else if (message.type === "approve_blueprint") {
          const target = `${message.name}@${message.version}`;
          const linked = listRequests().find((row) => row.status === "waiting" && row.target === target);
          if (linked) {
            const event = decideRequest(linked.id, "approved", tick, {
              effect: `${message.name} version ${message.version} is live.`,
            });
            if (event) broadcast({ type: "event", event });
          }
        }
        return;
      }
      if (message.type === "reply_request") {
        const error = replyToRequest(message.requestId, message.note);
        if (error) socket.send(JSON.stringify({ type: "error", message: error }));
        return;
      }
      if (message.type === "complete_purchase") {
        const bought = completePurchase(message.requestId, tick);
        if (!bought) {
          socket.send(JSON.stringify({ type: "error", message: "That purchase is not waiting on you." }));
          return;
        }
        broadcast({ type: "event", event: bought });
        console.log(`Purchase marked done: ${message.requestId}`);
        return;
      }
      if (message.type === "set_paused") {
        const event = setPausedFlag(message.paused, tick);
        if (event) {
          broadcast({ type: "event", event });
          console.log(message.paused ? "PAUSED flag set." : "PAUSED flag cleared.");
        }
        return;
      }

      let event;
      try {
        event = settleRequest(message.requestId, message.decision, tick, message.note ?? "");
      } catch (error) {
        if (error instanceof DeployFailed) {
          socket.send(JSON.stringify({ type: "error", message: error.message }));
          return;
        }
        throw error;
      }
      if (!event) {
        socket.send(
          JSON.stringify({
            type: "error",
            message: "That request is no longer waiting.",
          }),
        );
        return;
      }
      broadcast({ type: "event", event });
      console.log(`Request ${message.decision}: ${message.requestId}`);
    });

    socket.on("close", () => removeSocket(socket));
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`Agent listening on http://localhost:${port}`);
    console.log(`WebSocket at ws://localhost:${port}/ws`);
  });

  return server;
}
