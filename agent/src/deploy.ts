import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { dayFromTick } from "@pips/shared";
import { publishCreation, publishLibrary } from "./creations.js";
import { projectById, saveProject } from "./db.js";
import { publishedDir, redactSecrets } from "./env.js";

export class DeployFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeployFailed";
  }
}

type DeployRunner = (dir: string, slug: string) => string;

let runner: DeployRunner | null = null;

/** Tests pass a stand-in. The real path shells out to the CLI and keeps the token in the environment. */
export function setDeployRunner(next: DeployRunner | null): void {
  runner = next;
}

function provider(): "vercel" | "netlify" {
  const raw = (process.env.PUBLISH_PROVIDER ?? "").trim().toLowerCase();
  if (raw === "netlify") return "netlify";
  if (raw === "vercel") return "vercel";
  if (process.env.NETLIFY_AUTH_TOKEN?.trim() && !process.env.VERCEL_TOKEN?.trim()) return "netlify";
  if (process.env.VERCEL_TOKEN?.trim()) return "vercel";
  throw new DeployFailed("Publishing is not configured.");
}

function runCli(command: string, args: string[], cwd: string): string {
  const result = spawnSync(command, args, {
    cwd,
    env: process.env,
    encoding: "utf8",
    timeout: 180_000,
    shell: false,
  });
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  if (result.error) throw new DeployFailed(redactSecrets(result.error.message).slice(0, 240));
  if (result.status !== 0) {
    const line = output.trim().split("\n").filter(Boolean).at(-1) ?? "The deploy command failed.";
    throw new DeployFailed(redactSecrets(line).slice(0, 240));
  }
  const urls = [...output.matchAll(/https:\/\/[^\s]+/g)].map((match) => match[0].replace(/[),.;]+$/, ""));
  const url = urls.at(-1);
  if (!url) throw new DeployFailed("The deploy finished without a public URL.");
  return url;
}

function deployWithCli(dir: string, slug: string): string {
  const which = provider();
  if (which === "netlify") {
    const args = ["--yes", "netlify", "deploy", "--prod", "--dir", "."];
    const site = process.env.NETLIFY_SITE_ID?.trim();
    if (site) args.push("--site", site);
    return runCli("npx", args, dir);
  }
  return runCli("npx", ["--yes", "vercel", "deploy", "--prod", "--yes", "--name", slug], dir);
}

export function deployFolder(dir: string, slug: string): string {
  const url = runner ? runner(dir, slug) : deployWithCli(dir, slug);
  if (!/^https:\/\/\S+$/.test(url)) throw new DeployFailed("The deploy did not return a public URL.");
  return url;
}

export function releaseDraft(
  projectId: string,
  tick: number,
): { ok: true; effect: string } | { ok: false; error: string } {
  const project = projectById(projectId);
  if (!project) return { ok: false, error: "That draft could not be found." };
  if (project.status === "denied") return { ok: false, error: "That draft was denied." };
  if (project.status === "published" && project.publicUrl) {
    return { ok: true, effect: `It is public at ${project.publicUrl}` };
  }
  const dir = path.join(publishedDir(), project.slug);
  if (!fs.existsSync(path.join(dir, "index.html"))) return { ok: false, error: "That draft has no page to publish." };
  let url: string;
  try {
    url = deployFolder(dir, project.slug);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The deploy did not finish.";
    return { ok: false, error: redactSecrets(message).slice(0, 240) };
  }
  saveProject({
    ...project,
    status: "published",
    publicUrl: url,
    publishedAt: new Date().toISOString(),
    publishedDay: dayFromTick(tick),
  });
  publishCreation(project.creationId);
  publishLibrary();
  return { ok: true, effect: `It is public at ${url}` };
}

export function holdDraft(projectId: string): void {
  const project = projectById(projectId);
  if (!project || project.status !== "draft") return;
  saveProject({ ...project, status: "denied" });
}
