import path from "node:path";
import readline from "node:readline/promises";
import { applyOwnerTimezone } from "./clock.js";
import { closeDatabase } from "./db.js";
import { loadEnv, repoRoot } from "./env.js";
import {
  REFUSED_SERVER,
  buildResetPlan,
  commitReset,
  formatResetPlan,
  runningAgentHoldsThisData,
} from "./reset.js";

loadEnv(path.join(repoRoot(), ".env"));
applyOwnerTimezone();

async function ask(word: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`Type ${word} to continue: `);
    return answer.trim();
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const plan = buildResetPlan();
  console.log(formatResetPlan(plan, dryRun ? "dry-run" : "confirm"));
  if (dryRun) return;
  if (!plan.paused) {
    console.error("Refused: PAUSED is off. Pause Pip, then run reset again. Nothing was changed.");
    process.exitCode = 1;
    return;
  }
  if (await runningAgentHoldsThisData()) {
    console.error(REFUSED_SERVER);
    process.exitCode = 1;
    return;
  }
  const confirm = await ask("RESET");
  const result = await commitReset(confirm, plan, false);
  if (!result.ok) {
    console.error(result.reason);
    process.exitCode = 1;
    return;
  }
  console.log(`Reset complete. Archive: ${result.archive}`);
  console.log("Pip stays paused. The next tick is his first, on day 1. Nothing was written for him.");
}

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Reset failed.";
    console.error(message);
    process.exitCode = 1;
  })
  .finally(() => {
    closeDatabase();
  });
