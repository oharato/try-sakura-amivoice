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

## ドキュメント

- [docs/design.md](file:///home/oharato/workspace/try-sakura-amivoice/docs/design.md): アーキテクチャ、音声解析ロジック、トラブルシューティング知見、Zenn 2記事同時応募の構成案
