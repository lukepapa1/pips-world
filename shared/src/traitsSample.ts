import {
  calendarDays,
  journeyMoments,
  moodColor,
  moodPictogram,
  observePersonality,
  personalityNotes,
  reportsDiffer,
  rollVitals,
  signatureHabits,
  smoothPersonality,
  utcFromZoned,
  whysFrom,
  type Evidence,
  type EvidenceKind,
  type SelfMark,
  type TraitsView,
} from "./traits.js";

const ZONE = "Australia/Melbourne";

function at(day: number, hour: number, minute: number): string {
  return new Date(utcFromZoned(ZONE, 2026, 11, day, hour, minute)).toISOString();
}

function item(day: number, hour: number, minute: number, kind: EvidenceKind, text: string, key: string): Evidence {
  return { id: `${kind}-${day}-${hour}-${minute}-${key}`, at: at(day, hour, minute), kind, text, key };
}

/** A fixed month of activity so the traits panel can be reviewed without Pip's database. */
export function sampleTraitsView(): TraitsView {
  const evidence: Evidence[] = [];
  const marks: SelfMark[] = [];
  for (let day = 1; day <= 30; day += 1) {
    evidence.push(item(day, 8, 10, "read", `Read notes.example/${day}`, `read:${day}`));
    evidence.push(item(day, 8, 40, "read", `Read field.example/${day}`, `read:field-${day}`));
    evidence.push(item(day, 21, 5, "diary", "Wrote a diary note", `diary:${day}`));
    if (day % 2 === 0) evidence.push(item(day, 18, 20, "build", "Built a bench", `build:${day}`));
    if (day % 3 === 0) evidence.push(item(day, 19, 10, "chat", "Chatted", `chat:${day}`));
    if (day === 4) evidence.push(item(day, 11, 0, "explore", "Explored the north ridge", "plot:north"));
    if (day === 6) evidence.push(item(day, 15, 0, "study_start", "Started a study of paper boats", "study:boats"));
    if (day >= 22 && day <= 29) evidence.push(item(day, 9, 15, "study_continue", "Continued paper boats", "study:boats"));
    if (day === 12) evidence.push(item(day, 14, 5, "tool_fail", "build failed", ""));
    if (day === 18) evidence.push(item(day, 16, 0, "blueprint", "Worked on a blueprint", "blueprint:lantern"));
  }
  evidence.push(item(30, 9, 20, "study_continue", "Continued paper boats", "study:boats"));
  evidence.push(item(30, 11, 0, "study_end", "Closed the study of paper boats", "study:boats"));
  evidence.push(item(30, 11, 30, "creation_finished", "Finished Paper boat", "creation:boat"));
  evidence.push(item(30, 15, 20, "read", "Read dusk.example/light", "read:dusk-light"));
  evidence.push(item(30, 16, 5, "chat", "Chatted", "chat:30-late"));
  evidence.push(item(30, 18, 25, "build", "Built a lamp", "build:30-lamp"));
  evidence.push(item(30, 18, 35, "diary", "Wrote a diary note", "diary:30-late"));
  marks.push({
    at: at(30, 18, 35),
    moodWord: "tired",
    happiness: 2,
    curiosity: 5,
    energy: 3,
    sentence: "I kept at the work. The light went gold and I was tired.",
  });

  const end = Date.parse(at(30, 18, 40));
  const steps = rollVitals({
    evidence,
    marks,
    fromMs: Date.parse(at(1, 0, 0)),
    toMs: end,
    zone: ZONE,
    awakeStart: 7,
    awakeEnd: 23,
  });
  const latest = steps[steps.length - 1];
  if (!latest) throw new Error("Sample readings were empty.");
  const dayStart = end - 24 * 60 * 60 * 1000;
  const weekOf = (from: number, to: number) =>
    evidence.filter((entry) => {
      const ms = Date.parse(entry.at);
      return ms >= Date.parse(at(from, 0, 0)) && ms < Date.parse(at(to, 0, 0));
    });
  const first = smoothPersonality(null, observePersonality(weekOf(1, 8)));
  const second = smoothPersonality(first, observePersonality(weekOf(8, 15)));
  const third = smoothPersonality(second, observePersonality(weekOf(15, 23)));
  const current = smoothPersonality(third, observePersonality(weekOf(23, 31)));
  const self = marks[0] ?? null;
  return {
    generatedAt: new Date(end).toISOString(),
    face: {
      mood: latest.scores.mood,
      color: moodColor(latest.scores.mood),
      pictogram: moodPictogram(latest.scores.mood),
      notable: true,
    },
    latest,
    day: steps.filter((step) => Date.parse(step.at) >= dayStart).map((step) => ({ at: step.at, scores: step.scores })),
    whys: whysFrom(steps, 8),
    self,
    differ: reportsDiffer(latest.scores.mood, self),
    personality: {
      current: { at: at(30, 18, 40), scores: current },
      weekAgo: { at: at(23, 8, 0), scores: third },
      monthAgo: { at: at(8, 8, 0), scores: first },
      notes: personalityNotes(current, third),
      habits: signatureHabits(evidence, ZONE),
    },
    journey: {
      moments: journeyMoments(evidence, steps, ZONE),
      calendar: calendarDays(steps, ZONE, 35, end),
    },
  };
}
