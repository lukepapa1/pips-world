import { BUILDING_NAMES, isBuildingId, type BlueprintRecord, type WorldEvent } from "@pips/shared";
import * as THREE from "three";
import { eventText } from "./describe";
import { postcardHtml } from "./postcard";
import { makeBlueprintMesh } from "./render/blueprintMesh";
import type { ClientState } from "./state";

export type OverviewTab = "now" | "mind" | "learning" | "making" | "blueprints" | "stats" | "places";

export type LearningView = {
  goals: { title: string; why: string; skills: { name: string; level: string; needs: string[] }[] }[];
  curves: { name: string; points: { day: number; level: string }[] }[];
  streak: number;
  calibration: { confidence: number; total: number; right: number }[];
  errors: { lesson: string; count: number }[];
  handbook: { skill: string; explanation: string; score: number }[];
  insights: string[];
};

export type OverviewData = {
  now: { season: string; time: string; zoneName: string; date: string; period: string };
  mind: {
    interestFile: string;
    interests: {
      name: string;
      summary: string;
      strength: number | null;
      firstSeen: string | null;
      lastActive: string | null;
      hobby: boolean;
      diaryIds: string[];
      domains: string[];
      creationIds: string[];
      fromFile: boolean;
    }[];
    identity: { body: string; versions: MemoryVersionView[] };
    interestVersions?: MemoryVersionView[];
    reading: { domain: string; topic: string; at: string }[];
  };
  making: { projects: { title: string; body: string }[] };
  blueprints: {
    notes: { name: string; version: number; body: string }[];
    diaryNotes: { name: string; version: number; body: string }[];
  };
  stats: {
    daysAlive: number;
    ticks: number;
    diary: number;
    builds: number;
    creations: number;
    pagesRead: number;
    activity: { day: number; count: number }[];
    toolErrors: number;
    toolFailures: { tool: string; error: string }[];
    private: {
      calls: number;
      callCap: number;
      tokensToday: number;
      tokenBudget: number;
      perTick: string;
      purposes: string;
      spendUsd: number;
    } | null;
  };
  learning?: LearningView;
};

type MemoryVersionView = {
  version: number;
  createdAt: string;
  excerpt: string;
  body?: string;
  current?: boolean;
};

export type OverviewUi = {
  tab: OverviewTab;
  page: number;
  blueprint: string;
  detail: string;
};

export function isOverviewTab(value: string | undefined): value is OverviewTab {
  return TABS.some((tab) => tab.id === value);
}

const TABS: { id: OverviewTab; label: string }[] = [
  { id: "now", label: "Now" },
  { id: "mind", label: "Mind" },
  { id: "learning", label: "Learning" },
  { id: "making", label: "Making" },
  { id: "blueprints", label: "Blueprints" },
  { id: "stats", label: "Stats" },
  { id: "places", label: "Places" },
];

const BLUEPRINT_PAGE = 12;
const MAKING_PAGE = 20;
const LIVE_PREVIEWS = 8;
const SPIN_RADIANS_PER_SECOND = 0.72;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

function esc(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ESCAPES[char] ?? char);
}

function line(text: string, max = 180): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function latestThumb(item: { versions: { thumbnailUrl: string | null }[] }): string | null {
  for (let index = item.versions.length - 1; index >= 0; index -= 1) {
    const url = item.versions[index]?.thumbnailUrl;
    if (url) return url;
  }
  return null;
}

function liveOf(records: BlueprintRecord[]): BlueprintRecord | undefined {
  return records.find((record) => record.status === "live") ?? records[records.length - 1];
}

function grouped(records: BlueprintRecord[]): { name: string; versions: BlueprintRecord[] }[] {
  const order: string[] = [];
  const byName = new Map<string, BlueprintRecord[]>();
  for (const record of records) {
    const list = byName.get(record.name);
    if (list) list.push(record);
    else {
      byName.set(record.name, [record]);
      order.push(record.name);
    }
  }
  return order.map((name) => ({
    name,
    versions: (byName.get(name) ?? []).slice().sort((a, b) => a.version - b.version),
  }));
}

function usersOf(state: ClientState, name: string): number {
  return state.objects.filter((object) => object.blueprint === name || (object.blueprint == null && object.type === name)).length;
}

function noteFor(data: OverviewData | null, name: string, version: number): { text: string; source: "note" | "diary" | "none" } {
  const saved = data?.blueprints.notes.find((note) => note.name === name && note.version === version);
  if (saved?.body.trim()) return { text: saved.body.trim(), source: "note" };
  const diary = data?.blueprints.diaryNotes.find((note) => note.name === name && note.version === version);
  if (diary?.body.trim()) return { text: diary.body.trim(), source: "diary" };
  return { text: "No note saved with this version.", source: "none" };
}

function tabs(ui: OverviewUi): string {
  return `<div class="overview-tabs" role="tablist">${TABS.map(
    (tab) =>
      `<button type="button" role="tab" data-overview-tab="${tab.id}" aria-selected="${ui.tab === tab.id ? "true" : "false"}">${tab.label}</button>`,
  ).join("")}</div>`;
}

function nowTab(state: ClientState, data: OverviewData | null): string {
  const place = state.pipAt && isBuildingId(state.pipAt) ? BUILDING_NAMES[state.pipAt] : "Between places";
  const latest = state.events.at(-1);
  const pieces = (state.creations?.items ?? []).filter((item) => !item.archived);
  const draft = pieces.find((item) => item.status === "draft") ?? pieces.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const doing = state.browsing
    ? `Reading ${state.browsing}`
    : draft?.status === "draft"
      ? `Making ${draft.title}`
      : latest
        ? eventText(latest)
        : "Quiet for the moment.";
  const world = state.world;
  const season = world?.season ?? data?.now.season ?? "season";
  const time = world ? `${world.time} ${world.zoneName}` : data ? `${data.now.time} ${data.now.zoneName}` : "";
  const period = world?.period ?? data?.now.period ?? "";
  const project = draft
    ? { title: draft.title, detail: `${draft.type} · ${draft.status}`, thumb: latestThumb(draft), id: draft.id }
    : data?.making.projects[0]
      ? { title: data.making.projects[0].title, detail: line(data.making.projects[0].body, 140), thumb: null, id: "" }
      : null;
  const diary = state.diary.slice(0, 5);
  return `<section>
    <p class="overview-kicker">Day ${state.day}</p>
    <h3>${esc(place)}</h3>
    <p>${esc(doing)}</p>
    <p class="muted">${esc(season)} · ${esc(period)} · ${esc(time)}</p>
    ${
      project
        ? `<article class="overview-card" ${project.id ? `data-open-creation="${esc(project.id)}"` : ""}>
            ${project.thumb ? `<img src="${esc(project.thumb)}" alt="" loading="lazy" decoding="async" />` : ""}
            <div><strong>${esc(project.title)}</strong><p>${esc(project.detail)}</p></div>
          </article>`
        : `<p class="empty">No project or creation in progress.</p>`
    }
    <h3>Requests</h3>
    ${
      state.requests.length === 0
        ? `<p class="empty">No requests.</p>`
        : `<ul class="request-overview">${state.requests
            .slice(0, 4)
            .map((request) => {
              const seen = request.deliveredAt ? "Seen" : "Not seen yet";
              const effect = request.effect ? ` ${request.effect}` : "";
              return `<li><strong>${esc(request.status)}</strong> ${esc(request.title)}. ${seen}.${esc(effect)}</li>`;
            })
            .join("")}</ul>`
    }
    <h3>Last diary lines</h3>
    ${
      diary.length
        ? diary.map((entry) => `<p class="diary-line">Day ${entry.day} · ${esc(line(entry.body))}</p>`).join("")
        : `<p class="empty">No diary entries yet.</p>`
    }
  </section>`;
}

function memoryHistory(title: string, file: "identity" | "interests", versions: MemoryVersionView[], openKey: string): string {
  if (versions.length === 0) return `<h3>${title}</h3><p class="empty">No earlier versions yet.</p>`;
  const items = versions
    .map((version) => {
      const key = `${file}:${version.version}`;
      const open = openKey === key;
      const when = version.createdAt
        ? `<time>${esc(version.createdAt.slice(0, 16).replace("T", " "))}</time>`
        : "";
      const current = version.current ? `<span class="muted">Current</span>` : "";
      const revert = version.current
        ? ""
        : `<button type="button" data-memory-revert="1" data-memory-file="${file}" data-memory-version="${version.version}">Revert</button>`;
      return `<li>
        <strong>Version ${version.version}</strong> ${when} ${current}
        <p>${esc(version.excerpt || "Empty.")}</p>
        <div class="row-actions">
          <button type="button" class="ghost" data-memory-read="1" data-memory-file="${file}" data-memory-version="${version.version}">${open ? "Hide" : "Read"}</button>
          ${revert}
        </div>
        ${open ? `<article class="overview-detail"><p>${esc(version.body || version.excerpt || "Empty.")}</p></article>` : ""}
      </li>`;
    })
    .join("");
  return `<h3>${title}</h3><ol class="versions">${items}</ol>`;
}

function mindTab(data: OverviewData | null, error: string, ui: OverviewUi): string {
  if (!data) return `<p class="empty">${esc(error || "Loading his notes…")}</p>`;
  const cards = data.mind.interests
    .map((card) => {
      const links = [
        ...card.diaryIds.map((id) => `diary ${id.slice(0, 8)}`),
        ...card.domains,
        ...card.creationIds.map((id) => `creation ${id.slice(0, 8)}`),
      ];
      return `<article class="interest-card">
        <header><strong>${esc(card.name)}</strong>${card.hobby ? `<span class="hobby">hobby</span>` : ""}</header>
        <p>${esc(card.summary || "No summary yet.")}</p>
        <p class="muted">${
          card.strength == null
            ? "From the interest file. Strength is not stored yet."
            : `Strength ${card.strength} of 5. First seen ${esc(card.firstSeen ?? "")}. Last active ${esc(card.lastActive ?? "")}.`
        }</p>
        ${links.length ? `<p class="muted">${esc(links.join(" · "))}</p>` : ""}
      </article>`;
    })
    .join("");
  const reading = data.mind.reading
    .map((item) => `<li><strong>${esc(item.domain || "page")}</strong> ${esc(line(item.topic, 120))}</li>`)
    .join("");
  return `<section>
    <h3>Interests</h3>
    ${cards || (data.mind.interestFile ? `<article class="interest-card"><p>${esc(data.mind.interestFile)}</p></article>` : `<p class="empty">No interests written yet.</p>`)}
    ${memoryHistory("Interest file versions", "interests", data.mind.interestVersions ?? [], ui.detail)}
    <article class="overview-card identity-card">
      <h3>Identity</h3>
      <p>${esc(data.mind.identity.body || "identity.md is empty.")}</p>
    </article>
    ${memoryHistory("Identity versions", "identity", data.mind.identity.versions, ui.detail)}
    <h3>What he’s been reading</h3>
    <p class="muted">Domains and topics from the last 7 days.</p>
    ${reading ? `<ul class="reading">${reading}</ul>` : `<p class="empty">Nothing browsed in the last 7 days.</p>`}
  </section>`;
}

function makingItems(state: ClientState, data: OverviewData | null): { key: string; title: string; meta: string; kind: string }[] {
  const items: { key: string; title: string; meta: string; kind: string }[] = [];
  for (const project of data?.making.projects ?? []) {
    items.push({ key: `project:${items.length}`, title: project.title, meta: "Project", kind: "project" });
  }
  for (const creation of state.creations?.items ?? []) {
    if (creation.archived) continue;
    if (creation.status !== "draft" && creation.status !== "finished" && creation.status !== "published") continue;
    items.push({
      key: `creation:${creation.id}`,
      title: creation.title,
      meta: `${creation.type} · ${creation.status}`,
      kind: creation.type === "mechanic" ? "mechanic" : "creation",
    });
  }
  const builds = state.events.filter((event): event is Extract<WorldEvent, { kind: "build" }> => event.kind === "build").slice(-12).reverse();
  for (const build of builds) {
    items.push({
      key: `build:${build.id}`,
      title: `${build.payload.type} at ${build.payload.x.toFixed(1)}, ${build.payload.z.toFixed(1)}`,
      meta: `Build · ${build.payload.action}`,
      kind: "build",
    });
  }
  return items;
}

function makingTab(state: ClientState, data: OverviewData | null, ui: OverviewUi): string {
  const items = makingItems(state, data);
  const start = ui.page * MAKING_PAGE;
  const page = items.slice(start, start + MAKING_PAGE);
  const selected = page.find((item) => item.key === ui.detail) ?? null;
  const cards = page
    .map(
      (item) =>
        `<button type="button" class="overview-card link" data-making="${esc(item.key)}" aria-pressed="${item.key === ui.detail ? "true" : "false"}"><strong>${esc(item.title)}</strong><span>${esc(item.meta)}</span></button>`,
    )
    .join("");
  let detail = "";
  if (selected?.kind === "project") {
    const index = Number(selected.key.slice("project:".length));
    const project = data?.making.projects[index];
    detail = project ? `<article class="overview-detail"><h3>${esc(project.title)}</h3><p>${esc(project.body || "No notes in the project file.")}</p></article>` : "";
  }
  if (selected?.kind === "build") {
    const event = state.events.find((item) => item.id === selected.key.slice("build:".length));
    detail = event ? `<article class="overview-detail"><h3>${esc(selected.title)}</h3><p>${esc(eventText(event))}</p></article>` : "";
  }
  const more = items.length > start + MAKING_PAGE ? `<button type="button" data-overview-page="${ui.page + 1}">More</button>` : "";
  const back = ui.page > 0 ? `<button type="button" data-overview-page="${ui.page - 1}">Previous</button>` : "";
  return `<section>
    <h3>In progress and recent</h3>
    ${cards || `<p class="empty">Nothing in progress yet.</p>`}
    ${detail}
    <p class="pager">${back}${more}</p>
  </section>`;
}

function slotUsage(spec: BlueprintRecord["spec"]): string {
  const body = spec.building;
  if (!body) return "";
  const kinds = body.interior.map((slot) => slot.kind).join(", ");
  return ` · ${body.interior.length} slots (${kinds})`;
}

function blueprintTab(state: ClientState, data: OverviewData | null, ui: OverviewUi): string {
  const groups = grouped(state.blueprints);
  const start = ui.page * BLUEPRINT_PAGE;
  const page = groups.slice(start, start + BLUEPRINT_PAGE);
  const selected = groups.find((group) => group.name === ui.blueprint);
  const cards = page
    .map((group) => {
      const current = liveOf(group.versions);
      if (!current) return "";
      return `<button type="button" class="bp-card" data-blueprint="${esc(group.name)}">
        <canvas data-blueprint-preview="${esc(group.name)}" data-version="${current.version}" width="160" height="120"></canvas>
        <strong>${esc(group.name)}</strong>
        <span>v${current.version} ${esc(current.status)} · ${usersOf(state, group.name)} in the village${slotUsage(current.spec)}</span>
      </button>`;
    })
    .join("");
  let detail = "";
  if (selected) {
    const versions = selected.versions.slice().reverse();
    const current = liveOf(selected.versions);
    const oldest = selected.versions[0];
    const history = versions
      .map((record) => {
        const note = noteFor(data, record.name, record.version);
        const label = note.source === "diary" ? "From his diary that hour" : note.source === "note" ? "His note" : "";
        const rollback =
          current && record.version !== current.version
            ? `<button type="button" data-rollback="${esc(record.name)}" data-version="${record.version}">Roll back to v${record.version}</button>`
            : "";
        return `<li><strong>v${record.version}</strong> <span>${esc(record.status)}</span> ${rollback}<p>${label ? `<em>${label}.</em> ` : ""}${esc(line(note.text, 320))}</p></li>`;
      })
      .join("");
    detail = `<article class="overview-detail">
      <h3>${esc(selected.name)}</h3>
      ${current?.spec.building ? `<p>${esc(slotUsage(current.spec).replace(/^ · /, ""))}</p>` : ""}
      ${
        oldest && current
          ? `<canvas data-compare-canvas data-blueprint-preview="${esc(selected.name)}" data-before="${oldest.version}" data-after="${current.version}" width="320" height="200"></canvas>
             <label class="compare-label">Before <input type="range" min="0" max="100" value="100" data-compare="${esc(selected.name)}" /> After</label>`
          : ""
      }
      <ol class="versions">${history}</ol>
      <button type="button" data-blueprint="">Back to the grid</button>
    </article>`;
  }
  const more = groups.length > start + BLUEPRINT_PAGE ? `<button type="button" data-overview-page="${ui.page + 1}">More</button>` : "";
  const back = ui.page > 0 ? `<button type="button" data-overview-page="${ui.page - 1}">Previous</button>` : "";
  return `<section>
    ${selected ? "" : `<div class="bp-grid">${cards || `<div class="empty-state"><h3>No blueprints yet.</h3><p>Versions Pip designs will show up here.</p></div>`}</div>`}
    ${detail}
    ${selected ? "" : `<p class="pager">${back}${more}</p>`}
  </section>`;
}

function statsTab(data: OverviewData | null, error: string): string {
  if (!data) return `<p class="empty">${esc(error || "Loading the counts…")}</p>`;
  const stats = data.stats;
  const cells = [
    ["Days alive", String(stats.daysAlive)],
    ["Ticks run", String(stats.ticks)],
    ["Diary entries", String(stats.diary)],
    ["Builds", String(stats.builds)],
    ["Creations", String(stats.creations)],
    ["Pages read", String(stats.pagesRead)],
    ["Tool errors", String(stats.toolErrors ?? 0)],
  ];
  if (stats.private) {
    cells.push(["Model calls today", `${stats.private.calls} / ${stats.private.callCap}`]);
    cells.push(["Calls per tick", stats.private.perTick]);
    cells.push(["Tokens today", `${stats.private.tokensToday.toLocaleString("en-AU")} / ${stats.private.tokenBudget.toLocaleString("en-AU")}`]);
    cells.push(["Calls by purpose", stats.private.purposes || "none"]);
    cells.push(["Estimated spend today", `$${stats.private.spendUsd.toFixed(4)}`]);
  }
  const max = Math.max(1, ...stats.activity.map((day) => day.count));
  const bars = stats.activity
    .map(
      (day) =>
        `<span title="Day ${day.day}: ${day.count}"><i style="height:${Math.max(4, Math.round((day.count / max) * 100))}%"></i><em>${day.day}</em></span>`,
    )
    .join("");
  const failures = (stats.toolFailures ?? [])
    .map((row) => `<li><strong>${esc(row.tool)}</strong> ${esc(row.error)}</li>`)
    .join("");
  return `<section>
    <div class="stat-grid">${cells.map(([label, value]) => `<article><span>${esc(label ?? "")}</span><strong>${esc(value ?? "")}</strong></article>`).join("")}</div>
    ${stats.private ? `<p class="muted">Spend is an estimate from today’s ${stats.private.tokensToday.toLocaleString("en-AU")} tokens. Older days are not stored.</p>` : ""}
    <h3>Tool problems</h3>
    ${failures ? `<ul class="tool-failures">${failures}</ul>` : `<p class="empty">No tool problems.</p>`}
    <h3>Activity per day</h3>
    <div class="bars">${bars || `<p class="empty">No events yet.</p>`}</div>
  </section>`;
}

function placesTab(state: ClientState): string {
  const land = state.land;
  const away = land.presence === "away" || land.presence === "leaving";
  const status = away
    ? `<p>Away exploring. ${land.awayMinutes} minutes gone. According to Pip, this is his trip, not a checked fact.</p>`
    : `<p class="muted">On the island.</p>`;
  const reports = land.reports.map((report) => postcardHtml(report)).join("");
  return `<section>
    ${status}
    <h3>Travel journal</h3>
    <p class="according-note">According to Pip. These are his accounts, not checked facts.</p>
    ${reports ? `<div class="postcard-wall">${reports}</div>` : `<p class="empty">No accounts yet.</p>`}
  </section>`;
}

function studyBlock(state: ClientState): string {
  const plans = state.growth?.plans;
  if (!plans) return `<h3>Studies</h3><p class="muted">Studies load with the village.</p>`;
  if (plans.length === 0) return `<h3>Studies</h3><p class="empty">No study is open.</p>`;
  const cards = plans
    .map((plan) => {
      const notes = plan.notes.trim()
        ? `<p>${esc(plan.notes)}</p>`
        : `<p class="empty">Nothing written on this study yet.</p>`;
      return `<section><h3>${esc(plan.topic)}</h3><p>${esc(plan.why)}</p><p>${plan.ticksDone} of ${plan.plannedTicks} ticks noted.</p>${notes}</section>`;
    })
    .join("");
  return `<h3>Studies</h3>${cards}`;
}

function learningTab(state: ClientState, data: OverviewData | null): string {
  const learning = data?.learning;
  const studies = studyBlock(state);
  if (!learning || learning.goals.length === 0) {
    return `<section>${studies}<h3>Skills</h3><p class="empty">No skills recorded yet.</p></section>`;
  }
  const tree = learning.goals
    .map((goal) => {
      const skills = goal.skills
        .map((skill) => {
          const needs = skill.needs.length > 0 ? ` <span class="muted">after ${esc(skill.needs.join(", "))}</span>` : "";
          return `<li>${esc(skill.name)} <span class="learn-level">${esc(skill.level)}</span>${needs}</li>`;
        })
        .join("");
      return `<section><h3>${esc(goal.title)}</h3><p>${esc(goal.why)}</p>${skills ? `<ul>${skills}</ul>` : `<p class="empty">No skills yet.</p>`}</section>`;
    })
    .join("");
  const curves = learning.curves
    .map((curve) => {
      const points = curve.points.map((point) => `<span>day ${point.day} ${esc(point.level)}</span>`).join("");
      return `<div><strong>${esc(curve.name)}</strong><div class="learn-curve">${points || `<span>no points yet</span>`}</div></div>`;
    })
    .join("");
  const calibration = learning.calibration
    .map((row) => {
      const width = row.total === 0 ? 0 : Math.round((row.right / row.total) * 100);
      return `<div><span>Confidence ${row.confidence}</span><div class="learn-bar"><span style="width:${width}%"></span></div><span class="muted">${row.right} of ${row.total}</span></div>`;
    })
    .join("");
  const errors = learning.errors.map((row) => `<li>${esc(row.lesson)} <span class="muted">${row.count}</span></li>`).join("");
  const handbook = learning.handbook
    .map((page) => `<li><strong>${esc(page.skill)}</strong> ${page.score}/5. ${esc(page.explanation)}</li>`)
    .join("");
  const insights = learning.insights.map((line) => `<li>${esc(line)}</li>`).join("");
  return `<section>
    ${studies}
    <h3>Skill tree</h3>
    ${tree}
    <h3>Level over time</h3>
    ${curves}
    <h3>Review streak</h3>
    <p>${learning.streak} day${learning.streak === 1 ? "" : "s"}.</p>
    <h3>Calibration</h3>
    ${calibration}
    <h3>Error themes</h3>
    ${errors ? `<ul>${errors}</ul>` : `<p class="empty">No misses logged.</p>`}
    <h3>Handbook</h3>
    ${handbook ? `<ul>${handbook}</ul>` : `<p class="empty">No explanations kept yet.</p>`}
    ${insights ? `<h3>Insights</h3><ul>${insights}</ul>` : ""}
  </section>`;
}

export function overviewMarkup(state: ClientState, data: OverviewData | null, ui: OverviewUi, error: string): string {
  const body =
    ui.tab === "now"
      ? nowTab(state, data)
      : ui.tab === "mind"
        ? mindTab(data, error, ui)
        : ui.tab === "learning"
          ? learningTab(state, data)
          : ui.tab === "making"
            ? makingTab(state, data, ui)
          : ui.tab === "blueprints"
            ? blueprintTab(state, data, ui)
            : ui.tab === "places"
              ? placesTab(state)
              : statsTab(data, error);
  return `${tabs(ui)}<div class="overview-body">${body}</div>`;
}

let stopPreviews: (() => void) | null = null;

export function releaseOverviewPreviews(): void {
  stopPreviews?.();
  stopPreviews = null;
}

function specOf(state: ClientState, name: string, version: number): BlueprintRecord | undefined {
  return state.blueprints.find((record) => record.name === name && record.version === version);
}

function frame(camera: THREE.PerspectiveCamera, object: THREE.Object3D): void {
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const span = Math.max(size.x, size.y, size.z, 0.4);
  camera.position.set(center.x + span * 1.4, center.y + span * 0.8, center.z + span * 1.6);
  camera.lookAt(center);
  camera.near = 0.05;
  camera.far = span * 20;
  camera.updateProjectionMatrix();
}

function setOpacity(group: THREE.Group, opacity: number): void {
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    const material = mesh.material;
    const list = Array.isArray(material) ? material : material ? [material] : [];
    for (const item of list) {
      item.transparent = opacity < 1;
      item.opacity = opacity;
    }
  });
}

type PreviewItem = {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  meshes: THREE.Group[];
  visible: boolean;
  mix: number;
};

function meshesFor(canvas: HTMLCanvasElement, state: ClientState): THREE.Group[] {
  const name = canvas.dataset.blueprintPreview;
  if (!name) return [];
  const beforeVersion = Number(canvas.dataset.before);
  const afterVersion = Number(canvas.dataset.after);
  if (canvas.dataset.compareCanvas != null && Number.isFinite(beforeVersion) && Number.isFinite(afterVersion)) {
    const groups: THREE.Group[] = [];
    const before = specOf(state, name, beforeVersion);
    const after = specOf(state, name, afterVersion);
    if (before) groups.push(makeBlueprintMesh(before.spec, "", { cutaway: Boolean(before.spec.building) }));
    if (after) groups.push(makeBlueprintMesh(after.spec, "", { cutaway: Boolean(after.spec.building) }));
    return groups;
  }
  const record = specOf(state, name, Number(canvas.dataset.version));
  if (!record) return [];
  return [makeBlueprintMesh(record.spec, "", { cutaway: Boolean(record.spec.building) })];
}

function disposeObject(object: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    const list = Array.isArray(material) ? material : material ? [material] : [];
    for (const item of list) materials.add(item);
  });
  for (const material of materials) material.dispose();
}

function seen(canvas: HTMLCanvasElement): boolean {
  const rect = canvas.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
}

function mountPreviews(canvases: HTMLCanvasElement[], state: ClientState): void {
  stopPreviews?.();
  stopPreviews = null;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const items: PreviewItem[] = [];
  for (const canvas of canvases) {
    const meshes = meshesFor(canvas, state);
    const context = canvas.getContext("2d");
    if (!context || meshes.length === 0) {
      for (const mesh of meshes) disposeObject(mesh);
      continue;
    }
    items.push({ canvas, context, meshes, visible: seen(canvas), mix: 1 });
  }
  if (items.length === 0) return;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.autoClear = true;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight("#fff8ee", 0.9));
  const key = new THREE.DirectionalLight("#fff", 1.15);
  key.position.set(3, 5, 2);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(35, 160 / 120, 0.05, 40);
  let sized = "";

  const paint = (item: PreviewItem, spin: boolean, dt: number) => {
    const mesh = item.meshes[0];
    if (spin && item.meshes.length === 1 && mesh) mesh.rotation.y += SPIN_RADIANS_PER_SECOND * dt;
    for (const group of item.meshes) scene.add(group);
    if (item.meshes.length > 1 && item.meshes[0] && item.meshes[1]) {
      setOpacity(item.meshes[0], 1 - item.mix);
      setOpacity(item.meshes[1], item.mix);
    }
    const width = item.canvas.width || 160;
    const height = item.canvas.height || 120;
    const nextSize = `${width}x${height}`;
    if (nextSize !== sized) {
      renderer.setSize(width, height, false);
      sized = nextSize;
    }
    camera.aspect = width / height;
    const target = item.meshes[1] ?? item.meshes[0];
    if (target) frame(camera, target);
    renderer.clear();
    renderer.render(scene, camera);
    item.context.setTransform(1, 0, 0, 1, 0, 0);
    item.context.clearRect(0, 0, width, height);
    item.context.globalCompositeOperation = "copy";
    item.context.drawImage(renderer.domElement, 0, 0, width, height);
    item.context.globalCompositeOperation = "source-over";
    for (const group of item.meshes) scene.remove(group);
  };

  for (const item of items) paint(item, false, 0);

  let frameId = 0;
  let last = performance.now();
  let stopped = false;
  const liveItems = () => {
    const chosen: PreviewItem[] = [];
    if (reduced || document.hidden) return chosen;
    for (const item of items) {
      if (!item.visible || !item.canvas.isConnected || item.meshes.length !== 1) continue;
      if (chosen.length >= LIVE_PREVIEWS) break;
      chosen.push(item);
    }
    return chosen;
  };
  const tick = (now: number) => {
    if (stopped) return;
    frameId = requestAnimationFrame(tick);
    if (document.hidden) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    for (const item of liveItems()) paint(item, true, dt);
  };
  const syncLoop = () => {
    if (stopped) return;
    const need = liveItems().length > 0;
    if (need && frameId === 0) {
      last = performance.now();
      frameId = requestAnimationFrame(tick);
    }
    if (!need && frameId !== 0) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
  };
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const item = items.find((candidate) => candidate.canvas === entry.target);
      if (item) item.visible = entry.isIntersecting;
    }
    syncLoop();
  });
  for (const item of items) observer.observe(item.canvas);
  const onVisibility = () => {
    last = performance.now();
    syncLoop();
  };
  document.addEventListener("visibilitychange", onVisibility);
  syncLoop();

  const compare = items.find((item) => item.canvas.dataset.compareCanvas != null);
  if (compare && compare.meshes.length > 1) {
    compare.canvas.dataset.mixReady = "1";
    (compare.canvas as HTMLCanvasElement & { setMix?: (value: number) => void }).setMix = (value: number) => {
      compare.mix = Math.min(1, Math.max(0, value));
      paint(compare, false, 0);
    };
  }

  stopPreviews = () => {
    if (stopped) return;
    stopped = true;
    if (frameId) cancelAnimationFrame(frameId);
    observer.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    renderer.dispose();
    for (const item of items) {
      for (const mesh of item.meshes) disposeObject(mesh);
    }
  };
}

export function bindOverview(root: HTMLElement, state: ClientState): void {
  const canvases = [...root.querySelectorAll<HTMLCanvasElement>("canvas[data-blueprint-preview]")];
  mountPreviews(canvases, state);
  const slider = root.querySelector<HTMLInputElement>("[data-compare]");
  slider?.addEventListener("input", () => {
    const canvas = root.querySelector<HTMLCanvasElement>("[data-compare-canvas]");
    const mix = (canvas as (HTMLCanvasElement & { setMix?: (value: number) => void }) | null)?.setMix;
    mix?.(Number(slider.value) / 100);
  });
}
