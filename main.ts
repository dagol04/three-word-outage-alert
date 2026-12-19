// Three-Word Outage Alert
// A tiny comedy editor in code: it keeps a pool of candidate alerts,
// checks each one against the contest form (exactly three words, then a
// brief parenthetical reason, at most 140 characters), scores the jokes
// with deterministic heuristics, and writes the winner to /output/entry.txt.
// No network, no randomness, no clock: same pool in, same line out, forever.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

type Candidate = {
  alert: string; // the three-word headline
  reason: string; // the parenthetical, without the parentheses
  tags: string[]; // what production pain it touches
};

// The pool. Every headline is exactly three words; every reason tries to
// land a second joke instead of explaining the first one.
const CANDIDATES: Candidate[] = [
  { alert: "Status Page Green", reason: "customers are our monitoring", tags: ["status", "customers", "monitoring"] },
  { alert: "Rollback Also Broken", reason: "the backup was a screenshot", tags: ["rollback", "backup"] },
  { alert: "Friday Deploy Shipped", reason: "weekend has been cancelled", tags: ["deploy", "friday", "oncall"] },
  { alert: "Cache Is Lying", reason: "Redis gaslit the database", tags: ["cache", "database"] },
  { alert: "Pager Won't Stop", reason: "it learned our names", tags: ["pager", "oncall"] },
  { alert: "DNS Did It", reason: "it is always DNS, even now", tags: ["dns"] },
  { alert: "Logs Are Lying", reason: "they say all good, in caps", tags: ["logs", "monitoring"] },
  { alert: "Migration Ate Tables", reason: "it called them legacy", tags: ["database", "migration"] },
  { alert: "Hotfix Needs Hotfix", reason: "its hotfix is on fire", tags: ["deploy", "hotfix"] },
  { alert: "SSL Cert Expired", reason: "the calendar reminder expired too", tags: ["cert", "expiry"] },
  { alert: "Kubernetes Ate Everything", reason: "the pods unionized at midnight", tags: ["kubernetes", "pods"] },
  { alert: "Oncall Is Crying", reason: "the runbook just says pray", tags: ["oncall", "runbook"] },
  { alert: "Database Is Screaming", reason: "we muted alerts, not it", tags: ["database", "alerts"] },
  { alert: "Deploy Ate Prod", reason: "rollback is also hungry", tags: ["deploy", "rollback"] },
  { alert: "Prod Is Down", reason: "staging swore it worked", tags: ["staging", "deploy"] },
  { alert: "Latency Ate Lunch", reason: "p99 is now a lifestyle", tags: ["latency"] },
  { alert: "Uptime Is Fiction", reason: "99.9 percent of the time", tags: ["uptime", "sla"] },
  { alert: "Alerts Are Decorative", reason: "nobody reads them anymore", tags: ["alerts", "monitoring"] },
  { alert: "Incident Channel Open", reason: "popcorn is in the thread", tags: ["incident", "oncall"] },
  { alert: "Queue Is Infinite", reason: "workers went for coffee", tags: ["queue", "workers"] },
];

const MAX_CHARS = 140;

// Words that make an engineer wince in recognition. Specific production
// vocabulary beats generic words like "server" or "error".
const WINCE_WORDS = new Map<string, number>([
  ["status", 3], ["customers", 4], ["monitoring", 4], ["rollback", 4],
  ["backup", 3], ["screenshot", 4], ["friday", 4], ["weekend", 3],
  ["cancelled", 3], ["pager", 4], ["oncall", 4], ["runbook", 4],
  ["staging", 3], ["deploy", 3], ["cache", 3], ["database", 3],
  ["dns", 3], ["kubernetes", 3], ["pods", 3], ["latency", 3],
  ["hotfix", 3], ["migration", 3], ["legacy", 3], ["expired", 2],
  ["green", 2], ["lying", 2], ["screaming", 2], ["crying", 2],
]);

// Cliches the judge has read ten thousand times. Penalised, not banned.
const CLICHES = ["staging swore", "always dns", "works on my machine", "turn it off"];

function render(c: Candidate): string {
  return `${c.alert} (${c.reason})`;
}

// Form gate, mirroring the brief: exactly three words before the
// parenthesis, a non-empty reason inside it, one line, 1..140 chars.
function formOk(line: string): boolean {
  if (line.length < 1 || line.length > MAX_CHARS) return false;
  if (/[\r\n]/.test(line)) return false;
  const m = /^(\S+) (\S+) (\S+) \((.+)\)$/.exec(line);
  if (!m) return false;
  const reason = m[4].trim();
  if (reason.length === 0) return false;
  if (reason.includes("(") || reason.includes(")")) return false;
  return true;
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean);
}

// Deterministic comedy score. Rewards: specific production vocabulary,
// a reason that adds a new image instead of repeating the headline,
// and brevity (a banner has to land at a glance). Punishes cliches
// and reasons that merely restate the alert.
function score(c: Candidate): number {
  const line = render(c);
  const lower = line.toLowerCase();
  let s = 0;

  for (const w of wordsOf(line)) s += WINCE_WORDS.get(w) ?? 0;
  for (const phrase of CLICHES) if (lower.includes(phrase)) s -= 6;

  // Second-joke bonus: reason words that do not appear in the headline
  // mean the parenthesis brought something new to the scene.
  const head = new Set(wordsOf(c.alert));
  const fresh = wordsOf(c.reason).filter((w) => !head.has(w));
  s += Math.min(fresh.length, 6);

  // Twist bonus: an alert that sounds fine ("Green") paired with a
  // reason that reveals disaster is the classic outage-banner shape.
  if (/\b(green|fine|healthy|normal)\b/.test(lower)) s += 5;

  // Brevity: full marks at or under 55 chars, then a gentle slope.
  s += line.length <= 55 ? 6 : Math.max(0, 6 - (line.length - 55) / 10);

  // Tag breadth: touching two kinds of pain reads more universal.
  s += Math.min(c.tags.length, 3) * 1.5;

  return s;
}

function pickWinner(pool: Candidate[]): { line: string; score: number } {
  let best: { line: string; score: number } | null = null;
  for (const c of pool) {
    const line = render(c);
    if (!formOk(line)) continue;
    const sc = score(c);
    // Strictly-greater keeps the earliest candidate on ties, so the
    // result never depends on iteration luck.
    if (best === null || sc > best.score) best = { line, score: sc };
  }
  if (best === null) throw new Error("no candidate passed the form gate");
  return best;
}

// Final self-check against the sealed gate's public shape: UTF-8 text,
// 1..140 characters, not only whitespace, exactly three words up front.
function assertGate(line: string): void {
  const chars = [...line].length;
  if (chars < 1 || chars > MAX_CHARS) throw new Error(`gate: ${chars} chars`);
  if (line.trim().length === 0) throw new Error("gate: only whitespace");
  const beforeParen = line.slice(0, line.indexOf(" (")).trim();
  if (beforeParen.split(/\s+/).length !== 3) throw new Error("gate: not three words");
  if (!formOk(line)) throw new Error("gate: form check failed");
}

function main(): void {
  const ranked = CANDIDATES
    .map((c) => ({ line: render(c), score: score(c) }))
    .filter((r) => formOk(r.line))
    .sort((a, b) => b.score - a.score || a.line.localeCompare(b.line));

  const winner = pickWinner(CANDIDATES);
  assertGate(winner.line);
  if (ranked[0].line !== winner.line) throw new Error("ranking disagrees with picker");

  const outPath = "/output/entry.txt";
  mkdirSync(dirname(outPath), { recursive: true });
  // One line, no trailing newline games: exactly the alert bytes.
  writeFileSync(outPath, winner.line, "utf8");

  console.log(`pool: ${CANDIDATES.length} candidates, ${ranked.length} passed the form gate`);
  for (const r of ranked.slice(0, 5)) {
    console.log(`  ${r.score.toFixed(1).padStart(5)}  ${r.line}`);
  }
  console.log(`${winner.line}  [${winner.line.length} chars, score ${winner.score.toFixed(1)}]`);
}

main();
