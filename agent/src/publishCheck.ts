import path from "node:path";

/** Hosts a published page may load a script from. A fetch to one of these is still another site. */
export const SCRIPT_ALLOWLIST = ["cdn.jsdelivr.net"] as const;

export const PROJECT_TYPES = ["site", "game", "art"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const MAX_PROJECT_BYTES = 2 * 1024 * 1024;
const MAX_FILES = 12;
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/;
const EXTENSIONS = [".html", ".css", ".js", ".png", ".svg"];

export type ProjectFile = { name: string; data: Buffer };

export function isProjectType(value: unknown): value is ProjectType {
  return typeof value === "string" && (PROJECT_TYPES as readonly string[]).includes(value);
}

export function slugify(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "page";
}

function isRemote(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("mailto:") || trimmed.startsWith("tel:")) return false;
  if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return false;
  if (trimmed.startsWith("//")) return true;
  return /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
}

function hostOf(value: string): string | null {
  try {
    const url = new URL(value.startsWith("//") ? `https:${value}` : value);
    return url.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function allowedScriptHost(value: string): boolean {
  const host = hostOf(value);
  return host !== null && (SCRIPT_ALLOWLIST as readonly string[]).includes(host);
}

function checkScriptSrc(src: string): string | null {
  if (/^\s*javascript:/i.test(src) || /^\s*data:/i.test(src)) {
    return "Scripts can only load from this page, or from the allowlist.";
  }
  if (!isRemote(src)) return null;
  if (allowedScriptHost(src)) return null;
  return `Scripts can only load from this page, or from ${SCRIPT_ALLOWLIST.join(", ")}.`;
}

function attrMap(raw: string): Map<string, string> {
  const found = new Map<string, string>();
  const pattern = /([^\s=\/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of raw.matchAll(pattern)) {
    const name = (match[1] ?? "").toLowerCase();
    if (!name) continue;
    found.set(name, match[2] ?? match[3] ?? match[4] ?? "");
  }
  return found;
}

function remoteList(value: string): boolean {
  return value.split(",").some((part) => {
    const target = part.trim().split(/\s+/)[0] ?? "";
    return target !== "" && isRemote(target);
  });
}

function checkCss(css: string): string | null {
  for (const match of css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    const target = match[2] ?? "";
    if (isRemote(target)) return "This page calls another site.";
  }
  for (const match of css.matchAll(/@import\s+(?:url\(\s*)?['"]([^'"]+)['"]/gi)) {
    if (isRemote(match[1] ?? "")) return "This page calls another site.";
  }
  return null;
}

function argumentOf(code: string, start: number): string | null {
  const window = code.slice(start, start + 180);
  const literal = /['"`]([^'"`]+)['"`]/.exec(window);
  return literal?.[1] ?? null;
}

function checkCalls(code: string): string | null {
  const calls =
    /\bfetch\s*\(|\bsendBeacon\s*\(|\bimportScripts\s*\(|\bnew\s+WebSocket\b|\bnew\s+EventSource\b|\bnew\s+RTCPeerConnection\b|\bWebSocket\s*\(|\bEventSource\s*\(/g;
  for (const match of code.matchAll(calls)) {
    const target = argumentOf(code, match.index ?? 0);
    if (target === null) return "This page calls the network in a way that is not a fixed address on the page.";
    if (isRemote(target)) return "This page calls another site.";
  }
  if (/\bXMLHttpRequest\b/.test(code)) {
    const opens = [...code.matchAll(/\.open\s*\(\s*['"][^'"]*['"]\s*,\s*['"]([^'"]+)['"]/g)];
    if (opens.length === 0) return "This page calls another site.";
    for (const open of opens) {
      if (isRemote(open[1] ?? "")) return "This page calls another site.";
    }
  }
  for (const match of code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g)) {
    if (isRemote(match[1] ?? "")) return "This page calls another site.";
  }
  if (/\bimport\s*\(\s*(?!['"])/.test(code)) {
    return "This page calls the network in a way that is not a fixed address on the page.";
  }
  for (const match of code.matchAll(/\.src\s*=\s*['"]([^'"]+)['"]/g)) {
    const problem = checkScriptSrc(match[1] ?? "");
    if (problem) return problem;
  }
  return null;
}

function checkHtml(html: string): string | null {
  if (/<\s*form\b/i.test(html) || /\bformaction\s*=/i.test(html)) {
    return "A published page cannot include a form that submits data.";
  }
  for (const match of html.matchAll(/<([a-zA-Z][\w:-]*)\b([^>]*)>/g)) {
    const tag = (match[1] ?? "").toLowerCase();
    const attrs = attrMap(match[2] ?? "");
    if (tag === "script") {
      const src = attrs.get("src");
      if (src) {
        const problem = checkScriptSrc(src);
        if (problem) return problem;
      }
    }
    if (tag === "a") {
      const href = attrs.get("href") ?? "";
      if (/^\s*javascript:/i.test(href)) return "That link is not allowed.";
      continue;
    }
    if (tag === "meta" && /refresh/i.test(attrs.get("http-equiv") ?? "") && remoteList(attrs.get("content") ?? "")) {
      return "This page calls another site.";
    }
    for (const [name, value] of attrs) {
      if (tag === "script" && name === "src") continue;
      if ((name === "src" || name === "href" || name.endsWith(":href") || name === "srcset") && remoteList(value)) {
        return "This page calls another site.";
      }
    }
  }
  const css = checkCss(html);
  if (css) return css;
  return checkCalls(html);
}

function checkText(name: string, text: string): string | null {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".html" || ext === ".svg") return checkHtml(text);
  if (ext === ".css") return checkCss(text);
  if (ext === ".js") return checkCalls(text);
  return null;
}

function decodeFile(name: string, content: string): ProjectFile | string {
  if (!NAME_OK.test(name) || name.includes("..")) return `“${name}” is not a safe file name.`;
  const ext = path.extname(name).toLowerCase();
  if (!EXTENSIONS.includes(ext)) return "Projects use html, css, js, png, and svg.";
  if (ext === ".png") {
    const marker = "base64,";
    const at = content.indexOf(marker);
    const raw = at >= 0 ? content.slice(at + marker.length) : content.trim();
    const data = Buffer.from(raw.replace(/\s/g, ""), "base64");
    if (data.length < 8 || data[0] !== 0x89 || data[1] !== 0x50) return `${name} is not a png.`;
    return { name, data };
  }
  if (content.includes("\0")) return `${name} needs to be text.`;
  return { name, data: Buffer.from(content, "utf8") };
}

export function readProjectFiles(type: unknown, value: unknown): ProjectFile[] | string {
  if (!isProjectType(type)) return "type must be site, game, or art.";
  let record = value;
  if (typeof record === "string") {
    try {
      record = JSON.parse(record) as unknown;
    } catch {
      return "files need to be an object of file name to contents.";
    }
  }
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return "files need to be an object of file name to contents.";
  }
  const entries = Object.entries(record as Record<string, unknown>);
  if (entries.length === 0) return "A project needs at least one file.";
  if (entries.length > MAX_FILES) return `A project can hold ${MAX_FILES} files.`;
  const files: ProjectFile[] = [];
  for (const [name, content] of entries) {
    if (typeof content !== "string") return `${name} needs text contents, or a base64 png.`;
    if (content.length > 8_000_000) return `${name} is too large to accept.`;
    const file = decodeFile(name, content);
    if (typeof file === "string") return file;
    const problem = file.name.endsWith(".png") ? null : checkText(file.name, file.data.toString("utf8"));
    if (problem) return problem;
    files.push(file);
  }
  const total = files.reduce((sum, file) => sum + file.data.length, 0);
  if (total > MAX_PROJECT_BYTES) return "A project can be at most 2 MB.";
  const html = files.filter((file) => file.name.endsWith(".html"));
  const image = files.some((file) => file.name.endsWith(".png") || file.name.endsWith(".svg"));
  if (type === "art") {
    if (html.length === 0 && !image) return "Art needs an html page, a png, or an svg.";
  } else if (html.length === 0) {
    return "A site or a game needs an html page.";
  }
  if (html.length > 0 && !html.some((file) => file.name === "index.html") && html.length !== 1) {
    return "A project needs index.html.";
  }
  return files;
}

export function injectBadge(html: string): string {
  if (html.includes('class="pip-made"') || html.includes("class='pip-made'")) return html;
  const badge =
    '<style id="pip-made-style">.pip-made{position:fixed;left:16px;bottom:16px;z-index:2147483646;margin:0;padding:8px 12px;border-radius:999px;background:#2f6b4f;color:#f7f4ee;font:600 14px/1.3 Nunito,sans-serif}</style><p class="pip-made">AI-made by Pip</p>';
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, `${badge}</body>`);
  return `${html}${badge}`;
}

export function artPage(title: string, file: string): string {
  const safe = title.replace(/[<>&"]/g, "").slice(0, 80);
  const src = file.replace(/[<>&"]/g, "");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safe}</title></head><body><img src="${src}" alt="${safe}"></body></html>`;
}
