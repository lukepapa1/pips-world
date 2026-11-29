import {
  VILLAGE_PLACE,
  inVillage,
  journeyPoint,
  nearestPlaces,
  placeByQuery,
  pointOf,
  sampleLand,
  travelTicks,
  type LandJourney,
} from "@pips/shared";
import { broadcast } from "./hub.js";
import { getSetting, setSetting } from "./db.js";
import {
  addLog,
  claimFor,
  clearJourney,
  currentJourney,
  landPosition,
  landView,
  listClaims,
  noteVisit,
  recordDiscovery,
  revealAround,
  saveClaim,
  savePlaceNote,
  setLandPosition,
  writeJourney,
} from "./landStore.js";
import { fileRequest } from "./requests.js";
import type { ToolOutcome } from "./tools.js";

const CLAIM_RADIUS = 18;

function publish(): void {
  broadcast({ type: "land", land: landView() });
}

function here(): { x: number; z: number; placeId: string; energy: number } {
  const journey = currentJourney();
  if (journey?.status === "traveling") {
    const point = journeyPoint(journey);
    return { ...point, placeId: landPosition().placeId, energy: landPosition().energy };
  }
  return landPosition();
}

function displayName(placeId: string): string {
  if (placeId === VILLAGE_PLACE) return "the village";
  const place = placeByQuery(placeId);
  const note = landView().names.find((item) => item.placeId === placeId)?.note;
  if (place && note) return `${place.name} (${note})`;
  return place?.name ?? placeId;
}

export function exploreBrief(): string {
  const spot = here();
  const sample = sampleLand(spot.x, spot.z);
  const journey = currentJourney();
  const near = nearestPlaces(spot.x, spot.z, 3)
    .map((place) => {
      const distance = Math.round(Math.hypot(place.x - spot.x, place.z - spot.z));
      const visited = landView().visited.some((visit) => visit.placeId === place.id);
      return `${place.name}, ${distance} units${visited ? ", visited" : ""}`;
    })
    .join("; ");
  const walk = journey
    ? `Journey: ${journey.status} toward ${displayName(journey.placeId)}, ${journey.ticksDone} of ${journey.ticksTotal} ticks.`
    : "No journey in progress.";
  return [
    `Where you are: ${displayName(spot.placeId)} at ${spot.x.toFixed(0)}, ${spot.z.toFixed(0)}, ${sample.biome}.`,
    `Energy: ${Math.round(spot.energy)}.`,
    walk,
    `Nearby: ${near}.`,
  ].join(" ");
}

export function advanceJourney(tick: number): void {
  const journey = currentJourney();
  const spot = landPosition();
  if (!journey || journey.status !== "traveling") {
    const home = spot.placeId === VILLAGE_PLACE;
    const energy = Math.min(100, spot.energy + (home ? 25 : 6));
    setLandPosition(spot.x, spot.z, spot.placeId, energy);
    publish();
    return;
  }
  const next: LandJourney = { ...journey, ticksDone: journey.ticksDone + 1 };
  const point = journeyPoint(next);
  revealAround(point.x, point.z);
  if (next.ticksDone >= next.ticksTotal) {
    next.status = "arrived";
    next.ticksDone = next.ticksTotal;
    const arrived = journeyPoint(next);
    if (next.placeId !== VILLAGE_PLACE) noteVisit(next.placeId, tick);
    addLog(tick, next.placeId, `Arrived at ${displayName(next.placeId)}.`);
    setLandPosition(arrived.x, arrived.z, next.placeId === VILLAGE_PLACE ? VILLAGE_PLACE : next.placeId, Math.max(0, spot.energy - 8));
    writeJourney(next, tick);
    publish();
    return;
  }
  setLandPosition(point.x, point.z, spot.placeId, Math.max(0, spot.energy - 12));
  writeJourney(next, tick);
  publish();
}

export function settleForSleep(tick: number): void {
  if (getSetting("stay_out") === "1") {
    addLog(tick, landPosition().placeId, "Stayed out for the night.");
    publish();
    return;
  }
  const spot = here();
  if (spot.placeId === VILLAGE_PLACE && Math.hypot(spot.x, spot.z) < 8) return;
  clearJourney();
  revealAround(0, 0, 30);
  setLandPosition(0, 0, VILLAGE_PLACE, Math.min(100, landPosition().energy + 20));
  addLog(tick, VILLAGE_PLACE, "Walked home to sleep.");
  publish();
}

export function canBuildAt(x: number, z: number, radius: number): boolean {
  if (inVillage(x, z, radius)) return true;
  return listClaims().some(
    (claim) => claim.status === "approved" && Math.hypot(claim.x - x, claim.z - z) + radius <= claim.radius,
  );
}

function startWalk(placeId: string, x: number, z: number, tick: number): string {
  const spot = here();
  const ticks = travelTicks(spot.x, spot.z, x, z);
  const journey: LandJourney = {
    placeId,
    fromX: spot.x,
    fromZ: spot.z,
    toX: x,
    toZ: z,
    ticksTotal: ticks,
    ticksDone: 0,
    status: "traveling",
  };
  writeJourney(journey, tick);
  revealAround(spot.x, spot.z);
  addLog(tick, placeId, `Set out for ${displayName(placeId)}. ${ticks} tick${ticks === 1 ? "" : "s"}.`);
  setLandPosition(spot.x, spot.z, spot.placeId, spot.energy);
  publish();
  return `Walking to ${displayName(placeId)}. The way is about ${ticks} tick${ticks === 1 ? "" : "s"} at this distance. You can travel_to somewhere else to stop along the way, or return_home.`;
}

export function lookAround(): ToolOutcome {
  const spot = here();
  const sample = sampleLand(spot.x, spot.z);
  const place = placeByQuery(spot.placeId);
  const atPlace = place && Math.hypot(place.x - spot.x, place.z - spot.z) < place.radius + 6;
  const points = atPlace && place ? place.points.map((point) => `${point.name} (${point.id})`).join("; ") : "";
  const lines = [
    exploreBrief(),
    `Ground: ${sample.biome}${sample.water ? ", water" : ""}.`,
  ];
  if (place && atPlace) lines.push(`${place.description} Points of interest: ${points}.`);
  return { result: lines.join(" "), kind: null };
}

export function travelTo(args: Record<string, unknown>, tick: number): ToolOutcome {
  const raw = typeof args.place === "string" ? args.place : "";
  if (raw.trim().toLowerCase() === "village" || raw.trim().toLowerCase() === "home") return returnHome(tick);
  const place = placeByQuery(raw);
  if (!place) {
    const names = nearestPlaces(here().x, here().z, 4)
      .map((item) => item.name)
      .join(", ");
    return { result: `Name a place you can see or have heard of. Nearby: ${names}.`, kind: null };
  }
  return { result: startWalk(place.id, place.x, place.z, tick), kind: null };
}

export function returnHome(tick: number): ToolOutcome {
  const spot = here();
  if (spot.placeId === VILLAGE_PLACE && Math.hypot(spot.x, spot.z) < 6 && !currentJourney()) {
    return { result: "You are already in the village.", kind: null };
  }
  return { result: startWalk(VILLAGE_PLACE, 0, 0, tick), kind: null };
}

export function inspectPoi(args: Record<string, unknown>, tick: number): ToolOutcome {
  const spot = here();
  const place = placeByQuery(typeof args.place === "string" ? args.place : spot.placeId);
  if (!place) return { result: "Say which place, and which point of interest.", kind: null };
  if (Math.hypot(place.x - spot.x, place.z - spot.z) > place.radius + 8) {
    return { result: `You are not at ${place.name} yet.`, kind: null };
  }
  const poi = pointOf(place, typeof args.poi === "string" ? args.poi : "");
  if (!poi) {
    return {
      result: `Points at ${place.name}: ${place.points.map((point) => `${point.name} (${point.id})`).join("; ")}.`,
      kind: null,
    };
  }
  const fresh = recordDiscovery(place.id, poi.id, tick);
  revealAround(place.x, place.z, place.radius);
  if (fresh) addLog(tick, place.id, `Looked at ${poi.name}.`);
  publish();
  return {
    result: `${poi.name} at ${place.name}. ${poi.description}${fresh ? " Noted as a discovery." : " You have looked at this before."}`,
    kind: null,
  };
}

export function namePlace(args: Record<string, unknown>, tick: number): ToolOutcome {
  const place = placeByQuery(typeof args.place === "string" ? args.place : "");
  const note = typeof args.note === "string" ? args.note.trim() : "";
  if (!place) return { result: "Name a place you have been to.", kind: null };
  if (!note) return { result: "Give the note you want to keep for that place.", kind: null };
  const visited = landView().visited.some((visit) => visit.placeId === place.id);
  if (!visited) return { result: `You have not arrived at ${place.name} yet.`, kind: null };
  savePlaceNote(place.id, note);
  addLog(tick, place.id, `Named it: ${note.slice(0, 80)}.`);
  publish();
  return { result: `${place.name} now carries your note: ${note.slice(0, 80)}.`, kind: null };
}

export function stayOut(tick: number): ToolOutcome {
  setSetting("stay_out", "1");
  void tick;
  return { result: "You will stay where you are when the day ends, instead of being walked home.", kind: null };
}

export function claimSite(args: Record<string, unknown>, tick: number): ToolOutcome {
  const place = placeByQuery(typeof args.place === "string" ? args.place : "");
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (!place) return { result: "Name the place where you want a building site.", kind: null };
  if (reason.length < 3) return { result: "Give your own reason for the claim.", kind: null };
  const existing = claimFor(place.id);
  if (existing?.status === "approved") return { result: `${place.name} is already a place you can build.`, kind: null };
  if (existing?.status === "pending") return { result: `A claim for ${place.name} is already waiting.`, kind: null };
  const filed = fileRequest({
    tick,
    title: `A building site at ${place.name}`,
    body: reason.slice(0, 500),
    kind: "claim",
    target: place.id,
  });
  if (!filed.ok) return { result: filed.result, kind: null };
  saveClaim({
    placeId: place.id,
    status: "pending",
    x: place.x,
    z: place.z,
    radius: CLAIM_RADIUS,
    requestId: filed.id,
  });
  publish();
  return { result: filed.result, kind: "request" };
}

