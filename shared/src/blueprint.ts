import { settleBuilding, type BuildingBody } from "./building.js";

export const PRIMITIVES = ["box", "cylinder", "cone", "sphere"] as const;
export const BEHAVIOURS = ["sway", "follow_path"] as const;
export const ANIMATIONS = ["sway", "swing", "spin", "bob", "flicker", "pulse"] as const;
export const AXES = ["x", "y", "z"] as const;

export const MAX_PRIMITIVES = 60;
export const MAX_PARAMETERS = 8;
export const SIZE_MIN = 0.02;
export const SIZE_MAX = 4;
export const POSITION_LIMIT = 4;
export const ROTATION_LIMIT = 6.3;
export const PARAMETER_MIN = -8;
export const PARAMETER_MAX = 12;

export type PrimitiveShape = (typeof PRIMITIVES)[number];
export type BlueprintBehaviour = (typeof BEHAVIOURS)[number];
export type AnimationType = (typeof ANIMATIONS)[number];
export type Axis = (typeof AXES)[number];

export type Vec3 = [number, number, number];

export type PrimitiveAnimate = {
  type: AnimationType;
  amplitude?: number;
  speed?: number;
  axis?: Axis;
  pivot?: Vec3;
};

export type BlueprintMotion = PrimitiveAnimate & { index?: number };

export type BlueprintPrimitive = {
  shape: PrimitiveShape;
  size: Vec3;
  position: Vec3;
  rotation: Vec3;
  colour: string;
  foliage?: boolean;
  emissive?: boolean;
  layer?: number;
  animate?: PrimitiveAnimate;
};

export type BlueprintSpec = {
  primitives: BlueprintPrimitive[];
  parameters?: Record<string, number>;
  behaviour?: BlueprintBehaviour;
  behaviours?: BlueprintMotion[];
  building?: BuildingBody;
};

export type BlueprintCheck = { spec: BlueprintSpec; warnings: string[] };

export type BlueprintStatus = "live" | "pending" | "archived";

export type BlueprintRecord = {
  name: string;
  version: number;
  spec: BlueprintSpec;
  status: BlueprintStatus;
  createdBy: "world" | "pip";
  createdAt: string;
};

export type PathPoint = { x: number; z: number };

export type PathRecord = {
  name: string;
  points: PathPoint[];
};

const NAME = /^[a-z][a-z0-9_]{0,31}$/;
const PARAM = /^[a-z][a-z0-9_]{0,20}$/;
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const PRIMITIVE_KEYS = new Set(["shape", "size", "position", "rotation", "colour", "foliage", "emissive", "layer", "animate"]);
const SPEC_KEYS = new Set(["primitives", "parameters", "behaviour", "behaviours", "building", "kind"]);
const PRIMITIVE_ALIAS = new Set(["behaviour", "behavior"]);
const EXAMPLE_PRIMITIVE =
  '{"shape":"cylinder","size":[0.02,0.45,0.02],"position":[0.12,0.9,0],"rotation":[0,0,0],"colour":"#d7d2c8","animate":{"type":"sway","amplitude":0.18,"speed":1.3,"axis":"z","pivot":[0,0.2,0]}}';

export function isBlueprintName(value: string): boolean {
  return NAME.test(value);
}

export function validateBlueprint(value: unknown): BlueprintCheck | { error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: "A blueprint is a JSON object, not code." };
  }
  const spec = { ...(value as Record<string, unknown>) };
  const warnings: string[] = [];
  if (spec.behavior !== undefined) {
    if (spec.behaviour === undefined) spec.behaviour = spec.behavior;
    delete spec.behavior;
    warnings.push('Renamed "behavior" to "behaviour".');
  }
  if (spec.behaviors !== undefined) {
    if (spec.behaviours === undefined) spec.behaviours = spec.behaviors;
    delete spec.behaviors;
    warnings.push('Renamed "behaviors" to "behaviours".');
  }
  if (spec.animate !== undefined && spec.behaviours === undefined) {
    spec.behaviours = [{ animate: spec.animate }];
    delete spec.animate;
    warnings.push("Moved blueprint animate onto behaviours.");
  }
  if (spec.kind === "building" || spec.building) {
    const source = spec.kind === "building" ? spec : spec.building;
    const settled = settleBuilding(source);
    const token: BlueprintPrimitive = {
      shape: "box",
      size: [0.04, 0.04, 0.04],
      position: [0, 0.02, 0],
      rotation: [0, 0, 0],
      colour: settled.spec.wall.colour,
    };
    return { spec: { primitives: [token], building: settled.spec }, warnings };
  }
  for (const key of Object.keys(spec)) {
    if (!SPEC_KEYS.has(key)) {
      return {
        error: `Unknown field "${key}". Received "${key}". Allowed fields: ${[...SPEC_KEYS].join(", ")}. Example: {"primitives":[${EXAMPLE_PRIMITIVE}]}`,
      };
    }
  }
  if (!Array.isArray(spec.primitives)) return { error: "primitives must be a list." };
  if (spec.primitives.length < 1) return { error: "A blueprint needs at least one primitive." };
  if (spec.primitives.length > MAX_PRIMITIVES) {
    return { error: `Too many primitives (${spec.primitives.length}). The maximum is ${MAX_PRIMITIVES}.` };
  }
  const primitives: BlueprintPrimitive[] = [];
  let primitiveFollow = false;
  for (let index = 0; index < spec.primitives.length; index += 1) {
    const parsed = parsePrimitive(spec.primitives[index], index, warnings);
    if ("error" in parsed) return parsed;
    primitives.push(parsed.primitive);
    if (parsed.followPath) primitiveFollow = true;
  }
  let parameters: Record<string, number> | undefined;
  if (spec.parameters !== undefined) {
    const parsed = parseParameters(spec.parameters);
    if ("error" in parsed) return parsed;
    parameters = parsed.parameters;
  }
  let behaviour: BlueprintBehaviour | undefined;
  if (spec.behaviour !== undefined) {
    const moved = takeBehaviour(spec.behaviour, "behaviour");
    if ("error" in moved) return moved;
    behaviour = moved.behaviour;
    if (moved.motion) {
      warnings.push(`behaviour "${moved.motion.type}" is not sway or follow_path, so it was stored as an animation.`);
      const list = Array.isArray(spec.behaviours) ? spec.behaviours : [];
      spec.behaviours = [...list, moved.motion];
    }
  }
  if (primitiveFollow && !behaviour) {
    behaviour = "follow_path";
    warnings.push("follow_path on a primitive now applies to the whole blueprint.");
  }
  let behaviours: BlueprintMotion[] | undefined;
  if (spec.behaviours !== undefined) {
    const parsed = parseBehaviours(spec.behaviours, primitives.length, warnings);
    if ("error" in parsed) return parsed;
    behaviours = parsed.behaviours;
    for (const motion of behaviours) {
      if (motion.index === undefined) continue;
      const primitive = primitives[motion.index];
      if (!primitive) continue;
      if (!primitive.animate) primitive.animate = stripIndex(motion);
    }
  }
  const result: BlueprintSpec = { primitives };
  if (parameters && Object.keys(parameters).length > 0) result.parameters = parameters;
  if (behaviour) result.behaviour = behaviour;
  const groupMotions = behaviours?.filter((motion) => motion.index === undefined);
  if (groupMotions && groupMotions.length > 0) result.behaviours = groupMotions;
  return { spec: result, warnings };
}

function takeBehaviour(
  value: unknown,
  where: string,
): { behaviour?: BlueprintBehaviour; motion?: BlueprintMotion } | { error: string } {
  if (value === "sway" || value === "follow_path") return { behaviour: value };
  const motion = parseAnimate(value, where);
  if ("error" in motion) return motion;
  return { motion: motion.animate };
}

function stripIndex(motion: BlueprintMotion): PrimitiveAnimate {
  return {
    type: motion.type,
    amplitude: motion.amplitude,
    speed: motion.speed,
    axis: motion.axis,
    pivot: motion.pivot,
  };
}

function parseAnimate(value: unknown, where: string): { animate: PrimitiveAnimate } | { error: string } {
  if (typeof value === "string") {
    if (!(ANIMATIONS as readonly string[]).includes(value)) {
      return {
        error: `${where} received "${value}". Allowed animations: ${ANIMATIONS.join(", ")}. Example: ${EXAMPLE_PRIMITIVE}`,
      };
    }
    return { animate: { type: value as AnimationType } };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: `${where} must be an animation type or an object. Example: ${EXAMPLE_PRIMITIVE}` };
  }
  const row = value as Record<string, unknown>;
  const type = row.type ?? row.behaviour ?? row.behavior ?? row.animate;
  if (typeof type !== "string" || !(ANIMATIONS as readonly string[]).includes(type)) {
    return {
      error: `${where} received type ${JSON.stringify(type)}. Allowed animations: ${ANIMATIONS.join(", ")}. Example: ${EXAMPLE_PRIMITIVE}`,
    };
  }
  const animate: PrimitiveAnimate = { type: type as AnimationType };
  if (row.amplitude !== undefined) {
    if (typeof row.amplitude !== "number" || !Number.isFinite(row.amplitude) || row.amplitude < 0 || row.amplitude > 2) {
      return { error: `${where}.amplitude must be a number from 0 to 2. Received ${JSON.stringify(row.amplitude)}.` };
    }
    animate.amplitude = row.amplitude;
  }
  if (row.speed !== undefined) {
    if (typeof row.speed !== "number" || !Number.isFinite(row.speed) || row.speed < 0 || row.speed > 8) {
      return { error: `${where}.speed must be a number from 0 to 8. Received ${JSON.stringify(row.speed)}.` };
    }
    animate.speed = row.speed;
  }
  if (row.axis !== undefined) {
    if (row.axis !== "x" && row.axis !== "y" && row.axis !== "z") {
      return { error: `${where}.axis must be x, y, or z. Received ${JSON.stringify(row.axis)}.` };
    }
    animate.axis = row.axis;
  }
  if (row.pivot !== undefined) {
    const pivot = triple(row.pivot, `${where}.pivot`, -POSITION_LIMIT, POSITION_LIMIT);
    if ("error" in pivot) return pivot;
    animate.pivot = pivot.triple;
  }
  for (const key of Object.keys(row)) {
    if (!["type", "behaviour", "behavior", "animate", "amplitude", "speed", "axis", "pivot", "index"].includes(key)) {
      return {
        error: `${where} has unknown field "${key}". Allowed fields: type, amplitude, speed, axis, pivot. Example: ${EXAMPLE_PRIMITIVE}`,
      };
    }
  }
  return { animate };
}

function parseBehaviours(
  value: unknown,
  count: number,
  warnings: string[],
): { behaviours: BlueprintMotion[] } | { error: string } {
  if (!Array.isArray(value)) return { error: "behaviours must be a list. Example: [{\"type\":\"sway\",\"amplitude\":0.15,\"speed\":1.2,\"axis\":\"z\"}]" };
  const behaviours: BlueprintMotion[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const row = value[index];
    if (!row || typeof row !== "object" || Array.isArray(row)) return { error: `behaviours[${index}] must be an object.` };
    const record = row as Record<string, unknown>;
    let target: number | undefined;
    if (record.index !== undefined) {
      if (typeof record.index !== "number" || !Number.isInteger(record.index) || record.index < 0 || record.index >= count) {
        return { error: `behaviours[${index}].index must be a primitive index from 0 to ${count - 1}. Received ${JSON.stringify(record.index)}.` };
      }
      target = record.index;
    }
    const body = record.animate ?? record.behaviour ?? record.behavior ?? record;
    const parsed = parseAnimate(body, `behaviours[${index}]`);
    if ("error" in parsed) return parsed;
    if (record.behaviour !== undefined || record.behavior !== undefined) {
      warnings.push(`behaviours[${index}] used behaviour; stored as animate.`);
    }
    behaviours.push({ ...parsed.animate, index: target });
  }
  return { behaviours };
}

function parsePrimitive(
  value: unknown,
  index: number,
  warnings: string[],
): { primitive: BlueprintPrimitive; followPath: boolean } | { error: string } {
  const where = `primitives[${index}]`;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: `${where} must be an object.` };
  }
  const row = { ...(value as Record<string, unknown>) };
  let carried: PrimitiveAnimate | undefined;
  let followPath = false;
  for (const alias of PRIMITIVE_ALIAS) {
    if (row[alias] === undefined) continue;
    const moved = takeBehaviour(row[alias], `${where}.${alias}`);
    if ("error" in moved) return moved;
    if (moved.motion) carried = moved.motion;
    if (moved.behaviour === "sway") carried = { type: "sway" };
    delete row[alias];
    warnings.push(
      `${where}: received "${alias}" ${JSON.stringify(value && typeof value === "object" ? (value as Record<string, unknown>)[alias] : row)}. Moved it to animate. Allowed fields: ${[...PRIMITIVE_KEYS].join(", ")}. Example: ${EXAMPLE_PRIMITIVE}`,
    );
    if (moved.behaviour === "follow_path") followPath = true;
  }
  if (row.animate !== undefined) {
    const parsed = parseAnimate(row.animate, `${where}.animate`);
    if ("error" in parsed) return parsed;
    carried = parsed.animate;
  }
  for (const key of Object.keys(row)) {
    if (!PRIMITIVE_KEYS.has(key)) {
      return {
        error: `${where} has unknown field "${key}". Received "${key}". Allowed fields: ${[...PRIMITIVE_KEYS].join(", ")}. A sway belongs on animate. Example: ${EXAMPLE_PRIMITIVE}`,
      };
    }
  }
  if (!PRIMITIVES.includes(row.shape as PrimitiveShape)) {
    return { error: `${where}.shape must be box, cylinder, cone, or sphere.` };
  }
  const size = triple(row.size, `${where}.size`, SIZE_MIN, SIZE_MAX);
  if ("error" in size) return size;
  const position = triple(row.position, `${where}.position`, -POSITION_LIMIT, POSITION_LIMIT);
  if ("error" in position) return position;
  const rotation = triple(row.rotation, `${where}.rotation`, -ROTATION_LIMIT, ROTATION_LIMIT);
  if ("error" in rotation) return rotation;
  if (typeof row.colour !== "string" || !COLOUR.test(row.colour)) {
    return { error: `${where}.colour must be a #rrggbb colour.` };
  }
  const primitive: BlueprintPrimitive = {
    shape: row.shape as PrimitiveShape,
    size: size.triple,
    position: position.triple,
    rotation: rotation.triple,
    colour: row.colour.toLowerCase(),
  };
  if (row.foliage !== undefined) {
    if (typeof row.foliage !== "boolean") return { error: `${where}.foliage must be true or false.` };
    primitive.foliage = row.foliage;
  }
  if (row.emissive !== undefined) {
    if (typeof row.emissive !== "boolean") return { error: `${where}.emissive must be true or false.` };
    primitive.emissive = row.emissive;
  }
  if (row.layer !== undefined) {
    if (typeof row.layer !== "number" || !Number.isInteger(row.layer) || row.layer < 1 || row.layer > 8) {
      return { error: `${where}.layer must be a whole number from 1 to 8.` };
    }
    primitive.layer = row.layer;
  }
  if (carried) primitive.animate = carried;
  return { primitive, followPath };
}

function parseParameters(value: unknown): { parameters: Record<string, number> } | { error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: "parameters must be an object of numbers." };
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_PARAMETERS) return { error: `At most ${MAX_PARAMETERS} parameters.` };
  const parameters: Record<string, number> = {};
  for (const [key, raw] of entries) {
    if (!PARAM.test(key)) return { error: `Parameter name "${key}" is not allowed.` };
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < PARAMETER_MIN || raw > PARAMETER_MAX) {
      return { error: `Parameter ${key} must be a number from ${PARAMETER_MIN} to ${PARAMETER_MAX}.` };
    }
    parameters[key] = raw;
  }
  return { parameters };
}

function triple(
  value: unknown,
  where: string,
  min: number,
  max: number,
): { triple: Vec3 } | { error: string } {
  if (!Array.isArray(value) || value.length !== 3) return { error: `${where} must be three numbers.` };
  const numbers: number[] = [];
  for (const item of value) {
    if (typeof item !== "number" || !Number.isFinite(item) || item < min || item > max) {
      return { error: `${where} values must be numbers from ${min} to ${max}.` };
    }
    numbers.push(item);
  }
  return { triple: [numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0] };
}

export function styleParameters(style: string): Record<string, number> {
  if (!style.startsWith("{")) return {};
  try {
    const parsed = JSON.parse(style) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const parameters: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!PARAM.test(key) || typeof value !== "number" || !Number.isFinite(value)) continue;
      if (value < PARAMETER_MIN || value > PARAMETER_MAX) continue;
      parameters[key] = value;
    }
    return parameters;
  } catch {
    return {};
  }
}

/** Applies height and canopy_layers. Other parameters stay on the spec for the behaviour. */
export function resolveSpec(spec: BlueprintSpec, style = ""): BlueprintSpec {
  const parameters = { ...spec.parameters, ...styleParameters(style) };
  const layers = parameters.canopy_layers;
  const height = parameters.height;
  const scale = height === undefined ? 1 : Math.min(4, Math.max(0.2, height));
  const primitives = spec.primitives
    .filter((primitive) => layers === undefined || primitive.layer === undefined || primitive.layer <= layers)
    .map((primitive) => {
      if (scale === 1) return primitive;
      const size: Vec3 = [primitive.size[0], primitive.size[1] * scale, primitive.size[2]];
      const position: Vec3 = [primitive.position[0], primitive.position[1] * scale, primitive.position[2]];
      const pivot = primitive.animate?.pivot;
      const animate = primitive.animate
        ? { ...primitive.animate, pivot: pivot ? ([pivot[0], pivot[1] * scale, pivot[2]] as Vec3) : undefined }
        : undefined;
      return { ...primitive, size, position, animate };
    });
  return { ...spec, parameters, primitives };
}

function rotateY(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y1 = y * cx - z * sx;
  const z1 = y * sx + z * cx;
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = x * cy + z1 * sy;
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return x2 * sz + y1 * cz;
}

/** Lowest point of the spec in local space. A negative value hangs below the origin. */
export function specBaseY(spec: BlueprintSpec): number {
  if (spec.building) return 0;
  let min = 0;
  for (const primitive of spec.primitives) {
    const hx = primitive.size[0] / 2;
    const hy = primitive.size[1] / 2;
    const hz = primitive.size[2] / 2;
    let extent = 0;
    for (const x of [-hx, hx]) {
      for (const y of [-hy, hy]) {
        for (const z of [-hz, hz]) {
          extent = Math.max(extent, Math.abs(rotateY(x, y, z, primitive.rotation[0], primitive.rotation[1], primitive.rotation[2])));
        }
      }
    }
    min = Math.min(min, primitive.position[1] - extent);
  }
  return min;
}

export function footprintOfSpec(spec: BlueprintSpec): number {
  if (spec.building) {
    return Math.round((Math.max(spec.building.footprint.width, spec.building.footprint.depth) / 2) * 100) / 100;
  }
  let reach = 0.35;
  for (const primitive of spec.primitives) {
    const radius = Math.hypot(primitive.position[0], primitive.position[2]) + Math.max(primitive.size[0], primitive.size[2]) / 2;
    if (radius > reach) reach = radius;
  }
  return Math.min(2.2, Math.max(0.3, Math.round(reach * 100) / 100));
}

export function isBlueprintRecord(value: unknown): value is BlueprintRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<BlueprintRecord>;
  if (typeof row.name !== "string" || !isBlueprintName(row.name)) return false;
  if (typeof row.version !== "number" || !Number.isInteger(row.version) || row.version < 1) return false;
  if (row.status !== "live" && row.status !== "pending" && row.status !== "archived") return false;
  if (row.createdBy !== "world" && row.createdBy !== "pip") return false;
  if (typeof row.createdAt !== "string") return false;
  return "spec" in row && validateBlueprint(row.spec).hasOwnProperty("spec");
}

export function isPathRecord(value: unknown): value is PathRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<PathRecord>;
  if (typeof row.name !== "string" || !isBlueprintName(row.name)) return false;
  if (!Array.isArray(row.points) || row.points.length < 2) return false;
  return row.points.every(
    (point) =>
      !!point &&
      typeof point === "object" &&
      typeof (point as PathPoint).x === "number" &&
      typeof (point as PathPoint).z === "number",
  );
}

export function liveSpec(records: BlueprintRecord[], name: string): { version: number; spec: BlueprintSpec } | null {
  const live = records
    .filter((record) => record.name === name && record.status === "live")
    .sort((a, b) => b.version - a.version)[0];
  if (!live) return null;
  return { version: live.version, spec: live.spec };
}
