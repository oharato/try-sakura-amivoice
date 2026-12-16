import { useEffect, useRef, useState } from "react";
import type {
  Scenario,
  TurnHistoryItem,
  TurnResponse,
  UsageSummary,
  VoiceMetrics,
} from "../shared/types.js";
import { type MicRecorder, startMicRecording } from "./audio.js";
import { ChatPlayView } from "./ChatPlayView.js";
import { soundEngine } from "./sound.js";

interface HealthState {
  ok: boolean;
  hasAmiVoiceKey: boolean;
  hasSakuraAiKey: boolean;
  sakuraRequestCount: number;
  usage?: UsageSummary;
}

interface ModelOption {
  id: string;
  label: string;
}

const CASE_VISUAL_META: Record<
  string,
  { shortTitle: string; shortTag: string; image: string; caseNo: string }
> = {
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

export function App() {
  const [health, setHealth] = useState<HealthState | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [selectedModel, setSelectedModel] = useState("gpt-oss-120b");
  const [useProfileWords, setUseProfileWords] = useState(true);
  const [amivoiceMode, setAmivoiceMode] = useState<"sync" | "async-sentiment">(
    "async-sentiment",
  );

  const [activeScenario, setActiveScenario] = useState<Scenario | null>(null);
  const [turn, setTurn] = useState(1);
  const [trust, setTrust] = useState(35);
  const [alert, setAlert] = useState(40);
  const [history, setHistory] = useState<TurnHistoryItem[]>([]);
  const [latestVoice, setLatestVoice] = useState<VoiceMetrics | null>(null);
  const [verdict, setVerdict] = useState<"continue" | "victory" | "defeat">(
    "continue",
  );
  const [endingTitle, setEndingTitle] = useState<string | undefined>();
  const [endingSummary, setEndingSummary] = useState<string | undefined>();

  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [waveBars, setWaveBars] = useState<number[]>(Array(16).fill(4));
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [textOverride, setTextOverride] = useState("");
  const [simPreset, setSimPreset] = useState<"calm" | "nervous" | "aggressive">(
    "calm",
  );

  // In-memory recorded audio clips per turn (cleared on reload / scenario reset)
  const [turnAudioMap, setTurnAudioMap] = useState<
    Record<number, { url: string; peaks: number[]; durationSec: number }>
  >({});
  const [playingTurn, setPlayingTurn] = useState<number | null>(null);
  const [bgmOn, setBgmOn] = useState(false);
  const [sfxOn, setSfxOn] = useState(true);
  const [screenFx, setScreenFx] = useState<"none" | "good" | "bad">("none");
  const [showResultModal, setShowResultModal] = useState(false);

  const recorderRef = useRef<MicRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const triggerScreenFx = (fx: "good" | "bad") => {
    setScreenFx("none");
    window.setTimeout(() => {
      setScreenFx(fx);
      window.setTimeout(() => setScreenFx("none"), 800);
    }, 16);
  };

  useEffect(() => {
    soundEngine.setTension(alert);
  }, [alert]);

  useEffect(() => {
    soundEngine.setBgmDucking(isRecording || playingTurn !== null);
  }, [isRecording, playingTurn]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history.length, verdict]);

  const stopAudioPlayback = () => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    setPlayingTurn(null);
  };

  const togglePlayTurnAudio = (turnNum: number) => {
    const clip = turnAudioMap[turnNum];
    if (!clip) return;
    if (playingTurn === turnNum) {
      stopAudioPlayback();
      return;
    }
    stopAudioPlayback();
    const audio = new Audio(clip.url);
    audioPlayerRef.current = audio;
    setPlayingTurn(turnNum);
    audio.onended = () => {
      setPlayingTurn(null);
      audioPlayerRef.current = null;
    };
    audio.onerror = () => {
      setPlayingTurn(null);
      audioPlayerRef.current = null;
    };
    void audio.play();
  };

  const clearTurnAudios = () => {
    stopAudioPlayback();
    setTurnAudioMap((prev) => {
      for (const item of Object.values(prev)) {
        URL.revokeObjectURL(item.url);
      }
      return {};
    });
  };

  useEffect(() => {
    void (async () => {
      try {
        const [hRes, sRes, mRes] = await Promise.all([
          fetch("/api/health"),
          fetch("/api/scenarios"),
          fetch("/api/models"),
        ]);
        const hJson = (await hRes.json()) as HealthState;
        const sJson = (await sRes.json()) as { scenarios: Scenario[] };
        const mJson = (await mRes.json()) as { models: ModelOption[] };
        setHealth(hJson);
        setScenarios(sJson.scenarios);
        setModels(mJson.models);
      } catch (e) {
        setError(
          `通信エラー: バックエンド応答なし (${e instanceof Error ? e.message : String(e)})`,
        );
      }
    })();
  }, []);

  const startScenario = (s: Scenario) => {
    soundEngine.playSfx("click");
    clearTurnAudios();
    setActiveScenario(s);
    setTurn(1);
    setTrust(s.initialTrust);
    setAlert(s.initialAlert);
    setHistory([]);
    setLatestVoice(null);
    setVerdict("continue");
    setShowResultModal(false);
    setEndingTitle(undefined);
    setEndingSummary(undefined);
    setError(null);
    setTextOverride("");
  };

  const submitTurn = async (payload: {
    audioBlob?: Blob;
    waveformPeaks?: number[];
    durationSec?: number;
    textOverride?: string;
  }) => {
    if (!activeScenario || isProcessing || verdict !== "continue") return;
    setIsProcessing(true);
    setError(null);

    try {
      const form = new FormData();
      form.append("scenarioId", activeScenario.id);
      form.append("turn", String(turn));
      form.append("trust", String(trust));
      form.append("alert", String(alert));
      form.append("model", selectedModel);
      form.append("useProfileWords", String(useProfileWords));
      form.append("amivoiceMode", amivoiceMode);
      form.append("history", JSON.stringify(history));

      if (payload.audioBlob) {
        form.append("audio", payload.audioBlob, `turn-${turn}.wav`);
      } else if (payload.textOverride) {
        form.append("textOverride", payload.textOverride);
        form.append("simulatedPreset", simPreset);
      }

      const res = await fetch("/api/turn", {
        method: "POST",
        body: form,
      });
      const json = (await res.json()) as TurnResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }

      if (payload.audioBlob) {
        const clipUrl = URL.createObjectURL(payload.audioBlob);
        setTurnAudioMap((prev) => ({
          ...prev,
          [json.turn]: {
            url: clipUrl,
            peaks: payload.waveformPeaks ?? Array(36).fill(35),
            durationSec: payload.durationSec ?? json.voice.durationSec,
          },
        }));
      }

      const item: TurnHistoryItem = {
        turn: json.turn,
        playerText: json.transcript,
        voice: json.voice,
        gm: json.gm,
        trustAfter: json.trustAfter,
        alertAfter: json.alertAfter,
        modelUsed: json.modelUsed,
        sakuraLatencyMs: json.sakuraLatencyMs,
      };

      setHistory((prev) => [...prev, item]);
      setLatestVoice(json.voice);
      setTrust(json.trustAfter);
      setAlert(json.alertAfter);
      setVerdict(json.gm.verdict);
      setEndingTitle(json.gm.endingTitle);
      setEndingSummary(json.gm.endingSummary);
      setHealth((prev) =>
        prev
          ? {
              ...prev,
              sakuraRequestCount: json.sakuraRequestCount,
              usage: json.usage,
            }
          : prev,
      );
      if (json.gm.verdict === "continue") {
        setTurn((t) => t + 1);
        if (json.gm.dice.outcome === "critical") {
          soundEngine.playSfx("critical");
          triggerScreenFx("good");
        } else if (json.gm.trustDelta >= 8 && json.gm.alertDelta <= 0) {
          soundEngine.playSfx("success");
          triggerScreenFx("good");
        } else if (json.gm.alertDelta >= 8 || json.gm.dice.outcome === "fail") {
          soundEngine.playSfx("fail");
          triggerScreenFx("bad");
        } else {
          soundEngine.playSfx("click");
        }
      } else if (json.gm.verdict === "victory") {
        soundEngine.playSfx("victory");
        triggerScreenFx("good");
        setShowResultModal(true);
      } else {
        soundEngine.playSfx("defeat");
        triggerScreenFx("bad");
        setShowResultModal(true);
      }
      setTextOverride("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleToggleRecord = async () => {
    if (isRecording) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsRecording(false);
      setWaveBars(Array(16).fill(4));
      const rec = recorderRef.current;
      recorderRef.current = null;
      if (rec) {
        soundEngine.playSfx("rec-stop");
        const audio = await rec.stop();
        await submitTurn({
          audioBlob: audio.blob,
          waveformPeaks: audio.waveformPeaks,
          durationSec: audio.durationSec,
        });
      }
      return;
    }

    setError(null);
    try {
      const rec = await startMicRecording((_lvl, bars) => {
        setWaveBars(bars.map((b) => Math.max(4, b)));
      });
      soundEngine.playSfx("rec-start");
      recorderRef.current = rec;
      setIsRecording(true);
      setRecSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecSeconds((s) => Math.round((s + 0.1) * 10) / 10);
      }, 100);
    } catch (e) {
      setError(
        `音声入力デバイスを初期化できません（マイク権限またはHTTPS接続を確認してください）: ${
          e instanceof Error ? e.message : String(e)
        }`,
      );
    }
  };

  const exportSessionJson = () => {
    if (!activeScenario) return;
    const blob = new Blob(
      [
        JSON.stringify(
          {
            scenario: activeScenario.id,
            model: selectedModel,
            amivoiceMode,
            useProfileWords,
            verdict,
            finalTrust: trust,
            finalAlert: alert,
            turns: history,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `forensic-log-${activeScenario.id}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="terminal-frame">
      <header className="sys-header">
        <div className="sys-title-group">
          <span className="sys-id">VOICE VERDICT</span>
          <span className="sys-sub">
            FORENSIC VOICE ANALYSIS &amp; INTERROGATION TERMINAL // REV 2.4
          </span>
        </div>

        <div className="sys-indicators">
          <span className="indicator">
            <span className={`dot ${health?.hasAmiVoiceKey ? "ok" : "warn"}`} />
            ASR-LINK: {health?.hasAmiVoiceKey ? "ONLINE" : "NO-KEY"}
          </span>
          <span className="indicator">
            <span className={`dot ${health?.hasSakuraAiKey ? "ok" : "warn"}`} />
            JUDGE-CORE: {health?.hasSakuraAiKey ? "ONLINE" : "NO-KEY"}
          </span>
          <span className="indicator">ENGINE: {selectedModel}</span>
          <button
            type="button"
            className={`audio-toggle-btn ${bgmOn ? "active" : ""}`}
            onClick={() => {
              const next = !bgmOn;
              setBgmOn(next);
              soundEngine.setBgmEnabled(next);
            }}
          >
            BGM: {bgmOn ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className={`audio-toggle-btn ${sfxOn ? "active" : ""}`}
            onClick={() => {
              const next = !sfxOn;
              setSfxOn(next);
              soundEngine.setSfxEnabled(next);
              if (next) soundEngine.playSfx("click");
            }}
          >
            SFX: {sfxOn ? "ON" : "OFF"}
          </button>
        </div>
      </header>

      {!activeScenario ? (
        <div className="landing-wrap">
          <section className="landing-hero">
            <div className="radar-stage">
              <div className="radar-side-left">
                <div>FREQUENCY: 440–3200 Hz</div>
                <div>RESONANCE: LOCKED</div>
                <div style={{ color: "var(--steel)" }}>
                  SAMPLING: 16kHz / PCM
                </div>
              </div>

              <svg
                className="radar-svg"
                viewBox="0 0 240 240"
                aria-hidden="true"
              >
                <circle
                  cx="120"
                  cy="120"
                  r="104"
                  fill="none"
                  stroke="#1f2c38"
                  strokeWidth="1"
                />
                <circle
                  cx="120"
                  cy="120"
                  r="86"
                  fill="none"
                  stroke="#5da6b8"
                  strokeWidth="1.2"
                  strokeDasharray="6 6"
                  className="radar-spin-slow"
                />
                <circle
                  cx="120"
                  cy="120"
                  r="72"
                  fill="none"
                  stroke="#d4952a"
                  strokeWidth="1.5"
                  strokeDasharray="18 10 4 10"
                  opacity="0.85"
                  className="radar-spin-rev"
                />
                <circle
                  cx="120"
                  cy="120"
                  r="52"
                  fill="rgba(93,166,184,0.06)"
                  stroke="#5da6b8"
                  strokeWidth="1.6"
                />
                {/* Waveform arc */}
                <path
                  d="M44 120 Q60 92 76 120 T108 120 T140 120 T172 120 T196 120"
                  fill="none"
                  stroke="#5da6b8"
                  strokeWidth="1.4"
                  opacity="0.55"
                />
                {/* Center microphone icon */}
                <rect
                  x="111"
                  y="96"
                  width="18"
                  height="30"
                  rx="9"
                  fill="none"
                  stroke="#79d2e6"
                  strokeWidth="2.4"
                />
                <path
                  d="M101 118 A19 19 0 0 0 139 118"
                  fill="none"
                  stroke="#79d2e6"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <line
                  x1="120"
                  y1="137"
                  x2="120"
                  y2="148"
                  stroke="#79d2e6"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <line
                  x1="110"
                  y1="148"
                  x2="130"
                  y2="148"
                  stroke="#79d2e6"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>

              <div className="radar-side-right">
                <div>
                  <div className="telemetry-mini-label">
                    <span>POWER</span>
                    <strong>82% [PEAK]</strong>
                  </div>
                  <div className="seg-bar">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <span key={i} className={i < 10 ? "on-cyan" : ""} />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="telemetry-mini-label">
                    <span>COMPOSURE</span>
                    <strong>74% [STABLE]</strong>
                  </div>
                  <div className="seg-bar">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <span
                        key={i}
                        className={i < 7 ? "on-cyan" : i < 9 ? "on-amber" : ""}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="telemetry-mini-label">
                    <span>TREMOR</span>
                    <strong>06% [MINIMAL]</strong>
                  </div>
                  <div className="seg-bar">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <span key={i} className={i < 2 ? "on-amber" : ""} />
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <h1 className="hero-brand-title">VOICE VERDICT</h1>
            <p className="hero-tagline">
              声で交渉し、感情まで見抜かれるSFサスペンスTRPG
            </p>

            <div className="step-flow">
              <span className="step-pill">1. 案件を選ぶ</span>
              <span className="step-arrow">-&gt;</span>
              <span className="step-pill">2. 声で話す</span>
              <span className="step-arrow">-&gt;</span>
              <span className="step-pill">3. 声の震えで運命が分岐</span>
            </div>
          </section>

          <section className="case-cards-row">
            {scenarios.map((s) => {
              const meta = CASE_VISUAL_META[s.id];
              return (
                <article
                  key={s.id}
                  className="case-visual-card"
                  onClick={() => startScenario(s)}
                >
                  <div className="case-thumb-wrap">
                    <img
                      className="case-thumb"
                      src={meta?.image ?? "/images/ai-court.jpg"}
                      alt={meta?.shortTitle ?? s.title}
                    />
                    <span className="case-thumb-badge">
                      {meta?.caseNo ?? s.code}
                    </span>
                  </div>
                  <div className="case-card-bar">
                    <div>
                      <h2 className="case-card-title">
                        {meta?.shortTitle ?? s.title}
                      </h2>
                      <div className="case-card-meta">
                        {meta?.shortTag ?? s.subtitle}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="case-start-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        startScenario(s);
                      }}
                    >
                      開始
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        </div>
      ) : (
        <ChatPlayView
          scenario={activeScenario}
          caseMeta={
            CASE_VISUAL_META[activeScenario.id] ?? {
              shortTitle: activeScenario.title,
              shortTag: activeScenario.subtitle,
              image: "/images/ai-court.jpg",
              caseNo: "CASE",
            }
          }
          turn={turn}
          trust={trust}
          alert={alert}
          history={history}
          latestVoice={latestVoice}
          verdict={verdict}
          endingTitle={endingTitle}
          endingSummary={endingSummary}
          isRecording={isRecording}
          recSeconds={recSeconds}
          waveBars={waveBars}
          isProcessing={isProcessing}
          error={error}
          turnAudioMap={turnAudioMap}
          playingTurn={playingTurn}
          textOverride={textOverride}
          simPreset={simPreset}
          screenFx={screenFx}
          showResultModal={showResultModal}
          chatEndRef={chatEndRef}
          onToggleRecord={() => void handleToggleRecord()}
          onTogglePlayAudio={togglePlayTurnAudio}
          onTextOverrideChange={setTextOverride}
          onSimPresetChange={setSimPreset}
          onSubmitText={() =>
            void submitTurn({ textOverride: textOverride.trim() })
          }
          onCloseResultModal={() => setShowResultModal(false)}
          onOpenResultModal={() => setShowResultModal(true)}
          onRestart={() => startScenario(activeScenario)}
          onBack={() => {
            clearTurnAudios();
            setActiveScenario(null);
          }}
          onExportJson={exportSessionJson}
        />
      )}

      {/* Discreet system diagnostics & contest evaluation controls */}
      <footer className="sys-footer">
        <details>
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              gap: 12,
              listStyle: "none",
            }}
          >
            <span>SYS-DIAGNOSTICS // ENGINE &amp; ASR CONFIG (クリックで展開)</span>
            <span>
              SAKURA無料枠(本アプリ計測):{" "}
              <strong style={{ color: "#bce6f2" }}>
                {health?.usage?.sakuraRequests ?? 0} /{" "}
                {health?.usage?.sakuraQuota ?? 3000} req
              </strong>{" "}
              (残目安{" "}
              {Math.max(
                0,
                (health?.usage?.sakuraQuota ?? 3000) -
                  (health?.usage?.sakuraRequests ?? 0),
              )}
              ) ｜ AMIVOICE無料枠(本アプリ計測):{" "}
              <strong style={{ color: "#f2ca7e" }}>
                {Math.round(health?.usage?.amivoiceSeconds ?? 0)}s / 60分
              </strong>{" "}
              (残目安{" "}
              {Math.max(
                0,
                Math.round(
                  (((health?.usage?.amivoiceQuotaSeconds ?? 3600) -
                    (health?.usage?.amivoiceSeconds ?? 0)) /
                    60) *
                    10,
                ) / 10,
              )}
              分)
            </span>
          </summary>
          <div className="sys-config-grid">
            <label className="sys-field">
              <span>JUDGE MODEL:</span>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="sys-field">
              <span>ASR PIPELINE:</span>
              <select
                value={amivoiceMode}
                onChange={(e) =>
                  setAmivoiceMode(e.target.value as "sync" | "async-sentiment")
                }
              >
                <option value="sync">SYNC-HTTP + WAV ACOUSTICS (LOW LATENCY)</option>
                <option value="async-sentiment">ASYNC-HTTP + ESAS 20-AXIS</option>
              </select>
            </label>

            <label className="sys-field" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={useProfileWords}
                onChange={(e) => setUseProfileWords(e.target.checked)}
              />
              <span>DOMAIN LEXICON (profileWords)</span>
            </label>
          </div>
        </details>
      </footer>
    </div>
  );
}
