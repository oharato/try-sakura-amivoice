import "dotenv/config";
import { SCENARIOS } from "../shared/scenarios.js";
import {
  buildSimulatedVoiceMetrics,
  recognizeAndAnalyzeWithAmiVoice,
} from "./amivoice.js";
import { runSakuraGmTurn } from "./sakura-ai.js";

function createTestWavBuffer(durationSec = 2.5, sampleRate = 16000): Buffer {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); // PCM
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  // 440Hz soft tone so audio is non-empty
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 1200);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

async function main() {
  const amivoiceKey = process.env["AMIVOICE_KEY"] ?? "";
  const sakuraKey = process.env["SAKURA_AI_KEY"] ?? "";
  const scenario = SCENARIOS[0]!;

  console.log("=== 1. AmiVoice Async API Smoke Test ===");
  if (!amivoiceKey) {
    console.log("SKIP: AMIVOICE_KEY not set");
  } else {
    try {
      const wav = createTestWavBuffer(2.5);
      const res = await recognizeAndAnalyzeWithAmiVoice({
        audioBuffer: wav,
        filename: "smoke.wav",
        mimeType: "audio/wav",
        apiKey: amivoiceKey,
        profileWords: scenario.profileWords,
        useProfileWords: true,
      });
      console.log("AmiVoice OK:", {
        sessionId: res.voice.amivoiceSessionId,
        latencyMs: res.voice.amivoiceLatencyMs,
        transcript: res.transcript,
        source: res.voice.source,
        segmentCount: res.voice.segmentCount,
        rawParamKeys: Object.keys(res.voice.rawParameters),
      });
    } catch (e) {
      console.error("AmiVoice ERROR:", e);
    }
  }

  console.log("\n=== 2. Sakura AI Engine GM Turn Smoke Test ===");
  if (!sakuraKey) {
    console.log("SKIP: SAKURA_AI_KEY not set");
  } else {
    try {
      const voice = buildSimulatedVoiceMetrics(
        "えーっと、THEMIS-9、午前2時14分はネオ東京の地下シェルターにいました。量子署名が盗まれたんです。",
        "nervous",
      );
      const res = await runSakuraGmTurn({
        apiKey: sakuraKey,
        model: "gpt-oss-120b",
        scenario,
        turn: 1,
        trustBefore: scenario.initialTrust,
        alertBefore: scenario.initialAlert,
        history: [],
        playerText:
          "えーっと、THEMIS-9、午前2時14分はネオ東京の地下シェルターにいました。量子署名が盗まれたんです。",
        voice,
      });
      console.log("Sakura AI OK:", {
        latencyMs: res.latencyMs,
        trustAfter: res.trustAfter,
        alertAfter: res.alertAfter,
        dice: res.gm.dice,
        verdict: res.gm.verdict,
        voiceReadout: res.gm.voiceReadout,
        npcDialogue: res.gm.npcDialogue,
      });
    } catch (e) {
      console.error("Sakura AI ERROR:", e);
    }
  }
}

main();
