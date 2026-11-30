import {
  VILLAGE_PLACE,
  dockPoint,
  islandZones,
  mintPlace,
  placeByQuery,
  pointOf,
  travelTicks,
  type LandJourney,
  type PlaceDef,
} from "@pips/shared";
import { broadcast } from "./hub.js";
import { getSetting, setSetting } from "./db.js";
import { buildableLand } from "@pips/shared";
import { runtimeConfig } from "./runtimeConfig.js";
import {
  addLog,
  clearJourney,
  currentJourney,
  landPosition,
  landView,
  noteVisit,
  savePlaceNote,
  setLandPosition,
  writeJourney,
} from "./landStore.js";
import { ensurePlace, listBible } from "./placeBible.js";
import { saveReport } from "./reports.js";
import type { ToolOutcome } from "./tools.js";

function publish(): void {
  broadcast({ type: "land", land: landView() });
}

export function isAway(): boolean {
  const view = landView();
  return view.presence === "away" || view.presence === "leaving";
}

function displayName(placeId: string): string {
  if (placeId === VILLAGE_PLACE) return "the village";
  const place = resolvePlace(placeId);
  const note = landView().names.find((item) => item.placeId === place?.id)?.note;
  if (place && note) return `${place.name} (${note})`;
  return place?.name ?? placeId;
}

export function resolvePlace(value: string): PlaceDef | undefined {
  const known = placeByQuery(value) ?? listBible().find((place) => place.id === value || place.name.toLowerCase() === value.trim().toLowerCase());
  if (known) return known;
  return undefined;
}

export function exploreBrief(): string {
  const spot = landPosition();
  const journey = currentJourney();
  const away = isAway() || (journey !== null && journey.placeId !== VILLAGE_PLACE);
  if (away) {
    const place = resolvePlace(journey?.placeId || spot.placeId);
    const points = place ? place.points.map((point) => `${point.name} (${point.id})`).join("; ") : "";
    const walk = journey
      ? `Trip: ${journey.status}, ${journey.ticksDone} of ${journey.ticksTotal} ticks.`
      : "You are away from the island.";
    return [
      "You are off the island. Nothing you say about a place is checked. It is your account.",
      walk,
      place ? `${place.name}: ${place.description} Points of interest: ${points}.` : "",
      "You can inspect, write diary entries and notes, and take_photo. return_home when you want the boat.",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const zones = islandZones()
    .map((zone) => `${zone.name} near ${zone.x}, ${zone.z} (${zone.note})`)
    .join("; ");
  const dock = dockPoint();
  const known = listBible()
    .slice(0, 12)
    .map((place) => place.name)
    .join(", ");
  return [
    "You are on your island. The houses are at the centre.",
    `Areas of ground: ${zones}.`,
    `A dock and a boat are on the coast near ${dock.x.toFixed(0)}, ${dock.z.toFixed(0)}.`,
    `Places you can name for a boat trip: ${known}. A new name is kept and stays the same if you go again.`,
    journey ? `Trip underway: ${journey.status} toward ${displayName(journey.placeId)}, ${journey.ticksDone} of ${journey.ticksTotal} ticks.` : "No trip underway.",
  ].join(" ");
}

function markAway(tick: number): void {
  if (!getSetting("away_since_tick")) setSetting("away_since_tick", String(tick));
  const start = Number(getSetting("away_since_tick"));
  const minutes = Number.isFinite(start) ? Math.max(0, (tick - start) * runtimeConfig().tickIntervalMinutes) : 0;
  setSetting("away_minutes", String(minutes));
}

export function advanceJourney(tick: number): void {
  const journey = currentJourney();
  const spot = landPosition();
  if (getSetting("away_since_tick")) markAway(tick);
  if (getSetting("return_pose") === "1") {
    setSetting("return_pose", "0");
    setSetting("away_since_tick", "");
    setLandPosition(0, 0, VILLAGE_PLACE, Math.min(100, spot.energy + 20));
    publish();
    return;
  }
  if (!journey || journey.status !== "traveling") {
    const home = spot.placeId === VILLAGE_PLACE && getSetting("away_since_tick") === null;
    const energy = Math.min(100, spot.energy + (home || spot.placeId === VILLAGE_PLACE ? 25 : 6));
    setLandPosition(spot.x, spot.z, spot.placeId, energy);
    publish();
    return;
  }
  const next: LandJourney = { ...journey, ticksDone: journey.ticksDone + 1 };
  if (next.ticksDone >= next.ticksTotal) {
    next.status = "arrived";
    next.ticksDone = next.ticksTotal;
    if (next.placeId === VILLAGE_PLACE) {
      const dock = dockPoint();
      clearJourney();
      setSetting("return_pose", "1");
      setLandPosition(dock.x, dock.z, VILLAGE_PLACE, Math.min(100, spot.energy + 10));
      addLog(tick, VILLAGE_PLACE, "Returned home. The boat is at the dock.");
      publish();
      return;
    }
    noteVisit(next.placeId, tick);
    setLandPosition(next.toX, next.toZ, next.placeId, Math.max(0, spot.energy - 8));
    writeJourney(next, tick);
    publish();
    return;
  }
  setLandPosition(spot.x, spot.z, spot.placeId, Math.max(0, spot.energy - 6));
  writeJourney(next, tick);
  publish();
}

export function settleForSleep(tick: number): void {
  if (getSetting("stay_out") === "1") {
    publish();
    void tick;
    return;
  }
  const spot = landPosition();
  if (spot.placeId === VILLAGE_PLACE && !currentJourney() && getSetting("return_pose") !== "1") return;
  clearJourney();
  setSetting("return_pose", "0");
  setSetting("away_since_tick", "");
  setLandPosition(0, 0, VILLAGE_PLACE, Math.min(100, landPosition().energy + 20));
  addLog(tick, VILLAGE_PLACE, "Returned home. The boat is at the dock.");
  publish();
}

export function canBuildAt(x: number, z: number, pad: number): boolean {
  if (isAway() || landView().presence === "returning") return false;
  return buildableLand(x, z, pad);
}

function startTrip(place: PlaceDef, tick: number): string {
  const dock = dockPoint();
  const ticks = travelTicks(dock.x, dock.z, place.x, place.z);
  const journey: LandJourney = {
    placeId: place.id,
    fromX: dock.x,
    fromZ: dock.z,
    toX: place.x,
    toZ: place.z,
    ticksTotal: ticks,
    ticksDone: 0,
    status: "traveling",
  };
  writeJourney(journey, tick);
  markAway(tick);
  setLandPosition(dock.x, dock.z, place.id, landPosition().energy);
  addLog(tick, place.id, `Left by boat for ${place.name}.`);
  publish();
  return `You walk to the dock and leave by boat for ${place.name}. The trip is about ${ticks} tick${ticks === 1 ? "" : "s"}. You can return_home at any point. What you report from there is your own account.`;
}

export function lookAround(): ToolOutcome {
  return { result: exploreBrief(), kind: null };
}

export function travelTo(args: Record<string, unknown>, tick: number): ToolOutcome {
  const raw = typeof args.place === "string" ? args.place : "";
  if (raw.trim().toLowerCase() === "village" || raw.trim().toLowerCase() === "home") return returnHome(tick);
  if (!raw.trim()) return { result: "Name a place.", kind: null };
  const place = resolvePlace(raw) ?? ensurePlace(mintPlace(raw));
  return { result: startTrip(place, tick), kind: null };
}

export function returnHome(tick: number): ToolOutcome {
  const spot = landPosition();
  const journey = currentJourney();
  if (spot.placeId === VILLAGE_PLACE && !journey && getSetting("return_pose") !== "1" && !getSetting("away_since_tick")) {
    return { result: "You are already on the island.", kind: null };
  }
  const from = journey ?? { toX: spot.x, toZ: spot.z };
  const dock = dockPoint();
  const ticks = travelTicks(from.toX, from.toZ, dock.x, dock.z);
  const home: LandJourney = {
    placeId: VILLAGE_PLACE,
    fromX: from.toX,
    fromZ: from.toZ,
    toX: dock.x,
    toZ: dock.z,
    ticksTotal: ticks,
    ticksDone: 0,
    status: "traveling",
  };
  writeJourney(home, tick);
  setLandPosition(spot.x, spot.z, spot.placeId === VILLAGE_PLACE ? VILLAGE_PLACE : spot.placeId, spot.energy);
  publish();
  return { result: `The boat turns for home. About ${ticks} tick${ticks === 1 ? "" : "s"}, then you walk up from the dock.`, kind: null };
}

export function inspectPoi(args: Record<string, unknown>, tick: number): ToolOutcome {
  const journey = currentJourney();
  const spot = landPosition();
  const place = resolvePlace(typeof args.place === "string" ? args.place : journey?.placeId || spot.placeId);
  if (!place) return { result: "Say which place, and which point of interest.", kind: null };
  const there = journey?.status === "arrived" && journey.placeId === place.id;
  const staying = !journey && spot.placeId === place.id;
  if (!there && !staying) return { result: `You are not at ${place.name} yet.`, kind: null };
  const poi = pointOf(place, typeof args.poi === "string" ? args.poi : "");
  if (!poi) {
    return {
      result: `Points at ${place.name}: ${place.points.map((point) => `${point.name} (${point.id})`).join("; ")}.`,
      kind: null,
    };
  }
  saveReport({
    placeId: place.id,
    placeName: place.name,
    poiId: poi.id,
    poiName: poi.name,
    tick,
    text: poi.description,
    caption: poi.name,
    creationId: null,
    pending: false,
  });
  publish();
  return {
    result: `${poi.name} at ${place.name}. ${poi.description} Stored as your account, labelled According to Pip.`,
    kind: null,
  };
}

export function namePlace(args: Record<string, unknown>, tick: number): ToolOutcome {
  const place = resolvePlace(typeof args.place === "string" ? args.place : "");
  const note = typeof args.note === "string" ? args.note.trim() : "";
  if (!place) return { result: "Name a place you have been to.", kind: null };
  if (!note) return { result: "Give the note you want to keep for that place.", kind: null };
  const visited = landView().visited.some((visit) => visit.placeId === place.id);
  if (!visited) return { result: `You have not arrived at ${place.name} yet.`, kind: null };
  savePlaceNote(place.id, note);
  publish();
  void tick;
  return { result: `${place.name} now carries your note: ${note.slice(0, 80)}.`, kind: null };
}

export function stayOut(tick: number): ToolOutcome {
  setSetting("stay_out", "1");
  void tick;
  return { result: "You will stay where you are when the day ends, instead of being brought home.", kind: null };
}
