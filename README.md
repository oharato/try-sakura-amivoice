# VOICE VERDICT — SFサスペンス音声交渉TRPG

**言葉だけでなく、「声の気迫・震え・ためらい」まで裁かれる。**

[Zennfes Autumn 2026](https://zenn.dev/events/zennfes-autumn-2026) の2つのコンテスト（**AmiVoice API** × **さくらのAI Engine**）同時応募向けに制作した、ブラウザで遊べるSFサスペンス音声交渉TRPGです。

## 主な特徴

- **デュアル判定（セリフの論理 × 声の生体データ）**
  - **AmiVoice API** がSF固有名詞の単語登録（`profileWords`）、フィラー検出（`keepFillerToken=1`）、単語信頼度（`confidence`）、発話間隔、および感情分析（ESAS 20パラメータ）を解析。
  - 4大ボイスステータス（🔥気迫・威圧 / 🛡️確信・冷静 / 😰動揺・震え / ⚡感情振れ幅）を算出し、TRPGの `1d20` ダイス補正に直結。
  - **さくらのAI Engine**（国内完結・Zero Data Retention、`gpt-oss-120b` 等6モデル切替対応）がゲームマスターとして「強気なセリフなのに声が震えている」といったギャップを見抜きながら物語を分岐。
- **SFサスペンス 3シナリオ収録**
  1. **CASE-01: AI最高裁『THEMIS-9』無罪弁明**（論理と冷静さが鍵）
  2. **CASE-02: 第7軌道エレベーター検問突破**（気迫と確信のハッタリが鍵）
  3. **CASE-03: 暴走AI『プロメテウス』人質解放交渉**（誠実な情熱と落ち着いた説得が鍵）
- **2つのAmiVoice解析モードをUIから切替可能**
  - **同期HTTP＋音響ハイブリッド（デフォルト）**: 約200〜500msの低遅延でサクサク交渉。AmiVoiceの単語信頼度・フィラー・発話間＋WAV生波形のRMSエネルギー/ダイナミックレンジを統合。
  - **非同期HTTP ESAS感情20軸**: `sentimentAnalysis=True` による20パラメータ精密解析（キュー待ちタイムアウト時は自動で同期HTTPにフォールバック）。
- **検証・記事執筆サポート機能**
  - `profileWords` 単語登録の ON/OFF トグル
  - さくらのAI Engine モデル切替＆無料3,000リクエスト消費カウンター
  - プレイ結果・全ターン音声解析データの **JSONエクスポート**
  - マイク無し環境でも動作検証できるテキスト＋疑似声トーン送信モード

## セットアップ & 起動手順

### 前提
- `mise` で Node.js / pnpm を管理しています（`.mise.toml` 参照）。
- `.env` に以下を設定してください。

```env
AMIVOICE_KEY=your_amivoice_appkey
SAKURA_AI_KEY=your_sakura_ai_engine_token
```

### インストール & 起動

```bash
pnpm install

# 開発モード（バックエンド :3001 + フロントエンド :5173 を同時起動）
pnpm run dev
```

ブラウザで `http://localhost:5173` を開いてプレイできます。

### 本番ビルド & 単一サーバー起動

```bash
pnpm run build:client
pnpm run start
# → .certs/cert.pem と .certs/key.pem がある場合は https://0.0.0.0:3001（同LANマイク録音対応）＋ http://0.0.0.0:3002 で起動
#    証明書が無い場合は http://0.0.0.0:3001 で起動
```

### 実APIスモークテスト

```bash
pnpm run test:api
```

## Cloudflare Workers デプロイ（`cf` CLI + `cloudflare.config.ts`）

公開デモ: `https://voice-verdict.oharato.workers.dev`

`wrangler.jsonc` を使わず、`cf` CLI v1 + `@cloudflare/vite-plugin` 2.0 + 型付き [`cloudflare.config.ts`](file:///home/oharato/workspace/try-sakura-amivoice/cloudflare.config.ts) でフロントエンド（React SPA）と Hono API Worker を一括デプロイしています。

```bash
# 初回ログイン（ブラウザ OAuth デバイス認証）
cf auth login --no-browser

# ビルド検証
cf build

# シークレット（AMIVOICE_KEY / SAKURA_AI_KEY）を .env から安全にアップロードしつつデプロイ
# ※ USAGE_KV (Cloudflare KV) も初回デプロイ時に自動プロビジョニングされます
cf deploy --secrets-file .env
```

### 公開デモ向け 無料枠保護（3層ガード）

AmiVoice API（月60分無料）および さくらのAI Engine（月3,000 req 無料）の無料枠を急激に消費されないよう、[`src/server/rate-limit.ts`](file:///home/oharato/workspace/try-sakura-amivoice/src/server/rate-limit.ts) と [`src/server/app.ts`](file:///home/oharato/workspace/try-sakura-amivoice/src/server/app.ts) で以下を強制しています（Cloudflare KV `USAGE_KV` に永続化、JST 0時リセット）：

1. **IP別 1日上限**: 1 IP あたり **12ターン / 日**（約3ゲーム分、IPはSHA-256ハッシュ保存）→ 超過時は HTTP `429`
2. **全体 日次・月次ハード上限**:
   - さくらのAI Engine: **80 req / 日**、月間ハード上限 **2,500 req**（無料枠 3,000 req の手前で停止）
   - AmiVoice API: **300秒（5分）/ 日**、月間ハード上限 **3,000秒（50分）**（無料枠 60分の手前で停止。超過後もテキスト直接入力モードは体験可能）
3. **音声サイズ・Same-Origin・任意パスコード保護**:
   - 1発話の音声サイズ上限 **800KB（約25秒）** → 超過時は HTTP `413`
   - `POST /api/turn` は `Origin` / `Referer` の同一オリジン検証を実施（外部からのスクリプト直叩きは HTTP `403`）
   - シークレット `DEMO_PASSCODE` を設定した場合のみ `X-Demo-Passcode` ヘッダーによる限定公開に対応

### アクセスログ・プレイログの確認（Cloudflare Observability）

`cloudflare.config.ts` で `observability.logs.persist: true` を有効化しています。

- **ダッシュボード**: `Workers & Pages` → `voice-verdict` → **Observability / Logs** からアクセスログと構造化プレイログ（`turn.completed`, `turn.rate_limited` 等）を検索可能
- **リアルタイム監視**: `cf observability tail --worker voice-verdict`
- **過去ログ検索**:
  ```bash
  TO=$(date +%s000)
  FROM=$((TO - 3600000))
  cf o11y telemetry query \
    --query-id recent-events \
    --view events \
    --timeframe-from "$FROM" \
    --timeframe-to "$TO" \
    --parameters-filters '[{"key":"$metadata.service","operation":"eq","type":"string","value":"voice-verdict"}]' \
    --limit 20
  ```
- **日次・月次集計**: Cloudflare KV `voice-verdict-usage-kv` の `day:YYYY-MM-DD` / `month:YYYY-MM` キーで確認可能

## ディレクトリ構成（`src/`）

```text
src/
├── worker.ts                    # Cloudflare Workers エントリポイント
├── shared/
│   ├── types.ts                 # 共通型定義（ESAS 20軸ラベル含む）
│   └── scenarios.ts             # SFサスペンス 3シナリオ定義・profileWords
├── server/
│   ├── app.ts                   # Node.js / Cloudflare Workers 共通 Hono API ルーター
│   ├── index.ts                 # ローカル Node.js サーバー起動（HTTP/HTTPS）
│   ├── amivoice.ts              # AmiVoice Async v2 (ESAS 20軸) / Sync HTTP 解析クライアント
│   ├── sakura-ai.ts             # さくらのAI Engine クライアント & サーバー側 1d20 ダイス判定
│   ├── rate-limit.ts            # Cloudflare KV ベースの 3層レート制限・無料枠ハードキャップ
│   ├── usage.ts                 # ローカル Node.js 向け月間消費量カウンター (.usage.json)
│   └── logger.ts                # 構造化ログ（Node.js は logs/*.jsonl 出力、Workers は console 出力）
└── client/
    ├── App.tsx                  # アプリ全体の状態管理・録音/再生オーケストレーション
    ├── ChatPlayView.tsx         # 交渉チャット画面（音声波形再生・感情バッジ・台本ガイド）
    ├── api.ts                   # フロントエンド API クライアント
    ├── constants.ts             # 画面定数・メタデータ・型定義
    ├── audio.ts                 # 16kHz 16-bit mono PCM WAV エンコーダ & 波形ピーク抽出
    ├── sound.ts                 # Web Audio API 動的BGM（自動ダッキング）& 効果音エンジン
    └── components/
        ├── LandingView.tsx      # トップ画面（レーダーUI & 3案件カード）
        ├── SysFooter.tsx        # 無料枠カウンター & モデル/ASRパイプライン切替フッター
        ├── VoiceRadarSvg.tsx    # 4軸ボイスレーダーチャート SVG
        └── ResultModal.tsx      # 最終リザルトモーダル & ランク判定 (S〜F)
```

## ドキュメント

- [docs/design.md](file:///home/oharato/workspace/try-sakura-amivoice/docs/design.md): アーキテクチャ、音声解析ロジック、トラブルシューティング知見、Zenn 2記事同時応募の構成案
