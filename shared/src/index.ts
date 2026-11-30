import type { BlueprintRecord, PathRecord } from "./blueprint.js";
import type { CreationsLibrary } from "./creations.js";
import type { GrowthPace, GrowthView } from "./growth.js";
import type { BuildAction, WorldObject } from "./objects.js";
import type { PlotRecord } from "./plots.js";
import type { LandView } from "./land.js";
import type { MechanicMarker, MechanicStack, MechanicView } from "./mechanicEngine.js";

export type {
  Evidence,
  EvidenceKind,
  Habit,
  JourneyMoment,
  MoodBand,
  PersonalityName,
  PersonalityScores,
  Pictogram,
  SelfMark,
  TraitReason,
  TraitsConfig,
  TraitsFace,
  TraitsView,
  VitalName,
  VitalScores,
  VitalStep,
} from "./traits.js";
export {
  PERSONALITY,
  PERSONALITY_LABELS,
  TRAITS_DEFAULTS,
  VITALS,
  VITAL_LABELS,
  calendarDays,
  checkInText,
  floorBucket,
  journeyMoments,
  localDateKey,
  localHour,
  moodBand,
  moodColor,
  moodPictogram,
  observePersonality,
  personalityNotes,
  reportsDiffer,
  restingScores,
  rollVitals,
  roundScore,
  scaleRating,
  signatureHabits,
  smoothPersonality,
  stepVitals,
  utcFromZoned,
  whysFrom,
  wordBand,
} from "./traits.js";
export { sampleTraitsView } from "./traitsSample.js";

export type { BuildAction, BuildableType, PlaceType, WorldObject } from "./objects.js";
export type {
  AnimationType,
  BlueprintBehaviour,
  BlueprintMotion,
  BlueprintPrimitive,
  BlueprintRecord,
  BlueprintSpec,
  BlueprintStatus,
  PathPoint,
  PathRecord,
  PrimitiveAnimate,
  PrimitiveShape,
  Vec3,
} from "./blueprint.js";
export {
  ANIMATIONS,
  BEHAVIOURS,
  MAX_PRIMITIVES,
  PRIMITIVES,
  footprintOfSpec,
  isBlueprintName,
  isBlueprintRecord,
  isPathRecord,
  liveSpec,
  resolveSpec,
  specBaseY,
  styleParameters,
  validateBlueprint,
} from "./blueprint.js";
export { STARTER_BLUEPRINTS } from "./catalogue.js";
export type {
  CreatureBehaviour,
  MechanicContext,
  MechanicCreature,
  MechanicIcon,
  MechanicPeriod,
  MechanicPoint,
  MechanicRecipe,
  MechanicResource,
  MechanicSeason,
  MechanicSpawner,
  MechanicSpec,
  MechanicStackLine,
  MechanicStation,
  ProposedBlueprint,
  Weather,
} from "./mechanic.js";
export { REVIEW_INTERVALS, closeToNext, measureSkill } from "./learning.js";
export type { SkillLevel, SkillMeasure, SkillMeasureInput } from "./learning.js";
export {
  CREATURE_BEHAVIOURS,
  ICON_TINT,
  MAX_INVENTORY_SLOTS,
  MAX_RECIPE_TICKS,
  MAX_RULES,
  MAX_SPAWNED,
  MAX_STOCK,
  MECHANIC_ICONS,
  NEAR_STATION,
  WEATHER,
  WORK_CAP,
  isMechanicName,
  ruleCount,
  validateMechanic,
  weatherFor,
} from "./mechanic.js";
export type {
  CreatureSpot,
  MechanicJob,
  MechanicMarker,
  MechanicRun,
  MechanicRunClock,
  MechanicStack,
  MechanicView,
  MechanicWorld,
  SpawnedThing,
  StepResult,
} from "./mechanicEngine.js";
export {
  beginRecipe,
  emptyMechanicWorld,
  isMechanicView,
  stepMechanics,
  viewOf,
} from "./mechanicEngine.js";
export type { BuildingBody, BuildingMeasures, BuildingParams, BuildingSlot, BuildingTemplate, DoorSide, SlotKind } from "./building.js";
export {
  BUILDING_TEMPLATES,
  MAX_SLOTS,
  WALL_THICKNESS,
  activitySlot,
  approachOf,
  autoAssign,
  buildingBlueprint,
  doorPad,
  fromTemplate,
  isBuildingTemplate,
  measuresOf,
  porchOf,
  rotationTowardOrigin,
  settleBuilding,
  villageBuilding,
} from "./building.js";
export type { GrowthPace, GrowthPlanView, GrowthSlot, GrowthView } from "./growth.js";
export { GROWTH_PACES, isGrowthPace } from "./growth.js";
export type {
  CreationFileInfo,
  CreationStatus,
  CreationType,
  CreationVersionView,
  CreationView,
  CreationsLibrary,
} from "./creations.js";
export {
  CREATION_STATUSES,
  CREATION_TYPES,
  galleryPicks,
  isCreationStatus,
  isCreationType,
  isCreationView,
  studioDrafts,
} from "./creations.js";
export {
  BUILDABLE,
  BUILDING_SLOTS,
  VILLAGE_RADIUS,
  WORLD_RADIUS,
  buildingAngle,
  footprintOf,
  insideWorld,
  isBuildable,
  isPlaceType,
  isWorldObject,
  overlaps,
  starterObjects,
} from "./objects.js";
export type { PlotRecord, PlotStatus, Terrain, TerrainSample } from "./plots.js";
export type {
  Biome,
  IslandZone,
  LandClaim,
  LandJourney,
  LandLog,
  LandName,
  LandSample,
  LandView,
  LandVisit,
  Presence,
  TravelReport,
} from "./land.js";
export {
  DISCOVERY_CELL,
  LAND_SLOPE,
  REVEAL_RADIUS,
  TRAVEL_UNITS_PER_TICK,
  VILLAGE_BLEND,
  VILLAGE_CORE,
  VILLAGE_ZONE,
  buildableLand,
  cellKey,
  cellOf,
  cellsInRadius,
  clampToWorld,
  coastRadius,
  configureIsland,
  configureIslandFromEnv,
  dockPath,
  dockPoint,
  groundHeightAt,
  inVillage,
  islandRadius,
  islandZones,
  journeyPoint,
  nearestBuildable,
  sampleLand,
  setGroundFloors,
  smoothstep,
  travelTicks,
} from "./land.js";
export { SLOPE_LIMIT, seatPlacement } from "./seat.js";
export type { Seat } from "./seat.js";
export type { PlaceDef, PointOfInterest } from "./places.js";
export { PLACES, VILLAGE_PLACE, mintPlace, nearestPlaces, placeById, placeByQuery, pointOf, routeOf } from "./places.js";
export {
  PLOT_SIZE,
  PLOT_STATUSES,
  STARTING_PLOTS,
  TERRAINS,
  approachPoint,
  clampToUnlockedLand,
  compassName,
  exploreTitle,
  footprintInside,
  isPlotRecord,
  isStartingPlot,
  landWord,
  parsePlotArg,
  placeName,
  plotBounds,
  plotCenter,
  plotId,
  plotIndex,
  plotNeighbors,
  plotSeed,
  terrainOf,
  terrainSample,
} from "./plots.js";

export const BUILDINGS = ["home", "library", "workshop", "gallery", "mailbox"] as const;

export type BuildingId = (typeof BUILDINGS)[number];

export const TICKS_PER_DAY = 24;

export const BUILDING_NAMES: Record<BuildingId, string> = {
  home: "Home",
  library: "Library",
  workshop: "Workshop",
  gallery: "Gallery",
  mailbox: "Mailbox",
};

export function isBuildingId(value: unknown): value is BuildingId {
  return typeof value === "string" && (BUILDINGS as readonly string[]).includes(value);
}

export function dayFromTick(tick: number): number {
  if (tick <= 0) return 1;
  return Math.floor((tick - 1) / TICKS_PER_DAY) + 1;
}

export function hourFromTick(tick: number): number {
  if (tick <= 0) return 0;
  return ((tick - 1) % TICKS_PER_DAY) + 1;
}

export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;

export type Season = (typeof SEASONS)[number];

export type SeasonPreview = Season | "auto";

export const DAY_PERIODS = ["dawn", "morning", "afternoon", "dusk", "night"] as const;

export type DayPeriod = (typeof DAY_PERIODS)[number];

export type WorldState = {
  season: Season;
  nextSeason: Season;
  /** 0 is fully `season`, 1 is fully `nextSeason`. */
  blend: number;
  /** 0 at local midnight, 1 at the next midnight. */
  timeOfDay: number;
  /** Fractional local hours of sunrise and sunset. */
  sunrise: number;
  sunset: number;
  /** Peak sun height in radians at solar noon. */
  noonElevation: number;
  /** Civil date in the village timezone, YYYY-MM-DD. */
  date: string;
  /** Village clock, HH:mm. */
  time: string;
  period: DayPeriod;
  /** IANA zone, such as Australia/Melbourne. */
  zone: string;
  /** Short name, such as AEDT. */
  zoneName: string;
  preview: SeasonPreview;
  sampledAt: string;
};

export function isSeason(value: unknown): value is Season {
  return typeof value === "string" && (SEASONS as readonly string[]).includes(value);
}

export function isDayPeriod(value: unknown): value is DayPeriod {
  return typeof value === "string" && (DAY_PERIODS as readonly string[]).includes(value);
}

export function isWorldState(value: unknown): value is WorldState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<WorldState>;
  return (
    isSeason(state.season) &&
    isSeason(state.nextSeason) &&
    typeof state.blend === "number" &&
    typeof state.timeOfDay === "number" &&
    typeof state.sunrise === "number" &&
    typeof state.sunset === "number" &&
    typeof state.noonElevation === "number" &&
    typeof state.date === "string" &&
    typeof state.time === "string" &&
    isDayPeriod(state.period) &&
    typeof state.zone === "string" &&
    state.zone.length > 0 &&
    typeof state.zoneName === "string" &&
    (state.preview === "auto" || isSeason(state.preview)) &&
    typeof state.sampledAt === "string"
  );
}

export type RequestStatus =
  | "waiting"
  | "approved"
  | "denied"
  | "expired"
  | "owner_to_purchase"
  | "purchased";

export type BudgetView = {
  month: string;
  budget: number;
  approved: number;
  spent: number;
  remaining: number;
};

export type DiaryRow = {
  id: string;
  day: number;
  tick: number;
  body: string;
  createdAt: string;
  readAt: string | null;
  moodWord?: string | null;
  happiness?: number | null;
  curiosity?: number | null;
  energy?: number | null;
};

export type JournalRow = {
  id: string;
  day: number;
  body: string;
  createdAt: string;
};

export type RequestRow = {
  id: string;
  title: string;
  body: string;
  status: RequestStatus;
  createdAt: string;
  decidedAt: string | null;
  ownerNote: string;
  deliveredAt: string | null;
  acknowledgedAt: string | null;
  effect: string;
  kind: string;
  blocks: string;
  whileWaiting: string;
  target: string;
  remindedAt: string | null;
  estimatedCost: number;
  link: string;
  flagged: boolean;
  replyNote: string;
  replyPending: boolean;
  budgetMonth: string;
};

type EventBase = {
  id: string;
  tick: number;
  day: number;
  createdAt: string;
};

export type WorldEvent =
  | (EventBase & {
      kind: "move";
      payload: { from: BuildingId | null; to: BuildingId };
    })
  | (EventBase & {
      kind: "diary";
      payload: {
        entryId: string;
        body: string;
        moodWord?: string | null;
        happiness?: number | null;
        curiosity?: number | null;
        energy?: number | null;
      };
    })
  | (EventBase & {
      kind: "journal";
      payload: { entryId: string; body: string };
    })
  | (EventBase & {
      kind: "request";
      payload: {
        requestId: string;
        title: string;
        body: string;
        kind?: string;
        blocks?: string;
        whileWaiting?: string;
        target?: string;
        estimatedCost?: number;
        link?: string;
        flagged?: boolean;
        budgetMonth?: string;
      };
    })
  | (EventBase & {
      kind: "request_decision";
      payload: {
        requestId: string;
        decision: "approved" | "denied";
        title: string;
      };
    })
  | (EventBase & {
      kind: "request_decided";
      payload: {
        requestId: string;
        decision: "approved" | "denied" | "expired" | "owner_to_purchase" | "purchased";
        title: string;
        note: string;
        effect: string;
      };
    })
  | (EventBase & { kind: "pause"; payload: { paused: true } })
  | (EventBase & { kind: "resume"; payload: { paused: false } })
  | (EventBase & {
      kind: "season_change";
      payload: { from: Season | null; to: Season };
    })
  | (EventBase & {
      kind: "chat";
      payload: { sessionId: string };
    })
  | (EventBase & {
      kind: "browse";
      payload: { tool: BrowseTool; url: string; query: string | null };
    })
  | (EventBase & {
      kind: "build";
      payload: {
        action: BuildAction;
        objectId: string;
        type: string;
        x: number;
        z: number;
        rotation: number;
        style: string;
      };
    })
  | (EventBase & {
      kind: "blueprint";
      payload: {
        action: "design" | "preview" | "rollback" | "approve";
        name: string;
        version: number;
        status: "live" | "pending" | "archived";
      };
    })
  | (EventBase & {
      kind: "creation_started" | "creation_updated" | "creation_finished";
      payload: { creationId: string; type: string; title: string; version: number };
    })
  | (EventBase & {
      kind: "plot";
      payload: {
        action: "unlocked" | "explored";
        plotId: string;
        gridX: number;
        gridZ: number;
        terrain: string;
        name: string;
        x: number;
        z: number;
      };
    })
  | (EventBase & {
      kind: "mechanic";
      payload: {
        action: "draft" | "step" | "craft";
        name: string;
        summary: string;
        markers: MechanicMarker[];
        inventory: MechanicStack[];
        stock: MechanicStack[];
      };
    })
  | (EventBase & {
      kind: "workshop";
      payload: {
        action: "test" | "approve" | "rollback" | "disable";
        name: string;
        version: number;
        summary: string;
        rollbackVersion: number | null;
      };
    });

export type BrowseTool = "web_search" | "read_page" | "view_image";

export type ChatRole = "owner" | "pip";

export type ChatMessage = {
  id: string;
  sessionId: string;
  role: ChatRole;
  text: string;
  createdAt: string;
};

export type DigestItem = {
  text: string;
  url: string | null;
};

export type DigestSections = {
  built: DigestItem[];
  learnt: DigestItem[];
  made: DigestItem[];
  wants: DigestItem[];
  reflection?: string;
};

export type DigestRow = {
  id: string;
  day: number;
  headline: string;
  sections: DigestSections;
  createdAt: string;
  readAt: string | null;
};

const DIGEST_SECTIONS = ["built", "learnt", "made", "wants"] as const;

function isDigestItem(value: unknown): value is DigestItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<DigestItem>;
  return typeof item.text === "string" && (item.url === null || typeof item.url === "string");
}

export function isDigestRow(value: unknown): value is DigestRow {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<DigestRow>;
  if (typeof row.id !== "string" || typeof row.day !== "number") return false;
  if (typeof row.headline !== "string" || typeof row.createdAt !== "string") return false;
  if (!(row.readAt === null || typeof row.readAt === "string")) return false;
  if (!row.sections || typeof row.sections !== "object") return false;
  const sections = row.sections as Partial<DigestSections> & { reflection?: unknown };
  if (sections.reflection !== undefined && typeof sections.reflection !== "string") return false;
  return DIGEST_SECTIONS.every(
    (key) => Array.isArray(sections[key]) && sections[key].every(isDigestItem),
  );
}

export type SnapshotMessage = {
  type: "snapshot";
  events: WorldEvent[];
  diary: DiaryRow[];
  journal: JournalRow[];
  requests: RequestRow[];
  digests: DigestRow[];
  paused: boolean;
  tick: number;
  day: number;
  world: WorldState;
  objects: WorldObject[];
  blueprints: BlueprintRecord[];
  paths: PathRecord[];
  blueprintApproval: boolean;
  growth: GrowthView;
  creations: CreationsLibrary;
  plots: PlotRecord[];
  land: LandView;
  displays?: { creationId: string; building: string; slot: string }[];
  mechanics?: MechanicView;
  budget?: BudgetView;
};

export type ServerMessage =
  | SnapshotMessage
  | { type: "event"; event: WorldEvent }
  | { type: "world_state"; state: WorldState }
  | { type: "diary_read"; readAt: string }
  | { type: "digest"; digest: DigestRow }
  | { type: "digest_read"; id: string; readAt: string }
  | { type: "browsing"; domain: string | null }
  | { type: "world_objects"; objects: WorldObject[] }
  | { type: "blueprints"; blueprints: BlueprintRecord[]; blueprintApproval: boolean }
  | { type: "paths"; paths: PathRecord[] }
  | { type: "growth"; growth: GrowthView }
  | { type: "creations"; creations: CreationsLibrary }
  | { type: "plots"; plots: PlotRecord[] }
  | { type: "land"; land: LandView }
  | { type: "requests"; requests: RequestRow[]; budget?: BudgetView }
  | { type: "memory_reverted"; file: "identity" | "interests"; version: number }
  | { type: "error"; message: string };

export type ClientMessage =
  | { type: "decide_request"; requestId: string; decision: "approved" | "denied"; note?: string }
  | { type: "reply_request"; requestId: string; note: string }
  | { type: "complete_purchase"; requestId: string }
  | { type: "set_paused"; paused: boolean }
  | { type: "hide_diary"; id: string }
  | { type: "mark_diary_read" }
  | { type: "mark_digest_read"; id: string }
  | { type: "set_season_preview"; season: SeasonPreview }
  | { type: "set_blueprint_approval"; required: boolean }
  | { type: "rollback_blueprint"; name: string; version: number }
  | { type: "rollback_mechanic"; name: string; version: number }
  | { type: "approve_blueprint"; name: string; version: number }
  | { type: "set_growth_pace"; pace: GrowthPace }
  | { type: "set_awake_hours"; start: number; end: number }
  | { type: "set_read_cap"; cap: number }
  | { type: "end_study"; id: string }
  | { type: "archive_creation"; id: string }
  | { type: "star_creation"; id: string; favourite: boolean }
  | { type: "publish_creation"; id: string }
  | { type: "unpublish_creation"; id: string }
  | { type: "set_creations_public"; enabled: boolean }
  | { type: "set_storage_budget"; megabytes: number }
  | { type: "set_creation_max"; megabytes: number }
  | { type: "revert_memory"; file: "identity" | "interests"; version: number };

const EVENT_KINDS = new Set([
  "move",
  "diary",
  "journal",
  "request",
  "request_decision",
  "request_decided",
  "pause",
  "resume",
  "season_change",
  "chat",
  "browse",
  "build",
  "blueprint",
  "creation_started",
  "creation_updated",
  "creation_finished",
  "plot",
  "mechanic",
  "workshop",
]);

export function isWorldEvent(value: unknown): value is WorldEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<WorldEvent>;
  if (typeof event.id !== "string" || typeof event.kind !== "string") return false;
  if (!EVENT_KINDS.has(event.kind)) return false;
  if (typeof event.tick !== "number" || typeof event.day !== "number") return false;
  if (typeof event.createdAt !== "string") return false;
  if (!event.payload || typeof event.payload !== "object") return false;
  return true;
}
