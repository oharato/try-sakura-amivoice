import "dotenv/config";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";
import { getScenarioById, SCENARIOS } from "../shared/scenarios.js";
import type { TurnHistoryItem, TurnResponse } from "../shared/types.js";
import {
  buildSimulatedVoiceMetrics,
  recognizeAndAnalyzeWithAmiVoice,
} from "./amivoice.js";
import {
  getSakuraRequestCount,
  RECOMMENDED_SAKURA_MODELS,
  runSakuraGmTurn,
} from "./sakura-ai.js";
import {
  getMonthlyUsage,
  recordAmiVoiceSeconds,
  recordSakuraRequest,
} from "./usage.js";
import { logEvent } from "./logger.js";

const app = new Hono();

app.use("/api/*", cors());

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    hasAmiVoiceKey: Boolean(process.env["AMIVOICE_KEY"]),
    hasSakuraAiKey: Boolean(process.env["SAKURA_AI_KEY"]),
    sakuraRequestCount: getSakuraRequestCount(),
    usage: getMonthlyUsage(),
  });
});

app.get("/api/scenarios", (c) => {
  return c.json({ scenarios: SCENARIOS });
});

app.get("/api/models", (c) => {
  return c.json({ models: RECOMMENDED_SAKURA_MODELS });
});

app.post("/api/turn", async (c) => {
  const amivoiceKey = process.env["AMIVOICE_KEY"] ?? "";
  const sakuraKey = process.env["SAKURA_AI_KEY"] ?? "";

  if (!sakuraKey) {
    return c.json(
      { error: ".env に SAKURA_AI_KEY が設定されていません。" },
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

    const turn = Math.max(1, Number(formData.get("turn") ?? 1));
    const trustBefore = Number(formData.get("trust") ?? scenario.initialTrust);
    const alertBefore = Number(formData.get("alert") ?? scenario.initialAlert);
    const model = String(formData.get("model") || "gpt-oss-120b");
    const useProfileWords = String(formData.get("useProfileWords") ?? "true") !== "false";
    const amivoiceMode = String(formData.get("amivoiceMode") ?? "async-sentiment") as
      | "sync"
      | "async-sentiment";
    const historyRaw = String(formData.get("history") ?? "[]");
    const history = JSON.parse(historyRaw) as TurnHistoryItem[];

    const textOverride = String(formData.get("textOverride") ?? "").trim();
    const simulatedPreset = String(formData.get("simulatedPreset") ?? "calm") as
      | "calm"
      | "nervous"
      | "aggressive";
    const audioEntry = formData.get("audio");

    let transcript = "";
    let voice;

    if (audioEntry && audioEntry instanceof File && audioEntry.size > 0) {
      if (!amivoiceKey) {
        return c.json(
          { error: ".env に AMIVOICE_KEY が設定されていません。" },
          500,
        );
      }
      const arrayBuf = await audioEntry.arrayBuffer();
      const audioBuffer = Buffer.from(arrayBuf);
      const recognized = await recognizeAndAnalyzeWithAmiVoice({
        audioBuffer,
        filename: audioEntry.name || "utterance.wav",
        mimeType: audioEntry.type || "audio/wav",
        apiKey: amivoiceKey,
        profileWords: scenario.profileWords,
        useProfileWords,
        mode: amivoiceMode,
      });
      transcript = recognized.transcript;
      voice = recognized.voice;
      recordAmiVoiceSeconds(recognized.voice.durationSec);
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
    logEvent("turn.completed", {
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

    const usage = recordSakuraRequest();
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

// Serve built client if present
const clientDist = path.resolve(process.cwd(), "dist/client");
if (existsSync(clientDist)) {
  app.use("/*", serveStatic({ root: "./dist/client" }));
}

const port = Number(process.env["PORT"] ?? 3001);
const httpFallbackPort = Number(process.env["HTTP_PORT"] ?? 3002);
const hostname = process.env["HOST"] ?? "0.0.0.0";

const certPath = path.resolve(process.cwd(), ".certs/cert.pem");
const keyPath = path.resolve(process.cwd(), ".certs/key.pem");
if (existsSync(certPath) && existsSync(keyPath)) {
  serve({
    fetch: app.fetch,
    createServer: createHttpsServer,
    serverOptions: {
      cert: readFileSync(certPath),
      key: readFileSync(keyPath),
    },
    hostname,
    port,
  });
  console.log(
    `VOICE VERDICT HTTPS server listening on https://${hostname}:${port}`,
  );
  serve({ fetch: app.fetch, hostname, port: httpFallbackPort });
  console.log(
    `VOICE VERDICT HTTP server listening on http://${hostname}:${httpFallbackPort}`,
  );
} else {
  serve({ fetch: app.fetch, hostname, port });
  console.log(
    `VOICE VERDICT HTTP server listening on http://${hostname}:${port}`,
  );
}
