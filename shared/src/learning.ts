export const SKILL_LEVELS = ["novice", "learning", "competent", "proficient", "expert"] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export const REVIEW_INTERVALS = [1, 3, 7, 14, 30] as const;

export type SkillMeasureInput = {
  practiceScores: number[];
  checkScores: number[];
  builds: number;
  repeatedErrors: number;
  teachScore: number | null;
  reachedDays: number;
};

export type SkillMeasure = {
  level: SkillLevel;
  points: number;
  passedCheck: boolean;
  average: number;
};

export function measureSkill(input: SkillMeasureInput): SkillMeasure {
  const passed = input.checkScores.filter((score) => score >= 4).length;
  const teach = input.teachScore !== null && input.teachScore >= 4 ? 2 : 0;
  const points = Math.max(
    0,
    input.practiceScores.reduce((sum, score) => sum + score, 0) + passed * 3 + input.builds * 2 + teach - input.repeatedErrors * 2,
  );
  const recent = [...input.practiceScores, ...input.checkScores].slice(-4);
  const average = recent.length === 0 ? 0 : recent.reduce((sum, score) => sum + score, 0) / recent.length;
  const passedCheck = passed > 0;
  let level: SkillLevel = "novice";
  if (points >= 3) level = "learning";
  if (points >= 8 && passedCheck) level = "competent";
  if (points >= 15 && passedCheck && input.reachedDays >= 7 && average >= 3) level = "proficient";
  if (points >= 25 && passedCheck && input.reachedDays >= 30 && average >= 4 && input.repeatedErrors === 0) level = "expert";
  return { level, points, passedCheck, average };
}

export function closeToNext(input: SkillMeasureInput, measure = measureSkill(input)): boolean {
  if (measure.level === "expert") return false;
  if (measure.level === "novice") return measure.points >= 1;
  if (measure.level === "learning") return measure.points >= 5 || measure.passedCheck;
  if (measure.level === "competent") return measure.points >= 12;
  return measure.points >= 22;
}
