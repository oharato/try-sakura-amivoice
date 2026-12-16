import type { ProfileWord, VoiceMetrics } from "../shared/types.js";
import { logEvent } from "./logger.js";

const AMIVOICE_SYNC_URL = "https://acp-api.amivoice.com/v1/recognize";
const AMIVOICE_ASYNC_V2_URL = "https://acp-api-async.amivoice.com/v2/recognitions";

interface AmiVoiceToken {
  written?: string;
  spoken?: string;
  starttime?: number;
  endtime?: number;
  confidence?: number;
}

interface AmiVoiceResultItem {
  text?: string;
  tokens?: AmiVoiceToken[];
  starttime?: number;
  endtime?: number;
}

interface AmiVoiceResponse {
  sessionid?: string;
  utteranceid?: string;
  status?: string;
  code?: string;
  message?: string;
  text?: string;
  results?: AmiVoiceResultItem[];
  segments?: Array<{ results?: AmiVoiceResultItem[] }>;
  sentiment_analysis?: {
    segments?: Array<Record<string, unknown>>;
  };
}

const KNOWN_SENTIMENT_KEYS = [
  "energy",
  "content",
  "upset",
  "aggression",
  "stress",
  "uncertainty",
  "excitement",
  "concentration",
  "emo_cog",
  "hesitation",
  "brain_power",
  "embarrassment",
  "intensive_thinking",
  "imagination_activity",
  "extreme_emotion",
  "passionate",
  "atmosphere",
  "anticipation",
  "dissatisfaction",
  "confidence",
] as const;

const JAPANESE_FILLER_REGEX =
  /(?:えーっと|えっと|えーと|えー|あのー|あのう|あの|うーん|うーんと|まあ|そのー|なんか)/g;

function clamp(n: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function buildDParam(
  profileWords: ProfileWord[],
  useProfileWords: boolean,
  includeSentiment: boolean,
): string {
  const parts = ["grammarFileNames=-a-general", "keepFillerToken=1"];
  if (includeSentiment) {
    parts.push("sentimentAnalysis=True");
  }
  if (useProfileWords && profileWords.length > 0) {
    const encoded = profileWords
      .map((w) => `${w.written} ${w.spoken}`)
      .join("|");
    parts.push(`profileWords=${encodeURIComponent(encoded)}`);
  }
  return parts.join(" ");
}

/**
 * Analyze 16-bit PCM WAV buffer directly for acoustic energy, dynamic range, and pause ratio.
 */
function analyzeWavAcoustics(wavBytes: Uint8Array): {
  rmsEnergy: number;
  dynamicRange: number;
  silenceRatio: number;
  durationSec: number;
} {
  const headerSize = 44;
  if (wavBytes.byteLength <= headerSize + 320) {
    return { rmsEnergy: 50, dynamicRange: 40, silenceRatio: 0.2, durationSec: 1 };
  }
  const view = new DataView(
    wavBytes.buffer,
    wavBytes.byteOffset,
    wavBytes.byteLength,
  );
  const sampleCount = Math.floor((wavBytes.byteLength - headerSize) / 2);
  const sampleRate = view.getUint32(24, true) || 16000;
  const durationSec = Math.max(0.5, Math.round((sampleCount / sampleRate) * 10) / 10);

  const frameSize = Math.max(160, Math.floor(sampleRate * 0.05)); // 50ms frames
  const frameRms: number[] = [];
  let silentFrames = 0;

  for (let i = 0; i + frameSize <= sampleCount; i += frameSize) {
    let sumSq = 0;
    for (let j = 0; j < frameSize; j++) {
      const s = view.getInt16(headerSize + (i + j) * 2, true) / 32768;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / frameSize);
    frameRms.push(rms);
    if (rms < 0.015) silentFrames++;
  }

  if (frameRms.length === 0) {
    return { rmsEnergy: 50, dynamicRange: 40, silenceRatio: 0.2, durationSec };
  }

  const activeFrames = frameRms.filter((r) => r >= 0.015);
  const meanActive =
    activeFrames.length > 0
      ? activeFrames.reduce((a, b) => a + b, 0) / activeFrames.length
      : 0.02;

  const variance =
    activeFrames.length > 1
      ? activeFrames.reduce((acc, r) => acc + (r - meanActive) ** 2, 0) /
        activeFrames.length
      : 0;
  const stdDev = Math.sqrt(variance);

  // Typical speech active RMS is ~0.03 (quiet) to ~0.22 (loud/intense)
  const rmsEnergy = clamp(((meanActive - 0.02) / 0.18) * 100, 15, 98);
  const dynamicRange = clamp((stdDev / Math.max(0.02, meanActive)) * 95, 15, 95);
  const silenceRatio = silentFrames / frameRms.length;

  return { rmsEnergy, dynamicRange, silenceRatio, durationSec };
}

function extractTokens(data: AmiVoiceResponse): AmiVoiceToken[] {
  const tokens: AmiVoiceToken[] = [];
  for (const r of data.results ?? []) {
    for (const t of r.tokens ?? []) tokens.push(t);
  }
  for (const seg of data.segments ?? []) {
    for (const r of seg.results ?? []) {
      for (const t of r.tokens ?? []) tokens.push(t);
    }
  }
  return tokens;
}

function extractRawSentiment(
  sa: AmiVoiceResponse["sentiment_analysis"],
): { raw: Record<string, number>; segmentCount: number } {
  const segments = sa?.segments;
  if (!Array.isArray(segments) || segments.length === 0) {
    return { raw: {}, segmentCount: 0 };
  }
  const sums: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const seg of segments) {
    for (const key of KNOWN_SENTIMENT_KEYS) {
      const val = seg[key];
      if (typeof val === "number" && Number.isFinite(val)) {
        sums[key] = (sums[key] ?? 0) + val;
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }
    const params = seg["parameters"];
    if (params && typeof params === "object" && !Array.isArray(params)) {
      for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
        if (typeof v === "number" && Number.isFinite(v)) {
          sums[k] = (sums[k] ?? 0) + v;
          counts[k] = (counts[k] ?? 0) + 1;
        }
      }
    }
  }
  const raw: Record<string, number> = {};
  for (const [k, sum] of Object.entries(sums)) {
    const c = counts[k] ?? 1;
    raw[k] = Math.round((sum / c) * 10) / 10;
  }
  return { raw, segmentCount: segments.length };
}

function avgKeys(raw: Record<string, number>, keys: string[], fallback = 45): number {
  const vals = keys
    .map((k) => raw[k])
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (vals.length === 0) return fallback;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  return mean > 100 ? clamp(mean / 10) : clamp(mean);
}

function summarizeVoice(metrics: {
  power: number;
  composure: number;
  tremor: number;
  volatility: number;
  fillerCount: number;
}): string {
  const notes: string[] = [];
  if (metrics.tremor >= 60) {
    notes.push(`発話動揺指数が基準値超過（${metrics.tremor}）`);
  } else if (metrics.tremor <= 35) {
    notes.push(`動揺指数は低水準で安定（${metrics.tremor}）`);
  }
  if (metrics.composure >= 60) {
    notes.push(`発話安定度・確信度ともに良好（${metrics.composure}）`);
  }
  if (metrics.power >= 65) {
    notes.push(`声圧・出力レベル高（${metrics.power}）`);
  } else if (metrics.power <= 35) {
    notes.push(`声圧レベル低調（${metrics.power}）`);
  }
  if (metrics.volatility >= 65) {
    notes.push(`抑揚変動幅が過大（${metrics.volatility}）`);
  }
  if (metrics.fillerCount >= 2) {
    notes.push(`非流暢性要素（言い淀み）${metrics.fillerCount}箇所`);
  }
  return notes.length > 0 ? notes.join(" / ") : "特記すべき音声異常なし（標準範囲内）";
}

function extractFillersAndCleanText(rawText: string): {
  cleanText: string;
  fillers: string[];
} {
  const fillers: string[] = [];
  const percentMatches = rawText.match(/%([^%]+)%/g);
  if (percentMatches) {
    for (const m of percentMatches) {
      fillers.push(m.replaceAll("%", ""));
    }
  }
  const withoutPercent = rawText.replace(/%([^%]+)%/g, "$1");
  if (fillers.length === 0) {
    const regexMatches = withoutPercent.match(JAPANESE_FILLER_REGEX);
    if (regexMatches) fillers.push(...regexMatches);
  }
  return { cleanText: withoutPercent.trim(), fillers };
}

function buildVoiceFromResponse(params: {
  data: AmiVoiceResponse;
  audioBuffer: Uint8Array;
  latencyMs: number;
  sessionId?: string;
}): { transcript: string; voice: VoiceMetrics } {
  const rawText =
    params.data.text ??
    params.data.results?.map((r) => r.text ?? "").join("") ??
    "";
  const { cleanText, fillers } = extractFillersAndCleanText(rawText);
  const tokens = extractTokens(params.data);
  const acoustics = analyzeWavAcoustics(params.audioBuffer);

  // Average token confidence from AmiVoice (0..1)
  const confidences = tokens
    .map((t) => t.confidence)
    .filter((c): c is number => typeof c === "number" && Number.isFinite(c));
  const avgConfidence =
    confidences.length > 0
      ? confidences.reduce((a, b) => a + b, 0) / confidences.length
      : 0.85;

  // Count mid-utterance hesitations (gaps >= 350ms between consecutive tokens)
  let hesitationPauses = 0;
  for (let i = 1; i < tokens.length; i++) {
    const prevEnd = tokens[i - 1]?.endtime;
    const currStart = tokens[i]?.starttime;
    if (
      typeof prevEnd === "number" &&
      typeof currStart === "number" &&
      currStart - prevEnd >= 350
    ) {
      hesitationPauses++;
    }
  }

  const charsPerSec =
    acoustics.durationSec > 0
      ? Math.round((cleanText.length / acoustics.durationSec) * 10) / 10
      : 0;

  const { raw, segmentCount } = extractRawSentiment(params.data.sentiment_analysis);
  const hasSentiment = Object.keys(raw).length > 0;

  let power: number;
  let composure: number;
  let tremor: number;
  let volatility: number;
  let rawParameters: Record<string, number>;

  if (hasSentiment) {
    power = avgKeys(raw, ["energy", "passionate", "aggression"], 50);
    composure = avgKeys(
      raw,
      ["confidence", "concentration", "brain_power", "emo_cog"],
      50,
    );
    tremor = clamp(
      avgKeys(
        raw,
        ["stress", "hesitation", "uncertainty", "embarrassment", "upset"],
        45,
      ) +
        fillers.length * 6,
    );
    volatility = avgKeys(
      raw,
      ["excitement", "extreme_emotion", "dissatisfaction"],
      45,
    );
    rawParameters = raw;
  } else {
    // Hybrid AmiVoice token confidence + filler + pause + WAV acoustic telemetry
    power = clamp(acoustics.rmsEnergy * 0.75 + Math.min(25, charsPerSec * 3.2));
    tremor = clamp(
      (1 - avgConfidence) * 90 +
        fillers.length * 14 +
        hesitationPauses * 10 +
        acoustics.silenceRatio * 28,
    );
    composure = clamp(
      avgConfidence * 72 +
        (100 - acoustics.dynamicRange) * 0.25 -
        fillers.length * 9 -
        hesitationPauses * 6,
    );
    volatility = clamp(
      acoustics.dynamicRange * 0.7 +
        (charsPerSec > 8 ? 18 : 0) +
        (cleanText.includes("！") ? 14 : 0),
    );
    rawParameters = {
      energy: acoustics.rmsEnergy,
      confidence: Math.round(avgConfidence * 100),
      hesitation: clamp(fillers.length * 22 + hesitationPauses * 18),
      excitement: acoustics.dynamicRange,
      stress: tremor,
    };
  }

  return {
    transcript: cleanText,
    voice: {
      power,
      composure,
      tremor,
      volatility,
      fillerCount: fillers.length,
      fillers,
      durationSec: acoustics.durationSec,
      charsPerSec,
      segmentCount,
      rawParameters,
      source: hasSentiment ? "amivoice-sentiment" : "amivoice-text-only",
      voiceSummary: summarizeVoice({
        power,
        composure,
        tremor,
        volatility,
        fillerCount: fillers.length,
      }),
      amivoiceLatencyMs: params.latencyMs,
      amivoiceSessionId: params.sessionId ?? params.data.utteranceid,
    },
  };
}

async function recognizeSync(params: {
  audioBuffer: Uint8Array;
  filename: string;
  mimeType: string;
  apiKey: string;
  profileWords: ProfileWord[];
  useProfileWords: boolean;
}): Promise<{ transcript: string; voice: VoiceMetrics }> {
  const startedAt = Date.now();
  const form = new FormData();
  form.append("u", params.apiKey);
  form.append("d", buildDParam(params.profileWords, params.useProfileWords, false));
  form.append(
    "a",
    new Blob([new Uint8Array(params.audioBuffer)], {
      type: params.mimeType || "audio/wav",
    }),
    params.filename || "utterance.wav",
  );

  const res = await fetch(AMIVOICE_SYNC_URL, { method: "POST", body: form });
  if (!res.ok) {
    throw new Error(`AmiVoice sync failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as AmiVoiceResponse;
  return buildVoiceFromResponse({
    data,
    audioBuffer: params.audioBuffer,
    latencyMs: Date.now() - startedAt,
  });
}

export async function recognizeAndAnalyzeWithAmiVoice(params: {
  audioBuffer: Uint8Array;
  filename: string;
  mimeType: string;
  apiKey: string;
  profileWords: ProfileWord[];
  useProfileWords: boolean;
  mode?: "sync" | "async-sentiment";
}): Promise<{ transcript: string; voice: VoiceMetrics }> {
  const mode = params.mode ?? "async-sentiment";
  if (mode === "sync") {
    return recognizeSync(params);
  }

  // AmiVoice Async HTTP API v2 (v1 is scheduled for deprecation on 2026-12-31)
  const startedAt = Date.now();
  const form = new FormData();
  form.append("u", params.apiKey);
  form.append("d", buildDParam(params.profileWords, params.useProfileWords, true));
  form.append(
    "a",
    new Blob([new Uint8Array(params.audioBuffer)], {
      type: params.mimeType || "audio/wav",
    }),
    params.filename || "utterance.wav",
  );

  try {
    logEvent("amivoice.v2.submit_start", {
      bytes: params.audioBuffer.byteLength,
      useProfileWords: params.useProfileWords,
    });
    const submitRes = await fetch(AMIVOICE_ASYNC_V2_URL, {
      method: "POST",
      body: form,
    });
    if (submitRes.ok) {
      const submitJson = (await submitRes.json()) as AmiVoiceResponse;
      logEvent("amivoice.v2.submit_ok", {
        elapsedMs: Date.now() - startedAt,
        sessionid: submitJson.sessionid,
        code: submitJson.code,
        status: submitJson.status,
        hasSentiment: Boolean(submitJson.sentiment_analysis?.segments?.length),
      });

      // In v2, non-speech audio is rejected immediately at submission (no sessionid, code="o")
      if (!submitJson.sessionid && submitJson.code === "o") {
        return buildVoiceFromResponse({
          data: submitJson,
          audioBuffer: params.audioBuffer,
          latencyMs: Date.now() - startedAt,
          sessionId: submitJson.utteranceid,
        });
      }

      if (submitJson.sessionid) {
        const pollUrl = `${AMIVOICE_ASYNC_V2_URL}/${encodeURIComponent(submitJson.sessionid)}`;
        for (let attempt = 0; attempt < 25; attempt++) {
          await new Promise((r) => setTimeout(r, attempt < 5 ? 700 : 1000));
          const pollRes = await fetch(pollUrl, {
            headers: { Authorization: `Bearer ${params.apiKey}` },
          });
          if (!pollRes.ok) {
            logEvent("amivoice.v2.poll_http_error", {
              attempt: attempt + 1,
              status: pollRes.status,
            });
            continue;
          }
          const pollJson = (await pollRes.json()) as AmiVoiceResponse;
          logEvent("amivoice.v2.poll", {
            attempt: attempt + 1,
            elapsedMs: Date.now() - startedAt,
            status: pollJson.status,
          });
          if (pollJson.status === "completed") {
            logEvent("amivoice.v2.completed", {
              elapsedMs: Date.now() - startedAt,
              sentimentSegments: pollJson.sentiment_analysis?.segments?.length ?? 0,
            });
            return buildVoiceFromResponse({
              data: pollJson,
              audioBuffer: params.audioBuffer,
              latencyMs: Date.now() - startedAt,
              sessionId: submitJson.sessionid,
            });
          }
          if (pollJson.status === "error") {
            logEvent("amivoice.v2.error", { message: pollJson.message });
            break;
          }
        }
        logEvent("amivoice.v2.timeout_fallback", { elapsedMs: Date.now() - startedAt });
      }
    } else {
      logEvent("amivoice.v2.submit_http_error", {
        status: submitRes.status,
        body: (await submitRes.text()).slice(0, 300),
      });
    }
  } catch (e) {
    logEvent("amivoice.v2.exception", {
      error: e instanceof Error ? e.message : String(e),
    });
  }

  // Fallback to sync API so the player is never stuck waiting
  logEvent("amivoice.sync.fallback_start");
  return recognizeSync(params);
}

export function buildSimulatedVoiceMetrics(
  text: string,
  preset: "calm" | "nervous" | "aggressive" = "calm",
): VoiceMetrics {
  const { fillers } = extractFillersAndCleanText(text);
  const base =
    preset === "nervous"
      ? { power: 38, composure: 34, tremor: 78, volatility: 62 }
      : preset === "aggressive"
        ? { power: 86, composure: 48, tremor: 36, volatility: 84 }
        : { power: 68, composure: 79, tremor: 24, volatility: 38 };

  const tremor = clamp(base.tremor + fillers.length * 5);
  return {
    power: base.power,
    composure: base.composure,
    tremor,
    volatility: base.volatility,
    fillerCount: fillers.length,
    fillers,
    durationSec: Math.max(2, Math.round((text.length / 6) * 10) / 10),
    charsPerSec: 6,
    segmentCount: 0,
    rawParameters: {
      energy: base.power,
      confidence: base.composure,
      stress: tremor,
      hesitation: Math.max(10, tremor - 8),
      excitement: base.volatility,
    },
    source: "mock",
    voiceSummary: summarizeVoice({
      power: base.power,
      composure: base.composure,
      tremor,
      volatility: base.volatility,
      fillerCount: fillers.length,
    }),
    amivoiceLatencyMs: 0,
  };
}
