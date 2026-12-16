import type { Scenario, TurnHistoryItem, TurnResponse } from "../shared/types.js";
import type { AmiVoiceMode, HealthState, ModelOption, SimPreset } from "./constants.js";

export async function fetchInitialAppData(): Promise<{
  health: HealthState;
  scenarios: Scenario[];
  models: ModelOption[];
}> {
  const [healthRes, scenariosRes, modelsRes] = await Promise.all([
    fetch("/api/health").then((r) => r.json() as Promise<HealthState>),
    fetch("/api/scenarios").then((r) => r.json() as Promise<{ scenarios?: Scenario[] }>),
    fetch("/api/models").then((r) => r.json() as Promise<{ models?: ModelOption[] }>),
  ]);

  return {
    health: healthRes,
    scenarios: scenariosRes.scenarios ?? [],
    models: modelsRes.models ?? [],
  };
}

export async function postTurn(params: {
  scenarioId: string;
  turn: number;
  trust: number;
  alert: number;
  model: string;
  useProfileWords: boolean;
  amivoiceMode: AmiVoiceMode;
  history: TurnHistoryItem[];
  audioBlob?: Blob;
  textOverride?: string;
  simulatedPreset?: SimPreset;
}): Promise<TurnResponse> {
  const fd = new FormData();
  fd.append("scenarioId", params.scenarioId);
  fd.append("turn", String(params.turn));
  fd.append("trust", String(params.trust));
  fd.append("alert", String(params.alert));
  fd.append("model", params.model);
  fd.append("useProfileWords", String(params.useProfileWords));
  fd.append("amivoiceMode", params.amivoiceMode);
  fd.append("history", JSON.stringify(params.history));

  if (params.audioBlob) {
    fd.append("audio", params.audioBlob, `turn-${params.turn}.wav`);
  } else if (params.textOverride) {
    fd.append("textOverride", params.textOverride);
    fd.append("simulatedPreset", params.simulatedPreset ?? "calm");
  }

  const res = await fetch("/api/turn", {
    method: "POST",
    body: fd,
  });
  const json = (await res.json()) as TurnResponse & { error?: string };
  if (!res.ok) {
    throw new Error(json.error ?? `API error (${res.status})`);
  }
  return json;
}
