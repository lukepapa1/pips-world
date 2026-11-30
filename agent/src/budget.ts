import type { BudgetView } from "@pips/shared";
import { ownerDate } from "./clock.js";
import { addLedger, readLedger } from "./db.js";
import { runtimeConfig } from "./runtimeConfig.js";

export type { BudgetView };

export function money(value: number): string {
  const cents = Math.round(value * 100);
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function cents(value: number): number {
  return Math.round(value * 100);
}

export function budgetMonth(now = new Date()): string {
  return ownerDate(now).slice(0, 7);
}

export function ledgerView(now = new Date()): BudgetView {
  const month = budgetMonth(now);
  const budget = runtimeConfig().monthlyBudget;
  const row = readLedger(month);
  const approved = cents(row.approved) / 100;
  const spent = cents(row.spent) / 100;
  const remaining = Math.max(0, cents(budget) - cents(approved)) / 100;
  return { month, budget, approved, spent, remaining };
}

export function overBudget(cost: number, now = new Date()): boolean {
  if (cents(cost) <= 0) return false;
  return cents(cost) > cents(ledgerView(now).remaining);
}

export function commitApproved(month: string, amount: number): void {
  addLedger(month || budgetMonth(), "approved", cents(amount) / 100);
}

export function commitSpent(month: string, amount: number): void {
  addLedger(month || budgetMonth(), "spent", cents(amount) / 100);
}

export function budgetBrief(now = new Date()): string {
  const row = ledgerView(now);
  return `Purchase budget for ${row.month}: ${money(row.budget)} set aside, ${money(row.approved)} approved, ${money(row.spent)} spent, ${money(row.remaining)} remaining. You cannot pay. The owner buys anything that costs money.`;
}
