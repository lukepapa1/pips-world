import OpenAI, { APIError } from "openai";
import type {
  ChatCompletionContentPart,
  ChatCompletionMessage,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import { DateTime } from "luxon";
import { webContent } from "./web.js";
import { acceptToolCall } from "./toolArgs.js";
import { currentSlotId } from "./growth.js";
import { callsLeft, type CallPurpose, recordModelCall, spendLeft, tokensLeft } from "./usage.js";

export type { CallPurpose };

export class RateLimitError extends Error {
  constructor(message = "Rate limit persisted.") {
    super(message);
    this.name = "RateLimitError";
  }
}

export class BusyError extends Error {
  constructor(message = "Model unavailable.") {
    super(message);
    this.name = "BusyError";
  }
}

export class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmError";
  }
}

export class CapError extends Error {
  readonly limit: "calls" | "tokens" | "spend";

  constructor(limit: "calls" | "tokens" | "spend") {
    super(
      limit === "calls"
        ? "Daily call cap reached."
        : limit === "spend"
          ? "Daily spend cap reached."
          : "Daily token cap reached.",
    );
    this.name = "CapError";
    this.limit = limit;
  }
}

export function assertModelBudget(): void {
  if (!callsLeft()) throw new CapError("calls");
  if (!tokensLeft()) throw new CapError("tokens");
  if (!spendLeft()) throw new CapError("spend");
}

export type Meter = {
  chargeCall: () => void;
  addTokens: (count: number) => void;
};

export type LookImage = {
  mediaType: string;
  data: string;
  url: string;
};

export type ToolSpec = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  required: string[];
};

export type ToolCall = {
  id: string;
  name: string;
  args: Record<string, unknown>;
  raw: string;
};

export type RejectedCall = {
  id: string;
  name: string;
  reason: string;
  raw: string;
  args: Record<string, unknown>;
};

export type Turn = {
  text: string | null;
  calls: ToolCall[];
  rejected: RejectedCall[];
};

type ProviderName = "main" | "backup";

type Provider = {
  name: ProviderName;
  baseURL: string;
  apiKey: string;
  model: string;
};

const clients = new Map<string, OpenAI>();
const exhaustedUntil: Record<ProviderName, number> = { main: 0, backup: 0 };
let activeModelName = "";

export function tickModel(): string {
  const model = process.env.LLM_MODEL;
  if (!model) throw new LlmError("LLM_MODEL is required.");
  return model;
}

export function currentModel(): string {
  return activeModelName || tickModel();
}

export function reflectModel(): string {
  const named = process.env.LLM_MODEL_REFLECT?.trim();
  return named || tickModel();
}

export function judgeModel(): string {
  const named = process.env.LLM_MODEL_JUDGE?.trim();
  return named || reflectModel();
}

function providerOf(name: ProviderName, modelOverride?: string): Provider | null {
  if (name === "backup") {
    const baseURL = process.env.LLM_BACKUP_BASE_URL?.trim();
    const apiKey = process.env.LLM_BACKUP_API_KEY?.trim();
    const model = process.env.LLM_BACKUP_MODEL?.trim();
    if (!baseURL || !apiKey || !model) return null;
    return { name, baseURL, apiKey, model };
  }
  const baseURL = process.env.LLM_BASE_URL?.trim();
  const apiKey = process.env.LLM_API_KEY?.trim();
  const model = modelOverride?.trim() || process.env.LLM_MODEL?.trim();
  if (!baseURL || !apiKey || !model) return null;
  return { name, baseURL, apiKey, model };
}

function clientFor(provider: Provider): OpenAI {
  const cached = clients.get(provider.name);
  if (cached) return cached;
  const client = new OpenAI({ baseURL: provider.baseURL, apiKey: provider.apiKey, timeout: 240_000 });
  clients.set(provider.name, client);
  return client;
}

function pacificMidnight(): number {
  const next = DateTime.now().setZone("America/Los_Angeles").startOf("day").plus({ days: 1 });
  return next.toMillis();
}

function errorText(error: APIError): string {
  const extra = error.error === undefined ? "" : JSON.stringify(error.error);
  return redact(`${error.message} ${extra}`);
}

function exhaustionMs(error: APIError): number {
  const hinted = retryAfterMs(error);
  const text = errorText(error);
  if (/per day|daily|requests per day|RPD/i.test(text)) {
    return Math.max(hinted ?? 0, pacificMidnight() - Date.now());
  }
  if (hinted !== null) return hinted;
  return 60_000;
}

function providerReady(name: ProviderName, modelOverride?: string): Provider | null {
  const provider = providerOf(name, modelOverride);
  if (!provider) return null;
  if (Date.now() < exhaustedUntil[name]) return null;
  return provider;
}

function chooseProvider(purpose: CallPurpose, model: string): Provider {
  const main = providerReady("main", purpose === "reflection" || purpose === "summary" ? model : undefined);
  const backup = providerReady("backup");
  const keepMain = purpose === "reflection" || purpose === "summary";
  if (keepMain && main) return main;
  if (main) return main;
  if (backup) return backup;
  const configured = providerOf("main", model);
  if (!configured) throw new LlmError("LLM_BASE_URL, LLM_API_KEY and LLM_MODEL are required.");
  return configured;
}

function redact(text: string): string {
  const key = process.env.LLM_API_KEY;
  if (!key) return text;
  return text.split(key).join("[redacted]");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryable(error: unknown): error is APIError {
  return error instanceof APIError && (error.status === 429 || error.status === 503);
}

function retryAfterMs(error: unknown): number | null {
  if (!(error instanceof APIError) || !error.headers) return null;
  const headers = error.headers as { get?: (name: string) => string | null };
  const raw = typeof headers.get === "function" ? headers.get("retry-after") : null;
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const when = Date.parse(raw);
  if (Number.isFinite(when)) return Math.max(0, when - Date.now());
  return null;
}

function backoffMs(attempt: number, error: unknown): number {
  const hinted = retryAfterMs(error);
  if (hinted !== null) return Math.min(hinted, 20_000);
  return Math.min(1000 * 2 ** attempt, 20_000);
}

function apiTools(specs: ToolSpec[]): ChatCompletionTool[] {
  return specs.map((spec) => ({
    type: "function",
    function: {
      name: spec.name,
      description: spec.description,
      parameters: spec.parameters,
    },
  }));
}

type RawToolCall = {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: unknown };
};

function parseTurn(message: ChatCompletionMessage | undefined, specs: ToolSpec[]): Turn {
  const known = new Map(specs.map((spec) => [spec.name, spec]));
  const calls: ToolCall[] = [];
  const rejected: RejectedCall[] = [];
  const rawCalls = (message?.tool_calls ?? []) as RawToolCall[];

  rawCalls.forEach((raw, index) => {
    if (!raw.id || !raw.id.trim()) raw.id = `call_${index}`;
    const id = raw.id;
    const name = raw.function?.name?.trim() || "unknown";
    const spec = known.get(name);
    const incoming = raw.function?.arguments ?? "";
    if (!spec) {
      const rawText = typeof incoming === "string" ? incoming : JSON.stringify(incoming);
      rejected.push({ id, name, reason: `Unknown tool ${name}.`, raw: rawText, args: {} });
      return;
    }
    const accepted = acceptToolCall(spec, incoming);
    if ("error" in accepted) {
      rejected.push({ id, name, reason: accepted.error, raw: accepted.rawText, args: accepted.args });
      return;
    }
    calls.push({ id, name, args: accepted.args, raw: accepted.rawText });
  });

  return { text: message?.content ?? null, calls, rejected };
}

function noteCallResult(
  purpose: CallPurpose,
  provider: Provider,
  inputTokens: number,
  outputTokens: number,
  started: number,
  status: "ok" | "429" | "error",
): void {
  activeModelName = provider.model;
  try {
    recordModelCall({
      purpose,
      provider: provider.name,
      model: provider.model,
      inputTokens,
      outputTokens,
      latencyMs: Date.now() - started,
      status,
      slot: currentSlotId(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Usage was not recorded.";
    console.error(redact(message));
  }
}

async function request(
  messages: ChatCompletionMessageParam[],
  specs: ToolSpec[],
  meter: Meter,
  model: string,
  purpose: CallPurpose,
  force?: string,
  maxTokens = 1200,
): Promise<{ turn: Turn; message: ChatCompletionMessage | undefined }> {
  let provider = chooseProvider(purpose, model);
  let lastStatus = 429;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const attemptPurpose: CallPurpose = attempt === 0 ? purpose : "retry";
    meter.chargeCall();
    const started = Date.now();
    try {
      const response = await clientFor(provider).chat.completions.create({
        model: provider.model,
        messages,
        ...(specs.length > 0
          ? {
              tools: apiTools(specs),
              tool_choice: force ? { type: "function" as const, function: { name: force } } : ("auto" as const),
              ...(provider.baseURL.includes("googleapis.com") ? {} : { parallel_tool_calls: true }),
            }
          : {}),
        max_tokens: maxTokens,
        ...(provider.baseURL.includes("googleapis.com")
          ? { reasoning_effort: reasoningEffort(provider.model, purpose) }
          : {}),
      });
      const usage = response.usage;
      const input = usage?.prompt_tokens ?? 0;
      const output = usage?.completion_tokens ?? 0;
      let tokens = input + output;
      if (tokens <= 0) tokens = Math.ceil(JSON.stringify(messages).length / 4) + 32;
      meter.addTokens(tokens);
      noteCallResult(attemptPurpose, provider, input || tokens, output, started, "ok");
      const message = response.choices[0]?.message;
      return { turn: parseTurn(message, specs), message };
    } catch (error) {
      if (error instanceof CapError) throw error;
      if (!isRetryable(error)) {
        noteCallResult(attemptPurpose, provider, 0, 0, started, "error");
        const message = error instanceof Error ? error.message : "LLM request failed.";
        throw new LlmError(redact(message));
      }
      lastStatus = error.status ?? 503;
      noteCallResult(attemptPurpose, provider, 0, 0, started, lastStatus === 429 ? "429" : "error");
      const wait = backoffMs(attempt, error);
      if (lastStatus === 429) {
        exhaustedUntil[provider.name] = Math.max(exhaustedUntil[provider.name], Date.now() + exhaustionMs(error));
        console.warn(`LLM ${provider.name} rate limited, paused until ${new Date(exhaustedUntil[provider.name]).toISOString()}.`);
      } else {
        console.warn(`LLM ${provider.name} unavailable (${lastStatus}).`);
      }
      if (attempt === 1) break;
      const backup = provider.name === "main" ? providerReady("backup") : null;
      const daily = Date.now() + wait < exhaustedUntil[provider.name] && exhaustedUntil[provider.name] - Date.now() > 60_000;
      if (backup) provider = backup;
      else if (daily) break;
      console.warn(`Retrying in ${wait}ms on ${provider.name}.`);
      await sleep(wait);
    }
  }

  if (lastStatus === 429) throw new RateLimitError();
  throw new BusyError();
}

export function reasoningEffort(model: string, purpose: CallPurpose): "minimal" | "low" {
  if ((purpose === "chat" || purpose === "summary") && !/gemini-4-/i.test(model)) return "minimal";
  return "low";
}

export function assistantText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
      return "";
    })
    .join("")
    .trim();
}

export async function speak(
  system: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  meter: Meter,
  maxTokens: number,
  model = tickModel(),
  purpose: CallPurpose = "other",
): Promise<string> {
  let provider = chooseProvider(purpose, model);
  let lastStatus = 429;
  const body: ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    ...messages,
  ];
  const google = provider.baseURL.includes("googleapis.com");
  let limit = google ? Math.max(maxTokens, purpose === "chat" ? 2048 : 1024) : maxTokens;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const attemptPurpose: CallPurpose = attempt === 0 ? purpose : "retry";
    meter.chargeCall();
    const started = Date.now();
    try {
      const response = await clientFor(provider).chat.completions.create({
        model: provider.model,
        messages: body,
        max_tokens: limit,
        ...(google ? { reasoning_effort: reasoningEffort(provider.model, purpose) } : {}),
      });
      const usage = response.usage;
      const input = usage?.prompt_tokens ?? 0;
      const output = usage?.completion_tokens ?? 0;
      let tokens = input + output;
      if (tokens <= 0) tokens = Math.ceil(JSON.stringify(body).length / 4) + 32;
      meter.addTokens(tokens);
      noteCallResult(attemptPurpose, provider, input || tokens, output, started, "ok");
      const choice = response.choices[0];
      const text = assistantText(choice?.message?.content);
      if (text) return text;
      const reason = choice?.finish_reason ?? "none";
      console.warn(`LLM ${provider.name} returned no reply text (finish ${reason}, max_tokens ${limit}).`);
      if (attempt === 0 && reason === "length") {
        limit = Math.max(limit * 2, 4096);
        continue;
      }
      return "";
    } catch (error) {
      if (error instanceof CapError) throw error;
      if (!isRetryable(error)) {
        noteCallResult(attemptPurpose, provider, 0, 0, started, "error");
        const message = error instanceof Error ? error.message : "LLM request failed.";
        throw new LlmError(redact(message));
      }
      lastStatus = error.status ?? 503;
      noteCallResult(attemptPurpose, provider, 0, 0, started, lastStatus === 429 ? "429" : "error");
      const wait = backoffMs(attempt, error);
      if (lastStatus === 429) {
        exhaustedUntil[provider.name] = Math.max(exhaustedUntil[provider.name], Date.now() + exhaustionMs(error));
      }
      if (attempt === 1) break;
      const backup = provider.name === "main" ? providerReady("backup") : null;
      const daily = exhaustedUntil[provider.name] - Date.now() > 60_000;
      if (backup) provider = backup;
      else if (daily) break;
      await sleep(wait);
    }
  }

  if (lastStatus === 429) throw new RateLimitError();
  throw new BusyError();
}

export class Chat {
  private readonly messages: ChatCompletionMessageParam[];
  private readonly model: string;

  private constructor(messages: ChatCompletionMessageParam[], model: string) {
    this.messages = messages;
    this.model = model;
  }

  static start(system: string, user: string, model = tickModel()): Chat {
    return new Chat(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      model,
    );
  }

  addUser(text: string): void {
    this.messages.push({ role: "user", content: text });
  }

  addToolResult(id: string, name: string, content: string): void {
    this.messages.push({
      role: "tool",
      tool_call_id: id,
      content,
    });
  }

  addImages(images: LookImage[]): void {
    if (images.length === 0) return;
    const content: ChatCompletionContentPart[] = [
      {
        type: "text",
        text: webContent(images.map((image) => `Image from ${image.url}`).join("\n")),
      },
    ];
    for (const image of images) {
      content.push({
        type: "image_url",
        image_url: { url: `data:${image.mediaType};base64,${image.data}` },
      });
    }
    this.messages.push({ role: "user", content });
  }

  async turn(specs: ToolSpec[], meter: Meter, force?: string, maxTokens = 1200, purpose: CallPurpose = "tick"): Promise<Turn> {
    const first = await request(this.messages, specs, meter, this.model, purpose, force, maxTokens);
    this.pushAssistant(first.message);
    this.dropSeenImages();
    return first.turn;
  }

  private dropSeenImages(): void {
    for (const message of this.messages) {
      if (message.role !== "user" || !Array.isArray(message.content)) continue;
      const kept = message.content.filter((part) => part.type !== "image_url");
      message.content = kept.length > 0 ? kept : "The image was already seen.";
    }
  }

  private pushAssistant(message: ChatCompletionMessage | undefined): void {
    // Gemini rejects the next turn if the thought signature on a tool call is dropped.
    if (!message) {
      this.messages.push({ role: "assistant", content: "" });
      return;
    }
    this.messages.push(message as ChatCompletionMessageParam);
  }
}

export type RawCapturedCall = {
  name: string;
  argumentsType: string;
  argumentsRaw: unknown;
};

/** One model turn, returning tool arguments exactly as the API sent them. */
export async function captureRawToolCalls(
  user: string,
  specs: ToolSpec[],
  force?: string,
): Promise<{ model: string; content: string | null; calls: RawCapturedCall[] }> {
  const provider = providerOf("main");
  if (!provider) throw new LlmError("LLM_BASE_URL, LLM_API_KEY and LLM_MODEL are required.");
  const model = provider.model;
  const response = await clientFor(provider).chat.completions.create({
    model,
    messages: [{ role: "user", content: user }],
    tools: apiTools(specs),
    tool_choice: force ? { type: "function", function: { name: force } } : "auto",
    max_tokens: 1200,
  });
  const message = response.choices[0]?.message;
  const rawCalls = (message?.tool_calls ?? []) as RawToolCall[];
  return {
    model,
    content: typeof message?.content === "string" ? message.content : null,
    calls: rawCalls.map((raw) => ({
      name: raw.function?.name?.trim() || "unknown",
      argumentsType: raw.function?.arguments === null ? "null" : typeof raw.function?.arguments,
      argumentsRaw: raw.function?.arguments ?? null,
    })),
  };
}
