export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export type ContextSection = {
  title: string;
  body: string;
};

function blank(body: string): boolean {
  const text = body.trim();
  return text === "" || text === "(empty)" || text === "None yet." || text === "none";
}

function clip(text: string, tokens: number): string {
  const max = Math.max(80, tokens * 4);
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}

export function joinSections(sections: ContextSection[], tokenBudget: number): string {
  const kept: string[] = [];
  let used = 0;
  for (const section of sections) {
    if (blank(section.body)) continue;
    const room = tokenBudget - used;
    if (room < 40 && kept.length > 0) break;
    const body = clip(section.body.trim(), Math.max(40, room - estimateTokens(section.title)));
    const block = section.title ? `${section.title}\n${body}` : body;
    kept.push(block);
    used += estimateTokens(block);
  }
  return kept.join("\n\n");
}

export function clipDiary(entries: string[], limit: number): string {
  return entries
    .slice(-limit)
    .map((entry) => entry.replace(/\s+/g, " ").trim().slice(0, 280))
    .filter(Boolean)
    .join("\n\n");
}
