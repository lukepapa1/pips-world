import type { ToolSpec } from "./llm.js";

const EXAMPLES: Record<string, string> = {
  build: 'build(action="add", type="garden_bed", x=1, z=1)',
  design_blueprint:
    'design_blueprint(name="stone_seat", spec_json="{\\"primitives\\":[{\\"shape\\":\\"box\\",\\"size\\":[1,0.4,0.5],\\"position\\":[0,0.2,0],\\"rotation\\":[0,0,0],\\"colour\\":\\"#8d8680\\"}]}")',
  save_creation: 'save_creation(type="writing", title="Boat note", body="A wide base stays up.")',
  create_project:
    'create_project(type="site", name="Tide note", files={"index.html":"<!DOCTYPE html><html><body><p>Hello</p></body></html>"})',
  preview_blueprint: 'preview_blueprint(name="stone_seat")',
  report_problem: 'report_problem(tool="build", what_happened="build failed twice after the example call.")',
  propose_mechanic:
    'propose_mechanic(name="spring_seeds", spec_json="{\\"resources\\":[{\\"id\\":\\"seed\\",\\"name\\":\\"Seed\\",\\"icon\\":\\"seed\\"}],\\"stations\\":[],\\"spawners\\":[{\\"id\\":\\"spring_seeds\\",\\"name\\":\\"Spring seeds\\",\\"resource\\":\\"seed\\",\\"every\\":2,\\"amount\\":1,\\"cap\\":4,\\"season\\":\\"spring\\",\\"location\\":{\\"x\\":1,\\"z\\":1}}],\\"creatures\\":[],\\"inventory\\":{\\"slots\\":4},\\"stock\\":{\\"capacity\\":8}}", reason="Seeds in spring.")',
  interact: 'interact(station="bed", recipe="sow_lettuce")',
  test_mechanic: 'test_mechanic(name="spring_seeds", ticks=6)',
  set_goal: 'set_goal(title="Knots", why="I want a loop that holds.")',
  add_skill: 'add_skill(name="Bowline", goal="Knots", prerequisites="")',
  update_skill_evidence: 'update_skill_evidence(skill="Bowline", evidence="Finished a loop on the fence.")',
  practice: 'practice(skill="Bowline", task="Tie a loop", rubric="The loop holds and the tail is inside.", attempt="I made a loop and dressed it.")',
  write_check: 'write_check(skill="Bowline", question="Where does the tail go?", answer="Inside the loop.")',
  answer_review: 'answer_review(id="ab12cd34", response="Inside the loop.")',
  predict: 'predict(prediction="The loop holds a bucket.", confidence=4, skill="Bowline")',
  record_outcome: 'record_outcome(id="ab12cd34", happened="no", note="The tail slipped.")',
  add_learning_note: 'add_learning_note(body="The tail stays inside.", confidence=3, sources="the fence", links="supports Bowline")',
  teach: 'teach(skill="Bowline", explanation="Make a loop, and tuck the tail inside.")',
  request: 'request(item="A brass bell", reason="For the gate.", estimated_cost=12, link="https://example.com/bell")',
};

const NAMED_COLOURS: Record<string, string> = {
  gray: "#8d8680",
  grey: "#8d8680",
};

export type AcceptedCall = {
  args: Record<string, unknown>;
  rawText: string;
};

export type RejectedArguments = {
  error: string;
  args: Record<string, unknown>;
  rawText: string;
};

function preview(value: unknown): string {
  let text = "";
  try {
    text = JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (text.length <= 400) return text;
  return `${text.slice(0, 400)}…`;
}

export function toolExample(name: string): string {
  return EXAMPLES[name] ?? `${name}(...)`;
}

export function explainToolError(name: string, received: unknown, problem: string): string {
  return `${problem} Received ${preview(received)}. Expected the fields in the tool definition. Example: ${toolExample(name)}`;
}

function looseJson(text: string): unknown {
  let body = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(body);
  if (fenced?.[1]) body = fenced[1].trim();
  body = body.replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(body);
}

function numberOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function propertyType(spec: ToolSpec, key: string): string | undefined {
  const parameters = spec.parameters as { properties?: Record<string, { type?: unknown }> };
  const type = parameters.properties?.[key]?.type;
  return typeof type === "string" ? type : undefined;
}

function readXZ(args: Record<string, unknown>): { x: number; z: number } | null {
  const directX = numberOf(args.x);
  const directZ = numberOf(args.z);
  if (directX !== null && directZ !== null) return { x: directX, z: directZ };
  const position = args.position ?? args.coords ?? args.coordinates;
  if (Array.isArray(position)) {
    const x = numberOf(position[0]);
    const z = numberOf(position.length >= 3 ? position[2] : position[1]);
    if (x !== null && z !== null) return { x, z };
  }
  const record = asRecord(position);
  if (record) {
    const x = numberOf(record.x);
    const z = numberOf(record.z);
    if (x !== null && z !== null) return { x, z };
  }
  return null;
}

function asVec3(value: unknown): [number, number, number] | null {
  if (Array.isArray(value)) {
    const x = numberOf(value[0]);
    const y = numberOf(value[1]);
    const z = numberOf(value[2]);
    if (x === null || y === null || z === null) return null;
    return [x, y, z];
  }
  const record = asRecord(value);
  if (!record) return null;
  const x = numberOf(record.x);
  const y = numberOf(record.y);
  const z = numberOf(record.z);
  if (x === null || y === null || z === null) return null;
  return [x, y, z];
}

function coercePrimitive(value: unknown): unknown {
  const row = asRecord(value);
  if (!row) return value;
  const next: Record<string, unknown> = { ...row };
  if (next.shape === undefined && typeof next.type === "string") {
    next.shape = next.type;
    delete next.type;
  }
  for (const key of ["size", "position", "rotation"] as const) {
    const vec = asVec3(next[key]);
    if (vec) next[key] = vec;
  }
  if (next.rotation === undefined) next.rotation = [0, 0, 0];
  if (typeof next.colour === "string" && !next.colour.trim().startsWith("#")) {
    const named = NAMED_COLOURS[next.colour.trim().toLowerCase()];
    if (named) next.colour = named;
  }
  return next;
}

function specHasBody(value: unknown): boolean {
  const record = asRecord(value);
  if (!record) return false;
  if (Array.isArray(record.primitives) && record.primitives.length > 0) return true;
  if (record.kind === "building") return true;
  if (record.building && typeof record.building === "object") return true;
  return false;
}

function creationFilename(type: string): string {
  if (type === "art") return "sketch.svg";
  if (type === "design" || type === "mechanic") return "design.json";
  if (type === "game" || type === "site") return "index.html";
  return "note.md";
}

function coerceSpec(value: unknown): unknown {
  let spec = value;
  if (typeof spec === "string") {
    try {
      spec = looseJson(spec);
    } catch {
      return value;
    }
  }
  const record = asRecord(spec);
  if (!record || !Array.isArray(record.primitives)) return spec;
  return { ...record, primitives: record.primitives.map(coercePrimitive) };
}

function coerceNumbers(spec: ToolSpec, args: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...args };
  const parameters = spec.parameters as { properties?: Record<string, { type?: unknown }> };
  for (const [key, schema] of Object.entries(parameters.properties ?? {})) {
    if (schema.type === "number") {
      const parsed = numberOf(next[key]);
      if (parsed !== null) next[key] = parsed;
    }
    if ((schema.type === "object" || schema.type === "array") && typeof next[key] === "string") {
      const parsed = looseJson(next[key]);
      if (parsed !== null && typeof parsed === "object") next[key] = parsed;
    }
  }
  return next;
}

export function normalizeToolArgs(spec: ToolSpec, args: Record<string, unknown>): Record<string, unknown> {
  let next = coerceNumbers(spec, args);
  if (spec.name === "build" || spec.name === "move_to") {
    const point = readXZ(next);
    if (point) next = { ...next, x: point.x, z: point.z };
    const rotation = numberOf(next.rotation);
    if (rotation !== null) next = { ...next, rotation };
  }
  if (spec.name === "design_blueprint") {
    const filled = specHasBody(next.spec) ? next.spec : undefined;
    const raw = filled !== undefined ? filled : (next.spec_json ?? next.spec);
    if (raw !== undefined) next = { ...next, spec: coerceSpec(raw) };
  }
  if (spec.name === "save_creation") {
    const files = asRecord(next.files);
    const empty = !files || Object.keys(files).length === 0;
    const body =
      typeof next.body === "string"
        ? next.body
        : typeof next.text === "string"
          ? next.text
          : typeof next.markdown === "string"
            ? next.markdown
            : "";
    if (empty && body.trim()) {
      const type = typeof next.type === "string" ? next.type : "writing";
      const named = typeof next.filename === "string" ? next.filename.trim() : "";
      next = { ...next, files: { [named || creationFilename(type)]: body } };
    }
  }
  if (spec.name === "lay_path" && Array.isArray(next.points)) {
    next = {
      ...next,
      points: next.points.map((point) => {
        const record = asRecord(point);
        if (!record) return point;
        const x = numberOf(record.x);
        const z = numberOf(record.z);
        return x === null || z === null ? point : { ...record, x, z };
      }),
    };
  }
  return next;
}

function present(value: unknown, type: string | undefined): boolean {
  if (value === undefined || value === null) return false;
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "object") return typeof value === "object" && !Array.isArray(value);
  if (type === "array") return Array.isArray(value);
  if (type === "boolean") return typeof value === "boolean";
  if (typeof value === "string") return value.trim() !== "";
  return true;
}

export function acceptToolCall(spec: ToolSpec, raw: unknown): AcceptedCall | RejectedArguments {
  const rawText = typeof raw === "string" ? raw : preview(raw);
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) parsed = {};
    else {
      try {
        parsed = looseJson(raw);
      } catch {
        const args = {};
        return {
          error: explainToolError(spec.name, rawText, "The arguments were not JSON."),
          args,
          rawText,
        };
      }
    }
  }
  const record = asRecord(parsed);
  if (!record) {
    return {
      error: explainToolError(spec.name, rawText, "The arguments were not an object."),
      args: {},
      rawText,
    };
  }
  const args = normalizeToolArgs(spec, record);
  for (const key of spec.required) {
    if (present(args[key], propertyType(spec, key))) continue;
    const received = key in args ? `${key}=${preview(args[key])}` : `${key} was not included`;
    return {
      error: explainToolError(spec.name, args, `${key} is missing (${received}).`),
      args,
      rawText,
    };
  }
  return { args, rawText };
}
