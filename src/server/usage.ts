import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface MonthlyUsage {
  month: string; // YYYY-MM
  sakuraRequests: number;
  sakuraQuota: number;
  amivoiceSeconds: number;
  amivoiceQuotaSeconds: number;
}

const USAGE_FILE = path.resolve(process.cwd(), ".usage.json");
const SAKURA_MONTHLY_QUOTA = 3000;
const AMIVOICE_MONTHLY_QUOTA_SEC = 3600; // 60 minutes

function currentMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function loadUsage(): MonthlyUsage {
  const month = currentMonth();
  if (existsSync(USAGE_FILE)) {
    try {
      const parsed = JSON.parse(readFileSync(USAGE_FILE, "utf8")) as Partial<MonthlyUsage>;
      if (parsed.month === month) {
        return {
          month,
          sakuraRequests: Number(parsed.sakuraRequests ?? 0),
          sakuraQuota: SAKURA_MONTHLY_QUOTA,
          amivoiceSeconds: Number(parsed.amivoiceSeconds ?? 0),
          amivoiceQuotaSeconds: AMIVOICE_MONTHLY_QUOTA_SEC,
        };
      }
    } catch {
      // ignore corrupted file
    }
  }
  return {
    month,
    sakuraRequests: 0,
    sakuraQuota: SAKURA_MONTHLY_QUOTA,
    amivoiceSeconds: 0,
    amivoiceQuotaSeconds: AMIVOICE_MONTHLY_QUOTA_SEC,
  };
}

function saveUsage(u: MonthlyUsage): void {
  try {
    writeFileSync(USAGE_FILE, JSON.stringify(u, null, 2), "utf8");
  } catch {
    // non-fatal
  }
}

let state: MonthlyUsage = loadUsage();

function ensureCurrentMonth(): void {
  const m = currentMonth();
  if (state.month !== m) {
    state = {
      month: m,
      sakuraRequests: 0,
      sakuraQuota: SAKURA_MONTHLY_QUOTA,
      amivoiceSeconds: 0,
      amivoiceQuotaSeconds: AMIVOICE_MONTHLY_QUOTA_SEC,
    };
    saveUsage(state);
  }
}

export function getMonthlyUsage(): MonthlyUsage {
  ensureCurrentMonth();
  return { ...state };
}

export function recordSakuraRequest(): MonthlyUsage {
  ensureCurrentMonth();
  state.sakuraRequests += 1;
  saveUsage(state);
  return { ...state };
}

export function recordAmiVoiceSeconds(seconds: number): MonthlyUsage {
  ensureCurrentMonth();
  const add = Math.max(0, Math.round(seconds * 10) / 10);
  state.amivoiceSeconds = Math.round((state.amivoiceSeconds + add) * 10) / 10;
  saveUsage(state);
  return { ...state };
}
