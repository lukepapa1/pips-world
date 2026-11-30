import { PLACES, type PlaceDef, type PointOfInterest } from "@pips/shared";
import { sqlite } from "./db.js";

type Row = {
  id: string;
  name: string;
  biome: PlaceDef["biome"];
  x: number;
  z: number;
  radius: number;
  description: string;
  seed: number;
  points_json: string;
};

function parsePoints(raw: string): PointOfInterest[] {
  try {
    const value = JSON.parse(raw) as PointOfInterest[];
    if (!Array.isArray(value)) return [];
    return value.filter((point) => point && typeof point.id === "string" && typeof point.name === "string");
  } catch {
    return [];
  }
}

function fromRow(row: Row): PlaceDef {
  return {
    id: row.id,
    name: row.name,
    biome: row.biome,
    x: row.x,
    z: row.z,
    radius: row.radius,
    description: row.description,
    seed: row.seed,
    points: parsePoints(row.points_json),
  };
}

export function listBible(): PlaceDef[] {
  const rows = sqlite().prepare(`SELECT id, name, biome, x, z, radius, description, seed, points_json FROM place_bible ORDER BY builtin DESC, name`).all() as Row[];
  return rows.map(fromRow);
}

export function ensurePlace(place: PlaceDef): PlaceDef {
  sqlite()
    .prepare(
      `INSERT INTO place_bible (id, name, biome, x, z, radius, description, seed, points_json, builtin)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(id) DO NOTHING`,
    )
    .run(place.id, place.name, place.biome, place.x, place.z, place.radius, place.description, place.seed, JSON.stringify(place.points));
  return listBible().find((row) => row.id === place.id) ?? place;
}

export function seedPlaceBible(): void {
  const insert = sqlite().prepare(
    `INSERT INTO place_bible (id, name, biome, x, z, radius, description, seed, points_json, builtin)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(id) DO NOTHING`,
  );
  const tx = sqlite().transaction(() => {
    for (const place of PLACES) {
      insert.run(
        place.id,
        place.name,
        place.biome,
        place.x,
        place.z,
        place.radius,
        place.description,
        place.seed,
        JSON.stringify(place.points),
      );
    }
  });
  tx();
}
