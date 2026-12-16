import type { UsageSummary } from "../shared/types.js";

export type AmiVoiceMode = "sync" | "async-sentiment";
export type SimPreset = "calm" | "nervous" | "aggressive";

export interface HealthState {
  ok: boolean;
  runtime?: string;
  hasAmiVoiceKey: boolean;
  hasSakuraAiKey: boolean;
  sakuraRequestCount: number;
  usage?: UsageSummary;
}

export interface ModelOption {
  id: string;
  label: string;
}

export interface TurnAudioClip {
  url: string;
  peaks: number[];
  durationSec: number;
}

export interface CaseVisualMeta {
  shortTitle: string;
  shortTag: string;
  image: string;
  caseNo: string;
}

export const CASE_VISUAL_META: Record<string, CaseVisualMeta> = {
  "ai-court": {
    shortTitle: "AI最高裁 THEMIS-9",
    shortTag: "無罪弁明 ・ 全4発言",
    image: "/images/ai-court.jpg",
    caseNo: "CASE 01",
  },
  "orbital-checkpoint": {
    shortTitle: "第7軌道港 検問突破",
    shortTag: "保安検問 ・ 全3発言",
    image: "/images/orbital-checkpoint.jpg",
    caseNo: "CASE 02",
  },
  "prometheus-hostage": {
    shortTitle: "暴走AI プロメテウス交渉",
    shortTag: "人質解放 ・ 全4交信",
    image: "/images/prometheus-hostage.jpg",
    caseNo: "CASE 03",
  },
};
