import { useEffect, useRef, useState } from "react";
import type {
  Scenario,
  TurnHistoryItem,
  VoiceMetrics,
} from "../shared/types.js";
import { fetchInitialAppData, postTurn } from "./api.js";
import { type MicRecorder, startMicRecording } from "./audio.js";
import { ChatPlayView } from "./ChatPlayView.js";
import { LandingView } from "./components/LandingView.js";
import { SysFooter } from "./components/SysFooter.js";
import {
  CASE_VISUAL_META,
  type AmiVoiceMode,
  type HealthState,
  type ModelOption,
  type SimPreset,
  type TurnAudioClip,
} from "./constants.js";
import { soundEngine } from "./sound.js";

export function App() {
  const [health, setHealth] = useState<HealthState | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [selectedModel, setSelectedModel] = useState("gpt-oss-120b");
  const [useProfileWords, setUseProfileWords] = useState(true);
  const [amivoiceMode, setAmivoiceMode] =
    useState<AmiVoiceMode>("async-sentiment");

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
  const [simPreset, setSimPreset] = useState<SimPreset>("calm");

  // In-memory recorded audio clips per turn (cleared on reload / scenario reset)
  const [turnAudioMap, setTurnAudioMap] = useState<
    Record<number, TurnAudioClip>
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
        const data = await fetchInitialAppData();
        setHealth(data.health);
        setScenarios(data.scenarios);
        setModels(data.models);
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
      const json = await postTurn({
        scenarioId: activeScenario.id,
        turn,
        trust,
        alert,
        model: selectedModel,
        useProfileWords,
        amivoiceMode,
        history,
        audioBlob: payload.audioBlob,
        textOverride: payload.textOverride,
        simulatedPreset: simPreset,
      });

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
        <LandingView scenarios={scenarios} onStartScenario={startScenario} />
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

      <SysFooter
        health={health}
        models={models}
        selectedModel={selectedModel}
        amivoiceMode={amivoiceMode}
        useProfileWords={useProfileWords}
        onModelChange={setSelectedModel}
        onAmivoiceModeChange={setAmivoiceMode}
        onUseProfileWordsChange={setUseProfileWords}
      />
    </div>
  );
}
