import { z } from "zod";
import type {
  DiceBreakdown,
  GmTurnResult,
  Scenario,
  TurnHistoryItem,
  VoiceMetrics,
} from "../shared/types.js";

const SAKURA_AI_BASE = "https://api.ai.sakura.ad.jp/v1";

export const RECOMMENDED_SAKURA_MODELS = [
  { id: "gpt-oss-120b", label: "gpt-oss-120b" },
  { id: "preview/GLM-5.3-Flash", label: "GLM-5.3-Flash" },
  { id: "preview/DeepSeek-V4.1-Flash-1017", label: "DeepSeek-V4.1-Flash" },
  { id: "preview/gemma-4-31B-it", label: "gemma-4-31B-it" },
  { id: "preview/Qwen3.6-35B-A3B", label: "Qwen3.6-35B-A3B" },
  { id: "llm-jp-3.1-8x13b-instruct4", label: "llm-jp-3.1-8x13b" },
] as const;

let sakuraRequestCounter = 0;

export function getSakuraRequestCount(): number {
  return sakuraRequestCounter;
}

const ScriptGuideSchema = z.object({
  toneLabel: z.string().min(1),
  toneAdvice: z.string().min(1),
  script: z.string().min(1),
  effectHint: z.string().min(1),
});

const GmOutputSchema = z.object({
  npcDialogue: z.string().min(1),
  voiceReadout: z.string().min(1),
  narration: z.string().min(1),
  logicModifier: z.number().int().min(-5).max(5).default(0),
  trustDelta: z.number().int().min(-35).max(35),
  alertDelta: z.number().int().min(-35).max(35),
  nextHint: z.string().optional(),
  nextScripts: z.array(ScriptGuideSchema).max(2).optional(),
  endingTitle: z.string().optional(),
  endingSummary: z.string().optional(),
});

function computeVoiceModifier(scenario: Scenario, voice: VoiceMetrics): number {
  if (scenario.id === "ai-court") {
    const score =
      (voice.composure - 50) * 0.08 -
      (voice.tremor - 45) * 0.09 -
      voice.fillerCount * 0.6;
    return Math.max(-5, Math.min(5, Math.round(score)));
  }
  if (scenario.id === "orbital-checkpoint") {
    const score =
      (voice.power - 50) * 0.06 +
      (voice.composure - 50) * 0.06 -
      (voice.tremor - 45) * 0.1 -
      Math.max(0, voice.volatility - 75) * 0.08 -
      voice.fillerCount * 0.6;
    return Math.max(-5, Math.min(5, Math.round(score)));
  }
  // prometheus-hostage
  const score =
    (voice.composure - 50) * 0.08 +
    (voice.power >= 45 && voice.power <= 80 ? 1.5 : -0.5) -
    Math.max(0, voice.volatility - 65) * 0.1 -
    (voice.tremor - 55) * 0.05;
  return Math.max(-5, Math.min(5, Math.round(score)));
}

function buildDiceRoll(
  scenario: Scenario,
  voice: VoiceMetrics,
  logicModifier: number,
): DiceBreakdown {
  const baseRoll = Math.floor(Math.random() * 20) + 1;
  const voiceModifier = computeVoiceModifier(scenario, voice);
  const total = baseRoll + voiceModifier + logicModifier;
  const target = 13;
  let outcome: DiceBreakdown["outcome"];
  if (baseRoll === 20 || total >= 20) {
    outcome = "critical";
  } else if (total >= target) {
    outcome = "success";
  } else if (total >= target - 3) {
    outcome = "partial";
  } else {
    outcome = "fail";
  }
  return {
    baseRoll,
    voiceModifier,
    logicModifier,
    total,
    target,
    outcome,
  };
}

function extractJsonObject(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const first = raw.indexOf("{");
  const last = raw.lastIndexOf("}");
  if (first !== -1 && last > first) {
    return raw.slice(first, last + 1);
  }
  return raw.trim();
}

export async function runSakuraGmTurn(params: {
  apiKey: string;
  model: string;
  scenario: Scenario;
  turn: number;
  trustBefore: number;
  alertBefore: number;
  history: TurnHistoryItem[];
  playerText: string;
  voice: VoiceMetrics;
}): Promise<{
  gm: GmTurnResult;
  trustAfter: number;
  alertAfter: number;
  latencyMs: number;
  requestCount: number;
}> {
  const startedAt = Date.now();
  const voiceModifier = computeVoiceModifier(params.scenario, params.voice);
  const isFinalTurn = params.turn >= params.scenario.maxTurns;

  const historySummary =
    params.history.length === 0
      ? "（まだ過去のやり取りはありません。これが第1ターンです）"
      : params.history
          .map(
            (h) =>
              `Turn ${h.turn}: プレイヤー「${h.playerText}」(気迫${h.voice.power}/冷静${h.voice.composure}/動揺${h.voice.tremor}/フィラー${h.voice.fillerCount}) -> ${params.scenario.opponentName}「${h.gm.npcDialogue}」(信頼${h.trustAfter}%/警戒${h.alertAfter}%)`,
          )
          .join("\n");

  const systemPrompt = `あなたは近未来の司法・保安・危機管理シミュレーション『VOICE VERDICT』の対話エンジンです。
${params.scenario.gmSystemDirective}

【文体および判定の厳守事項】
1. AI生成特有の紋切り型表現・芝居がかった言い回し（「興味深い」「ふふ」「その声の揺らぎまでは誤魔化せない」「新たな局面が〜」「見事だ」等）は一切禁止します。実在の審問記録・保安検問・危機管理交渉の書き起こしのように、乾いた現実味のある日本語で記述してください。
2. 供述の論理的整合性（具体的な手続き・証拠・交換条件の有無）と、計測された音声鑑定値（power / composure / tremor / volatility / フィラー回数）の双方を判定に反映してください。主張と音声指標が矛盾する場合は \`voiceReadout\` と \`npcDialogue\` で具体的に指摘してください。
3. 出力は以下のキーを持つ**純粋なJSONオブジェクトのみ**（前後に説明文やコードブロック記法を付けない）で返してください。

{
  "npcDialogue": "相手の発言（日本語、80〜150文字程度、カギ括弧は付けない）",
  "voiceReadout": "声の鑑定所見（日本語、30〜65文字。英語キー名 tremor や composure 等は使わず『声の震え』『言い淀み3回』『落ち着いた声』等の自然な日本語で書く）",
  "narration": "室内の状況・相手の動作・端末表示などの客観描写（日本語、35〜80文字）",
  "logicModifier": -5から5の整数（供述内容の具体性・妥当性に対する補正値）,
  "trustDelta": -30から35の整数（信用度の増減）,
  "alertDelta": -30から35の整数（警戒指数の増減）,
  "nextHint": "次発言で狙うべきポイント1行（日本語、30〜55文字）",
  "nextScripts": [
    {
      "toneLabel": "推奨トーン名（例：冷静・断言 / 強気・切り返し / 穏やか・譲歩）",
      "toneAdvice": "具体的な声の出し方（例：言い淀みを減らし、語尾を下げてハッキリ読む）",
      "script": "直前のnpcDialogueの追及に対する、プレイヤーがそのまま声に出して読める具体的な返しセリフ（60〜110文字。架空のログ番号や具体的な証拠名も含めてすぐ読める形にする）",
      "effectHint": "この返し方の狙い（例：冷静さUP・信用度を大きく稼ぐ）"
    },
    {
      "toneLabel": "別アプローチのトーン名",
      "toneAdvice": "具体的な声の出し方",
      "script": "別角度から切り返す具体的なセリフ（60〜110文字）",
      "effectHint": "この返し方の狙い"
    }
  ],
  "endingTitle": "決着時のみ：処分・結果タイトル（例：無罪評決・即時釈放 / 保安拘束・開梱検査移行）",
  "endingSummary": "決着時のみ：最終記録サマリー（日本語、70〜130文字。信用度や警戒度の具体的な％数値はシステム側で表示するため本文には絶対に書かないこと）"
}`;

  const userPrompt = `【シナリオ】${params.scenario.title}
【相手】${params.scenario.opponentName}（${params.scenario.opponentRole}）
【プレイヤー】${params.scenario.playerRole}
【現在ステータス】Turn ${params.turn} / ${params.scenario.maxTurns}（${isFinalTurn ? "最終ターン" : "継続中"}）
- 現在の信頼度: ${params.trustBefore}%（勝利ライン: ${params.scenario.winTrustThreshold}%）
- 現在の警戒度: ${params.alertBefore}%（敗北ライン: ${params.scenario.loseAlertThreshold}%）

【これまでの履歴】
${historySummary}

【今回のプレイヤー発話（AmiVoice文字起こし）】
「${params.playerText}」

【今回の声の生体解析データ（AmiVoice ESAS）】
- 気迫/威圧 (power): ${params.voice.power} / 100
- 確信/冷静 (composure): ${params.voice.composure} / 100
- 動揺/震え (tremor): ${params.voice.tremor} / 100
- 感情振れ幅 (volatility): ${params.voice.volatility} / 100
- フィラー検出: ${params.voice.fillerCount}回 ${params.voice.fillers.length > 0 ? `(${params.voice.fillers.join(", ")})` : ""}
- 話速: ${params.voice.charsPerSec} 文字/秒（発話 ${params.voice.durationSec}秒）
- 声ダイス補正値: ${voiceModifier >= 0 ? `+${voiceModifier}` : voiceModifier}
- 要約: ${params.voice.voiceSummary}

上記のセリフと声データをもとに、厳格かつドラマチックにJSONで判定結果を返してください。`;

  sakuraRequestCounter += 1;

  const res = await fetch(`${SAKURA_AI_BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: params.model,
      temperature: 0.7,
      max_tokens: 2500,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Sakura AI Engine error (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content ?? "";
  const latencyMs = Date.now() - startedAt;

  let parsed: z.infer<typeof GmOutputSchema>;
  try {
    const cleaned = extractJsonObject(content);
    parsed = GmOutputSchema.parse(JSON.parse(cleaned));
  } catch {
    // Graceful fallback if a model returned non-JSON text
    parsed = {
      npcDialogue:
        content.slice(0, 180).trim() ||
        "今の説明だけでは裏付けが足りない。記録と照合できる具体的な根拠を示してもらおう。",
      voiceReadout: params.voice.voiceSummary,
      narration: `${params.scenario.opponentName}は手元の音声波形モニタを確認し、次の発言を待っている。`,
      logicModifier: 0,
      trustDelta: voiceModifier >= 1 ? 15 : -5,
      alertDelta: voiceModifier <= -1 ? 15 : 5,
      nextHint: "曖昧な弁解を避け、照合可能な事実関係を落ち着いた声量で述べること。",
    };
  }

  const dice = buildDiceRoll(params.scenario, params.voice, parsed.logicModifier);
  // Nudge deltas slightly by dice outcome so TRPG roll matters
  const diceTrustBonus =
    dice.outcome === "critical"
      ? 10
      : dice.outcome === "success"
        ? 4
        : dice.outcome === "fail"
          ? -6
          : 0;
  const diceAlertBonus =
    dice.outcome === "critical"
      ? -8
      : dice.outcome === "fail"
        ? 8
        : 0;

  const finalTrustDelta = Math.max(-35, Math.min(40, parsed.trustDelta + diceTrustBonus));
  const finalAlertDelta = Math.max(-35, Math.min(40, parsed.alertDelta + diceAlertBonus));

  const trustAfter = Math.max(0, Math.min(100, params.trustBefore + finalTrustDelta));
  const alertAfter = Math.max(0, Math.min(100, params.alertBefore + finalAlertDelta));

  let verdict: GmTurnResult["verdict"] = "continue";
  if (trustAfter >= params.scenario.winTrustThreshold) {
    verdict = "victory";
  } else if (alertAfter >= params.scenario.loseAlertThreshold || isFinalTurn) {
    verdict = "defeat";
  }

  const endingTitle =
    verdict === "victory"
      ? parsed.endingTitle || "CLEARANCE GRANTED // 交渉成立"
      : verdict === "defeat"
        ? parsed.endingTitle || "PROTOCOL LOCKED // 交渉不成立"
        : undefined;

  const endingSummary =
    verdict === "victory"
      ? parsed.endingSummary ||
        `供述内容および音声安定度が基準値を満たしたため、${params.scenario.opponentName}は要求を受理。所定の手続きを経て制限は解除された。`
      : verdict === "defeat"
        ? parsed.endingSummary ||
          `供述の矛盾および発話動揺指数の超過により、${params.scenario.opponentName}は交渉打ち切りを通告。保安措置が執行された。`
        : undefined;

  return {
    gm: {
      npcDialogue: parsed.npcDialogue,
      voiceReadout: parsed.voiceReadout,
      narration: parsed.narration,
      trustDelta: finalTrustDelta,
      alertDelta: finalAlertDelta,
      dice,
      verdict,
      endingTitle,
      endingSummary,
      nextHint: verdict === "continue" ? parsed.nextHint : undefined,
      nextScripts:
        verdict === "continue" && parsed.nextScripts?.length
          ? parsed.nextScripts
          : undefined,
    },
    trustAfter,
    alertAfter,
    latencyMs,
    requestCount: sakuraRequestCounter,
  };
}
