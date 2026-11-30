import { ownerDate } from "./clock.js";
import { getSetting, recordUsageCall, setSetting, usageCallsForDay, type UsageCallRow } from "./db.js";
import { digestLink, notifyOwner } from "./notify.js";
import { runtimeConfig } from "./runtimeConfig.js";

export type CallPurpose = "tick" | "diary_followup" | "chat" | "reflection" | "summary" | "retry" | "preview" | "other";

type Usage = {
  date: string;
  ticks: number;
  calls: number;
  tokens: number;
  chats: number;
  searches: number;
  reads: number;
  builds: number;
  tools: Record<string, number>;
};

export type Caps = {
  calls: number;
  tokens: number;
};

const USAGE_KEY = "usage";

function localDate(): string {
  return ownerDate(new Date());
}

export function caps(): Caps {
  const config = runtimeConfig();
  return { calls: config.dailyCallBudget, tokens: config.dailyTokenBudget };
}

export function usageSnapshot(): { calls: number; reads: number; searches: number; builds: number; ticks: number } {
  const usage = loadUsage();
  return {
    calls: usage.calls,
    reads: usage.reads,
    searches: usage.searches,
    builds: usage.builds,
    ticks: usage.ticks,
  };
}

function loadUsage(): Usage {
  const today = localDate();
  const empty: Usage = {
    date: today,
    ticks: 0,
    calls: 0,
    tokens: 0,
    chats: 0,
    searches: 0,
    reads: 0,
    builds: 0,
    tools: {},
  };
  const raw = getSetting(USAGE_KEY);
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<Usage>;
    if (parsed.date !== today) return empty;
    return {
      date: today,
      ticks: numberOrZero(parsed.ticks),
      calls: numberOrZero(parsed.calls),
      tokens: numberOrZero(parsed.tokens),
      chats: numberOrZero(parsed.chats),
      searches: numberOrZero(parsed.searches),
      reads: numberOrZero(parsed.reads),
      builds: numberOrZero(parsed.builds),
      tools: toolMap(parsed.tools),
    };
  } catch {
    return empty;
  }
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function toolMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (!/^[a-z_]{1,40}$/.test(key)) continue;
    if (typeof count === "number" && Number.isFinite(count) && count > 0) out[key] = Math.floor(count);
  }
  return out;
}

export function spendPerMillion(): number {
  const raw = Number(process.env.USD_PER_MILLION_TOKENS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 0.1;
}

export function spendCapUsd(): number {
  return runtimeConfig().dailySpendCap;
}

export function spendTodayUsd(): number {
  return Math.round((loadUsage().tokens / 1_000_000) * spendPerMillion() * 10_000) / 10_000;
}

export function spendLeft(): boolean {
  const cap = spendCapUsd();
  if (cap <= 0) return false;
  return spendTodayUsd() < cap;
}

function maybeAlertSpend(): void {
  const cap = spendCapUsd();
  if (cap <= 0) return;
  const spent = spendTodayUsd();
  if (spent < cap * 0.8) return;
  const day = localDate();
  if (getSetting("spend_alert_day") === day) return;
  setSetting("spend_alert_day", day);
  console.log(`API spend is ${spent.toFixed(2)} of ${cap.toFixed(2)}, past 80%.`);
  void notifyOwner("cost", {
    title: "API spend is past 80%",
    body: `Today's estimated spend is $${spent.toFixed(2)} of the $${cap.toFixed(2)} cap.`,
    url: digestLink(),
  });
}

export function toolTickCap(): number {
  return runtimeConfig().toolCallsPerTick;
}

export function toolDayBlock(name: string): string | null {
  const used = loadUsage().tools[name] ?? 0;
  if (used >= runtimeConfig().toolCallsPerDay) return `${name} is rate limited for today.`;
  return null;
}

export function noteTool(name: string): void {
  const usage = loadUsage();
  usage.tools[name] = (usage.tools[name] ?? 0) + 1;
  saveUsage(usage);
}

function saveUsage(usage: Usage): void {
  setSetting(USAGE_KEY, JSON.stringify(usage));
}

export function callsLeft(): boolean {
  return loadUsage().calls < caps().calls;
}

export function callsToday(): number {
  return loadUsage().calls;
}

export function tokensLeft(): boolean {
  return loadUsage().tokens < caps().tokens;
}

export function noteTick(): void {
  const usage = loadUsage();
  usage.ticks += 1;
  saveUsage(usage);
}

export function noteCall(): void {
  const usage = loadUsage();
  usage.calls += 1;
  saveUsage(usage);
}

export function chatCap(): number {
  return runtimeConfig().dailyChatCap;
}

export function chatsLeft(): boolean {
  return loadUsage().chats < chatCap();
}

export function noteChat(): void {
  const usage = loadUsage();
  usage.chats += 1;
  saveUsage(usage);
}

export function webCallsPerTick(): number {
  return runtimeConfig().webCallsPerTick;
}

export function searchCap(): number {
  return runtimeConfig().dailySearchCap;
}

export function searchesLeft(): boolean {
  return loadUsage().searches < searchCap();
}

export function noteSearch(): void {
  const usage = loadUsage();
  usage.searches += 1;
  saveUsage(usage);
}

export function readCap(): number {
  return runtimeConfig().dailyReadCap;
}

export function readsLeft(): boolean {
  return loadUsage().reads < readCap();
}

export function noteRead(): void {
  const usage = loadUsage();
  usage.reads += 1;
  saveUsage(usage);
}

export function buildCap(): number {
  return runtimeConfig().dailyBuildCap;
}

export function buildsLeft(): boolean {
  return loadUsage().builds < buildCap();
}

export function noteBuild(): void {
  const usage = loadUsage();
  usage.builds += 1;
  saveUsage(usage);
}

export function noteTokens(count: number): void {
  if (!Number.isFinite(count) || count <= 0) return;
  const usage = loadUsage();
  usage.tokens += Math.ceil(count);
  saveUsage(usage);
  maybeAlertSpend();
}

export function tokensToday(): number {
  return loadUsage().tokens;
}

export function recordModelCall(row: {
  purpose: CallPurpose;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: "ok" | "429" | "error";
  slot: string;
}): void {
  recordUsageCall({
    day: localDate(),
    slot: row.slot,
    purpose: row.purpose,
    provider: row.provider,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    latencyMs: row.latencyMs,
    status: row.status,
  });
}

export function usageToday(): UsageCallRow[] {
  return usageCallsForDay(localDate());
}

export function usageSummaryLine(): string {
  const rows = usageToday();
  const byPurpose = new Map<string, number>();
  const byProvider = new Map<string, number>();
  let tokens = 0;
  for (const row of rows) {
    byPurpose.set(row.purpose, (byPurpose.get(row.purpose) ?? 0) + 1);
    byProvider.set(row.provider, (byProvider.get(row.provider) ?? 0) + 1);
    tokens += row.inputTokens + row.outputTokens;
  }
  const ticks = Math.max(1, loadUsage().ticks);
  const perTick = rows.length === 0 ? "0" : (rows.length / ticks).toFixed(1);
  const purposes = [...byPurpose.entries()].map(([name, count]) => `${name}: ${count}`).join(", ");
  const providers = [...byProvider.entries()].map(([name, count]) => `${name} ${count}`).join(", ");
  return `Usage today: ${rows.length} calls, ${tokens} tokens (${purposes || "none"}). ${perTick} calls per tick. Providers: ${providers || "none"}.`;
}
