import { VILLAGE_PLACE, type WorldEvent } from "@pips/shared";
import { eventsOnTick } from "./db.js";
import { resolvePlace } from "./explore.js";
import { journeyMark, landView } from "./landStore.js";
import { listReports } from "./reports.js";

type ReportFact = {
  tick: number;
  placeName: string;
  poiId: string;
  poiName: string;
  caption: string;
  photoUrl: string | null;
  pending: boolean;
};

type JourneyFact = {
  placeId: string;
  placeName: string;
  status: "traveling" | "arrived";
  ticksDone: number;
  ticksTotal: number;
  startedTick: number;
};

export type TickRecord = {
  log: { tick: number; text: string }[];
  journey: JourneyFact | null;
  reports: ReportFact[];
  events: WorldEvent[];
};

function sentence(text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function phrase(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
}

function words(value: string): string {
  return value.replace(/_/g, " ").trim();
}

function pageName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url.slice(0, 80);
  }
}

function eventLine(event: WorldEvent, photoTitles: Set<string>): string {
  switch (event.kind) {
    case "move":
      return event.payload.from
        ? `I went from the ${event.payload.from} to the ${event.payload.to}.`
        : `I went to the ${event.payload.to}.`;
    case "browse":
      return event.payload.query
        ? `I looked up ${event.payload.query}.`
        : `I read a page on ${pageName(event.payload.url)}.`;
    case "build": {
      const type = words(event.payload.type);
      if (event.payload.action === "remove") return `I removed a ${type}.`;
      if (event.payload.action === "move") return `I moved a ${type}.`;
      return `I placed a ${type}.`;
    }
    case "blueprint": {
      const name = words(event.payload.name);
      if (event.payload.action === "preview") return `I previewed ${name}.`;
      if (event.payload.action === "rollback") return `I rolled ${name} back.`;
      if (event.payload.action === "approve") return `I approved ${name}.`;
      return `I designed ${name}.`;
    }
    case "creation_started":
    case "creation_updated":
    case "creation_finished": {
      const title = phrase(event.payload.title);
      if (photoTitles.has(title.toLowerCase())) return "";
      if (event.kind === "creation_started") return `I started ${title}.`;
      if (event.kind === "creation_finished") return `I finished ${title}.`;
      return `I worked on ${title}.`;
    }
    case "request":
      return `I asked for ${event.payload.title}.`;
    case "journal":
      return "I wrote the day's journal.";
    case "plot":
      return event.payload.action === "unlocked"
        ? `I opened ${event.payload.name}.`
        : `I walked ${event.payload.name}.`;
    case "workshop":
      return `I ${event.payload.action} ${words(event.payload.name)}.`;
    case "mechanic":
      return sentence(event.payload.summary.split("\n")[0] ?? "").slice(0, 180);
    default:
      return "";
  }
}

export function diaryForRecord(tick: number, record: TickRecord): string {
  const lines: string[] = [];
  for (const line of record.log) {
    if (line.tick !== tick) continue;
    if (line.text.startsWith("Left by boat for ")) {
      const place = line.text.slice("Left by boat for ".length).replace(/\.$/, "");
      lines.push(`I left by boat for ${place}.`);
    } else if (line.text.startsWith("Returned home")) {
      lines.push("I came back to the dock.");
    }
  }

  const journey = record.journey;
  const left = lines.some((line) => line.startsWith("I left by boat"));
  const home = lines.some((line) => line.startsWith("I came back"));
  if (journey && !left && !home) {
    const name = journey.placeName || journey.placeId;
    if (journey.status === "arrived" && journey.startedTick === tick && journey.placeId !== VILLAGE_PLACE) {
      lines.push(`I arrived at ${name}.`);
    } else if (journey.status === "traveling" && journey.placeId === VILLAGE_PLACE) {
      lines.push(
        journey.ticksDone === 0
          ? "I turned the boat for home."
          : `I am on the boat home, ${journey.ticksDone} of ${journey.ticksTotal} ticks along.`,
      );
    } else if (journey.status === "traveling") {
      lines.push(
        journey.ticksDone === 0
          ? `I left by boat for ${name}.`
          : `I am on the boat toward ${name}, ${journey.ticksDone} of ${journey.ticksTotal} ticks along.`,
      );
    }
  }

  const photoTitles = new Set<string>();
  for (const report of record.reports) {
    if (report.tick !== tick) continue;
    const what = phrase(report.caption || report.poiName);
    if (!what) continue;
    const photo = report.poiId === "photo" || Boolean(report.photoUrl);
    if (photo) photoTitles.add(what.toLowerCase());
    if (photo && report.photoUrl && !report.pending) {
      lines.push(`I took a photo at ${report.placeName}: ${what}.`);
    } else if (photo) {
      lines.push(`I tried for a photo at ${report.placeName}: ${what}. The picture is still pending.`);
    } else {
      lines.push(`I looked at ${what} at ${report.placeName}.`);
    }
  }

  for (const event of record.events) {
    if (event.tick !== tick || event.kind === "diary") continue;
    const line = eventLine(event, photoTitles);
    if (line) lines.push(line);
  }

  const unique = [...new Set(lines.map(sentence).filter(Boolean))];
  if (unique.length === 0) return "I stayed where I was.";
  return unique.join(" ");
}

export function actionsThisTick(tick: number): string {
  const mark = journeyMark();
  const placeName = mark
    ? mark.placeId === VILLAGE_PLACE
      ? "the village"
      : (resolvePlace(mark.placeId)?.name ?? mark.placeId)
    : "";
  return diaryForRecord(tick, {
    log: landView().log,
    journey: mark ? { ...mark, placeName } : null,
    reports: listReports(40),
    events: eventsOnTick(tick),
  });
}
