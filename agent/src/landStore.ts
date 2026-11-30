import { randomUUID } from "node:crypto";
import {
  cellsInRadius,
  islandRadius,
  REVEAL_RADIUS,
  type LandClaim,
  type LandJourney,
  type LandLog,
  type LandName,
  type LandView,
  type LandVisit,
  type Presence,
} from "@pips/shared";
import { listReports } from "./reports.js";
import { getSetting, setSetting, sqlite } from "./db.js";

function num(key: string, fallback: number): number {
  const raw = Number(getSetting(key));
  return Number.isFinite(raw) ? raw : fallback;
}

export function landPosition(): { x: number; z: number; placeId: string; energy: number } {
  return {
    x: num("land_x", 0),
    z: num("land_z", 0),
    placeId: getSetting("land_place") || "village",
    energy: Math.max(0, Math.min(100, num("land_energy", 100))),
  };
}

export function setLandPosition(x: number, z: number, placeId: string, energy: number): void {
  setSetting("land_x", String(Math.round(x * 10) / 10));
  setSetting("land_z", String(Math.round(z * 10) / 10));
  setSetting("land_place", placeId);
  setSetting("land_energy", String(Math.max(0, Math.min(100, Math.round(energy)))));
}

export function listDiscovered(): string[] {
  const rows = sqlite().prepare(`SELECT cell FROM discovered`).all() as { cell: string }[];
  return rows.map((row) => row.cell);
}

export function markCells(keys: string[]): void {
  const insert = sqlite().prepare(`INSERT OR IGNORE INTO discovered (cell) VALUES (?)`);
  const tx = sqlite().transaction((cells: string[]) => {
    for (const cell of cells) insert.run(cell);
  });
  tx(keys);
}

export function revealAround(x: number, z: number, radius = REVEAL_RADIUS): void {
  markCells(cellsInRadius(x, z, radius));
}

export function listVisits(): LandVisit[] {
  const rows = sqlite().prepare(`SELECT place_id, first_tick, last_tick, visits FROM places_visited`).all() as {
    place_id: string;
    first_tick: number;
    last_tick: number;
    visits: number;
  }[];
  return rows.map((row) => ({
    placeId: row.place_id,
    firstTick: row.first_tick,
    lastTick: row.last_tick,
    visits: row.visits,
  }));
}

export function noteVisit(placeId: string, tick: number): void {
  const existing = sqlite().prepare(`SELECT visits FROM places_visited WHERE place_id = ?`).get(placeId) as
    | { visits: number }
    | undefined;
  if (!existing) {
    sqlite()
      .prepare(`INSERT INTO places_visited (place_id, first_tick, last_tick, visits) VALUES (?, ?, ?, 1)`)
      .run(placeId, tick, tick);
    return;
  }
  sqlite()
    .prepare(`UPDATE places_visited SET last_tick = ?, visits = ? WHERE place_id = ?`)
    .run(tick, existing.visits + 1, placeId);
}

export function seenPoi(placeId: string, poiId: string): boolean {
  const row = sqlite()
    .prepare(`SELECT id FROM discoveries WHERE place_id = ? AND poi_id = ? LIMIT 1`)
    .get(placeId, poiId) as { id: string } | undefined;
  return Boolean(row);
}

export function recordDiscovery(placeId: string, poiId: string, tick: number): boolean {
  if (seenPoi(placeId, poiId)) return false;
  sqlite()
    .prepare(`INSERT INTO discoveries (id, place_id, poi_id, tick) VALUES (?, ?, ?, ?)`)
    .run(randomUUID(), placeId, poiId, tick);
  return true;
}

export function listNames(): LandName[] {
  const rows = sqlite().prepare(`SELECT place_id, note FROM place_names`).all() as { place_id: string; note: string }[];
  return rows.map((row) => ({ placeId: row.place_id, note: row.note }));
}

export function savePlaceNote(placeId: string, note: string): void {
  sqlite()
    .prepare(
      `INSERT INTO place_names (place_id, note) VALUES (?, ?)
       ON CONFLICT(place_id) DO UPDATE SET note = excluded.note`,
    )
    .run(placeId, note.slice(0, 80));
}

export function currentJourney(): LandJourney | null {
  const row = sqlite()
    .prepare(
      `SELECT place_id, from_x, from_z, to_x, to_z, ticks_total, ticks_done, status FROM journeys ORDER BY started_tick DESC LIMIT 1`,
    )
    .get() as
    | {
        place_id: string;
        from_x: number;
        from_z: number;
        to_x: number;
        to_z: number;
        ticks_total: number;
        ticks_done: number;
        status: string;
      }
    | undefined;
  if (!row || (row.status !== "traveling" && row.status !== "arrived")) return null;
  return {
    placeId: row.place_id,
    fromX: row.from_x,
    fromZ: row.from_z,
    toX: row.to_x,
    toZ: row.to_z,
    ticksTotal: row.ticks_total,
    ticksDone: row.ticks_done,
    status: row.status,
  };
}

export function writeJourney(journey: LandJourney, tick: number): void {
  sqlite().prepare(`DELETE FROM journeys`).run();
  sqlite()
    .prepare(
      `INSERT INTO journeys (id, place_id, from_x, from_z, to_x, to_z, ticks_total, ticks_done, status, started_tick)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      randomUUID(),
      journey.placeId,
      journey.fromX,
      journey.fromZ,
      journey.toX,
      journey.toZ,
      journey.ticksTotal,
      journey.ticksDone,
      journey.status,
      tick,
    );
}

export function clearJourney(): void {
  sqlite().prepare(`DELETE FROM journeys`).run();
}

export function journeyMark(): {
  placeId: string;
  status: "traveling" | "arrived";
  ticksDone: number;
  ticksTotal: number;
  startedTick: number;
} | null {
  const row = sqlite()
    .prepare(
      `SELECT place_id, status, ticks_done, ticks_total, started_tick FROM journeys ORDER BY started_tick DESC LIMIT 1`,
    )
    .get() as
    | {
        place_id: string;
        status: string;
        ticks_done: number;
        ticks_total: number;
        started_tick: number;
      }
    | undefined;
  if (!row || (row.status !== "traveling" && row.status !== "arrived")) return null;
  return {
    placeId: row.place_id,
    status: row.status,
    ticksDone: row.ticks_done,
    ticksTotal: row.ticks_total,
    startedTick: row.started_tick,
  };
}

export function addLog(tick: number, placeId: string, text: string): void {
  sqlite().prepare(`INSERT INTO journey_log (tick, place_id, text) VALUES (?, ?, ?)`).run(tick, placeId, text.slice(0, 180));
}

export function listLog(limit = 12): LandLog[] {
  const rows = sqlite()
    .prepare(`SELECT tick, place_id, text FROM journey_log ORDER BY id DESC LIMIT ?`)
    .all(limit) as { tick: number; place_id: string; text: string }[];
  return rows
    .map((row) => ({ tick: row.tick, placeId: row.place_id, text: row.text }))
    .reverse();
}

export function listClaims(): LandClaim[] {
  const rows = sqlite().prepare(`SELECT place_id, status, x, z, radius FROM claims`).all() as {
    place_id: string;
    status: string;
    x: number;
    z: number;
    radius: number;
  }[];
  return rows.flatMap((row) => {
    if (row.status !== "pending" && row.status !== "approved" && row.status !== "denied") return [];
    return [{ placeId: row.place_id, status: row.status, x: row.x, z: row.z, radius: row.radius }];
  });
}

export function claimFor(placeId: string): LandClaim | null {
  return listClaims().find((claim) => claim.placeId === placeId) ?? null;
}

export function saveClaim(claim: LandClaim & { requestId: string }): void {
  sqlite()
    .prepare(
      `INSERT INTO claims (place_id, status, x, z, radius, request_id) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(place_id) DO UPDATE SET status = excluded.status, request_id = excluded.request_id`,
    )
    .run(claim.placeId, claim.status, claim.x, claim.z, claim.radius, claim.requestId);
}

function presenceOf(): Presence {
  if (getSetting("return_pose") === "1") return "returning";
  const journey = currentJourney();
  if (journey?.status === "traveling" && journey.ticksDone === 0 && journey.placeId !== "village") return "leaving";
  if (journey) return "away";
  if (getSetting("away_since_tick")) return "away";
  return "home";
}

export function landView(): LandView {
  const here = landPosition();
  const minutes = Number(getSetting("away_minutes"));
  return {
    ...here,
    discovered: [],
    visited: listVisits(),
    names: listNames(),
    journey: currentJourney(),
    log: listLog().filter((line) => line.text.startsWith("Left by boat") || line.text.startsWith("Returned home")),
    claims: [],
    presence: presenceOf(),
    awayMinutes: Number.isFinite(minutes) ? minutes : 0,
    islandRadius: islandRadius(),
    reports: listReports(),
  };
}
