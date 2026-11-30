import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { applyOwnerTimezone } from "./clock.js";
import { closeDatabase } from "./db.js";
import { loadEnv, repoRoot } from "./env.js";
import { REFUSED_SERVER, commitRestore, resolveArchive, runningAgentHoldsThisData } from "./reset.js";

loadEnv(path.join(repoRoot(), ".env"));
applyOwnerTimezone();

async function ask(): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question("Type RESTORE to continue: ");
    return answer.trim();
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const arg = process.argv.slice(2).find((part) => !part.startsWith("--"));
  if (!arg) {
    console.error("Usage: npm run restore -- <archive>");
    process.exitCode = 1;
    return;
  }
  const archive = resolveArchive(arg);
  const summary = path.join(archive, "summary.txt");
  console.log(`Restore ${archive}`);
  console.log("The database, memory, and creations in that archive replace the current ones.");
  console.log("Published files and other archives stay. Pip stays paused.");
  if (fs.existsSync(summary)) console.log(`\n${fs.readFileSync(summary, "utf8")}`);
  if (await runningAgentHoldsThisData()) {
    console.error(REFUSED_SERVER);
    process.exitCode = 1;
    return;
  }
  const confirm = await ask();
  const result = commitRestore(archive, confirm, false);
  if (!result.ok) {
    console.error(result.reason);
    process.exitCode = 1;
    return;
  }
  console.log(`Restored ${archive}. The archive was kept. Pip stays paused.`);
}

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Restore failed.";
    console.error(message);
    process.exitCode = 1;
  })
  .finally(() => {
    closeDatabase();
  });
