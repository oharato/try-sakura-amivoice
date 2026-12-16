---
title: "無料3,000枠・1ターン1リクエスト！さくらのAI Engineで作るSF音声交渉TRPGのゲームマスター設計"
emoji: "⚖️"
type: "tech"
topics: ["sakura", "さくらのai", "typescript", "llm", "zennfes2026"]
published: true
---

## はじめに

「さくらのAI Engine」の無償プラン（月間3,000リクエスト・OpenAI互換API・Zero Data Retention）を使って、**声の気迫と震えで運命が変わる SFサスペンス音声交渉TRPG『VOICE VERDICT』** を制作しました。

> **TRPG（テーブルトークRPG）とは？**
> プレイヤーとゲームマスター（進行役）が会話しながら、サイコロの出目で成否を決めて物語を進める対話型ゲームです。本作では **さくらのAI Engine がゲームマスター役** を務めます。

プレイヤーがマイクで弁明・交渉すると、音声認識（AmiVoice API）が「セリフ」と「声のステータス（気迫・冷静・動揺・言い淀み）」を抽出し、**さくらのAI Engine** がゲームマスター兼相手キャラクター（AI裁判官・保安検問官・暴走AI）として「言葉と声のギャップ」を突きながら物語を分岐させます。

- 本記事（**さくらのAI Engine 視点**）：無料3,000枠を意識した **1ターン＝1リクエストの構造化JSON設計**、**`gpt-oss-120b` の `reasoning` トークンで踏んだ罠**、**LLM本文とゲーム状態の数値矛盾をなくした設計**、**AI臭い台詞を消したプロンプト調整** をまとめます。
- AmiVoice API 視点の記事（ESAS感情20パラメータのゲーム変換・単語登録・フィラー検出・同期HTTPフォールバック設計など）はこちら：
  - https://zenn.dev/oharato/articles/voice-verdict-amivoice-trpg
- 公開デモ（Cloudflare Workers / HTTPS マイク録音対応）：
  - https://voice-verdict.oharato.workers.dev
- ソースコード（GitHub）：
  - https://github.com/oharato/try-sakura-amivoice

---

## 作ったもの：『VOICE VERDICT』

![VOICE VERDICT トップ画面（3つのSFサスペンス交渉シナリオ選択）](/images/top-screen.jpg)

3つのSFサスペンス案件から選び、3〜4ターン以内に相手の信用度を目標値（75〜80%）まで引き上げればクリアとなるブラウザゲームです。

1. **CASE 01: AI最高裁『THEMIS-9』**（無罪弁明・全4発言）
2. **CASE 02: 第7軌道港 検問突破**（保安検問でのハッタリ突破・全3発言）
3. **CASE 03: 暴走AI『プロメテウス』交渉**（人質解放交渉・全4交信）

毎ターンの成否は、TRPG定番の **20面サイコロ（`1d20`）＋ 声の補正（`-5〜+5`）＋ セリフの論理補正（`-5〜+5`）** が目標値 `13` を超えるかで判定し、大成功（20以上）や失敗（9以下）に応じて信用度・警戒度にボーナス／ペナルティが加算されます。

![VOICE VERDICT プレイ画面クローズアップ（THEMIS-9との対話・声の判定・ダイス結果）](/images/closeup-voice-bubble.jpg)

![VOICE VERDICT クリアリザルト画面（信用度77%・警戒度30%・RANK B）](/images/closeup-result-clear.jpg)

![VOICE VERDICT 交渉決裂リザルト画面（信用度64%・警戒度41%・RANK F）](/images/closeup-result-failed.jpg)

---

## さくらのAI Engine を選んだ理由とアーキテクチャ

- **OpenAI互換API（`https://api.ai.sakura.ad.jp/v1/chat/completions`）** なので、標準 `fetch` だけで軽量に組み込める。
- **国内完結・Zero Data Retention（ZDR）**：音声文字起こしテキストを学習・保存されない環境で扱える安心感。
- **複数モデルの切り替えが容易**：`/v1/models` で確認できた以下のモデルをUI下部の診断ドロワーからリアルタイムに切り替え可能にしました。
  - `gpt-oss-120b`（デフォルト・日本語のロールプレイとJSON構造化が安定）
  - `preview/GLM-5.3-Flash`
  - `preview/DeepSeek-V4.1-Flash-1017`
  - `preview/gemma-4-31B-it`
  - `preview/Qwen3.6-35B-A3B`
  - `llm-jp-3.1-8x13b-instruct4`

```mermaid
sequenceDiagram
  autonumber
  actor Player as 🎙️ プレイヤー (Browser)
  participant Server as ⚡ Hono サーバー
  participant AmiVoice as 🗣️ AmiVoice API (v2)
  participant Sakura as 🌸 さくらのAI Engine

  Player->>Server: WAV音声送信 (POST /api/turn)
  Server->>AmiVoice: 音声認識 ＋ ESAS感情20軸解析
  AmiVoice-->>Server: 文字起こし ＋ 声4ステータス ＋ 言い淀み回数
  Note over Server: シナリオ指示 ＋ 会話履歴 ＋ 声データを<br/>1つのプロンプトに統合
  Server->>Sakura: POST /v1/chat/completions (1ターン=1リクエスト)<br/>model: gpt-oss-120b, max_tokens: 2500
  Sakura-->>Server: 一括構造化JSON<br/>(NPC返答・声所見・論理補正・増減・次ターン台本2案)
  Note over Server: Zodスキーマ検証 ＋ サーバー側ダイス判定<br/>(1d20 ＋ 声補正 ＋ 論理補正) で勝敗確定
  Server-->>Player: 整合性保証済みの判定結果 ＋ 次ターン台本2案
```

---

## 設計の工夫と開発中に踏んだ3つの罠

### 工夫1：無料3,000枠を最大限活かす「1ターン＝1リクエスト」一括JSON設計

TRPGのゲームマスターをAIに任せると、「NPCの返答生成」「声の評価」「次ターンの選択肢（台本ヒント）生成」「エンディング生成」とリクエストが細切れになりがちです。

今回は**無料3,000リクエストを無駄なく使う**ため、1回のリクエストで以下すべてを厳格なJSONオブジェクトとして一括返却させる設計にしました。

```ts
const ScriptGuideSchema = z.object({
  toneLabel: z.string().min(1),
  toneAdvice: z.string().min(1),
  script: z.string().min(1),
  effectHint: z.string().min(1),
});

const GmOutputSchema = z.object({
  npcDialogue: z.string().min(1),       // 相手の返答セリフ
  voiceReadout: z.string().min(1),      // 声の鑑定所見（1行）
  narration: z.string().min(1),         // 情景描写
  logicModifier: z.number().int().min(-5).max(5).default(0), // 論理補正
  trustDelta: z.number().int().min(-35).max(35),
  alertDelta: z.number().int().min(-35).max(35),
  nextHint: z.string().optional(),
  nextScripts: z.array(ScriptGuideSchema).max(2).optional(), // 次ターンの返し台本2案
  endingTitle: z.string().optional(),
  endingSummary: z.string().optional(),
});
```

特に効いたのが **`nextScripts`（次ターンの返し台本2案）の同時生成** です。
テストプレイ中に「相手から『ログ番号を出せ』と追及されたとき、次に何を喋ればいいか迷う」という課題が出ましたが、同じ1リクエストの中で「相手の新しい追及に合わせた具体的な返し台本＋声の出し方アドバイス（2パターン）」を生成してUIを自動更新するようにしたところ、**追加リクエスト0回**で劇的に遊びやすくなりました。

1プレイ（2〜4ターン）あたりの消費はわずか **2〜4リクエスト**。月間無料3,000リクエストあれば **750〜1,000プレイ** まわせます。

---

### 罠1：`gpt-oss-120b` の `reasoning` トークン消費で JSON が途切れる

開発初期、`max_tokens: 900` で `gpt-oss-120b` を呼び出したところ、HTTP 200 で返ってくるにもかかわらず JSON パースが毎回失敗してフォールバック文言が出てしまう現象に遭遇しました。

生レスポンスを確認して原因が判明しました。

```json
{
  "choices": [{
    "message": {
      "role": "assistant",
      "content": "...",
      "reasoning": "The user wants only the JSON as response..."
    }
  }]
}
```

`gpt-oss-120b` は内部の思考プロセスを `reasoning` フィールドに出力してから `content` を生成するため、`max_tokens: 900` では思考トークンだけで上限付近まで消費してしまい、日本語JSONの後半が途切れていたのです。

**対策**: `max_tokens` を **`2500`** に引き上げたところ、約 3.5〜4.7秒で安定したJSON出力が得られるようになりました。また万一モデルが Markdown のコードフェンス（```` ```json ... ``` ````）を混ぜても抽出できるよう `extractJsonObject()` ＋ `Zod` バリデーション＋安全フォールバックを入れています。

---

### 罠2：LLM本文の「数値」とサーバー計算値がズレる問題

実際にクリアまでテストプレイした際、**左サイドバーの最終信用度は `91%` なのに、中央のエンディング本文では「信頼度は81%に達し、警戒度は40%に低下した」と書かれる**バグが見つかりました。

原因は責務の混在でした。
1. LLMが「信用度+30%（51% → 81%）」と頭の中で計算して `endingSummary` に「81%」と書く
2. その後、サーバー側で TRPG のダイス判定（`1d20 + 声補正 + 論理補正`）を振り、クリティカルボーナス `+10%`（警戒 `-8%`）を上乗せした結果、実ステータスが `91% / 32%` になった

**対策**:
- 数値計算と勝敗判定の正（Single Source of Truth）は**サーバー側に完全統一**。
- プロンプトに「**信用度や警戒度の具体的な％数値はシステム側で表示するため、`endingSummary` 本文には絶対に書かないこと**」と明記。
- 結果表示はモーダルUIのスコアカードに集約することで、数値矛盾をゼロにしました。

---

### 罠3：LLM特有の「芝居がかったAI臭い台詞」と英語変数名の漏れ

初期プロンプトでは、相手キャラが「ふふ、興味深い主張だな」「その声の揺らぎまでは誤魔化せないぞ」といったテンプレ台詞を連発し、声の判定欄にも `tremor 59, composure 46` のような英語キー名が生で出てしまいました。

そこでシステムプロンプトに以下を明文化しました。
- 禁止ワードを具体指定（「興味深い」「ふふ」「見事だ」「新たな局面が〜」などの芝居がかった言い回しを禁止し、司法審問・現場検問・危機管理交渉の乾いた実務日本語で書く）。
- `voiceReadout` に英語キー名（`tremor` 等）を出さず、「声の震え」「言い淀み1回」「落ち着いた声調」といった自然な日本語で出力させる。

これだけで会話のリアリティが一気に上がり、実プレイでも以下のような緊張感あるやり取りが生成されるようになりました。

> **THEMIS-9**: 「提示された携帯認証データは確認しましたが、ハッシュ値や署名の具体的な数値が示されていません。第3地下区画入退室ログ（ID 6番号A-7423）のタイムスタンプと、検出された不正ハッシュの16進表記を提示してください。」
> **声の判定**: `声は落ち着いており、震えはほとんど検出されません。言い淀みなしで安定した発話です。`

---

## 6モデル実測比較：TRPGゲームマスターに最適なモデルは？

さくらのAI Engine で利用できる6つのモデルに対し、同一のシナリオ（CASE 01: AI最高裁 THEMIS-9）・同一のプレイヤー発話・同一の音声ステータスで1ターン分のGM判定（厳格JSON＋`nextScripts` 2案の同時生成、`max_tokens: 2500`）を並列実行して比較しました。

| モデル | 実測速度 | JSON準拠 | 次ターン台本(2案) | 所感・TRPGゲームマスター適性 |
| :--- | :---: | :---: | :---: | :--- |
| **`gpt-oss-120b`** | **6.9秒** | ◎ 完璧 | ◎ 2案 | **最推奨**。速度・安定性・自然な日本語ロールプレイのバランスが最も高い。 |
| **`preview/gemma-4-31B-it`** | **7.2秒** | ◎ 完璧 | ◎ 2案 | ほぼ同速。「供述を受理。」など硬質なSF司法調の文体が世界観に非常に合う。 |
| **`preview/DeepSeek-V4.1-Flash-1017`** | 11.8秒 | ◎ 完璧 | ◎ 2案 | 「暫定的扱いとする」など重厚で鋭い台詞回し。やや待ち時間が長め。 |
| `preview/GLM-5.3-Flash` | 18.7秒 | × 途中切れ | × 0案 | 思考トークン消費が重く、`max_tokens: 2500` でもJSON末尾が途切れてフォールバック。 |
| `preview/Qwen3.6-35B-A3B` | 13.0秒 | × 空応答 | × 0案 | 本文が空応答となりフォールバック。 |
| `llm-jp-3.1-8x13b-instruct4` | 6.2秒 | × スキーマ外 | × 0案 | 応答は最速だが、指定したJSONキーとは別のスキーマを出力してフォールバック。 |

結果として、厳格なJSONスキーマ出力と日本語ロールプレイを両立する用途では **`gpt-oss-120b`**（安定性重視）または **`preview/gemma-4-31B-it`**（硬派な文体重視）の2択が優秀でした。

---

## 公開デモ（Cloudflare Workers）と無料枠保護

ブラウザからすぐ試せるよう、**Cloudflare Workers**（https://voice-verdict.oharato.workers.dev ）にデプロイしています。

- **`cf` CLI + `cloudflare.config.ts` 構成**: `wrangler.jsonc` を使わず、`@cloudflare/vite-plugin` 2.0 と型付き `cloudflare.config.ts` で React フロントエンドと Hono API Worker を一括ビルド・デプロイ（Node.js ローカル実行と API ルーターを `src/server/app.ts` で共通化）。
- **無料枠を守る3層ガード（Cloudflare KV）**: さくらのAI Engine の月3,000リクエスト枠が公開直後に枯渇しないよう、**IP別 12ターン/日・全体 80 req/日・月間ハード上限 2,500 req・Same-Origin 検証** を Worker 側で強制しています。
- **Workers Logs（Observability）**: `cloudflare.config.ts` で `observability.logs.persist: true` を有効化し、アクセスログと構造化プレイログ（モデル・レイテンシ・勝敗）を Cloudflare ダッシュボードから確認できるようにしました。

---

## まとめ

- さくらのAI Engine（`gpt-oss-120b`）の無償3,000リクエスト枠でも、**1ターン＝1リクエストの一括JSON設計**にすれば、会話応答・声の講評・次ターン台本自動生成まで含めたリッチな音声TRPGが軽快に動きました。
- Reasoning系モデル（`gpt-oss-120b`）で構造化JSONを扱う際の **`max_tokens` 余裕設計** や、**LLMの自然言語出力とサーバー側ゲーム状態の責務分離** など、実際に動かして初めて見えた知見も得られました。

音声解析（AmiVoice API）側の詳しい実装は、もう一方の応募記事にまとめていますので、あわせてご覧いただけると嬉しいです！
