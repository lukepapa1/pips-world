/** Readings kept from what Pip does. Weights live here and in env, never in the app. */

export const VITALS = [
  "mood",
  "happiness",
  "energy",
  "curiosity",
  "focus",
  "confidence",
  "connection",
  "inspiration",
] as const;

export type VitalName = (typeof VITALS)[number];

export const PERSONALITY = [
  "curious",
  "creative",
  "patient",
  "persistent",
  "sociable",
  "tidy",
  "adventurous",
  "reflective",
] as const;

export type PersonalityName = (typeof PERSONALITY)[number];

export type Pictogram = "cloud" | "rest" | "calm" | "sun" | "spark";

export type MoodBand = "low" | "steady" | "bright";

export type EvidenceKind =
  | "read"
  | "search"
  | "view"
  | "build"
  | "move"
  | "chat"
  | "diary"
  | "journal"
  | "note"
  | "study_start"
  | "study_continue"
  | "study_end"
  | "creation"
  | "creation_finished"
  | "blueprint"
  | "explore"
  | "reflect"
  | "tool_ok"
  | "tool_fail";

export type Evidence = {
  id: string;
  at: string;
  kind: EvidenceKind;
  text: string;
  key: string;
};

export type SelfMark = {
  at: string;
  moodWord: string | null;
  happiness: number | null;
  curiosity: number | null;
  energy: number | null;
  sentence: string;
};

export type TraitReason = {
  at: string;
  text: string;
  delta: number;
};

export type VitalScores = Record<VitalName, number>;

export type VitalStep = {
  at: string;
  scores: VitalScores;
  reasons: Record<VitalName, TraitReason[]>;
};

export type PersonalityScores = Record<PersonalityName, number>;

export type Habit = {
  phrase: string;
  evidence: string;
};

export type JourneyKind = "first" | "streak" | "high" | "low" | "milestone";

export type JourneyMoment = {
  at: string;
  title: string;
  detail: string;
  kind: JourneyKind;
};

export type TraitsFace = {
  mood: number;
  color: string;
  pictogram: Pictogram;
  notable: boolean;
};

export type TraitsView = {
  generatedAt: string;
  face: TraitsFace;
  latest: VitalStep;
  day: { at: string; scores: VitalScores }[];
  whys: Record<VitalName, TraitReason[]>;
  self: SelfMark | null;
  differ: boolean;
  personality: {
    current: { at: string; scores: PersonalityScores };
    weekAgo: { at: string; scores: PersonalityScores } | null;
    monthAgo: { at: string; scores: PersonalityScores } | null;
    notes: string[];
    habits: Habit[];
  };
  journey: {
    moments: JourneyMoment[];
    calendar: { date: string; mood: number | null }[];
  };
};

export const VITAL_LABELS: Record<VitalName, string> = {
  mood: "Mood",
  happiness: "Happiness",
  energy: "Energy",
  curiosity: "Curiosity",
  focus: "Focus",
  confidence: "Confidence",
  connection: "Connection",
  inspiration: "Inspiration",
};

export const PERSONALITY_LABELS: Record<PersonalityName, string> = {
  curious: "Curious",
  creative: "Creative",
  patient: "Patient",
  persistent: "Persistent",
  sociable: "Sociable",
  tidy: "Tidy",
  adventurous: "Adventurous",
  reflective: "Reflective",
};

type Impulse = { delta: number; text: string };

export type TraitsConfig = {
  rest: number;
  retain: number;
  selfBlend: number;
  moodSelfBlend: number;
  happinessTrack: number;
  moodTrack: number;
  intervalMinutes: number;
  noveltyHours: number;
  whyHours: number;
  replayDays: number;
  backfillDays: number;
  notableDelta: number;
  differGap: number;
  personalityAlpha: number;
  personalityDays: number;
  noteDelta: number;
  minEvidence: number;
  habitDays: number;
  habitMinCount: number;
  habitMinDays: number;
  habitShare: number;
  caps: Record<"energy" | "curiosity" | "focus" | "confidence" | "connection" | "inspiration", number>;
  energy: {
    awakeDrain: number;
    sleepRecover: number;
    idleAwake: number;
    read: number;
    search: number;
    view: number;
    build: number;
    move: number;
    explore: number;
    study: number;
    creation: number;
    chat: number;
    note: number;
    diary: number;
  };
  curiosity: {
    newSearch: number;
    repeatSearch: number;
    newRead: number;
    repeatRead: number;
    newView: number;
    repeatView: number;
    newStudy: number;
    repeatStudy: number;
    newNote: number;
  };
  focus: { studyContinue: number; studyStart: number; singleThread: number; switchPenalty: number };
  confidence: { toolOk: number; toolFail: number; finishCreation: number; finishStudy: number; build: number };
  connection: { chat: number };
  inspiration: { creation: number; finished: number; note: number; build: number; blueprint: number; journal: number; diary: number };
  happinessWeights: Record<"energy" | "curiosity" | "focus" | "confidence" | "connection" | "inspiration", number>;
  moodWeights: Record<"happiness" | "energy" | "connection" | "inspiration", number>;
  lowWords: string[];
  brightWords: string[];
  steadyWords: string[];
};

export const TRAITS_DEFAULTS: TraitsConfig = {
  rest: 50,
  retain: 0.982,
  selfBlend: 0.45,
  moodSelfBlend: 0.28,
  happinessTrack: 0.5,
  moodTrack: 0.55,
  intervalMinutes: 15,
  noveltyHours: 72,
  whyHours: 8,
  replayDays: 21,
  backfillDays: 14,
  notableDelta: 8,
  differGap: 18,
  personalityAlpha: 0.15,
  personalityDays: 7,
  noteDelta: 4,
  minEvidence: 6,
  habitDays: 28,
  habitMinCount: 6,
  habitMinDays: 4,
  habitShare: 0.55,
  caps: { energy: 8, curiosity: 12, focus: 10, confidence: 10, connection: 12, inspiration: 12 },
  energy: {
    awakeDrain: -0.7,
    sleepRecover: 2.6,
    idleAwake: 0.9,
    read: -1.3,
    search: -0.8,
    view: -0.6,
    build: -2,
    move: -0.9,
    explore: -1.4,
    study: -1.1,
    creation: -1.6,
    chat: -0.5,
    note: -0.4,
    diary: -0.2,
  },
  curiosity: {
    newSearch: 6,
    repeatSearch: -2.5,
    newRead: 5,
    repeatRead: -2,
    newView: 3,
    repeatView: -1.5,
    newStudy: 8,
    repeatStudy: 1.5,
    newNote: 4,
  },
  focus: { studyContinue: 5, studyStart: 2, singleThread: 2, switchPenalty: 3.5 },
  confidence: { toolOk: 0.45, toolFail: -6, finishCreation: 8, finishStudy: 6, build: 2 },
  connection: { chat: 8 },
  inspiration: { creation: 6, finished: 7, note: 4, build: 3, blueprint: 5, journal: 4, diary: 1.5 },
  happinessWeights: {
    energy: 0.22,
    curiosity: 0.18,
    focus: 0.12,
    confidence: 0.16,
    connection: 0.16,
    inspiration: 0.16,
  },
  moodWeights: { happiness: 0.4, energy: 0.2, connection: 0.2, inspiration: 0.2 },
  lowWords: ["tired", "sad", "flat", "gloomy", "weary", "down", "low", "bored", "stuck", "heavy", "drained", "blue"],
  brightWords: ["glad", "happy", "bright", "lively", "excited", "proud", "pleased", "hopeful", "joyful", "cheerful", "eager", "playful"],
  steadyWords: ["okay", "ok", "fine", "alright", "steady", "calm", "even", "quiet"],
};

const ENERGY_KIND: Partial<Record<EvidenceKind, keyof TraitsConfig["energy"]>> = {
  read: "read",
  search: "search",
  view: "view",
  build: "build",
  move: "move",
  explore: "explore",
  study_start: "study",
  study_continue: "study",
  study_end: "study",
  creation: "creation",
  creation_finished: "creation",
  chat: "chat",
  note: "note",
  diary: "diary",
  journal: "diary",
  blueprint: "creation",
  reflect: "note",
};

export function clampScore(value: number): number {
  if (value < 0) return 0;
  if (value > 100) return 100;
  return value;
}

export function roundScore(value: number): number {
  return Math.round(value * 10) / 10;
}

export function scaleRating(rating: number): number {
  if (rating <= 1) return 12;
  if (rating === 2) return 32;
  if (rating === 3) return 52;
  if (rating === 4) return 74;
  return 92;
}

export function moodBand(mood: number): MoodBand {
  if (mood < 40) return "low";
  if (mood < 66) return "steady";
  return "bright";
}

export function moodPictogram(mood: number): Pictogram {
  if (mood < 28) return "cloud";
  if (mood < 44) return "rest";
  if (mood < 62) return "calm";
  if (mood < 80) return "sun";
  return "spark";
}

export function moodColor(mood: number): string {
  const t = clampScore(mood) / 100;
  const stops: Array<[number, number, number]> = [
    [125, 143, 163],
    [210, 176, 122],
    [110, 174, 134],
  ];
  const scaled = t * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const local = scaled - index;
  const from = stops[index] ?? stops[0];
  const to = stops[index + 1] ?? stops[stops.length - 1];
  const channel = (start: number, end: number) => Math.round(start + (end - start) * local);
  return `rgb(${channel(from[0], to[0])}, ${channel(from[1], to[1])}, ${channel(from[2], to[2])})`;
}

export function restingScores(rest = TRAITS_DEFAULTS.rest): VitalScores {
  return {
    mood: rest,
    happiness: rest,
    energy: rest,
    curiosity: rest,
    focus: rest,
    confidence: rest,
    connection: rest,
    inspiration: rest,
  };
}

function emptyReasons(): Record<VitalName, TraitReason[]> {
  return {
    mood: [],
    happiness: [],
    energy: [],
    curiosity: [],
    focus: [],
    confidence: [],
    connection: [],
    inspiration: [],
  };
}

function pull(value: number, rest: number, retain: number): number {
  return rest + (value - rest) * retain;
}

function blend(value: number, target: number, weight: number): number {
  return value * (1 - weight) + target * weight;
}

function applyImpulses(
  score: number,
  impulses: Impulse[],
  cap: number,
  at: string,
): { score: number; reasons: TraitReason[] } {
  if (impulses.length === 0) return { score, reasons: [] };
  const total = impulses.reduce((sum, item) => sum + item.delta, 0);
  const scale = Math.abs(total) > cap && total !== 0 ? cap / Math.abs(total) : 1;
  let next = score;
  const reasons: TraitReason[] = [];
  for (const item of impulses) {
    const delta = item.delta * scale;
    next += delta;
    if (Math.abs(delta) >= 0.05) {
      reasons.push({ at, text: item.text, delta: roundScore(delta) });
    }
  }
  return { score: clampScore(next), reasons };
}

function familyOf(kind: EvidenceKind): string | null {
  if (kind === "read" || kind === "search" || kind === "view") return "web";
  if (kind === "study_start" || kind === "study_continue" || kind === "study_end" || kind === "note") return "study";
  if (kind === "build" || kind === "blueprint" || kind === "creation" || kind === "creation_finished") return "make";
  if (kind === "explore" || kind === "move") return "explore";
  if (kind === "chat") return "chat";
  if (kind === "diary" || kind === "journal" || kind === "reflect") return "reflect";
  return null;
}

function novel(key: string, atMs: number, seen: Map<string, number>, noveltyMs: number): boolean {
  if (!key) return true;
  const prior = seen.get(key);
  const fresh = prior === undefined || atMs - prior > noveltyMs;
  seen.set(key, atMs);
  return fresh;
}

type Zoned = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zonedParts(ms: number, zone: string): Zoned {
  let fmt = zoneFormatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    zoneFormatters.set(zone, fmt);
  }
  const parts = fmt.formatToParts(new Date(ms));
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
    second: pick("second"),
  };
}

function zoneOffset(zone: string, ms: number): number {
  const parts = zonedParts(ms, zone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - ms;
}

export function utcFromZoned(zone: string, year: number, month: number, day: number, hour: number, minute: number): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const first = zoneOffset(zone, guess);
  let ms = guess - first;
  const second = zoneOffset(zone, ms);
  if (second !== first) ms = guess - second;
  return ms;
}

export function floorBucket(ms: number, zone: string, minutes: number): number {
  const parts = zonedParts(ms, zone);
  const minute = parts.minute - (parts.minute % minutes);
  return utcFromZoned(zone, parts.year, parts.month, parts.day, parts.hour, minute);
}

export function localDateKey(ms: number, zone: string): string {
  const parts = zonedParts(ms, zone);
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${parts.year}-${month}-${day}`;
}

export function localHour(ms: number, zone: string): number {
  return zonedParts(ms, zone).hour;
}

function awakeAt(hour: number, start: number, end: number): boolean {
  if (start === 0 && end === 24) return true;
  return hour >= start && hour < end;
}

function dayPart(hour: number): "morning" | "afternoon" | "dusk" | "evening" | "night" {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "dusk";
  if (hour >= 21) return "evening";
  return "night";
}

function clockLabel(ms: number, zone: string): string {
  const parts = zonedParts(ms, zone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

export function stepVitals(
  previous: VitalScores,
  evidence: Evidence[],
  mark: SelfMark | null,
  atMs: number,
  zone: string,
  awakeStart: number,
  awakeEnd: number,
  seen: Map<string, number>,
  config: TraitsConfig = TRAITS_DEFAULTS,
): VitalStep {
  const at = new Date(atMs).toISOString();
  const hour = localHour(atMs, zone);
  const awake = awakeAt(hour, awakeStart, awakeEnd);
  const reasons = emptyReasons();
  const noveltyMs = config.noveltyHours * 60 * 60 * 1000;
  const next: VitalScores = { ...previous };

  for (const name of ["energy", "curiosity", "focus", "confidence", "connection", "inspiration"] as const) {
    const settled = pull(previous[name], config.rest, config.retain);
    next[name] = settled;
    const drift = settled - previous[name];
    if (evidence.length === 0 && !mark && Math.abs(drift) >= 0.5) {
      reasons[name].push({
        at,
        text: "Nothing new in this stretch. It settled toward the middle.",
        delta: roundScore(drift),
      });
    }
  }

  const energyImpulses: Impulse[] = [];
  const active = evidence.some((item) => ENERGY_KIND[item.kind]);
  if (!awake) {
    energyImpulses.push({ delta: config.energy.sleepRecover, text: `Asleep around ${clockLabel(atMs, zone)}. Energy recovered.` });
  } else if (!active) {
    energyImpulses.push({ delta: config.energy.awakeDrain + config.energy.idleAwake, text: "Awake, and quiet. Energy eased back a little." });
  } else {
    energyImpulses.push({ delta: config.energy.awakeDrain, text: "Awake and doing things. Energy dipped a little." });
  }

  const curiosityImpulses: Impulse[] = [];
  const confidenceImpulses: Impulse[] = [];
  const connectionImpulses: Impulse[] = [];
  const inspirationImpulses: Impulse[] = [];
  const families = new Set<string>();
  let studyContinues = 0;
  let studyStarts = 0;

  for (const item of evidence) {
    const when = Date.parse(item.at);
    const itemMs = Number.isNaN(when) ? atMs : when;
    const fresh = novel(item.key, itemMs, seen, noveltyMs);
    const energyKey = ENERGY_KIND[item.kind];
    if (energyKey && active) {
      const delta = config.energy[energyKey];
      if (delta !== 0) energyImpulses.push({ delta, text: `${item.text}. That took some effort.` });
    }
    const family = familyOf(item.kind);
    if (family) families.add(family);
    if (item.kind === "study_continue") studyContinues += 1;
    if (item.kind === "study_start") studyStarts += 1;

    if (item.kind === "search") {
      curiosityImpulses.push({
        delta: fresh ? config.curiosity.newSearch : config.curiosity.repeatSearch,
        text: fresh ? `${item.text}. A new search, so curiosity moved up.` : `${item.text}. A repeat search, so curiosity eased down.`,
      });
    } else if (item.kind === "read") {
      curiosityImpulses.push({
        delta: fresh ? config.curiosity.newRead : config.curiosity.repeatRead,
        text: fresh ? `${item.text}. A new page, so curiosity moved up.` : `${item.text}. A page already seen, so curiosity eased down.`,
      });
    } else if (item.kind === "view") {
      curiosityImpulses.push({
        delta: fresh ? config.curiosity.newView : config.curiosity.repeatView,
        text: fresh ? `${item.text}. Something new to look at.` : `${item.text}. An image already seen.`,
      });
    } else if (item.kind === "study_start") {
      curiosityImpulses.push({
        delta: fresh ? config.curiosity.newStudy : config.curiosity.repeatStudy,
        text: fresh ? `${item.text}. A new study, so curiosity moved up.` : `${item.text}. A topic already opened.`,
      });
    } else if (item.kind === "note") {
      if (fresh) curiosityImpulses.push({ delta: config.curiosity.newNote, text: `${item.text}. A new note, so curiosity moved up.` });
      inspirationImpulses.push({ delta: config.inspiration.note, text: `${item.text}. Inspiration moved up.` });
    } else if (item.kind === "chat") {
      connectionImpulses.push({ delta: config.connection.chat, text: `${item.text}. Connection moved up.` });
    } else if (item.kind === "creation") {
      inspirationImpulses.push({ delta: config.inspiration.creation, text: `${item.text}. Inspiration moved up.` });
    } else if (item.kind === "creation_finished") {
      inspirationImpulses.push({ delta: config.inspiration.finished, text: `${item.text}. Inspiration moved up.` });
      confidenceImpulses.push({ delta: config.confidence.finishCreation, text: `${item.text}. Confidence moved up.` });
    } else if (item.kind === "build") {
      inspirationImpulses.push({ delta: config.inspiration.build, text: `${item.text}. Inspiration moved up.` });
      confidenceImpulses.push({ delta: config.confidence.build, text: `${item.text}. Confidence moved up.` });
    } else if (item.kind === "blueprint") {
      inspirationImpulses.push({ delta: config.inspiration.blueprint, text: `${item.text}. Inspiration moved up.` });
    } else if (item.kind === "journal") {
      inspirationImpulses.push({ delta: config.inspiration.journal, text: `${item.text}. Inspiration moved up.` });
    } else if (item.kind === "diary") {
      inspirationImpulses.push({ delta: config.inspiration.diary, text: `${item.text}. A small lift to inspiration.` });
    } else if (item.kind === "study_end") {
      confidenceImpulses.push({ delta: config.confidence.finishStudy, text: `${item.text}. Confidence moved up.` });
    } else if (item.kind === "tool_fail") {
      confidenceImpulses.push({ delta: config.confidence.toolFail, text: `${item.text}. Confidence moved down.` });
    }
  }
  const successes = evidence.filter((item) => item.kind === "tool_ok").length;
  if (successes > 0) {
    confidenceImpulses.push({
      delta: Math.min(1.4, config.confidence.toolOk * successes),
      text: successes === 1 ? "A tool worked. Confidence moved up a little." : `${successes} tools worked. Confidence moved up a little.`,
    });
  }

  const focusImpulses: Impulse[] = [];
  if (studyContinues > 0) {
    focusImpulses.push({
      delta: config.focus.studyContinue * Math.min(studyContinues, 2),
      text: "Kept going on the same study. Focus moved up.",
    });
  } else if (studyStarts > 0 && families.size === 1) {
    focusImpulses.push({ delta: config.focus.studyStart, text: "Started a study and stayed with it. Focus moved up." });
  }
  if (families.size === 1) {
    focusImpulses.push({ delta: config.focus.singleThread, text: "One kind of task in this stretch. Focus held." });
  } else if (families.size >= 3) {
    focusImpulses.push({
      delta: -config.focus.switchPenalty * (families.size - 1),
      text: "Switched between several kinds of task. Focus moved down.",
    });
  }

  const energy = applyImpulses(next.energy, energyImpulses, config.caps.energy, at);
  const curiosity = applyImpulses(next.curiosity, curiosityImpulses, config.caps.curiosity, at);
  const focus = applyImpulses(next.focus, focusImpulses, config.caps.focus, at);
  const confidence = applyImpulses(next.confidence, confidenceImpulses, config.caps.confidence, at);
  const connection = applyImpulses(next.connection, connectionImpulses, config.caps.connection, at);
  const inspiration = applyImpulses(next.inspiration, inspirationImpulses, config.caps.inspiration, at);
  next.energy = energy.score;
  next.curiosity = curiosity.score;
  next.focus = focus.score;
  next.confidence = confidence.score;
  next.connection = connection.score;
  next.inspiration = inspiration.score;
  reasons.energy.push(...energy.reasons);
  reasons.curiosity.push(...curiosity.reasons);
  reasons.focus.push(...focus.reasons);
  reasons.confidence.push(...confidence.reasons);
  reasons.connection.push(...connection.reasons);
  reasons.inspiration.push(...inspiration.reasons);

  if (mark?.energy) {
    const before = next.energy;
    next.energy = clampScore(blend(next.energy, scaleRating(mark.energy), config.selfBlend));
    reasons.energy.push({
      at,
      text: `He rated energy ${mark.energy} in his diary. Energy moved toward that.`,
      delta: roundScore(next.energy - before),
    });
  }
  if (mark?.curiosity) {
    const before = next.curiosity;
    next.curiosity = clampScore(blend(next.curiosity, scaleRating(mark.curiosity), config.selfBlend));
    reasons.curiosity.push({
      at,
      text: `He rated curiosity ${mark.curiosity} in his diary. Curiosity moved toward that.`,
      delta: roundScore(next.curiosity - before),
    });
  }

  const weights = config.happinessWeights;
  const evidenceHappiness =
    next.energy * weights.energy +
    next.curiosity * weights.curiosity +
    next.focus * weights.focus +
    next.confidence * weights.confidence +
    next.connection * weights.connection +
    next.inspiration * weights.inspiration;
  let happiness = pull(previous.happiness, config.rest, config.retain);
  happiness = blend(happiness, evidenceHappiness, config.happinessTrack);
  const ranked = (
    [
      ["Energy", next.energy],
      ["Curiosity", next.curiosity],
      ["Focus", next.focus],
      ["Confidence", next.confidence],
      ["Connection", next.connection],
      ["Inspiration", next.inspiration],
    ] as Array<[string, number]>
  ).sort((a, b) => Math.abs(b[1] - config.rest) - Math.abs(a[1] - config.rest));
  const lead = ranked[0];
  if (lead && Math.abs(lead[1] - config.rest) >= 8) {
    const place = lead[1] > config.rest ? "above" : "below";
    reasons.happiness.push({
      at,
      text: `${lead[0]} is ${place} the middle, so happiness sits with it.`,
      delta: roundScore(lead[1] - config.rest),
    });
  } else {
    reasons.happiness.push({
      at,
      text: "Happiness is a blend of energy, curiosity, focus, confidence, connection, and inspiration.",
      delta: 0,
    });
  }
  if (mark?.happiness) {
    const before = happiness;
    happiness = blend(happiness, scaleRating(mark.happiness), config.selfBlend);
    reasons.happiness.push({
      at,
      text: `He rated happiness ${mark.happiness} in his diary. Happiness moved toward that.`,
      delta: roundScore(happiness - before),
    });
  }
  next.happiness = clampScore(happiness);

  const moodW = config.moodWeights;
  const evidenceMood =
    next.happiness * moodW.happiness +
    next.energy * moodW.energy +
    next.connection * moodW.connection +
    next.inspiration * moodW.inspiration;
  let mood = pull(previous.mood, config.rest, config.retain);
  mood = blend(mood, evidenceMood, config.moodTrack);
  reasons.mood.push({
    at,
    text: "Mood follows happiness, energy, connection, and inspiration.",
    delta: 0,
  });
  const ratings = [mark?.happiness, mark?.energy, mark?.curiosity].filter((value): value is number => typeof value === "number");
  if (ratings.length > 0) {
    const average = ratings.reduce((sum, value) => sum + scaleRating(value), 0) / ratings.length;
    const before = mood;
    mood = blend(mood, average, config.moodSelfBlend);
    reasons.mood.push({
      at,
      text: "His own ratings tugged the mood reading.",
      delta: roundScore(mood - before),
    });
  }
  next.mood = clampScore(mood);

  for (const name of VITALS) next[name] = roundScore(next[name]);
  return { at, scores: next, reasons };
}

export function rollVitals(input: {
  evidence: Evidence[];
  marks: SelfMark[];
  fromMs: number;
  toMs: number;
  zone: string;
  awakeStart: number;
  awakeEnd: number;
  config?: TraitsConfig;
}): VitalStep[] {
  const config = input.config ?? TRAITS_DEFAULTS;
  const stepMs = config.intervalMinutes * 60 * 1000;
  let cursor = floorBucket(input.fromMs, input.zone, config.intervalMinutes);
  const end = floorBucket(input.toMs, input.zone, config.intervalMinutes);
  const evidence = [...input.evidence].sort((a, b) => a.at.localeCompare(b.at));
  const marks = [...input.marks].sort((a, b) => a.at.localeCompare(b.at));
  const seen = new Map<string, number>();
  let scores = restingScores(config.rest);
  const steps: VitalStep[] = [];
  let evidenceIndex = 0;
  let markIndex = 0;
  if (cursor > end) return steps;
  while (cursor <= end) {
    const bucketEnd = cursor + stepMs;
    const slice: Evidence[] = [];
    while (evidenceIndex < evidence.length && Date.parse(evidence[evidenceIndex].at) < bucketEnd) {
      if (Date.parse(evidence[evidenceIndex].at) >= cursor) slice.push(evidence[evidenceIndex]);
      evidenceIndex += 1;
    }
    let mark: SelfMark | null = null;
    while (markIndex < marks.length && Date.parse(marks[markIndex].at) < bucketEnd) {
      if (Date.parse(marks[markIndex].at) >= cursor) mark = marks[markIndex];
      markIndex += 1;
    }
    const step = stepVitals(scores, slice, mark, cursor, input.zone, input.awakeStart, input.awakeEnd, seen, config);
    scores = step.scores;
    steps.push(step);
    cursor += stepMs;
  }
  return steps;
}

export function whysFrom(steps: VitalStep[], hours: number, config = TRAITS_DEFAULTS): Record<VitalName, TraitReason[]> {
  const latest = steps[steps.length - 1];
  const result = emptyReasons();
  if (!latest) return result;
  const cutoff = Date.parse(latest.at) - hours * 60 * 60 * 1000;
  for (const name of VITALS) {
    const rows: TraitReason[] = [];
    for (const step of steps) {
      if (Date.parse(step.at) < cutoff) continue;
      for (const reason of step.reasons[name]) {
        if (reason.text.startsWith("Nothing new") || reason.text.startsWith("Mood follows") || reason.text.startsWith("Happiness is a blend")) {
          continue;
        }
        rows.push(reason);
      }
    }
    const trimmed = rows.slice(-8);
    if (trimmed.length === 0) {
      const quiet = latest.reasons[name].find((reason) => reason.text.startsWith("Nothing new") || reason.text.startsWith("Mood follows") || reason.text.startsWith("Happiness is a blend"));
      result[name] = quiet ? [quiet] : [{ at: latest.at, text: "Nothing in this stretch moved it.", delta: 0 }];
    } else {
      result[name] = trimmed;
    }
  }
  return result;
}

function saturate(count: number, knee: number): number {
  if (count <= 0 || knee <= 0) return 0;
  return 100 * (1 - Math.exp(-count / knee));
}

export function observePersonality(evidence: Evidence[], config = TRAITS_DEFAULTS): PersonalityScores {
  if (evidence.length < config.minEvidence) {
    return {
      curious: config.rest,
      creative: config.rest,
      patient: config.rest,
      persistent: config.rest,
      sociable: config.rest,
      tidy: config.rest,
      adventurous: config.rest,
      reflective: config.rest,
    };
  }
  let newLooks = 0;
  const seen = new Set<string>();
  let creates = 0;
  let notes = 0;
  let blueprints = 0;
  let continues = 0;
  let finishes = 0;
  let starts = 0;
  let chats = 0;
  let explores = 0;
  let moves = 0;
  let builds = 0;
  let journals = 0;
  let diaries = 0;
  let reflects = 0;
  const buckets = new Map<string, Set<string>>();
  for (const item of evidence) {
    const bucket = item.at.slice(0, 13);
    const family = familyOf(item.kind);
    if (family) {
      const set = buckets.get(bucket) ?? new Set<string>();
      set.add(family);
      buckets.set(bucket, set);
    }
    const fresh = item.key ? !seen.has(item.key) : true;
    if (item.key) seen.add(item.key);
    if ((item.kind === "read" || item.kind === "search" || item.kind === "view" || item.kind === "study_start") && fresh) newLooks += 1;
    if (item.kind === "creation" || item.kind === "creation_finished") creates += 1;
    if (item.kind === "note") notes += 1;
    if (item.kind === "blueprint") blueprints += 1;
    if (item.kind === "study_continue") continues += 1;
    if (item.kind === "study_end" || item.kind === "creation_finished") finishes += 1;
    if (item.kind === "study_start" || item.kind === "creation") starts += 1;
    if (item.kind === "chat") chats += 1;
    if (item.kind === "explore") explores += 1;
    if (item.kind === "move") moves += 1;
    if (item.kind === "build") builds += 1;
    if (item.kind === "journal") journals += 1;
    if (item.kind === "diary") diaries += 1;
    if (item.kind === "reflect") reflects += 1;
  }
  let switched = 0;
  for (const set of buckets.values()) if (set.size >= 3) switched += 1;
  const switchRate = buckets.size === 0 ? 0 : switched / buckets.size;
  const completion = starts === 0 ? 0.7 : Math.min(1, finishes / starts);
  const diaryDays = new Set(evidence.filter((item) => item.kind === "diary").map((item) => item.at.slice(0, 10))).size;
  const regularity = Math.min(1, diaryDays / config.personalityDays);
  const raw: PersonalityScores = {
    curious: saturate(newLooks, 8),
    creative: saturate(creates + notes + blueprints, 5),
    patient: saturate(continues, 6) * (1 - switchRate) + (continues === 0 ? (1 - switchRate) * 55 : 0),
    persistent: saturate(finishes, 3) * 0.65 + completion * 25 + saturate(builds, 8) * 0.2,
    sociable: saturate(chats, 8),
    tidy: completion * 55 + regularity * 45,
    adventurous: saturate(explores + Math.min(moves, 12) * 0.35, 6),
    reflective: saturate(journals * 2 + reflects * 2 + diaries * 0.45, 6),
  };
  for (const name of PERSONALITY) raw[name] = roundScore(clampScore(raw[name]));
  return raw;
}

export function smoothPersonality(
  previous: PersonalityScores | null,
  observed: PersonalityScores,
  alpha = TRAITS_DEFAULTS.personalityAlpha,
): PersonalityScores {
  const scores = {} as PersonalityScores;
  for (const name of PERSONALITY) {
    scores[name] = roundScore(previous ? previous[name] * (1 - alpha) + observed[name] * alpha : observed[name]);
  }
  return scores;
}

export function personalityNotes(
  current: PersonalityScores,
  previous: PersonalityScores | null,
  delta = TRAITS_DEFAULTS.noteDelta,
): string[] {
  if (!previous) return ["First reading from this week."];
  const notes: string[] = [];
  for (const name of PERSONALITY) {
    const change = current[name] - previous[name];
    const label = PERSONALITY_LABELS[name].toLowerCase();
    if (change >= delta) notes.push(`Becoming more ${label}.`);
    else if (change <= -delta) notes.push(`A little less ${label} than last week.`);
  }
  return notes.slice(0, 4);
}

const HABIT_VERBS: Partial<Record<EvidenceKind, string>> = {
  read: "Reads",
  search: "Searches",
  build: "Builds",
  study_start: "Studies",
  study_continue: "Studies",
  chat: "Chats",
  creation: "Makes things",
  creation_finished: "Makes things",
  diary: "Writes",
  explore: "Wanders",
};

const HABIT_WHEN = {
  morning: "in the morning",
  afternoon: "in the afternoon",
  dusk: "at dusk",
  evening: "in the evening",
  night: "at night",
} as const;

export function signatureHabits(evidence: Evidence[], zone: string, config = TRAITS_DEFAULTS): Habit[] {
  const cutoff = evidence.reduce((max, item) => Math.max(max, Date.parse(item.at) || 0), 0) - config.habitDays * 24 * 60 * 60 * 1000;
  const groups = new Map<string, { count: number; days: Set<string>; parts: Record<string, number> }>();
  for (const item of evidence) {
    const verb = HABIT_VERBS[item.kind];
    if (!verb) continue;
    const ms = Date.parse(item.at);
    if (Number.isNaN(ms) || ms < cutoff) continue;
    const group = groups.get(verb) ?? {
      count: 0,
      days: new Set<string>(),
      parts: { morning: 0, afternoon: 0, dusk: 0, evening: 0, night: 0 },
    };
    group.count += 1;
    group.days.add(localDateKey(ms, zone));
    group.parts[dayPart(localHour(ms, zone))] += 1;
    groups.set(verb, group);
  }
  const habits: Habit[] = [];
  for (const [verb, group] of groups) {
    if (group.count < config.habitMinCount || group.days.size < config.habitMinDays) continue;
    const winner = (Object.entries(group.parts) as Array<[keyof typeof HABIT_WHEN, number]>).sort((a, b) => b[1] - a[1])[0];
    if (!winner || winner[1] / group.count < config.habitShare) continue;
    habits.push({
      phrase: `${verb} ${HABIT_WHEN[winner[0]]}`,
      evidence: `${winner[1]} of ${group.count} were ${HABIT_WHEN[winner[0]]}, across ${group.days.size} days.`,
    });
  }
  return habits.slice(0, 4);
}

const FIRSTS: Array<{ kind: EvidenceKind; title: string; detail: string }> = [
  { kind: "diary", title: "Diary note", detail: "The diary started." },
  { kind: "build", title: "Something built", detail: "Something of his landed in the village." },
  { kind: "read", title: "A page", detail: "He opened a page." },
  { kind: "chat", title: "A chat", detail: "A conversation started." },
  { kind: "creation_finished", title: "A finished creation", detail: "A piece was marked finished." },
  { kind: "study_start", title: "A study", detail: "A study plan started." },
  { kind: "explore", title: "Out past the village", detail: "He went out past the village." },
  { kind: "blueprint", title: "A blueprint", detail: "A blueprint was drawn." },
];

export function journeyMoments(evidence: Evidence[], steps: VitalStep[], zone: string): JourneyMoment[] {
  const sorted = [...evidence].sort((a, b) => a.at.localeCompare(b.at));
  const moments: JourneyMoment[] = [];
  const seen = new Set<EvidenceKind>();
  for (const item of sorted) {
    if (seen.has(item.kind)) continue;
    const first = FIRSTS.find((entry) => entry.kind === item.kind);
    if (!first) continue;
    seen.add(item.kind);
    moments.push({ at: item.at, title: first.title, detail: item.text || first.detail, kind: "first" });
  }
  const firstKeys = new Set(moments.filter((moment) => moment.kind === "first").map((moment) => `${moment.at}:${moment.detail}`));
  for (const item of sorted) {
    if (firstKeys.has(`${item.at}:${item.text}`)) continue;
    if (item.kind === "creation_finished") {
      moments.push({ at: item.at, title: "Finished a creation", detail: item.text, kind: "milestone" });
    } else if (item.kind === "study_end") {
      moments.push({ at: item.at, title: "Closed a study", detail: item.text, kind: "milestone" });
    } else if (item.kind === "explore") {
      moments.push({ at: item.at, title: "A place shifted", detail: item.text, kind: "milestone" });
    } else if (item.kind === "blueprint") {
      moments.push({ at: item.at, title: "A blueprint", detail: item.text, kind: "milestone" });
    }
  }
  const diaryDays = [...new Set(sorted.filter((item) => item.kind === "diary").map((item) => localDateKey(Date.parse(item.at), zone)))].sort();
  let run = diaryDays.length > 0 ? 1 : 0;
  let runEnd = diaryDays[0] ?? "";
  const closeRun = () => {
    if (run < 3 || !runEnd) return;
    const at = sorted.find((item) => item.kind === "diary" && localDateKey(Date.parse(item.at), zone) === runEnd)?.at;
    if (!at) return;
    moments.push({ at, title: `Diary streak, ${run} days`, detail: "Notes on consecutive days.", kind: "streak" });
  };
  for (let index = 1; index < diaryDays.length; index += 1) {
    const prev = Date.parse(`${diaryDays[index - 1]}T00:00:00Z`);
    const curr = Date.parse(`${diaryDays[index]}T00:00:00Z`);
    if (curr - prev === 86_400_000) {
      run += 1;
      runEnd = diaryDays[index];
    } else {
      closeRun();
      run = 1;
      runEnd = diaryDays[index];
    }
  }
  closeRun();
  const byDay = new Map<string, number[]>();
  for (const step of steps) {
    const key = localDateKey(Date.parse(step.at), zone);
    const list = byDay.get(key) ?? [];
    list.push(step.scores.mood);
    byDay.set(key, list);
  }
  const daily = [...byDay.entries()].map(([date, values]) => ({
    date,
    mood: values.reduce((sum, value) => sum + value, 0) / values.length,
    at: steps.find((step) => localDateKey(Date.parse(step.at), zone) === date)?.at ?? `${date}T00:00:00.000Z`,
  }));
  const moods = daily.map((day) => day.mood).sort((a, b) => a - b);
  const median = moods.length === 0 ? 50 : moods[Math.floor(moods.length / 2)];
  const extremes = daily
    .filter((day) => Math.abs(day.mood - median) >= 12)
    .sort((a, b) => Math.abs(b.mood - median) - Math.abs(a.mood - median))
    .slice(0, 4);
  for (const day of extremes) {
    const high = day.mood > median;
    moments.push({
      at: day.at,
      title: high ? "A high mood day" : "A low mood day",
      detail: `${day.date}, reading ${Math.round(day.mood)}.`,
      kind: high ? "high" : "low",
    });
  }
  const unique = new Map<string, JourneyMoment>();
  for (const moment of moments) unique.set(`${moment.kind}:${moment.title}:${moment.at}`, moment);
  return [...unique.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
}

export function calendarDays(steps: VitalStep[], zone: string, days: number, endMs: number): { date: string; mood: number | null }[] {
  const totals = new Map<string, { sum: number; count: number }>();
  for (const step of steps) {
    const key = localDateKey(Date.parse(step.at), zone);
    const row = totals.get(key) ?? { sum: 0, count: 0 };
    row.sum += step.scores.mood;
    row.count += 1;
    totals.set(key, row);
  }
  const keys: string[] = [];
  let cursor = endMs;
  for (let index = 0; index < days; index += 1) {
    keys.push(localDateKey(cursor, zone));
    const parts = zonedParts(cursor, zone);
    cursor = utcFromZoned(zone, parts.year, parts.month, parts.day, 12, 0) - 20 * 60 * 60 * 1000;
  }
  keys.reverse();
  const unique: string[] = [];
  for (const key of keys) if (unique[unique.length - 1] !== key) unique.push(key);
  return unique.slice(-days).map((date) => {
    const row = totals.get(date);
    return { date, mood: row ? roundScore(row.sum / row.count) : null };
  });
}

export function wordBand(word: string | null, config = TRAITS_DEFAULTS): MoodBand | null {
  if (!word) return null;
  const token = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!token) return null;
  if (config.lowWords.includes(token)) return "low";
  if (config.brightWords.includes(token)) return "bright";
  if (config.steadyWords.includes(token)) return "steady";
  return null;
}

export function reportsDiffer(mood: number, mark: SelfMark | null, config = TRAITS_DEFAULTS): boolean {
  if (!mark) return false;
  const band = moodBand(mood);
  const fromWord = wordBand(mark.moodWord, config);
  if (fromWord && fromWord !== band) return true;
  if (mark.happiness) {
    const ratingBand = mark.happiness <= 2 ? "low" : mark.happiness === 3 ? "steady" : "bright";
    if (ratingBand !== band && Math.abs(scaleRating(mark.happiness) - mood) >= config.differGap) return true;
  }
  return false;
}

export function checkInText(scores: VitalScores): string {
  const lines = VITALS.map((name) => `${VITAL_LABELS[name]} ${Math.round(scores[name])}`);
  return ["Readings kept from what you have done. They drift toward the middle when nothing much happens.", ...lines].join("\n");
}
