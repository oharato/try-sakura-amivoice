import { Hono, type Context } from "hono";
import { getScenarioById, SCENARIOS } from "../shared/scenarios.js";
import type { TurnHistoryItem, TurnResponse, UsageSummary } from "../shared/types.js";
import {
  buildSimulatedVoiceMetrics,
  recognizeAndAnalyzeWithAmiVoice,
} from "./amivoice.js";
import { logEvent } from "./logger.js";
import { DEFAULT_QUOTA_LIMITS, type RateLimitCheckResult } from "./rate-limit.js";
import {
  getSakuraRequestCount,
  RECOMMENDED_SAKURA_MODELS,
  runSakuraGmTurn,
} from "./sakura-ai.js";

export interface ApiRuntimeAdapter<E extends Record<string, unknown>> {
  runtime: "node" | "cloudflare-workers";
  getKeys(c: Context<{ Bindings: E }>): {
    amivoiceKey: string;
    sakuraKey: string;
    demoPasscode?: string;
  };
  getMonthlyUsage(c: Context<{ Bindings: E }>): Promise<UsageSummary>;
  recordTurnUsage(
    c: Context<{ Bindings: E }>,
    params: { ip: string; amivoiceSeconds: number },
  ): Promise<UsageSummary>;
  checkRateLimit?: (
    c: Context<{ Bindings: E }>,
    params: { ip: string; hasAudio: boolean },
  ) => Promise<RateLimitCheckResult>;
  enforceSameOrigin?: boolean;
  includeLimitsInHealth?: boolean;
}

function getClientIp(req: Request): string {
  return (
    req.headers.get("CF-Connecting-IP") ||
    req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function isSameOriginRequest(req: Request): boolean {
  const url = new URL(req.url);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return true;
  }
  const origin = req.headers.get("Origin");
  if (origin) {
    return origin === url.origin;
  }
  const referer = req.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin === url.origin;
    } catch {
      return false;
    }
  }
  return false;
}

export function createApiApp<E extends Record<string, unknown>>(
  adapter: ApiRuntimeAdapter<E>,
): Hono<{ Bindings: E }> {
  const app = new Hono<{ Bindings: E }>();

  app.get("/api/health", async (c) => {
    const { amivoiceKey, sakuraKey } = adapter.getKeys(c);
    const usage = await adapter.getMonthlyUsage(c);
    return c.json({
      ok: true,
      runtime: adapter.runtime,
      hasAmiVoiceKey: Boolean(amivoiceKey),
      hasSakuraAiKey: Boolean(sakuraKey),
      sakuraRequestCount: getSakuraRequestCount(),
      usage,
      ...(adapter.includeLimitsInHealth
        ? {
            limits: {
              ipDailyMaxTurns: DEFAULT_QUOTA_LIMITS.ipDailyMaxTurns,
              dailySakuraMaxRequests: DEFAULT_QUOTA_LIMITS.dailySakuraMaxRequests,
              dailyAmiVoiceMaxSeconds: DEFAULT_QUOTA_LIMITS.dailyAmiVoiceMaxSeconds,
              maxAudioBytes: DEFAULT_QUOTA_LIMITS.maxAudioBytes,
            },
          }
        : {}),
    });
  });

  app.get("/api/scenarios", (c) => {
    return c.json({ scenarios: SCENARIOS });
  });

  app.get("/api/models", (c) => {
    return c.json({ models: RECOMMENDED_SAKURA_MODELS });
  });

  app.post("/api/turn", async (c) => {
    if (adapter.enforceSameOrigin && !isSameOriginRequest(c.req.raw)) {
      return c.json(
        { error: "不正なオリジンからのリクエストです。ブラウザからアクセスしてください。" },
        403,
      );
    }

    const { amivoiceKey, sakuraKey, demoPasscode } = adapter.getKeys(c);
    const expectedPasscode = demoPasscode?.trim();
    if (expectedPasscode) {
      const provided = c.req.header("X-Demo-Passcode")?.trim();
      if (provided !== expectedPasscode) {
        return c.json({ error: "デモ用パスコードが一致しません。" }, 401);
      }
    }

    if (!sakuraKey) {
      return c.json(
        { error: "SAKURA_AI_KEY が設定されていません。" },
        500,
      );
    }

    try {
      const formData = await c.req.formData();
      const scenarioId = String(formData.get("scenarioId") ?? "");
      const scenario = getScenarioById(scenarioId);
      if (!scenario) {
        return c.json({ error: `Unknown scenarioId: ${scenarioId}` }, 400);
      }

      const audioEntry = formData.get("audio");
      const hasAudio = Boolean(
        audioEntry && audioEntry instanceof File && audioEntry.size > 0,
      );
      if (
        hasAudio &&
        audioEntry instanceof File &&
        audioEntry.size > DEFAULT_QUOTA_LIMITS.maxAudioBytes
      ) {
        return c.json(
          {
            error: `音声ファイルが大きすぎます（上限 ${Math.round(DEFAULT_QUOTA_LIMITS.maxAudioBytes / 1024)}KB / 約25秒）。もう少し短く話してください。`,
          },
          413,
        );
      }

      const clientIp = getClientIp(c.req.raw);
      if (adapter.checkRateLimit) {
        const rateCheck = await adapter.checkRateLimit(c, { ip: clientIp, hasAudio });
        if (!rateCheck.allowed) {
          logEvent("turn.rate_limited", {
            runtime: adapter.runtime,
            scenarioId: scenario.id,
            hasAudio,
            ipTurnsUsed: rateCheck.ipTurnsUsed,
            dailySakuraUsed: rateCheck.dailySakuraUsed,
            dailyAmiVoiceSecUsed: rateCheck.dailyAmiVoiceSecUsed,
          });
          return c.json({ error: rateCheck.reason }, 429);
        }
      }

      const turn = Math.max(
        1,
        Math.min(scenario.maxTurns, Number(formData.get("turn") ?? 1)),
      );
      const trustBefore = Number(formData.get("trust") ?? scenario.initialTrust);
      const alertBefore = Number(formData.get("alert") ?? scenario.initialAlert);
      const model = String(formData.get("model") || "gpt-oss-120b");
      const useProfileWords =
        String(formData.get("useProfileWords") ?? "true") !== "false";
      const amivoiceMode = String(
        formData.get("amivoiceMode") ?? "async-sentiment",
      ) as "sync" | "async-sentiment";
      const historyRaw = String(formData.get("history") ?? "[]");
      const history = (JSON.parse(historyRaw) as TurnHistoryItem[]).slice(-6);

      const textOverride = String(formData.get("textOverride") ?? "")
        .trim()
        .slice(0, DEFAULT_QUOTA_LIMITS.maxTextChars);
      const simulatedPreset = String(
        formData.get("simulatedPreset") ?? "calm",
      ) as "calm" | "nervous" | "aggressive";

      let transcript = "";
      let voice;
      let recordedAmiVoiceSec = 0;

      if (hasAudio && audioEntry instanceof File) {
        if (!amivoiceKey) {
          return c.json(
            { error: "AMIVOICE_KEY が設定されていません。" },
            500,
          );
        }
        const arrayBuf = await audioEntry.arrayBuffer();
        const recognized = await recognizeAndAnalyzeWithAmiVoice({
          audioBuffer: new Uint8Array(arrayBuf),
          filename: audioEntry.name || "utterance.wav",
          mimeType: audioEntry.type || "audio/wav",
          apiKey: amivoiceKey,
          profileWords: scenario.profileWords,
          useProfileWords,
          mode: amivoiceMode,
        });
        transcript = recognized.transcript;
        voice = recognized.voice;
        recordedAmiVoiceSec = recognized.voice.durationSec;
      } else if (textOverride) {
        transcript = textOverride;
        voice = buildSimulatedVoiceMetrics(textOverride, simulatedPreset);
      } else {
        return c.json(
          { error: "音声ファイルまたはテキスト入力が必要です。" },
          400,
        );
      }

      if (!transcript) {
        return c.json(
          {
            error:
              "音声から言葉を認識できませんでした。マイクに近づいて、もう少しはっきり話してみてください。",
          },
          422,
        );
      }

      const gmRes = await runSakuraGmTurn({
        apiKey: sakuraKey,
        model,
        scenario,
        turn,
        trustBefore,
        alertBefore,
        history,
        playerText: transcript,
        voice,
      });

      const usage = await adapter.recordTurnUsage(c, {
        ip: clientIp,
        amivoiceSeconds: recordedAmiVoiceSec,
      });

      logEvent("turn.completed", {
        runtime: adapter.runtime,
        scenarioId: scenario.id,
        turn,
        amivoiceMode,
        amivoiceSource: voice.source,
        amivoiceLatencyMs: voice.amivoiceLatencyMs,
        rawParamCount: Object.keys(voice.rawParameters).length,
        sakuraModel: model,
        sakuraLatencyMs: gmRes.latencyMs,
        trustAfter: gmRes.trustAfter,
        alertAfter: gmRes.alertAfter,
        verdict: gmRes.gm.verdict,
      });

      const payload: TurnResponse = {
        turn,
        transcript,
        voice,
        gm: gmRes.gm,
        trustAfter: gmRes.trustAfter,
        alertAfter: gmRes.alertAfter,
        modelUsed: model,
        sakuraLatencyMs: gmRes.latencyMs,
        sakuraRequestCount: gmRes.requestCount,
        usage,
      };

      return c.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[/api/turn error]", message);
      return c.json({ error: message }, 500);
    }
  });

  return app;
}
