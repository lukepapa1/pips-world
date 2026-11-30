import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { WorldEvent } from "@pips/shared";
import { finishCreation, saveCreation } from "./creations.js";
import { deleteProject, insertProject, projectBySlug, type ProjectRow } from "./db.js";
import { publishedDir } from "./env.js";
import { artPage, injectBadge, readProjectFiles, slugify, type ProjectFile, type ProjectType } from "./publishCheck.js";
import { fileRequest } from "./requests.js";

function creationId(events: WorldEvent[]): string | null {
  for (const event of events) {
    if (event.kind === "creation_started" || event.kind === "creation_updated") return event.payload.creationId;
  }
  return null;
}

function fileRecord(files: ProjectFile[]): Record<string, string> {
  const record: Record<string, string> = {};
  for (const file of files) {
    record[file.name] = file.name.endsWith(".png")
      ? `data:image/png;base64,${file.data.toString("base64")}`
      : file.data.toString("utf8");
  }
  return record;
}

function uniqueSlug(name: string): string {
  const base = slugify(name);
  const taken = (slug: string) => projectBySlug(slug) !== null || fs.existsSync(path.join(publishedDir(), slug));
  if (!taken(base)) return base;
  for (let index = 2; index < 50; index += 1) {
    const next = `${base}-${index}`.slice(0, 60);
    if (!taken(next)) return next;
  }
  return `${base}-${randomUUID().slice(0, 6)}`;
}

function publishedFiles(title: string, files: ProjectFile[]): ProjectFile[] {
  const out = files.map((file) => {
    if (!file.name.endsWith(".html")) return file;
    return { name: file.name, data: Buffer.from(injectBadge(file.data.toString("utf8")), "utf8") };
  });
  const html = out.filter((file) => file.name.endsWith(".html"));
  if (html.length === 0) {
    const image = files.find((file) => file.name.endsWith(".svg") || file.name.endsWith(".png"));
    if (!image) return out;
    out.push({ name: "index.html", data: Buffer.from(injectBadge(artPage(title, image.name)), "utf8") });
    return out;
  }
  if (!html.some((file) => file.name === "index.html") && html.length === 1 && html[0]) {
    out.push({ name: "index.html", data: html[0].data });
  }
  return out;
}

function writeDraft(slug: string, title: string, files: ProjectFile[]): void {
  const dir = path.join(publishedDir(), slug);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const file of publishedFiles(title, files)) {
    const dest = path.resolve(dir, path.basename(file.name));
    if (dest !== dir && !dest.startsWith(dir + path.sep)) continue;
    fs.writeFileSync(dest, file.data);
  }
}

function removeDraft(slug: string, projectId: string): void {
  fs.rmSync(path.join(publishedDir(), slug), { recursive: true, force: true });
  deleteProject(projectId);
}

export function createProject(args: {
  type: unknown;
  name: unknown;
  files: unknown;
  tick: number;
}): { result: string; events: WorldEvent[] } {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name || name.length > 80) return { result: "A name needs 1 to 80 characters.", events: [] };
  const files = readProjectFiles(args.type, args.files);
  if (typeof files === "string") return { result: files, events: [] };
  const type = args.type as ProjectType;
  const saved = saveCreation({
    type,
    title: name,
    files: fileRecord(files),
    notes: "",
    inspiredBy: "",
    tick: args.tick,
  });
  const id = creationId(saved.events);
  if (!id) return saved;
  const slug = uniqueSlug(name);
  const projectId = randomUUID();
  writeDraft(slug, name, files);
  const now = new Date().toISOString();
  const project: ProjectRow = {
    id: projectId,
    creationId: id,
    slug,
    name,
    type,
    status: "draft",
    publicUrl: null,
    createdAt: now,
    publishedAt: null,
    publishedDay: null,
  };
  insertProject(project);
  const preview = `/published/${slug}/`;
  const filed = fileRequest({
    tick: args.tick,
    title: `Publish ${name}?`,
    body: `A ${type} called ${name} is ready to go out.\nPreview: ${preview}`,
    kind: "publish",
    target: projectId,
  });
  if (!filed.ok) {
    removeDraft(slug, projectId);
    return { result: filed.result, events: saved.events };
  }
  const finished = finishCreation(id, args.tick);
  const events = [...saved.events, ...finished.events];
  return {
    result: `Creation ${id} is saved: ${name}. A draft is waiting: Publish ${name}? Preview: ${preview}`,
    events,
  };
}
