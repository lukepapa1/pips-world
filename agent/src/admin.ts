import { ledgerView, money, type BudgetView } from "./budget.js";
import { ownerDate, ownerDayStart } from "./clock.js";
import { isPaused, listRequests, toolUsageSince } from "./db.js";
import { buildResetPlan, formatResetPlan } from "./reset.js";
import { runtimeConfig } from "./runtimeConfig.js";
import { callsToday, caps, spendCapUsd, spendTodayUsd, tokensToday } from "./usage.js";

export type ToolUsage = { tool: string; calls: number; errors: number };

export type AdminReport = {
  day: string;
  spendUsd: number;
  spendCapUsd: number;
  ratio: number;
  alert: boolean;
  calls: number;
  callCap: number;
  tokens: number;
  tokenCap: number;
  requestsToday: number;
  requestCap: number;
  toolCallsPerTick: number;
  toolCallsPerDay: number;
  tools: ToolUsage[];
  ledger: BudgetView;
};

export function adminReport(now = new Date()): AdminReport {
  const limits = caps();
  const config = runtimeConfig();
  const spend = spendTodayUsd();
  const cap = spendCapUsd();
  const ratio = cap > 0 ? spend / cap : 0;
  return {
    day: ownerDate(now),
    spendUsd: spend,
    spendCapUsd: cap,
    ratio,
    alert: cap > 0 && ratio >= 0.8,
    calls: callsToday(),
    callCap: limits.calls,
    tokens: tokensToday(),
    tokenCap: limits.tokens,
    requestsToday: listRequests().filter((row) => ownerDate(new Date(row.createdAt)) === ownerDate(now)).length,
    requestCap: config.dailyRequestCap,
    toolCallsPerTick: config.toolCallsPerTick,
    toolCallsPerDay: config.toolCallsPerDay,
    tools: toolUsageSince(ownerDayStart(now)),
    ledger: ledgerView(now),
  };
}

function esc(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);
}

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export function adminPage(now = new Date(), notice?: { ok: boolean; text: string }): string {
  const report = adminReport(now);
  const tools =
    report.tools.length === 0
      ? `<p>No tools have been called today.</p>`
      : `<table>
          <thead><tr><th>Tool</th><th>Calls</th><th>Errors</th></tr></thead>
          <tbody>
            ${report.tools
              .map(
                (row) =>
                  `<tr><td>${esc(row.tool)}</td><td>${row.calls}</td><td>${row.errors}</td></tr>`,
              )
              .join("")}
          </tbody>
        </table>`;
  const banner = report.alert
    ? `<p class="banner" role="status">Spend is past 80% of the daily cap.</p>`
    : "";
  const noticeHtml = notice
    ? `<p class="${notice.ok ? "ok" : "banner"}" role="status">${esc(notice.text)}</p>`
    : "";
  let planText = "The reset plan could not be read.";
  try {
    planText = formatResetPlan(buildResetPlan(now), "confirm");
  } catch (error) {
    planText = error instanceof Error ? error.message : planText;
  }
  const paused = isPaused();
  const resetForm = paused
    ? `<form method="post" action="/api/admin/reset">
        <label for="confirm">Type RESET to confirm</label>
        <input id="confirm" name="confirm" autocomplete="off" spellcheck="false" required />
        <button class="danger" type="submit">Reset to day 1</button>
      </form>`
    : `<p class="banner">Pause Pip first. Reset is refused while he can still wake.</p>`;
  const ledger = report.ledger;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Pip admin</title>
  <style>
    :root {
      color-scheme: light;
      --ink: #2a241c;
      --ink-soft: #5c5146;
      --paper: #f6f0e4;
      --raised: #fffaf3;
      --line: #e4d5c0;
      --moss: #2f6b4f;
      --moss-ink: #f7f4ee;
      --clay: #8e3b28;
      --clay-ink: #fffaf3;
      --navy: #2c455c;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        color-scheme: dark;
        --ink: #f6f0e4;
        --ink-soft: #d4c6b4;
        --paper: #241e18;
        --raised: #322922;
        --line: #4a3d32;
        --moss: #7dba98;
        --moss-ink: #1a241c;
        --clay: #e7a090;
        --clay-ink: #2a1612;
        --navy: #b7d4ea;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--paper);
      color: var(--ink);
      font: 400 16px/1.45 "Source Sans 3", "Avenir Next", "Segoe UI", sans-serif;
    }
    main { max-width: 720px; margin: 0 auto; padding: 24px 16px 48px; }
    h1, h2, a.home {
      font-family: Nunito, "Avenir Next", "Segoe UI", sans-serif;
    }
    h1 { font-size: 28px; line-height: 1.2; margin: 8px 0 4px; }
    h2 { font-size: 18px; line-height: 1.3; margin: 24px 0 8px; }
    p { margin: 8px 0; }
    .meta { color: var(--ink-soft); font-size: 14px; font-weight: 600; }
    a { color: var(--navy); }
    a.home {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      color: var(--moss);
      font-weight: 700;
      text-decoration: none;
    }
    .banner {
      background: var(--clay);
      color: var(--clay-ink);
      border-radius: 12px;
      padding: 12px 16px;
      font-weight: 600;
    }
    article {
      background: var(--raised);
      border-radius: 12px;
      padding: 16px;
      margin-top: 12px;
    }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 8px 8px 8px 0; border-bottom: 1px solid var(--line); font-size: 16px; }
    th { font-size: 14px; }
    td:nth-child(n + 2), th:nth-child(n + 2) { text-align: right; }
    pre {
      white-space: pre-wrap;
      font: 400 13px/1.45 ui-monospace, "SFMono-Regular", monospace;
      background: var(--paper);
      border-radius: 8px;
      padding: 12px;
      max-height: 320px;
      overflow: auto;
    }
    label { display: block; font-family: Nunito, "Avenir Next", "Segoe UI", sans-serif; font-size: 14px; font-weight: 600; margin: 16px 0 8px; }
    input {
      width: 100%;
      min-height: 44px;
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 8px 12px;
      background: var(--paper);
      color: var(--ink);
      font: inherit;
    }
    button.danger {
      margin-top: 16px;
      min-height: 44px;
      border: 0;
      border-radius: 999px;
      padding: 8px 18px;
      background: var(--clay);
      color: var(--clay-ink);
      font-family: Nunito, "Avenir Next", "Segoe UI", sans-serif;
      font-size: 16px;
      font-weight: 700;
    }
    .ok {
      background: var(--moss);
      color: var(--moss-ink);
      border-radius: 12px;
      padding: 12px 16px;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <main>
    <a class="home" href="/">Back to the village</a>
    <h1>Today</h1>
    <p class="meta">${esc(report.day)}</p>
    ${banner}
    ${noticeHtml}
    <article>
      <h2>API spend</h2>
      <p>${money(report.spendUsd)} of ${money(report.spendCapUsd)} (${percent(report.ratio)}).</p>
      <p>${report.calls} model calls of ${report.callCap}. ${report.tokens} tokens of ${report.tokenCap}.</p>
      <p>${report.requestsToday} requests filed today, of ${report.requestCap}.</p>
      <p class="meta">Each tool can run ${report.toolCallsPerTick} times a tick and ${report.toolCallsPerDay} times a day. These numbers are set in the environment.</p>
    </article>
    <article>
      <h2>Tool usage</h2>
      ${tools}
    </article>
    <article>
      <h2>Purchase budget</h2>
      <p>${esc(ledger.month)}: ${money(ledger.budget)} set aside, ${money(ledger.approved)} approved, ${money(ledger.spent)} spent, ${money(ledger.remaining)} remaining.</p>
      <p class="meta">The monthly amount is MONTHLY_BUDGET. This page does not change it. Pip never sees payment details.</p>
    </article>
    <article id="reset">
      <h2>Start again</h2>
      <p>This archives Pip's life, then wipes what he has experienced and made. The village goes back to the way it shipped. Pages he published stay online. It does not run by itself.</p>
      <pre>${esc(planText)}</pre>
      ${resetForm}
    </article>
  </main>
</body>
</html>`;
}
