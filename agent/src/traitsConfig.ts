import { TRAITS_DEFAULTS, type TraitsConfig } from "@pips/shared";

function num(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

const INTERVALS = [5, 10, 15, 20, 30];

/** Env can override a few knobs. The rest stay in TRAITS_DEFAULTS. Nothing here is editable in the app. */
export function traitsConfig(): TraitsConfig {
  const interval = num("TRAITS_INTERVAL_MINUTES", TRAITS_DEFAULTS.intervalMinutes, 5, 30);
  return {
    ...TRAITS_DEFAULTS,
    intervalMinutes: INTERVALS.includes(interval) ? interval : TRAITS_DEFAULTS.intervalMinutes,
    retain: num("TRAITS_RETAIN", TRAITS_DEFAULTS.retain, 0.9, 0.999),
    selfBlend: num("TRAITS_SELF_BLEND", TRAITS_DEFAULTS.selfBlend, 0, 0.8),
    personalityAlpha: num("TRAITS_PERSONALITY_ALPHA", TRAITS_DEFAULTS.personalityAlpha, 0.02, 0.5),
    moodSelfBlend: num("TRAITS_MOOD_SELF_BLEND", TRAITS_DEFAULTS.moodSelfBlend, 0, 0.6),
  };
}
