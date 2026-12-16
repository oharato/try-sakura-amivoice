import type { VoiceMetrics } from "../../shared/types.js";

export function VoiceRadarSvg({ voice }: { voice: VoiceMetrics | null }) {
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
