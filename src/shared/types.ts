export type ScenarioId =
  | "ai-court"
  | "orbital-checkpoint"
  | "prometheus-hostage";

export interface ProfileWord {
  written: string;
  spoken: string;
}

export interface ScriptGuide {
  toneLabel: string;
  toneAdvice: string;
  script: string;
  effectHint: string;
}

export interface Scenario {
  id: ScenarioId;
  code: string;
  title: string;
  subtitle: string;
  setting: string;
  opponentName: string;
  opponentRole: string;
  playerRole: string;
  openingNpcLine: string;
  objective: string;
  voiceRuleHint: string;
  maxTurns: number;
  initialTrust: number;
  initialAlert: number;
  winTrustThreshold: number;
  loseAlertThreshold: number;
  profileWords: ProfileWord[];
  sampleUtterances: string[];
  scriptGuides: ScriptGuide[];
  gmSystemDirective: string;
}

export const SENTIMENT_PARAM_LABELS: Record<string, string> = {
  energy: "エネルギー",
  content: "満足",
  upset: "動揺",
  aggression: "攻撃性",
  stress: "ストレス",
  uncertainty: "不確実さ",
  excitement: "興奮",
  concentration: "集中",
  emo_cog: "感情/論理比",
  hesitation: "ためらい",
  brain_power: "思考力",
  embarrassment: "困惑",
  intensive_thinking: "熟考",
  imagination_activity: "想像活動",
  extreme_emotion: "極端感情",
  passionate: "情熱",
  atmosphere: "雰囲気",
  anticipation: "期待",
  dissatisfaction: "不満",
  confidence: "確信",
};

export interface VoiceMetrics {
  power: number;
  composure: number;
  tremor: number;
  volatility: number;
  fillerCount: number;
  fillers: string[];
  durationSec: number;
  charsPerSec: number;
  segmentCount: number;
  rawParameters: Record<string, number>;
  source: "amivoice-sentiment" | "amivoice-text-only" | "mock";
  voiceSummary: string;
  amivoiceLatencyMs: number;
  amivoiceSessionId?: string;
}

export interface DiceBreakdown {
  baseRoll: number;
  voiceModifier: number;
  logicModifier: number;
  total: number;
  target: number;
  outcome: "critical" | "success" | "partial" | "fail";
}

export interface GmTurnResult {
  npcDialogue: string;
  voiceReadout: string;
  narration: string;
  trustDelta: number;
  alertDelta: number;
  dice: DiceBreakdown;
  verdict: "continue" | "victory" | "defeat";
  endingTitle?: string;
  endingSummary?: string;
  nextHint?: string;
  nextScripts?: ScriptGuide[];
}

export interface TurnHistoryItem {
  turn: number;
  playerText: string;
  voice: VoiceMetrics;
  gm: GmTurnResult;
  trustAfter: number;
  alertAfter: number;
  modelUsed: string;
  sakuraLatencyMs: number;
}

export interface UsageSummary {
  month: string;
  sakuraRequests: number;
  sakuraQuota: number;
  amivoiceSeconds: number;
  amivoiceQuotaSeconds: number;
}

export interface TurnResponse {
  turn: number;
  transcript: string;
  voice: VoiceMetrics;
  gm: GmTurnResult;
  trustAfter: number;
  alertAfter: number;
  modelUsed: string;
  sakuraLatencyMs: number;
  sakuraRequestCount: number;
  usage: UsageSummary;
}
