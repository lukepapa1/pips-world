import {
  PERSONALITY,
  PERSONALITY_LABELS,
  VITALS,
  VITAL_LABELS,
  moodBand,
  moodColor,
  wordBand,
  type PersonalityScores,
  type TraitReason,
  type TraitsFace,
  type TraitsView,
  type VitalName,
} from "@pips/shared";
import { pictogramSvg } from "./traitsIcons";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

export type TraitsTab = "now" | "personality" | "journey" | "system";

const TABS: Array<[TraitsTab, string]> = [
  ["now", "Now"],
  ["personality", "Personality"],
  ["journey", "Journey"],
  ["system", "System"],
];

function systemMarkup(live: boolean): string {
  if (!live) {
    return `<button type="button" class="emergency" disabled>Emergency pause</button>
      <div class="status-sample">
        <p>Pip is running. This page is sample data, so pause does nothing here.</p>
        <p>Awake from 07:00 until 23:00. Outside that window he sleeps.</p>
        <p>Ticks are scheduled on the village clock at :00 and :30. A missed slot is not caught up.</p>
        <p>A reading is stored every 15 minutes. The weights live in config, and nothing here can be edited.</p>
      </div>`;
  }
  return `<p class="traits-meta">Pause sits on the world screen. Pace, studies, and alerts are here.</p>
    <div id="status-body"><p>Loading status…</p></div>
    <div id="growth-mount"></div>
    <div id="alerts-mount"></div>
    <button type="button" id="open-blueprints">Blueprint versions</button>
    <button type="button" id="open-digest">Open the latest digest <span id="digest-count" class="count" hidden>0</span></button>
    <button type="button" id="logout">Log out</button>`;
}

export function traitsShell(live: boolean, open = false): string {
  const tabs = TABS.map(
    ([id, label], index) =>
      `<button type="button" role="tab" id="traits-tab-${id}" data-traits-tab="${id}" aria-selected="${index === 0 ? "true" : "false"}" aria-controls="traits-page-${id}">${label}</button>`,
  ).join("");
  return `<section id="traits" class="sheet" role="dialog" aria-modal="true" aria-labelledby="traits-title"${open ? "" : " hidden"}>
    <header>
      <div>
        <h2 id="traits-title">Traits</h2>
        <p>Readings from what Pip has done.</p>
      </div>
      <button type="button" class="close" data-close="traits">Close</button>
    </header>
    <div class="traits-tabs" role="tablist" aria-label="Traits">${tabs}</div>
    <div class="traits-body panel-body">
      <div id="traits-page-now" role="tabpanel" data-traits-page="now" aria-labelledby="traits-tab-now"></div>
      <div id="traits-page-personality" role="tabpanel" data-traits-page="personality" aria-labelledby="traits-tab-personality" hidden></div>
      <div id="traits-page-journey" role="tabpanel" data-traits-page="journey" aria-labelledby="traits-tab-journey" hidden></div>
      <div id="traits-page-system" role="tabpanel" data-traits-page="system" aria-labelledby="traits-tab-system" hidden>${systemMarkup(live)}</div>
    </div>
    <section class="traits-why" data-traits-why hidden>
      <header>
        <h3 data-why-title>Why</h3>
        <button type="button" data-why-close>Close</button>
      </header>
      <ul data-why-list></ul>
    </section>
  </section>`;
}

function ring(value: number): string {
  const radius = 26;
  const turn = 2 * Math.PI * radius;
  const dash = (Math.max(0, Math.min(100, value)) / 100) * turn;
  return `<svg class="vital-ring" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="${radius}" class="ring-track"/><circle cx="36" cy="36" r="${radius}" class="ring-value" stroke-dasharray="${dash.toFixed(2)} ${turn.toFixed(2)}" transform="rotate(-90 36 36)"/></svg>`;
}

function spark(values: number[]): string {
  if (values.length < 2) return `<span class="spark spark-empty" aria-hidden="true"></span>`;
  const width = 128;
  const height = 36;
  const step = width / (values.length - 1);
  const points = values
    .map((value, index) => {
      const y = height - 3 - (Math.max(0, Math.min(100, value)) / 100) * (height - 6);
      return `${(index * step).toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}"/></svg>`;
}

function series(view: TraitsView, name: VitalName): number[] {
  const points = view.day.length > 0 ? view.day : [{ scores: view.latest.scores }];
  return points.map((point) => point.scores[name]);
}

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return date.toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function wordsMarkup(view: TraitsView): string {
  const self = view.self;
  const band = moodBand(view.latest.scores.mood);
  const compared = Boolean(self && (wordBand(self.moodWord) || self.happiness));
  let note = "There is a diary note, and no mood word beside the reading.";
  if (!self) note = "No diary note to set beside the reading.";
  else if (view.differ) note = "His word and this reading sit in different places.";
  else if (compared) note = "His word and this reading sit in the same place.";
  const ratings = self
    ? [self.happiness ? `Happiness ${self.happiness}` : "", self.curiosity ? `Curiosity ${self.curiosity}` : "", self.energy ? `Energy ${self.energy}` : ""].filter(Boolean)
    : [];
  return `<article class="words-card${view.differ ? " differ" : ""}">
    <div>
      <h3>In his words</h3>
      <p class="mood-word">${esc(self?.moodWord || "No mood word")}</p>
      <p class="words-line">${esc(self?.sentence || "The diary has no latest line here.")}</p>
      ${ratings.length ? `<p class="his-ratings">His ratings: ${esc(ratings.join(" · "))}</p>` : ""}
    </div>
    <div>
      <h3>From the day</h3>
      <p class="evidence-mood"><span class="swatch" style="background:${esc(moodColor(view.latest.scores.mood))}"></span>${Math.round(view.latest.scores.mood)} · ${band}</p>
      <p class="${view.differ ? "differ-note" : "same-note"}">${note}</p>
    </div>
  </article>`;
}

function nowMarkup(view: TraitsView): string {
  const cards = VITALS.map((name) => {
    const value = view.latest.scores[name];
    const color = name === "mood" ? moodColor(value) : "var(--moss)";
    return `<button type="button" class="vital-card" data-vital="${name}" style="--ring:${color}">
      <span class="ring-wrap">${ring(value)}<strong>${Math.round(value)}</strong></span>
      <span class="vital-copy"><span class="vital-label">${VITAL_LABELS[name]}</span>${spark(series(view, name))}</span>
    </button>`;
  }).join("");
  return `<div class="vital-grid">${cards}</div>${wordsMarkup(view)}<p class="traits-meta">Last reading ${esc(when(view.latest.at) || "just now")}. Tap a ring to see why.</p>`;
}

const RADAR_CX = 200;
const RADAR_CY = 170;

function polygon(scores: PersonalityScores, radius: number): string {
  return PERSONALITY.map((name, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / PERSONALITY.length;
    const distance = (Math.max(0, Math.min(100, scores[name])) / 100) * radius;
    return `${(RADAR_CX + Math.cos(angle) * distance).toFixed(1)},${(RADAR_CY + Math.sin(angle) * distance).toFixed(1)}`;
  }).join(" ");
}

function radarMarkup(view: TraitsView): string {
  const radius = 92;
  const rings = [0.25, 0.5, 0.75, 1]
    .map((scale) => {
      const points = PERSONALITY.map((_, index) => {
        const angle = -Math.PI / 2 + (index * 2 * Math.PI) / PERSONALITY.length;
        const distance = radius * scale;
        return `${(RADAR_CX + Math.cos(angle) * distance).toFixed(1)},${(RADAR_CY + Math.sin(angle) * distance).toFixed(1)}`;
      }).join(" ");
      return `<polygon class="radar-grid" points="${points}"/>`;
    })
    .join("");
  const labels = PERSONALITY.map((name, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / PERSONALITY.length;
    const x = RADAR_CX + Math.cos(angle) * (radius + 34);
    const y = RADAR_CY + Math.sin(angle) * (radius + 28);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${PERSONALITY_LABELS[name]}</text>`;
  }).join("");
  const week = view.personality.weekAgo ? `<polygon class="radar-week" points="${polygon(view.personality.weekAgo.scores, radius)}"/>` : "";
  const month = view.personality.monthAgo ? `<polygon class="radar-month" points="${polygon(view.personality.monthAgo.scores, radius)}"/>` : "";
  return `<svg class="radar" viewBox="0 0 400 340" role="img" aria-label="Personality, this week against last week and last month">${rings}${month}${week}<polygon class="radar-now" points="${polygon(view.personality.current.scores, radius)}"/>${labels}</svg>`;
}

function personalityMarkup(view: TraitsView): string {
  const notes = view.personality.notes.length
    ? view.personality.notes.map((note) => `<li>${esc(note)}</li>`).join("")
    : `<li>No shift large enough to name this week.</li>`;
  const habits = view.personality.habits.length
    ? view.personality.habits.map((habit) => `<li><strong>${esc(habit.phrase)}</strong><span>${esc(habit.evidence)}</span></li>`).join("")
    : `<li><strong>No habit yet</strong><span>A habit shows up when the same kind of thing clusters at the same time of day.</span></li>`;
  const ghosts = [
    view.personality.weekAgo ? "Last week is the line." : "Last week is not stored yet.",
    view.personality.monthAgo ? "Last month is the dashed line." : "Last month is not stored yet.",
  ].join(" ");
  return `<div class="radar-card">${radarMarkup(view)}<p class="traits-meta">${ghosts}</p></div>
    <h3 class="traits-section">This week</h3><ul class="trait-notes">${notes}</ul>
    <h3 class="traits-section">Signature habits</h3><ul class="habit-list">${habits}</ul>`;
}

const MOMENT_LABEL: Record<string, string> = {
  first: "First",
  streak: "Streak",
  high: "High",
  low: "Low",
  milestone: "Milestone",
};

function journeyMarkup(view: TraitsView): string {
  const moments = view.journey.moments.length
    ? view.journey.moments
        .map(
          (moment) => `<li>
            <time datetime="${esc(moment.at)}">${esc(when(moment.at))}</time>
            <span class="moment-kind">${esc(MOMENT_LABEL[moment.kind] ?? "Note")}</span>
            <strong>${esc(moment.title)}</strong>
            <p>${esc(moment.detail)}</p>
          </li>`,
        )
        .join("")
    : `<li class="moment-empty"><strong>Nothing notable yet</strong><p>Firsts, streaks, and mood highs and lows will gather here.</p></li>`;
  const first = view.journey.calendar[0]?.date;
  const weekday = first ? new Date(`${first}T12:00:00`).getDay() : 1;
  const pad = (weekday + 6) % 7;
  const blanks = Array.from({ length: pad }, () => `<span class="mood-pad"></span>`).join("");
  const cells = view.journey.calendar
    .map((day) => {
      const label = day.mood === null ? `${day.date}, no reading` : `${day.date}, mood ${Math.round(day.mood)}`;
      const style = day.mood === null ? "" : ` style="background:${esc(moodColor(day.mood))}"`;
      return `<span class="mood-day${day.mood === null ? " empty" : ""}"${style} role="img" aria-label="${esc(label)}"></span>`;
    })
    .join("");
  return `<h3 class="traits-section">Notable moments</h3><ol class="journey-list">${moments}</ol>
    <h3 class="traits-section">Mood this month</h3>
    <div class="mood-weekdays" aria-hidden="true"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>
    <div class="mood-cal">${blanks}${cells}</div>
    <p class="traits-meta">Each square is a day. Slate is low, sand is the middle, green is bright.</p>`;
}

let shown: TraitsView | null = null;

export function paintTraits(view: TraitsView): void {
  shown = view;
  const now = document.querySelector<HTMLElement>("[data-traits-page='now']");
  const personality = document.querySelector<HTMLElement>("[data-traits-page='personality']");
  const journey = document.querySelector<HTMLElement>("[data-traits-page='journey']");
  if (now) now.innerHTML = nowMarkup(view);
  if (personality) personality.innerHTML = personalityMarkup(view);
  if (journey) journey.innerHTML = journeyMarkup(view);
}

export function showTraitsTab(tab: TraitsTab): void {
  for (const [id] of TABS) {
    const page = document.getElementById(`traits-page-${id}`);
    const button = document.getElementById(`traits-tab-${id}`);
    if (page) page.hidden = id !== tab;
    if (button) button.setAttribute("aria-selected", String(id === tab));
  }
  const why = document.querySelector<HTMLElement>("[data-traits-why]");
  if (why) why.hidden = true;
}

function showWhy(name: VitalName): void {
  if (!shown) return;
  const sheet = document.querySelector<HTMLElement>("[data-traits-why]");
  const title = document.querySelector<HTMLElement>("[data-why-title]");
  const list = document.querySelector<HTMLElement>("[data-why-list]");
  if (!sheet || !title || !list) return;
  title.textContent = `Why ${VITAL_LABELS[name].toLowerCase()}?`;
  const reasons = shown.whys[name];
  list.innerHTML = reasons.length
    ? reasons.map((reason: TraitReason) => `<li><time datetime="${esc(reason.at)}">${esc(when(reason.at))}</time><p>${esc(reason.text)}</p></li>`).join("")
    : `<li><p>Nothing in this stretch moved it.</p></li>`;
  sheet.hidden = false;
}

export function bindTraits(root: ParentNode = document): void {
  root.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const tab = target.closest<HTMLElement>("[data-traits-tab]");
    const tabName = tab?.dataset.traitsTab;
    if (tabName === "now" || tabName === "personality" || tabName === "journey" || tabName === "system") {
      showTraitsTab(tabName);
      return;
    }
    const vital = target.closest<HTMLElement>("[data-vital]");
    if (vital?.dataset.vital && (VITALS as readonly string[]).includes(vital.dataset.vital)) {
      showWhy(vital.dataset.vital as VitalName);
      return;
    }
    if (target.closest("[data-why-close]")) {
      const sheet = document.querySelector<HTMLElement>("[data-traits-why]");
      if (sheet) sheet.hidden = true;
    }
  });
}

export function applyFace(face: TraitsFace): void {
  const button = document.getElementById("open-traits");
  if (!button) return;
  const ringEl = button.querySelector<HTMLElement>(".portrait-ring");
  const icon = button.querySelector<HTMLElement>(".portrait-picto");
  const dot = button.querySelector<HTMLElement>(".portrait-dot");
  if (ringEl) ringEl.style.setProperty("--mood", face.color);
  if (icon) icon.innerHTML = pictogramSvg(face.pictogram);
  if (dot) dot.hidden = !face.notable;
  button.setAttribute("aria-label", face.notable ? "Pip's traits, something changed" : "Pip's traits");
}

export function emptyNow(message: string): void {
  const now = document.querySelector<HTMLElement>("[data-traits-page='now']");
  if (now) {
    now.innerHTML = `<div class="empty-state"><h3>${esc(message)}</h3><p>A reading is kept every 15 minutes.</p></div>`;
  }
}

export function mountTraits(onFace: (face: TraitsFace) => void): {
  open(tab?: TraitsTab): void;
  close(): void;
  isOpen(): boolean;
} {
  let loaded = false;
  const refreshFace = () => {
    fetch("/api/traits?part=face")
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as { face?: TraitsFace };
        if (!body.face || typeof body.face.mood !== "number") return;
        applyFace(body.face);
        onFace(body.face);
      })
      .catch(() => undefined);
  };
  const open = (tab: TraitsTab = "now") => {
    const panel = document.getElementById("traits");
    if (!panel) return;
    panel.hidden = false;
    document.getElementById("open-traits")?.setAttribute("aria-expanded", "true");
    showTraitsTab(tab);
    if (!loaded) emptyNow("Loading readings…");
    fetch("/api/traits")
      .then(async (response) => {
        if (response.status === 401) {
          location.href = "/login";
          return null;
        }
        if (!response.ok) throw new Error("traits");
        const view = (await response.json()) as TraitsView;
        if (!view.latest?.scores) throw new Error("traits");
        paintTraits(view);
        loaded = true;
        applyFace(view.face);
        onFace(view.face);
        return fetch("/api/traits/seen", { method: "POST" });
      })
      .then(async (response) => {
        if (!response || !response.ok) return;
        const body = (await response.json()) as { face?: TraitsFace };
        if (!body.face) return;
        applyFace(body.face);
        onFace(body.face);
      })
      .catch(() => {
        if (!loaded) emptyNow("The readings could not be loaded.");
      });
  };
  refreshFace();
  window.setInterval(refreshFace, 60_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshFace();
  });
  return {
    open,
    close() {
      const panel = document.getElementById("traits");
      const why = document.querySelector<HTMLElement>("[data-traits-why]");
      if (panel) panel.hidden = true;
      if (why) why.hidden = true;
      document.getElementById("open-traits")?.setAttribute("aria-expanded", "false");
    },
    isOpen() {
      return document.getElementById("traits")?.hidden === false;
    },
  };
}
