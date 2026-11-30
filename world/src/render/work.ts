import { placeById, type BuildingId } from "@pips/shared";
import type { ClientState } from "../state";
import type { Pip, WorkTool } from "./pip";

export type WorkHooks = {
  pip: Pip;
  enter(id: BuildingId): void;
  walk(x: number, z: number): void;
  rise(id: string): void;
  working(id: BuildingId | null): void;
};

type Live = { label: string; tool: WorkTool; from: number; until: number; place: BuildingId | null; progress: number | null };

export function createWork() {
  const seen = new Set<string>();
  let primed = false;
  let live: Live | null = null;

  function begin(hooks: WorkHooks, label: string, tool: WorkTool, ms: number, place: BuildingId | null): void {
    live = { label, tool, from: performance.now(), until: performance.now() + ms, place, progress: null };
    if (place) hooks.enter(place);
    hooks.working(place);
    hooks.pip.setWork(label, tool, 0);
  }

  return {
    sync(state: ClientState, hooks: WorkHooks) {
      if (!primed) {
        for (const event of state.events) seen.add(event.id);
        primed = true;
      } else {
        for (const event of state.events) {
          if (seen.has(event.id)) continue;
          seen.add(event.id);
          if (event.kind === "browse") {
            const searching = event.payload.tool === "web_search";
            begin(hooks, searching ? "Searching" : "Reading", searching ? "magnifier" : "book", 5200, "library");
          } else if (event.kind === "build" && event.payload.action !== "remove") {
            const name = event.payload.type.replaceAll("_", " ");
            hooks.walk(event.payload.x, event.payload.z);
            begin(hooks, event.payload.action === "move" ? `Moving a ${name}` : `Building a ${name}`, "hammer", 4600, null);
            if (event.payload.action === "add") hooks.rise(event.payload.objectId);
          } else if (event.kind === "blueprint") {
            begin(hooks, `Designing ${event.payload.name.replaceAll("_", " ")}`, "notebook", 4200, "workshop");
          } else if (event.kind === "creation_started" || event.kind === "creation_updated") {
            const art = event.payload.type === "art";
            const writing = event.payload.type === "writing";
            begin(
              hooks,
              art ? "Painting" : writing ? "Writing" : `Making ${event.payload.title}`,
              art ? "brush" : writing ? "notebook" : "hammer",
              5400,
              "workshop",
            );
          } else if (event.kind === "creation_finished") {
            hooks.pip.setWork(null, null, null);
            hooks.pip.sparkle();
            hooks.working(null);
            live = null;
          } else if (event.kind === "diary") {
            begin(hooks, "Writing", "notebook", 3800, "home");
          } else if (event.kind === "plot" && event.payload.action === "explored") {
            hooks.walk(event.payload.x, event.payload.z);
            begin(hooks, `Exploring ${event.payload.name}`, "magnifier", 6400, null);
          }
        }
      }
      const journey = state.land.journey;
      if (journey?.status === "traveling") {
        const name = placeById(journey.placeId)?.name ?? "the wild";
        const progress = journey.ticksTotal <= 0 ? 0 : journey.ticksDone / journey.ticksTotal;
        live = {
          label: `Exploring ${name}`,
          tool: "magnifier",
          from: performance.now(),
          until: performance.now() + 60_000,
          place: null,
          progress,
        };
        hooks.pip.setWork(live.label, live.tool, progress);
        hooks.working(null);
      } else if (live && live.progress !== null) {
        hooks.pip.sparkle();
        hooks.pip.setWork(null, null, null);
        hooks.working(null);
        live = null;
      }
    },
    update(hooks: WorkHooks) {
      if (!live) return;
      if (live.until <= performance.now()) {
        hooks.pip.sparkle();
        hooks.pip.setWork(null, null, null);
        hooks.working(null);
        live = null;
        return;
      }
      const progress = live.progress ?? Math.min(1, (performance.now() - live.from) / Math.max(1, live.until - live.from));
      hooks.pip.setWork(live.label, live.tool, progress);
      hooks.working(live.place);
    },
  };
}
