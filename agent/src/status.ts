import { isPaused, lastTickAt, recentToolFailures, slotStatus, toolFailureCount } from "./db.js";
import { duplicatesRejected } from "./duplicates.js";
import { currentSlotId, startupLine } from "./growth.js";
import { sinceLastTick } from "./clock.js";
import { runtimeConfig } from "./runtimeConfig.js";
import { caps, tokensToday, usageSnapshot, usageToday } from "./usage.js";
import { imageCostUsd, imageDailyCap, imageModel, imagesEnabled, photoSpendToday, photosToday } from "./images.js";

export function statusLines(): string[] {
  const config = runtimeConfig();
  const used = usageSnapshot();
  const limits = caps();
  const slot = currentSlotId();
  const slotState = slotStatus(slot);
  const alerts = (Object.entries(config.alerts) as Array<[string, boolean]>)
    .filter(([, on]) => on)
    .map(([name]) => name);
  const awakeEnd = config.awakeEnd === 24 ? "24:00" : `${pad(config.awakeEnd)}:00`;
  const allDay = config.awakeStart === 0 && config.awakeEnd === 24;
  return [
    isPaused()
      ? "Pip is paused. The emergency pause is on."
      : `Pip is running. ${sinceLastTick(lastTickAt())}`,
    startupLine(),
    allDay
      ? "Awake hours are 00:00 to 24:00, so ticks can run all day."
      : `Awake from ${pad(config.awakeStart)}:00 until ${awakeEnd}. Outside that window he sleeps.`,
    config.tickIntervalMinutes === 30
      ? "Ticks are scheduled on the village clock at :00 and :30. A missed slot is not caught up."
      : `Ticks are scheduled every ${config.tickIntervalMinutes} minutes on the village clock. A missed slot is not caught up.`,
    `This slot is ${slot}${slotState ? ` (${slotState})` : ""}.`,
    `Calls today ${used.calls} of ${limits.calls}. Tokens ${tokensToday()} of ${limits.tokens}. Page reads ${used.reads} of ${config.dailyReadCap}. Searches ${used.searches} of ${config.dailySearchCap}. Builds ${used.builds} of ${config.dailyBuildCap}. Ticks today ${used.ticks}.`,
    `Photos ${imagesEnabled() ? "on" : "off"} with ${imageModel()}. Today ${photosToday()} of ${imageDailyCap()}. About $${imageCostUsd().toFixed(4)} each, $${photoSpendToday().toFixed(4)} today.`,
    usageLine(),
    `Duplicates rejected today: ${duplicatesRejected()}.`,
    `Tool errors: ${toolFailureCount()}.`,
    ...recentToolFailures(10).map(
      (row) => `Tool failure ${row.tool}: ${(row.error ?? "").replace(/\s+/g, " ").slice(0, 220)}`,
    ),
    config.blueprintApproval
      ? "A new blueprint waits for approval before it goes live."
      : "A new blueprint goes live when Pip publishes it.",
    config.creationsPublic
      ? "The public creations page is on."
      : "The public creations page is off.",
    `Storage budget ${mb(config.storageBudgetBytes)} MB. One creation can be up to ${mb(config.creationMaxBytes)} MB.`,
    alerts.length > 0 ? `Notifications on: ${alerts.join(", ")}.` : "Notifications are off.",
    `Tick model ${process.env.LLM_MODEL || "not set"}. Reflection model ${process.env.LLM_MODEL_REFLECT?.trim() || process.env.LLM_MODEL || "not set"}.`,
  ];
}

export type BudgetView = {
  calls: number;
  callBudget: number;
  tokens: number;
  tokenBudget: number;
  perTick: string;
  purposes: { purpose: string; count: number }[];
  providers: { provider: string; count: number }[];
};

function grouped(rows: ReturnType<typeof usageToday>, key: "purpose" | "provider"): { purpose: string; provider: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row[key], (counts.get(row[key]) ?? 0) + 1);
  return [...counts.entries()].map(([name, count]) => ({ purpose: name, provider: name, count }));
}

export function budgetView(): BudgetView {
  const used = usageSnapshot();
  const limits = caps();
  const rows = usageToday();
  const perTick = used.ticks > 0 ? (rows.length / used.ticks).toFixed(1) : "0";
  return {
    calls: used.calls,
    callBudget: limits.calls,
    tokens: tokensToday(),
    tokenBudget: limits.tokens,
    perTick,
    purposes: grouped(rows, "purpose").map((row) => ({ purpose: row.purpose, count: row.count })),
    providers: grouped(rows, "provider").map((row) => ({ provider: row.provider, count: row.count })),
  };
}

function usageLine(): string {
  const budget = budgetView();
  const purposes = budget.purposes.map((row) => `${row.purpose}: ${row.count}`).join(", ");
  const providers = budget.providers.map((row) => `${row.provider} ${row.count}`).join(", ");
  return `By purpose: ${purposes || "none"}. ${budget.perTick} calls per tick. Providers: ${providers || "none"}.`;
}

export function statusReport(): { lines: string[]; budget: BudgetView } {
  return { lines: statusLines(), budget: budgetView() };
}

function pad(hour: number): string {
  return String(hour).padStart(2, "0");
}

function mb(bytes: number): string {
  return String(Math.round((bytes / (1024 * 1024)) * 10) / 10);
}
