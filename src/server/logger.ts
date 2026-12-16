import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const LOGS_DIR = path.resolve(process.cwd(), "logs");

function todayStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function logEvent(event: string, data: Record<string, unknown> = {}): void {
  const entry = {
    ts: new Date().toISOString(),
    event,
    ...data,
  };
  const line = JSON.stringify(entry);
  console.log(line);
  try {
    mkdirSync(LOGS_DIR, { recursive: true });
    appendFileSync(
      path.join(LOGS_DIR, `voice-verdict-${todayStamp()}.jsonl`),
      `${line}\n`,
      "utf8",
    );
  } catch {
    // non-fatal
  }
}
