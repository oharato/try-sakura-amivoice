import type { TurnHistoryItem } from "../../shared/types.js";

export function computeRank(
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

interface ResultModalProps {
  verdict: "victory" | "defeat";
  rank: string;
  endingTitle?: string;
  endingSummary?: string;
  trust: number;
  alert: number;
  avgComposure: number;
  totalFillers: number;
  onClose: () => void;
  onExportJson: () => void;
  onBack: () => void;
  onRestart: () => void;
}

export function ResultModal({
  verdict,
  rank,
  endingTitle,
  endingSummary,
  trust,
  alert,
  avgComposure,
  totalFillers,
  onClose,
  onExportJson,
  onBack,
  onRestart,
}: ResultModalProps) {
  return (
    <div className="result-modal-backdrop" onClick={onClose}>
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
          <button type="button" className="ctrl-btn" onClick={onClose}>
            会話ログを確認する
          </button>
          <button type="button" className="ctrl-btn" onClick={onExportJson}>
            検証ログJSON保存
          </button>
          <button type="button" className="ctrl-btn" onClick={onBack}>
            別の案件を選ぶ
          </button>
          <button
            type="button"
            className="ctrl-btn primary"
            style={{ width: "auto" }}
            onClick={onRestart}
          >
            もう一度挑戦する
          </button>
        </div>
      </div>
    </div>
  );
}
