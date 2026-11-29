import fs from "node:fs";
import path from "node:path";
import { memoryDir } from "./env.js";

export type MemoryFile = "identity.md" | "interests.md" | "projects.md";
export type VersionedMemory = "identity.md" | "interests.md";

export type MemoryVersion = {
  version: number;
  body: string;
  createdAt: string;
};

function fullPath(file: MemoryFile): string {
  return path.join(memoryDir(), file);
}

function withNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

function writeAtomic(full: string, body: string): void {
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.tmp`;
  fs.writeFileSync(tmp, body, "utf8");
  fs.renameSync(tmp, full);
}

function isVersioned(file: MemoryFile): file is VersionedMemory {
  return file === "identity.md" || file === "interests.md";
}

function versionPath(file: VersionedMemory, version: number): string {
  return path.join(memoryDir(), `${file}.v${version}`);
}

function versionNumbers(file: VersionedMemory): number[] {
  const dir = memoryDir();
  if (!fs.existsSync(dir)) return [];
  const prefix = `${file}.v`;
  const numbers: number[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith(prefix)) continue;
    const suffix = name.slice(prefix.length);
    const parsed = Number(suffix);
    if (Number.isInteger(parsed) && parsed > 0 && String(parsed) === suffix) numbers.push(parsed);
  }
  return numbers;
}

export function readMemory(file: MemoryFile): string {
  const full = fullPath(file);
  if (!fs.existsSync(full)) return "";
  return fs.readFileSync(full, "utf8");
}

export function listMemoryVersions(file: VersionedMemory): MemoryVersion[] {
  return versionNumbers(file)
    .sort((a, b) => a - b)
    .map((version) => {
      const full = versionPath(file, version);
      return {
        version,
        body: fs.readFileSync(full, "utf8"),
        createdAt: fs.statSync(full).mtime.toISOString(),
      };
    });
}

function writeVersionFile(file: VersionedMemory, version: number, text: string): void {
  if (!Number.isInteger(version) || version < 1) return;
  const body = withNewline(text);
  if (!body.trim()) return;
  writeAtomic(versionPath(file, version), body);
}

function archiveVersions(file: VersionedMemory, next: string): void {
  const current = readMemory(file);
  const saved = new Set(listMemoryVersions(file).map((row) => row.body.trim()));
  const pending: string[] = [];
  if (current.trim() && !saved.has(current.trim())) pending.push(withNewline(current));
  if (next.trim() && next.trim() !== current.trim() && !saved.has(next.trim())) pending.push(withNewline(next));
  let version = versionNumbers(file).reduce((max, n) => Math.max(max, n), 0);
  for (const body of pending) {
    version += 1;
    writeAtomic(versionPath(file, version), body);
    saved.add(body.trim());
  }
}

export function writeMemory(file: MemoryFile, text: string): void {
  const body = withNewline(text);
  if (isVersioned(file)) archiveVersions(file, body);
  writeAtomic(fullPath(file), body);
}

/** Copies database identity history into identity.md.vN the first time files are missing. */
export function materialiseIdentityHistory(rows: { version: number; body: string }[]): void {
  if (listMemoryVersions("identity.md").length > 0) return;
  for (const row of [...rows].sort((a, b) => a.version - b.version)) {
    writeVersionFile("identity.md", row.version, row.body);
  }
}

/** Keeps the live file as a numbered version so the owner can read it back. */
export function ensureCurrentVersion(file: VersionedMemory): void {
  const text = readMemory(file);
  if (!text.trim()) return;
  const versions = listMemoryVersions(file);
  if (versions.some((row) => row.body.trim() === text.trim())) return;
  const next = versions.reduce((max, row) => Math.max(max, row.version), 0) + 1;
  writeVersionFile(file, next, text);
}

export function revertMemory(file: VersionedMemory, version: number): string | null {
  if (!Number.isInteger(version) || version < 1) return null;
  const found = listMemoryVersions(file).find((row) => row.version === version);
  if (!found) return null;
  writeMemory(file, found.body);
  return found.body;
}
