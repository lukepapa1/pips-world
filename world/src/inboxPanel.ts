import type { ClientState } from "./state";

function esc(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);
}

function mechanicTarget(target: string): { name: string; version: number } | null {
  const match = /^([a-z][a-z0-9_]{0,31})@(\d+)$/.exec(target);
  if (!match?.[1] || !match[2]) return null;
  return { name: match[1], version: Number(match[2]) };
}

function workshopShot(request: ClientState["requests"][number]): string {
  if (request.kind !== "mechanic") return "";
  const target = mechanicTarget(request.target);
  if (!target) return "";
  return `<img class="workshop-shot" src="/api/workshop-shot?name=${esc(target.name)}&version=${target.version}" alt="Staging test of ${esc(target.name)}">`;
}

function workshopRollback(request: ClientState["requests"][number]): string {
  if (request.kind !== "mechanic" || request.status !== "approved") return "";
  const target = mechanicTarget(request.target);
  if (!target || target.version < 2) return "";
  const previous = target.version - 1;
  return `<div class="row-actions"><button type="button" class="ghost" data-rollback-mechanic="${esc(target.name)}" data-version="${previous}">Roll back to version ${previous}</button></div>`;
}

function coveredByRequest(state: ClientState, name: string, version: number): boolean {
  const target = `${name}@${version}`;
  return state.requests.some((item) => item.status === "waiting" && item.target === target);
}

function withLinks(body: string): string {
  return esc(body)
    .replace(/https:\/\/[^\s<]+|\/published\/[a-z0-9][a-z0-9-]{0,60}\//g, (url) => {
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
    })
    .replaceAll("\n", "<br>");
}

function receipt(label: string, done: boolean): string {
  return `<span class="${done ? "done" : ""}">${esc(label)}</span>`;
}

export function inboxCount(state: ClientState): number {
  const requests = state.requests.filter((item) => item.status === "waiting").length;
  const blueprints = state.blueprints.filter(
    (item) => item.status === "pending" && !coveredByRequest(state, item.name, item.version),
  ).length;
  const digests = state.digests.filter((item) => !item.readAt).length;
  return requests + blueprints + digests;
}

export function inboxMarkup(state: ClientState, connected: boolean): string {
  if (!connected && state.requests.length === 0 && state.digests.length === 0) {
    return `<div class="skeleton" aria-busy="true" aria-label="Loading the inbox"><span></span><span></span><span></span></div>`;
  }
  const cards: string[] = [];
  const requests = [...state.requests].sort((a, b) => {
    if (a.status === "waiting" && b.status !== "waiting") return -1;
    if (b.status === "waiting" && a.status !== "waiting") return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
  for (const request of requests) {
    const waiting = request.status === "waiting";
    const reminder = request.remindedAt ? `<p class="reminder">This has been waiting. One reminder is enough for now.</p>` : "";
    const actions = waiting
      ? `<label class="inbox-note">Note <input type="text" maxlength="200" data-note-for="${esc(request.id)}" placeholder="Optional note" /></label>
        <div class="row-actions">
          <button type="button" data-decision="approved" data-id="${esc(request.id)}" data-swipe="approve">Approve</button>
          <button type="button" class="danger" data-decision="denied" data-id="${esc(request.id)}" data-swipe="deny">Deny</button>
        </div>
        <div class="row-actions quick">
          <button type="button" data-decision="approved" data-id="${esc(request.id)}" data-note="Yes, go ahead">Yes, go ahead</button>
          <button type="button" class="ghost" data-decision="denied" data-id="${esc(request.id)}" data-note="Not now">Not now</button>
          <button type="button" class="ghost" data-decision="denied" data-id="${esc(request.id)}" data-note="Not that, try something else">Not that, try something else</button>
        </div>`
      : "";
    const status = request.status === "waiting" ? "Waiting" : request.status === "approved" ? "Approved" : request.status === "denied" ? "Denied" : "Expired";
    const shot = workshopShot(request);
    const rollback = workshopRollback(request);
    cards.push(`<article class="inbox-card request ${esc(request.status)}">
      <div class="inbox-row">
        <p class="inbox-kind">${request.kind === "mechanic" ? "Workshop" : request.kind === "publish" ? "Publish" : "Request"}</p>
        <h3>${esc(request.title)}</h3>
        <p>${withLinks(request.body)}</p>
        ${shot}
        ${rollback}
        ${request.ownerNote ? `<p>Note: ${esc(request.ownerNote)}</p>` : ""}
        ${request.effect ? `<p>${esc(request.effect)}</p>` : ""}
        ${reminder}
        <p class="receipts">${receipt("Sent", true)} ${receipt("Seen by Pip", Boolean(request.deliveredAt))} ${receipt("Acknowledged", Boolean(request.acknowledgedAt))}</p>
        <p class="status">${status}</p>
        ${actions}
      </div>
    </article>`);
  }
  for (const record of state.blueprints) {
    if (record.status !== "pending" || coveredByRequest(state, record.name, record.version)) continue;
    cards.push(`<article class="inbox-card">
      <div class="inbox-row">
        <p class="inbox-kind">Blueprint</p>
        <h3>${esc(record.name.replaceAll("_", " "))} version ${record.version}</h3>
        <p>Pip is waiting for this version to go live.</p>
        <div class="row-actions">
          <button type="button" data-approve="${esc(record.name)}" data-version="${record.version}" data-swipe="approve">Approve</button>
        </div>
      </div>
    </article>`);
  }
  for (const digest of state.digests) {
    if (digest.readAt) continue;
    cards.push(`<article class="inbox-card">
      <div class="inbox-row">
        <p class="inbox-kind">Digest</p>
        <h3>${esc(digest.headline)}</h3>
        <p>Day ${digest.day} is ready to read.</p>
        <div class="row-actions">
          <button type="button" data-open-digest="${digest.day}" data-swipe="approve">Open</button>
        </div>
      </div>
    </article>`);
  }
  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    cards.push(`<article class="inbox-card">
      <div class="inbox-row">
        <p class="inbox-kind">Alerts</p>
        <h3>Notifications are off</h3>
        <p>This phone is not telling you when a request or a digest arrives.</p>
        <div class="row-actions">
          <button type="button" data-open-settings="notifications">Notification settings</button>
        </div>
      </div>
    </article>`);
  }
  if (cards.length === 0) {
    return `<div class="empty-state"><h3>Nothing needs you</h3><p>When Pip asks for something, waits on a blueprint, or finishes a day, it shows up here.</p></div>`;
  }
  return cards.join("");
}

export function bindInboxSwipe(root: HTMLElement): void {
  for (const card of root.querySelectorAll<HTMLElement>(".inbox-card")) {
    if (card.dataset.swipeBound === "1") continue;
    card.dataset.swipeBound = "1";
    const row = card.querySelector<HTMLElement>(".inbox-row");
    if (!row) continue;
    let startX = 0;
    let delta = 0;
    let tracking = false;
    card.addEventListener("pointerdown", (event) => {
      if ((event.target as HTMLElement).closest("button")) return;
      tracking = true;
      startX = event.clientX;
      delta = 0;
    });
    card.addEventListener("pointermove", (event) => {
      if (!tracking) return;
      delta = event.clientX - startX;
      row.style.transform = `translateX(${Math.max(-96, Math.min(96, delta))}px)`;
    });
    const finish = () => {
      if (!tracking) return;
      tracking = false;
      row.style.transform = "";
      if (delta > 72) card.querySelector<HTMLButtonElement>("[data-swipe='approve']")?.click();
      else if (delta < -72) card.querySelector<HTMLButtonElement>("[data-swipe='deny']")?.click();
      delta = 0;
    };
    card.addEventListener("pointerup", finish);
    card.addEventListener("pointercancel", finish);
  }
}
