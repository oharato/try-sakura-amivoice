import type { UsageSummary } from "../shared/types.js";

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface QuotaLimits {
  ipDailyMaxTurns: number;
  dailySakuraMaxRequests: number;
  dailyAmiVoiceMaxSeconds: number;
  monthlySakuraHardCap: number;
  monthlyAmiVoiceHardCapSec: number;
  maxAudioBytes: number;
  maxTextChars: number;
}

export const DEFAULT_QUOTA_LIMITS: QuotaLimits = {
  // 1 IP あたり 1 日 12 ターン（約 3 ゲーム分）
  ipDailyMaxTurns: 12,
  // 全体 1 日上限（Sakura AI Engine 80 req / AmiVoice 300 秒 = 5 分）
  dailySakuraMaxRequests: 80,
  dailyAmiVoiceMaxSeconds: 300,
  // 月間ハード上限（無料枠 3,000 req / 3,600 秒の手前で確実に停止）
  monthlySakuraHardCap: 2500,
  monthlyAmiVoiceHardCapSec: 3000,
  // 1 発話あたりの音声サイズ上限（16kHz 16-bit mono PCM WAV で約 25 秒）
  maxAudioBytes: 800 * 1024,
  // テキスト直接入力の上限文字数
  maxTextChars: 400,
};

const SAKURA_MONTHLY_QUOTA = 3000;
const AMIVOICE_MONTHLY_QUOTA_SEC = 3600;

interface CounterRecord {
  sakuraRequests: number;
  amivoiceSeconds: number;
}

// KV 未接続時のフォールバック用インメモリストア
const memoryStore = new Map<string, string>();

async function kvGet(kv: KvLike | undefined, key: string): Promise<string | null> {
  if (kv) {
    return kv.get(key);
  }
  return memoryStore.get(key) ?? null;
}

async function kvPut(
  kv: KvLike | undefined,
  key: string,
  value: string,
  expirationTtl: number,
): Promise<void> {
  if (kv) {
    await kv.put(key, value, { expirationTtl });
  } else {
    memoryStore.set(key, value);
  }
}

function getJstParts(now = new Date()): { month: string; day: string } {
  // 日本時間 (UTC+9) ベースで日次・月次キーを切る
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jst.getUTCDate()).padStart(2, "0");
  return { month: `${y}-${m}`, day: `${y}-${m}-${d}` };
}

async function readCounter(kv: KvLike | undefined, key: string): Promise<CounterRecord> {
  const raw = await kvGet(kv, key);
  if (!raw) return { sakuraRequests: 0, amivoiceSeconds: 0 };
  try {
    const parsed = JSON.parse(raw) as Partial<CounterRecord>;
    return {
      sakuraRequests: Number(parsed.sakuraRequests ?? 0),
      amivoiceSeconds: Number(parsed.amivoiceSeconds ?? 0),
    };
  } catch {
    return { sakuraRequests: 0, amivoiceSeconds: 0 };
  }
}

export async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(`voice-verdict:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getWorkerMonthlyUsage(kv: KvLike | undefined): Promise<UsageSummary> {
  const { month } = getJstParts();
  const rec = await readCounter(kv, `month:${month}`);
  return {
    month,
    sakuraRequests: rec.sakuraRequests,
    sakuraQuota: SAKURA_MONTHLY_QUOTA,
    amivoiceSeconds: rec.amivoiceSeconds,
    amivoiceQuotaSeconds: AMIVOICE_MONTHLY_QUOTA_SEC,
  };
}

export interface RateLimitCheckResult {
  allowed: boolean;
  status?: 429;
  reason?: string;
  ipTurnsUsed: number;
  ipTurnsRemaining: number;
  dailySakuraUsed: number;
  dailyAmiVoiceSecUsed: number;
}

export async function checkRateLimits(params: {
  kv: KvLike | undefined;
  ip: string;
  hasAudio: boolean;
  limits?: QuotaLimits;
}): Promise<RateLimitCheckResult> {
  const limits = params.limits ?? DEFAULT_QUOTA_LIMITS;
  const { month, day } = getJstParts();
  const ipKey = `ip:${day}:${await hashIp(params.ip)}`;

  const [ipRaw, dayRec, monthRec] = await Promise.all([
    kvGet(params.kv, ipKey),
    readCounter(params.kv, `day:${day}`),
    readCounter(params.kv, `month:${month}`),
  ]);

  const ipTurnsUsed = Number(ipRaw ?? 0);
  const ipTurnsRemaining = Math.max(0, limits.ipDailyMaxTurns - ipTurnsUsed);

  if (ipTurnsUsed >= limits.ipDailyMaxTurns) {
    return {
      allowed: false,
      status: 429,
      reason: `本日の体験上限（1人あたり ${limits.ipDailyMaxTurns} ターン / 約3ゲーム分）に達しました。明日0時（JST）にリセットされます。`,
      ipTurnsUsed,
      ipTurnsRemaining: 0,
      dailySakuraUsed: dayRec.sakuraRequests,
      dailyAmiVoiceSecUsed: dayRec.amivoiceSeconds,
    };
  }

  if (monthRec.sakuraRequests >= limits.monthlySakuraHardCap) {
    return {
      allowed: false,
      status: 429,
      reason: `今月の公開デモ枠（Sakura AI Engine ${limits.monthlySakuraHardCap} req）の上限に達しました。翌月1日にリセットされます。`,
      ipTurnsUsed,
      ipTurnsRemaining,
      dailySakuraUsed: dayRec.sakuraRequests,
      dailyAmiVoiceSecUsed: dayRec.amivoiceSeconds,
    };
  }

  if (dayRec.sakuraRequests >= limits.dailySakuraMaxRequests) {
    return {
      allowed: false,
      status: 429,
      reason: `本日の公開デモ全体上限（${limits.dailySakuraMaxRequests} ターン/日）に達しました。明日0時（JST）にリセットされます。`,
      ipTurnsUsed,
      ipTurnsRemaining,
      dailySakuraUsed: dayRec.sakuraRequests,
      dailyAmiVoiceSecUsed: dayRec.amivoiceSeconds,
    };
  }

  if (params.hasAudio) {
    if (monthRec.amivoiceSeconds >= limits.monthlyAmiVoiceHardCapSec) {
      return {
        allowed: false,
        status: 429,
        reason: `今月の音声認識デモ枠（AmiVoice ${Math.round(limits.monthlyAmiVoiceHardCapSec / 60)} 分）の上限に達しました。テキスト直接入力モードはお試しいただけます。`,
        ipTurnsUsed,
        ipTurnsRemaining,
        dailySakuraUsed: dayRec.sakuraRequests,
        dailyAmiVoiceSecUsed: dayRec.amivoiceSeconds,
      };
    }

    if (dayRec.amivoiceSeconds >= limits.dailyAmiVoiceMaxSeconds) {
      return {
        allowed: false,
        status: 429,
        reason: `本日の音声認識デモ枠（AmiVoice ${Math.round(limits.dailyAmiVoiceMaxSeconds / 60)} 分/日）の上限に達しました。明日0時（JST）にリセットされます。テキスト直接入力モードはお試しいただけます。`,
        ipTurnsUsed,
        ipTurnsRemaining,
        dailySakuraUsed: dayRec.sakuraRequests,
        dailyAmiVoiceSecUsed: dayRec.amivoiceSeconds,
      };
    }
  }

  return {
    allowed: true,
    ipTurnsUsed,
    ipTurnsRemaining,
    dailySakuraUsed: dayRec.sakuraRequests,
    dailyAmiVoiceSecUsed: dayRec.amivoiceSeconds,
  };
}

export async function recordTurnUsage(params: {
  kv: KvLike | undefined;
  ip: string;
  amivoiceSeconds: number;
}): Promise<UsageSummary> {
  const { month, day } = getJstParts();
  const ipKey = `ip:${day}:${await hashIp(params.ip)}`;
  const dayKey = `day:${day}`;
  const monthKey = `month:${month}`;

  const [ipRaw, dayRec, monthRec] = await Promise.all([
    kvGet(params.kv, ipKey),
    readCounter(params.kv, dayKey),
    readCounter(params.kv, monthKey),
  ]);

  const addSec = Math.max(0, Math.round(params.amivoiceSeconds * 10) / 10);
  const nextIp = Number(ipRaw ?? 0) + 1;
  const nextDay: CounterRecord = {
    sakuraRequests: dayRec.sakuraRequests + 1,
    amivoiceSeconds: Math.round((dayRec.amivoiceSeconds + addSec) * 10) / 10,
  };
  const nextMonth: CounterRecord = {
    sakuraRequests: monthRec.sakuraRequests + 1,
    amivoiceSeconds: Math.round((monthRec.amivoiceSeconds + addSec) * 10) / 10,
  };

  await Promise.all([
    kvPut(params.kv, ipKey, String(nextIp), 60 * 60 * 48),
    kvPut(params.kv, dayKey, JSON.stringify(nextDay), 60 * 60 * 48),
    kvPut(params.kv, monthKey, JSON.stringify(nextMonth), 60 * 60 * 24 * 45),
  ]);

  return {
    month,
    sakuraRequests: nextMonth.sakuraRequests,
    sakuraQuota: SAKURA_MONTHLY_QUOTA,
    amivoiceSeconds: nextMonth.amivoiceSeconds,
    amivoiceQuotaSeconds: AMIVOICE_MONTHLY_QUOTA_SEC,
  };
}
