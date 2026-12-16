import "dotenv/config";
import { SCENARIOS } from "../shared/scenarios.js";
import { buildSimulatedVoiceMetrics } from "./amivoice.js";
import { RECOMMENDED_SAKURA_MODELS, runSakuraGmTurn } from "./sakura-ai.js";

async function main() {
  const key = process.env["SAKURA_AI_KEY"] ?? "";
  const scenario = SCENARIOS[0]!;
  const playerText =
    "午前2時14分は第3地下区画でオフライン点検中でした。入退室ゲートの生体記録と照合してください。量子署名はセッションハイジャックされた可能性があります。";
  const voice = buildSimulatedVoiceMetrics(playerText, "calm");

  const results = await Promise.all(
    RECOMMENDED_SAKURA_MODELS.map(async (m) => {
      try {
        const res = await runSakuraGmTurn({
          apiKey: key,
          model: m.id,
          scenario,
          turn: 1,
          trustBefore: scenario.initialTrust,
          alertBefore: scenario.initialAlert,
          history: [],
          playerText,
          voice,
        });
        const isFallback = res.gm.npcDialogue.startsWith(
          "今の説明だけでは裏付けが足りない",
        );
        return {
          model: m.id,
          ms: res.latencyMs,
          jsonOk: !isFallback,
          nextScripts: res.gm.nextScripts?.length ?? 0,
          trustDelta: res.gm.trustDelta,
          alertDelta: res.gm.alertDelta,
          voiceReadout: res.gm.voiceReadout,
          dialogue: res.gm.npcDialogue.slice(0, 70),
        };
      } catch (e) {
        return {
          model: m.id,
          error: e instanceof Error ? e.message.slice(0, 100) : String(e),
        };
      }
    }),
  );

  console.log(JSON.stringify(results, null, 2));
}

void main();
