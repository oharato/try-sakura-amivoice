import type { AmiVoiceMode, HealthState, ModelOption } from "../constants.js";

interface SysFooterProps {
  health: HealthState | null;
  models: ModelOption[];
  selectedModel: string;
  amivoiceMode: AmiVoiceMode;
  useProfileWords: boolean;
  onModelChange: (model: string) => void;
  onAmivoiceModeChange: (mode: AmiVoiceMode) => void;
  onUseProfileWordsChange: (enabled: boolean) => void;
}

export function SysFooter({
  health,
  models,
  selectedModel,
  amivoiceMode,
  useProfileWords,
  onModelChange,
  onAmivoiceModeChange,
  onUseProfileWordsChange,
}: SysFooterProps) {
  const sakuraUsed = health?.usage?.sakuraRequests ?? 0;
  const sakuraQuota = health?.usage?.sakuraQuota ?? 3000;
  const sakuraRemain = Math.max(0, sakuraQuota - sakuraUsed);

  const amivoiceUsedSec = Math.round(health?.usage?.amivoiceSeconds ?? 0);
  const amivoiceQuotaSec = health?.usage?.amivoiceQuotaSeconds ?? 3600;
  const amivoiceRemainMin = Math.max(
    0,
    Math.round(((amivoiceQuotaSec - (health?.usage?.amivoiceSeconds ?? 0)) / 60) * 10) / 10,
  );

  return (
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
              {sakuraUsed} / {sakuraQuota} req
            </strong>{" "}
            (残目安 {sakuraRemain}) ｜ AMIVOICE無料枠(本アプリ計測):{" "}
            <strong style={{ color: "#f2ca7e" }}>
              {amivoiceUsedSec}s / 60分
            </strong>{" "}
            (残目安 {amivoiceRemainMin}分)
          </span>
        </summary>
        <div className="sys-config-grid">
          <label className="sys-field">
            <span>JUDGE MODEL:</span>
            <select
              value={selectedModel}
              onChange={(e) => onModelChange(e.target.value)}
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
              onChange={(e) => onAmivoiceModeChange(e.target.value as AmiVoiceMode)}
            >
              <option value="sync">SYNC-HTTP + WAV ACOUSTICS (LOW LATENCY)</option>
              <option value="async-sentiment">ASYNC-HTTP + ESAS 20-AXIS</option>
            </select>
          </label>

          <label className="sys-field" style={{ cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={useProfileWords}
              onChange={(e) => onUseProfileWordsChange(e.target.checked)}
            />
            <span>DOMAIN LEXICON (profileWords)</span>
          </label>
        </div>
      </details>
    </footer>
  );
}
