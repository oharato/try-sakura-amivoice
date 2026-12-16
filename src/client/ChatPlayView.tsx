import type { RefObject } from "react";
import {
  SENTIMENT_PARAM_LABELS,
  type Scenario,
  type TurnHistoryItem,
  type VoiceMetrics,
} from "../shared/types.js";

export interface TurnAudioClip {
  url: string;
  peaks: number[];
  durationSec: number;
}

interface ChatPlayViewProps {
  scenario: Scenario;
  caseMeta: { shortTitle: string; shortTag: string; image: string; caseNo: string };
  turn: number;
  trust: number;
  alert: number;
  history: TurnHistoryItem[];
  latestVoice: VoiceMetrics | null;
  verdict: "continue" | "victory" | "defeat";
  endingTitle?: string;
  endingSummary?: string;
  isRecording: boolean;
  recSeconds: number;
  waveBars: number[];
  isProcessing: boolean;
  error: string | null;
  turnAudioMap: Record<number, TurnAudioClip>;
  playingTurn: number | null;
  textOverride: string;
  simPreset: "calm" | "nervous" | "aggressive";
  screenFx: "none" | "good" | "bad";
  showResultModal: boolean;
  chatEndRef: RefObject<HTMLDivElement | null>;
  onToggleRecord: () => void;
  onTogglePlayAudio: (turnNum: number) => void;
  onTextOverrideChange: (v: string) => void;
  onSimPresetChange: (v: "calm" | "nervous" | "aggressive") => void;
  onSubmitText: () => void;
  onCloseResultModal: () => void;
  onOpenResultModal: () => void;
  onRestart: () => void;
  onBack: () => void;
  onExportJson: () => void;
}

function computeRank(
  verdict: "continue" | "victory" | "defeat",
  trust: number,
  alert: number,
  history: TurnHistoryItem[],
): string {
  if (verdict === "defeat") return "F";
  const avgTremor =
    history.length > 0
      ? history.reduce((a, h) => a + h.voice.tremor, 0) / history.length
      : 40;
  const totalFillers = history.reduce((a, h) => a + h.voice.fillerCount, 0);
  if (trust >= 90 && alert <= 35 && avgTremor <= 35 && totalFillers <= 2) {
    return "S";
  }
  if (trust >= 80 && alert <= 50) return "A";
  if (trust >= 75) return "B";
  return "C";
}

function getOpponentMood(
  trust: number,
  alert: number,
  winThreshold: number,
  loseThreshold: number,
): { label: string; kind: "good" | "warn" | "neutral" } {
  if (trust >= winThreshold - 12) {
    return { label: "態度: 軟化・傾聴中", kind: "good" };
  }
  if (alert >= loseThreshold - 15) {
    return { label: "態度: 強い疑念・警戒", kind: "warn" };
  }
  if (trust > alert + 10) {
    return { label: "態度: やや軟化", kind: "good" };
  }
  if (alert > trust + 15) {
    return { label: "態度: 警戒・追及中", kind: "warn" };
  }
  return { label: "態度: 慎重・検証中", kind: "neutral" };
}

function VoiceRadarSvg({ voice }: { voice: VoiceMetrics | null }) {
  const cx = 44;
  const cy = 44;
  const maxR = 32;
  const p = (voice?.power ?? 50) / 100;
  const c = (voice?.composure ?? 50) / 100;
  const t = (voice?.tremor ?? 25) / 100;
  const v = (voice?.volatility ?? 35) / 100;

  // Top: power, Right: composure, Bottom: tremor, Left: volatility
  const pts = [
    `${cx},${cy - maxR * p}`,
    `${cx + maxR * c},${cy}`,
    `${cx},${cy + maxR * t}`,
    `${cx - maxR * v},${cy}`,
  ].join(" ");

  return (
    <svg className="voice-radar-svg" viewBox="0 0 88 88" aria-label="声のレーダーチャート">
      {[1, 0.65, 0.35].map((scale) => (
        <polygon
          key={scale}
          points={`${cx},${cy - maxR * scale} ${cx + maxR * scale},${cy} ${cx},${cy + maxR * scale} ${cx - maxR * scale},${cy}`}
          fill="none"
          stroke="#253342"
          strokeWidth="1"
        />
      ))}
      <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke="#1f2b37" strokeWidth="1" />
      <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke="#1f2b37" strokeWidth="1" />
      <polygon
        points={pts}
        fill="rgba(93, 166, 184, 0.24)"
        stroke="#d4952a"
        strokeWidth="1.6"
      />
      <text x={cx} y="9" textAnchor="middle" fill="#8896a5" fontSize="8">
        気迫
      </text>
      <text x="84" y={cy + 3} textAnchor="end" fill="#8896a5" fontSize="8">
        冷静
      </text>
      <text x={cx} y="85" textAnchor="middle" fill="#8896a5" fontSize="8">
        動揺
      </text>
      <text x="4" y={cy + 3} textAnchor="start" fill="#8896a5" fontSize="8">
        変動
      </text>
    </svg>
  );
}

export function ChatPlayView(props: ChatPlayViewProps) {
  const {
    scenario,
    caseMeta,
    turn,
    trust,
    alert,
    history,
    latestVoice,
    verdict,
    endingTitle,
    endingSummary,
    isRecording,
    recSeconds,
    waveBars,
    isProcessing,
    error,
    turnAudioMap,
    playingTurn,
    textOverride,
    simPreset,
    screenFx,
    showResultModal,
    chatEndRef,
  } = props;

  const avgComposure =
    history.length > 0
      ? Math.round(
          history.reduce((a, h) => a + h.voice.composure, 0) / history.length,
        )
      : 0;
  const totalFillers = history.reduce((a, h) => a + h.voice.fillerCount, 0);
  const rank = computeRank(verdict, trust, alert, history);

  const latestTurn = history.length > 0 ? history[history.length - 1] : null;
  const mood = getOpponentMood(
    trust,
    alert,
    scenario.winTrustThreshold,
    scenario.loseAlertThreshold,
  );
  const activeScripts =
    latestTurn?.gm.nextScripts?.length
      ? latestTurn.gm.nextScripts
      : scenario.scriptGuides;

  return (
    <main className="chat-shell">
      {/* Left Fixed Status Sidebar */}
      <aside className="chat-sidebar">
        <div className="sidebar-case-head">
          <div className="sidebar-case-code">{caseMeta.caseNo}</div>
          <h2 className="sidebar-case-title">{caseMeta.shortTitle}</h2>
        </div>

        <div className="sidebar-portrait">
          <img src={caseMeta.image} alt={scenario.opponentName} />
          <div className="sidebar-portrait-caption">
            <div className="sidebar-opponent-name">{scenario.opponentName}</div>
            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
              {scenario.opponentRole}
            </div>
            <span
              className={`mood-badge ${
                mood.kind === "good"
                  ? "good"
                  : mood.kind === "warn"
                    ? "warn"
                    : ""
              }`}
            >
              {mood.label}
            </span>
          </div>
        </div>

        <div className="sidebar-gauges">
          <div>
            <div className="hud-mini-gauge-top">
              <span>信用度</span>
              <span>
                <strong style={{ color: "#7cd4a6" }}>{trust}%</strong>{" "}
                <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
                  (目標 {scenario.winTrustThreshold}%)
                </span>
              </span>
            </div>
            <div className="hud-mini-track">
              <div className="gauge-fill trust" style={{ width: `${trust}%` }} />
              <div
                className="gauge-marker"
                style={{ left: `${scenario.winTrustThreshold}%` }}
              />
            </div>
          </div>

          <div>
            <div className="hud-mini-gauge-top">
              <span>警戒度</span>
              <span>
                <strong style={{ color: "#f08b8b" }}>{alert}%</strong>{" "}
                <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
                  (限界 {scenario.loseAlertThreshold}%)
                </span>
              </span>
            </div>
            <div className="hud-mini-track">
              <div className="gauge-fill alert" style={{ width: `${alert}%` }} />
              <div
                className="gauge-marker"
                style={{ left: `${scenario.loseAlertThreshold}%` }}
              />
            </div>
          </div>
        </div>

        <div className="sidebar-turn-row">
          <span>
            TURN {Math.min(turn, scenario.maxTurns)} / {scenario.maxTurns}
          </span>
          <div className="turn-pips" aria-hidden="true">
            {Array.from({ length: scenario.maxTurns }).map((_, idx) => (
              <span
                key={idx}
                className={`turn-pip ${
                  idx < history.length
                    ? "done"
                    : idx === history.length && verdict === "continue"
                      ? "active"
                      : ""
                }`}
              />
            ))}
          </div>
        </div>

        <div className="voice-radar-box">
          <VoiceRadarSvg voice={latestVoice} />
          <div className="voice-radar-info">
            <div className="voice-radar-title">VOICE RADAR</div>
            {latestVoice ? (
              <>
                <div>
                  気迫 {latestVoice.power} / 冷静 {latestVoice.composure}
                </div>
                <div>
                  動揺 {latestVoice.tremor} / 言い淀み {latestVoice.fillerCount}回
                </div>
                <div style={{ color: "var(--text-muted)", fontSize: 11 }}>
                  話速 {latestVoice.charsPerSec}文字/秒 ({latestVoice.amivoiceLatencyMs}ms)
                </div>
              </>
            ) : (
              <div>発話すると声の傾向を解析・表示します</div>
            )}
          </div>
        </div>

        {latestVoice && Object.keys(latestVoice.rawParameters).length > 0 && (
          <details>
            <summary
              style={{
                cursor: "pointer",
                fontFamily: "var(--mono)",
                fontSize: 12,
                color: "var(--steel)",
              }}
            >
              AmiVoice 詳細パラメータ (
              {Object.keys(latestVoice.rawParameters).length})
            </summary>
            <div className="raw-table">
              {Object.entries(latestVoice.rawParameters).map(([k, v]) => (
                <div key={k} className="raw-row">
                  <span>{SENTIMENT_PARAM_LABELS[k] ?? k}</span>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
          </details>
        )}

        <details>
          <summary
            style={{
              cursor: "pointer",
              fontFamily: "var(--mono)",
              fontSize: 12,
              color: "var(--text-muted)",
            }}
          >
            案件の背景・登録辞書 ({scenario.profileWords.length}語)
          </summary>
          <p
            style={{
              fontSize: 13,
              color: "var(--text-dim)",
              margin: "8px 0 6px",
              lineHeight: 1.6,
            }}
          >
            {scenario.setting}
          </p>
          <div className="lexicon-list">
            {scenario.profileWords.map((w) => (
              <span key={w.written} className="lex-item">
                {w.written}
              </span>
            ))}
          </div>
        </details>

        <div className="sidebar-actions">
          {history.length > 0 && (
            <button
              type="button"
              className="ctrl-btn"
              onClick={props.onExportJson}
            >
              JSON
            </button>
          )}
          <button
            type="button"
            className="ctrl-btn"
            onClick={props.onRestart}
          >
            やり直す
          </button>
          <button type="button" className="ctrl-btn" onClick={props.onBack}>
            戻る
          </button>
        </div>
      </aside>

      {/* Right Main Chat Area */}
      <section
        className={`chat-main ${
          screenFx === "good"
            ? "fx-flash-good"
            : screenFx === "bad"
              ? "fx-flash-bad"
              : ""
        }`}
      >
        <div className="chat-timeline">
          {/* Opening NPC bubble */}
          <div className="bubble-row npc">
            <span className="bubble-speaker">{scenario.opponentName}</span>
            <div className="chat-bubble">{scenario.openingNpcLine}</div>
          </div>

          {/* Turn-by-turn conversation bubbles */}
          {history.map((h) => {
            const clip = turnAudioMap[h.turn];
            const isPlaying = playingTurn === h.turn;
            const peaks = clip?.peaks ?? [
              24, 48, 72, 38, 64, 88, 52, 30, 62, 78, 44, 28, 56, 84, 60, 34,
              70, 50, 38, 66, 80, 42, 26, 58,
            ];

            return (
              <div key={h.turn} style={{ display: "contents" }}>
                {/* Player voice bubble */}
                <div className="bubble-row player">
                  <span className="bubble-speaker">
                    YOU // TURN {h.turn}
                  </span>
                  <div className="chat-bubble">
                    <div>{h.playerText}</div>

                    {/* Recorded audio playback + waveform */}
                    <div className="voice-clip-bar">
                      {clip ? (
                        <button
                          type="button"
                          className={`clip-play-btn ${isPlaying ? "playing" : ""}`}
                          onClick={() => props.onTogglePlayAudio(h.turn)}
                          title={isPlaying ? "再生を停止" : "録音した声を聞き直す"}
                        >
                          {isPlaying ? "■" : "▶"}
                        </button>
                      ) : (
                        <span
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 11,
                            color: "var(--text-muted)",
                            padding: "0 4px",
                          }}
                        >
                          TEXT
                        </span>
                      )}
                      <div className="clip-wave" aria-hidden="true">
                        {peaks.map((pk, i) => (
                          <div
                            key={i}
                            className={`clip-wave-bar ${i >= peaks.length / 2 ? "amber" : ""}`}
                            style={{ height: `${pk}%` }}
                          />
                        ))}
                      </div>
                      <span className="clip-duration">
                        {clip
                          ? `${clip.durationSec.toFixed(1)}s`
                          : `${h.voice.durationSec.toFixed(1)}s`}
                      </span>
                    </div>

                    <div className="voice-pills-row">
                      <span className="v-pill pwr">気迫 {h.voice.power}</span>
                      <span className="v-pill cmp">
                        冷静 {h.voice.composure}
                      </span>
                      <span className="v-pill trm">動揺 {h.voice.tremor}</span>
                      <span className="v-pill">
                        言い淀み {h.voice.fillerCount}回
                      </span>
                    </div>
                  </div>
                </div>

                {/* NPC response bubble */}
                <div className="bubble-row npc">
                  <span className="bubble-speaker">
                    {scenario.opponentName} // TURN {h.turn} 応答
                  </span>
                  <div className="chat-bubble">
                    <div>{h.gm.npcDialogue}</div>
                    <div className="scene-observation">{h.gm.narration}</div>
                  </div>
                  <div className="npc-impact-row">
                    <span className="impact-chip audit">
                      声の判定: {h.gm.voiceReadout}
                    </span>
                    <span
                      className={`impact-chip ${
                        h.gm.trustDelta >= 0 ? "pos" : "neg"
                      }`}
                    >
                      信用度{" "}
                      {h.gm.trustDelta >= 0
                        ? `+${h.gm.trustDelta}% ↑`
                        : `${h.gm.trustDelta}% ↓`}
                    </span>
                    <span
                      className={`impact-chip ${
                        h.gm.alertDelta <= 0 ? "pos" : "neg"
                      }`}
                    >
                      警戒度{" "}
                      {h.gm.alertDelta >= 0
                        ? `+${h.gm.alertDelta}% ↑`
                        : `${h.gm.alertDelta}% ↓`}
                    </span>
                    <span className="impact-chip">
                      ダイス {h.gm.dice.total}/{h.gm.dice.target} (声
                      {h.gm.dice.voiceModifier >= 0
                        ? `+${h.gm.dice.voiceModifier}`
                        : h.gm.dice.voiceModifier}
                      /論理
                      {h.gm.dice.logicModifier >= 0
                        ? `+${h.gm.dice.logicModifier}`
                        : h.gm.dice.logicModifier}
                      )
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {verdict !== "continue" && (
            <div className={`verdict-box ${verdict}`} style={{ marginTop: 8 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div className="verdict-code">
                    FINAL VERDICT //{" "}
                    {verdict === "victory"
                      ? `交渉成立 (RANK ${rank})`
                      : "交渉決裂 (RANK F)"}
                  </div>
                  <h3 className="verdict-title">{endingTitle}</h3>
                </div>
                <button
                  type="button"
                  className="ctrl-btn"
                  onClick={props.onOpenResultModal}
                >
                  最終リザルト画面を開く
                </button>
              </div>
              <p style={{ margin: 0, color: "var(--text-dim)" }}>
                {endingSummary}
              </p>
            </div>
          )}

          {error && <div className="alert-banner">{error}</div>}
          <div ref={chatEndRef} />
        </div>

        {/* Bottom Fixed Action Dock */}
        <div className="chat-dock">
          <div>
            <div className="dock-scripts-head">
              <span>
                {verdict !== "continue"
                  ? "セッション終了（左の「やり直す」または「戻る」を選択）"
                  : latestTurn?.gm.nextScripts?.length
                    ? `TURN ${turn} の返し台本（声に出して読むだけでOK）`
                    : "そのまま声に出して読める台本案"}
              </span>
            </div>

            {verdict === "continue" && (
              <>
                <div className="dock-scripts-grid">
                  {activeScripts.map((g, idx) => (
                    <div key={idx} className="dock-script-card">
                      <div className="script-guide-top" style={{ marginBottom: 2 }}>
                        <span className="tone-badge">{g.toneLabel}</span>
                        <span className="effect-hint">{g.effectHint}</span>
                      </div>
                      <p className="dock-script-text">「{g.script}」</p>
                      <div className="dock-script-advice">
                        声の出し方: {g.toneAdvice}
                      </div>
                    </div>
                  ))}
                </div>

                {isRecording && (
                  <div
                    className="spectrum-box"
                    style={{ marginTop: 10, height: 32 }}
                    aria-label="録音中音声レベル"
                  >
                    {waveBars.map((h, idx) => (
                      <div
                        key={idx}
                        className={`spectrum-bar ${h > 65 ? "hot" : ""}`}
                        style={{ height: `${h}%` }}
                      />
                    ))}
                  </div>
                )}

                <details style={{ marginTop: 8 }}>
                  <summary
                    style={{
                      cursor: "pointer",
                      fontFamily: "var(--mono)",
                      fontSize: 12,
                      color: "var(--text-muted)",
                    }}
                  >
                    [マイク無しテスト] テキスト＋疑似トーンで送信
                  </summary>
                  <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                    <input
                      type="text"
                      className="manual-select"
                      style={{ flex: 1, minWidth: 220, fontFamily: "var(--sans)", fontSize: 13 }}
                      value={textOverride}
                      onChange={(e) => props.onTextOverrideChange(e.target.value)}
                      placeholder="セリフを入力..."
                    />
                    <select
                      className="manual-select"
                      value={simPreset}
                      onChange={(e) =>
                        props.onSimPresetChange(
                          e.target.value as "calm" | "nervous" | "aggressive",
                        )
                      }
                    >
                      <option value="calm">冷静・落ち着いた声</option>
                      <option value="nervous">動揺・震えた声</option>
                      <option value="aggressive">威圧・荒げた声</option>
                    </select>
                    <button
                      type="button"
                      className="ctrl-btn"
                      style={{ padding: "6px 12px", fontSize: 13 }}
                      disabled={isProcessing || !textOverride.trim()}
                      onClick={props.onSubmitText}
                    >
                      送信
                    </button>
                  </div>
                </details>
              </>
            )}
          </div>

          <div className="dock-mic-col">
            <button
              type="button"
              disabled={isProcessing || verdict !== "continue"}
              className={`dock-mic-btn ${isRecording ? "is-rec" : ""}`}
              onClick={props.onToggleRecord}
            >
              <svg
                width="30"
                height="30"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="2" width="6" height="11" rx="3" />
                <path d="M5 10a7 7 0 0 0 14 0" />
                <line x1="12" y1="17" x2="12" y2="21" />
                <line x1="8" y1="21" x2="16" y2="21" />
              </svg>
              <span style={{ fontSize: 12, fontWeight: 700 }}>
                {isProcessing
                  ? "解析中"
                  : isRecording
                    ? `${recSeconds.toFixed(1)}s`
                    : "REC"}
              </span>
            </button>
            <div className="dock-mic-caption">
              {isProcessing
                ? "AmiVoice & AI 判定中..."
                : isRecording
                  ? "もう一度押して送信"
                  : "押して声で話す"}
            </div>
          </div>
        </div>
      </section>

      {/* Fullscreen Result Modal on Session End */}
      {verdict !== "continue" && showResultModal && (
        <div
          className="result-modal-backdrop"
          onClick={props.onCloseResultModal}
        >
          <div
            className={`result-modal ${verdict}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="result-header-row">
              <div>
                <div className="result-stamp">
                  {verdict === "victory"
                    ? "VERDICT : CLEAR // 交渉成立"
                    : "VERDICT : FAILED // 交渉決裂"}
                </div>
                <h2 className="result-main-title">{endingTitle}</h2>
              </div>
              <div className="result-rank-badge">
                <span className="result-rank-label">RANK</span>
                <span className="result-rank-letter">{rank}</span>
              </div>
            </div>

            <p className="result-summary">{endingSummary}</p>

            <div className="result-stats-grid">
              <div className="result-stat-card">
                <div className="result-stat-label">最終信用度</div>
                <div className="result-stat-value" style={{ color: "#7cd4a6" }}>
                  {trust}%
                </div>
              </div>
              <div className="result-stat-card">
                <div className="result-stat-label">最終警戒度</div>
                <div className="result-stat-value" style={{ color: "#f08b8b" }}>
                  {alert}%
                </div>
              </div>
              <div className="result-stat-card">
                <div className="result-stat-label">平均冷静度</div>
                <div className="result-stat-value" style={{ color: "#8bd0e2" }}>
                  {avgComposure}
                </div>
              </div>
              <div className="result-stat-card">
                <div className="result-stat-label">言い淀み合計</div>
                <div className="result-stat-value">{totalFillers}回</div>
              </div>
            </div>

            <div className="result-modal-actions">
              <button
                type="button"
                className="ctrl-btn"
                onClick={props.onCloseResultModal}
              >
                会話ログを確認する
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={props.onExportJson}
              >
                検証ログJSON保存
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={props.onBack}
              >
                別の案件を選ぶ
              </button>
              <button
                type="button"
                className="ctrl-btn primary"
                style={{ width: "auto" }}
                onClick={props.onRestart}
              >
                もう一度挑戦する
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
