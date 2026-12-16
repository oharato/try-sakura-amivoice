# VOICE VERDICT 設計書・技術知見

## 1. システムアーキテクチャ

```mermaid
flowchart TD
  Browser["Browser UI (Vite + React)<br/>16kHz 1ch PCM WAV録音 + 波形表示"]
  Server["Hono API Server (Node.js / TS)"]
  AmiVoice["AmiVoice API<br/>(同期HTTP / 非同期HTTP ESAS)"]
  Sakura["さくらのAI Engine<br/>(gpt-oss-120b 等 / ZDR)"]

  Browser -->|"POST /api/turn (multipart/form-data)"| Server
  Server -->|"音声 + profileWords + keepFillerToken=1"| AmiVoice
  AmiVoice -->|"文字起こし + 信頼度 + フィラー + 感情パラメータ"| Server
  Server -->|"1ターン=1リクエスト (履歴 + セリフ + 声4ステータス)"| Sakura
  Sakura -->|"構造化JSON (NPC返答・声ツッコミ・増減値)"| Server
  Server -->|"ダイス判定 + 次局面状態"| Browser
```

## 2. コンポーネント構成

- [src/shared/types.ts](file:///home/oharato/workspace/try-sakura-amivoice/src/shared/types.ts): フロント・バックエンド共通型定義、ESAS 20パラメータ日本語ラベル
- [src/shared/scenarios.ts](file:///home/oharato/workspace/try-sakura-amivoice/src/shared/scenarios.ts): SFサスペンス3シナリオ定義、シナリオ別 `profileWords` 辞書、GMシステム指示
- [src/server/amivoice.ts](file:///home/oharato/workspace/try-sakura-amivoice/src/server/amivoice.ts): AmiVoice 同期HTTP / 非同期HTTP（`sentimentAnalysis=True`）クライアント、WAV 16-bit PCM 音響解析（RMSエネルギー・ダイナミックレンジ・無音比率）、フィラー検出、4大ボイスステータス算出
- [src/server/sakura-ai.ts](file:///home/oharato/workspace/try-sakura-amivoice/src/server/sakura-ai.ts): さくらのAI Engine OpenAI互換クライアント、1ターン1リクエスト設計、ダイス補正・勝敗判定、Zodバリデーション＆安全フォールバック
- [src/server/index.ts](file:///home/oharato/workspace/try-sakura-amivoice/src/server/index.ts): Hono HTTP API サーバー（`/api/health`, `/api/scenarios`, `/api/models`, `/api/turn`）
- [src/client/audio.ts](file:///home/oharato/workspace/try-sakura-amivoice/src/client/audio.ts): ブラウザ `AudioContext` による 16kHz 1ch PCM WAV 直接エンコーダ（ffmpeg不要）
- [src/client/App.tsx](file:///home/oharato/workspace/try-sakura-amivoice/src/client/App.tsx): SFサスペンス尋問ターミナルUI

## 3. 開発・検証で得たトラブルシューティング知見（Zenn記事ネタ）

### 3.1 さくらのAI Engine (`gpt-oss-120b`) の `reasoning` トークン消費と `max_tokens`
- `gpt-oss-120b` はレスポンスの `choices[0].message.reasoning` に思考トークンを出力してから `content` を生成する。
- 当初 `max_tokens: 900` でリクエストしたところ、思考トークン消費により JSON が途中で途切れてパース失敗（フォールバック発動）する現象が発生。
- `max_tokens: 2500` に引き上げることで、安定した構造化JSON出力（約4.3秒）を実現した。

### 3.2 AmiVoice 非同期HTTP（感情分析）のキュー待ち vs 同期HTTP（約200ms）の使い分け
- ESAS感情分析20パラメータ（`sentimentAnalysis=True`）は非同期HTTP API（`acp-api-async.amivoice.com/v1/recognitions`）限定だが、混雑時は `status: "queued"` の待機が数十秒以上発生することがある。
- リアルタイム性が命の音声交渉TRPGでは、**同期HTTP API（`acp-api.amivoice.com/v1/recognize`、実測約194〜228ms）** をデフォルトとし、AmiVoiceの `keepFillerToken=1`（フィラー）・単語ごとの `confidence`（信頼度）・`starttime/endtime`（間の詰まり）に、サーバー側でのWAV生波形解析（RMSエネルギー・ダイナミックレンジ）を組み合わせるハイブリッド構成を採用。
- UIから「非同期HTTP ESAS感情20軸」モードにも切り替え可能（25秒で完了しない場合は自動で同期HTTPへフォールバック）。

### 3.3 ブラウザ録音から ffmpeg なしで AmiVoice 最適フォーマットを生成
- ブラウザの `MediaRecorder` が吐く WebM/Opus ではなく、`AudioContext` で直接ダウンサンプリングして **16kHz / 16-bit / モノラル PCM WAV** を生成して送信することで、サーバー側の ffmpeg 依存を完全に排除した。

## 4. Zennfes Autumn 2026 2記事同時応募の構成案

1. **AmiVoice 応募記事（日常部門 / 特別賞狙い）**
   - タイトル案: *「声が震えたら即有罪」—— AmiVoice APIの単語登録・フィラー・感情解析で"声の本音"を裁くSF音声交渉TRPGを作った*
   - 主軸: `profileWords` によるSF固有名詞認識の比較（UIのON/OFFトグルで実測）、非同期ESAS感情20パラメータと同期HTTP（200ms）＋音響ハイブリッドの設計判断、ブラウザ直接16kHz WAVエンコード。
2. **さくら 応募記事（AI Engine 3,000リクエストチャレンジ部門・ものづくり賞狙い）**
   - タイトル案: *無料3,000枠・1ターン1リクエストで回す！さくらのAI Engine × 音声解析で作るSF交渉TRPGのゲームマスター設計*
   - 主軸: 1ターン1リクエストの構造化JSONプロンプト設計、`gpt-oss-120b` の `reasoning` トークン罠と `max_tokens` 調整、6モデル（`gpt-oss-120b` / `GLM-5.3-Flash` / `DeepSeek-V4.1-Flash` / `llm-jp` 等）のTRPGゲームマスター適性比較。
