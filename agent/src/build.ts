import { randomUUID } from "node:crypto";
import {
  approachOf,
  footprintOf,
  footprintOfSpec,
  isBlueprintName,
  rotationTowardOrigin,
  seatPlacement,
  overlaps,
  type WorldEvent,
  type WorldObject,
} from "@pips/shared";
import {
  deleteWorldObject,
  insertWorldObject,
  listWorldObjects,
  liveBlueprint,
  makeEvent,
  saveEvents,
  updateWorldObject,
} from "./db.js";
import { noteDuplicate } from "./duplicates.js";
import { canBuildAt } from "./explore.js";
import { broadcast } from "./hub.js";
import type { ToolOutcome } from "./tools.js";
import { buildCap, buildsLeft, noteBuild } from "./usage.js";

function numberOf(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function styleOf(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 40);
}

function label(type: string): string {
  return type.replaceAll("_", " ");
}

function publish(event: WorldEvent): void {
  saveEvents([event]);
  broadcast({ type: "event", event });
  broadcast({ type: "world_objects", objects: listWorldObjects() });
}

function radiusOf(object: Pick<WorldObject, "type" | "blueprint">): number {
  if (object.blueprint && isBlueprintName(object.blueprint)) {
    const live = liveBlueprint(object.blueprint);
    if (live) return footprintOfSpec(live.spec);
  }
  return footprintOf(object.type);
}

function findPlaced(
  objects: WorldObject[],
  id: unknown,
  type: string,
  x: number,
  z: number,
): WorldObject | string {
  if (typeof id === "string" && id.trim() !== "") {
    const row = objects.find((object) => object.id === id.trim());
    if (!row) return "No object with that id.";
    if (row.createdBy !== "pip") return "The houses and the trees that were already here stay where they are.";
    if (row.type !== type) return "That object is a different type.";
    return row;
  }
  const matches = objects.filter((object) => object.createdBy === "pip" && object.type === type);
  if (matches.length === 0) return `You have not placed a ${label(type)}.`;
  if (matches.length === 1) {
    const only = matches[0];
    return only ?? `You have not placed a ${label(type)}.`;
  }
  const ranked = matches
    .map((object) => ({ object, distance: Math.hypot(object.x - x, object.z - z) }))
    .sort((a, b) => a.distance - b.distance);
  const nearest = ranked[0];
  const next = ranked[1];
  if (nearest && next && nearest.distance + 0.4 < next.distance) return nearest.object;
  return `There is more than one ${label(type)}. Pass the id of the one you mean.`;
}

export function runBuild(args: Record<string, unknown>, tick: number): ToolOutcome {
  const action = args.action;
  if (action !== "add" && action !== "move" && action !== "remove") {
    return { result: "action must be add, move, or remove.", kind: null };
  }
  if (typeof args.type !== "string" || !isBlueprintName(args.type) || !liveBlueprint(args.type)) {
    return { result: "That is not something you can build.", kind: null };
  }
  const type = args.type;
  const x = numberOf(args.x);
  const z = numberOf(args.z);
  if (x === null || z === null) return { result: "x and z must be numbers.", kind: null };
  let rotation = args.rotation === undefined || args.rotation === null ? 0 : numberOf(args.rotation);
  if (rotation === null) return { result: "rotation must be a number.", kind: null };
  const record = liveBlueprint(type);
  if (record?.spec.building && action === "add") {
    const approach = approachOf(record.spec.building, x, z, rotation);
    if (!canBuildAt(approach.x, approach.z, 0.3)) rotation = rotationTowardOrigin(x, z);
  }
  const style = styleOf(args.style);
  if (!buildsLeft()) {
    return { result: `The day's build limit is ${buildCap()}. Try again tomorrow.`, kind: null };
  }

  const objects = listWorldObjects();
  if (action === "add") return addObject(objects, type, x, z, rotation, style, tick);

  const target = findPlaced(objects, args.id, type, x, z);
  if (typeof target === "string") return { result: target, kind: null };
  if (action === "remove") return removeObject(target, tick);
  return moveObject(objects, target, x, z, rotation, style, tick);
}

function addObject(
  objects: WorldObject[],
  type: string,
  x: number,
  z: number,
  rotation: number,
  style: string,
  tick: number,
): ToolOutcome {
  const radius = radiusOf({ type, blueprint: type });
  if (!canBuildAt(x, z, radius)) return { result: "That spot is outside the village. claim_site asks before you build there.", kind: null };
  const twin = objects.find((object) => object.type === type && Math.hypot(object.x - x, object.z - z) < 1.5);
  if (twin) {
    noteDuplicate();
    return {
      result: `A ${label(type)} is already there (${twin.id}) at ${twin.x}, ${twin.z}. Move it or change it instead of placing another.`,
      kind: null,
    };
  }
  if (objects.some((object) => overlaps({ x, z, type }, object, radius, radiusOf(object)))) {
    return { result: "That spot overlaps something already there.", kind: null };
  }
  const record = liveBlueprint(type);
  const seated = record ? seatPlacement(record.spec, x, z, rotation) : { y: 0, rise: 0, high: 0, low: 0, base: 0 };
  if ("error" in seated) return { result: seated.error, kind: null };
  const row: WorldObject = {
    id: randomUUID(),
    type,
    x,
    z,
    y: seated.y,
    rotation,
    style,
    blueprint: type,
    path: null,
    createdBy: "pip",
    createdAt: new Date().toISOString(),
  };
  insertWorldObject(row);
  noteBuild();
  publish(makeEvent("build", { action: "add", objectId: row.id, type, x, z, rotation, style }, tick));
  const skirt = seated.rise > 0.04 ? " A short plinth covers the slope under it." : "";
  return { result: `Placed a ${label(type)} (${row.id}) at ${x}, ${z}, sitting at height ${seated.y}.${skirt}`, kind: "build" };
}

function moveObject(
  objects: WorldObject[],
  target: WorldObject,
  x: number,
  z: number,
  rotation: number,
  style: string,
  tick: number,
): ToolOutcome {
  if (target.createdBy !== "pip") {
    return { result: "The houses and the trees that were already here stay where they are.", kind: null };
  }
  const radius = radiusOf(target);
  if (!canBuildAt(x, z, radius)) return { result: "That spot is outside the village. claim_site asks before you build there.", kind: null };
  const blocked = objects.some(
    (object) => object.id !== target.id && overlaps({ x, z, type: target.type }, object, radius, radiusOf(object)),
  );
  if (blocked) return { result: "That spot overlaps something already there.", kind: null };
  const nextStyle = style === "" ? target.style : style;
  const record = liveBlueprint(target.blueprint ?? target.type);
  const seated = record ? seatPlacement(record.spec, x, z, rotation) : { y: target.y, rise: 0, high: target.y, low: target.y, base: 0 };
  if ("error" in seated) return { result: seated.error, kind: null };
  updateWorldObject({ ...target, x, z, y: seated.y, rotation, style: nextStyle });
  noteBuild();
  publish(
    makeEvent(
      "build",
      { action: "move", objectId: target.id, type: target.type, x, z, rotation, style: nextStyle },
      tick,
    ),
  );
  return { result: `Moved the ${label(target.type)} (${target.id}) to ${x}, ${z}, sitting at height ${seated.y}.`, kind: "build" };
}

function removeObject(target: WorldObject, tick: number): ToolOutcome {
  if (target.createdBy !== "pip") {
    return { result: "The houses and the trees that were already here stay where they are.", kind: null };
  }
  deleteWorldObject(target.id);
  noteBuild();
  publish(
    makeEvent(
      "build",
      {
        action: "remove",
        objectId: target.id,
        type: target.type,
        x: target.x,
        z: target.z,
        rotation: target.rotation,
        style: target.style,
      },
      tick,
    ),
  );
  return { result: `Removed the ${label(target.type)} (${target.id}).`, kind: "build" };
}
