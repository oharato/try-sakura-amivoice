import type { Scenario } from "../../shared/types.js";
import { CASE_VISUAL_META } from "../constants.js";

interface LandingViewProps {
  scenarios: Scenario[];
  onStartScenario: (scenario: Scenario) => void;
}

export function LandingView({ scenarios, onStartScenario }: LandingViewProps) {
  return (
    <div className="landing-wrap">
      <section className="landing-hero">
        <div className="radar-stage">
          <div className="radar-side-left">
            <div>FREQUENCY: 440–3200 Hz</div>
            <div>RESONANCE: LOCKED</div>
            <div style={{ color: "var(--steel)" }}>SAMPLING: 16kHz / PCM</div>
          </div>

          <svg className="radar-svg" viewBox="0 0 240 240" aria-hidden="true">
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
            <path
              d="M44 120 Q60 92 76 120 T108 120 T140 120 T172 120 T196 120"
              fill="none"
              stroke="#5da6b8"
              strokeWidth="1.4"
              opacity="0.55"
            />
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
              onClick={() => onStartScenario(s)}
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
                    onStartScenario(s);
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
  );
}
