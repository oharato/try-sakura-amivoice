---
title: "声が震えたら即バレる。AmiVoice APIで「言葉×声の本音」を裁くSF音声交渉TRPG『VOICE VERDICT』を作った"
emoji: "🎙️"
type: "tech"
topics: ["amivoice", "typescript", "react", "hono", "zennfes2026"]
published: true
---

## はじめに

「口では強気にアリバイを主張しているのに、声がわずかに震えていて言い淀んでいる」——そんな**言葉と声のギャップ**まで見抜かれる交渉ゲームがあったら面白いのではないか。

そう考えて、**AmiVoice API** と **さくらのAI Engine** を組み合わせたブラウザ版 SFサスペンス音声交渉TRPG **『VOICE VERDICT』** を制作しました。

> **TRPG（テーブルトークRPG）とは？**
> プレイヤーとゲームマスター（進行役）が会話しながら、サイコロの出目とキャラクターの能力で成否を決めて物語を進める対話型ゲームです。本作ではゲームマスターを AI が担当し、**プレイヤーの「声の感情」がサイコロの補正値になります**。

- 本記事（**AmiVoice API 視点**）：**感情分析20パラメータ（ESAS / `sentimentAnalysis=True`）のゲームパラメータ変換**・単語登録（`profileWords`）・フィラー検出（`keepFillerToken=1`）・キュー混雑時の同期HTTP自動フォールバック・ブラウザ直接WAVエンコードの実装知見をまとめます。
- さくらのAI Engine 視点の記事（ゲームマスターの1ターン1リクエストJSON設計・`gpt-oss-120b` の `reasoning` トークン検証など）はこちら：
  - https://zenn.dev/oharato/articles/voice-verdict-sakura-ai-engine
- 公開デモ（Cloudflare Workers / HTTPS マイク録音対応）：
  - https://voice-verdict.oharato.workers.dev
- ソースコード（GitHub）：
  - https://github.com/oharato/try-sakura-amivoice

---

## 作ったもの：『VOICE VERDICT』

![VOICE VERDICT トップ画面（3つのSFサスペンス交渉シナリオ選択）](/images/top-screen.jpg)

プレイヤーはマイクに向かってキャラクターとして弁明・交渉を行います。収録シナリオは以下の3つです。

1. **CASE 01: AI最高裁『THEMIS-9』**（無罪弁明・全4発言）
2. **CASE 02: 第7軌道港 検問突破**（保安検問でのハッタリ突破・全3発言）
3. **CASE 03: 暴走AI『プロメテウス』交渉**（人質解放交渉・全4交信）

### ゲーム画面（チャットタイムライン＋声の可視化）

![VOICE VERDICT プレイ画面クローズアップ（録音波形再生・気迫/冷静/動揺バッジ・声の判定）](/images/closeup-voice-bubble.jpg)

自分の発言吹き出しの中には、**録音した自分の声をその場で聞き直せる再生プレイヤー＆実波形バー**と、AmiVoice（ESAS感情20パラメータ）から算出した4つの指標（**気迫・冷静・動揺・言い淀み回数**）が表示されます。

相手（THEMIS-9 など）は「何を言ったか（論理）」だけでなく「どう言ったか（声の落ち着き・震え）」を突き合わせて反応し、信用度が目標値（75%等）を超えれば交渉成立となります。

![VOICE VERDICT クリアリザルト画面（信用度77%・警戒度30%・RANK B）](/images/closeup-result-clear.jpg)

---

## 1ターンの処理フロー（システム構成）

```mermaid
sequenceDiagram
  autonumber
  actor Player as 🎙️ プレイヤー (Browser)
  participant Server as ⚡ Hono サーバー
  participant AmiVoice as 🗣️ AmiVoice API (v2)
  participant Sakura as 🌸 さくらのAI Engine

  Player->>Player: AudioContext で 16kHz PCM WAV 生成<br/>＋ 波形ピーク抽出
  Player->>Server: POST /api/turn (WAV音声)
  Server->>AmiVoice: POST /v2/recognitions<br/>(sentimentAnalysis=True, profileWords, keepFillerToken=1)
  AmiVoice-->>Server: sessionid 返却
  loop 完了までポーリング (最大25秒)
    Server->>AmiVoice: GET /v2/recognitions/{sessionid}
    AmiVoice-->>Server: status (queued / processing / completed)
  end
  Note over Server: ESAS 20軸 ＋ フィラー回数から<br/>4大ボイスステータス算出<br/>(混雑タイムアウト時は同期HTTPへ自動切替)
  Server->>Sakura: Chat Completions (1ターン=1リクエスト)
  Sakura-->>Server: JSON (NPC返答・声所見・増減・次ターン台本2案)
  Server-->>Player: 判定結果 ＋ 信用度/警戒度更新
  Player->>Player: チャット表示・波形再生・効果音/演出
```

---

## 技術的な工夫と実測知見

### 1. AmiVoice 感情分析20パラメータ（ESAS）をゲームの4大ボイスステータスへ変換

本アプリの主役は、AmiVoice 非同期HTTP API の **`sentimentAnalysis=True`** オプションで取得できる **ESAS（Emotional Speech Analysis System）感情分析20パラメータ** です。

ESAS は発話区間（約2秒ごと）に対して、以下の **20種類の感情・心理指標** を数値で返します。

- **ゲーム判定に使う15項目** → プレイヤーが直感的に理解できるよう **4大ボイスステータス（0〜100）** に集約
- **その他の5項目** → `content`（満足）・`intensive_thinking`（熟考）・`imagination_activity`（想像活動）・`atmosphere`（雰囲気）・`anticipation`（期待）は詳細パラメータ欄にそのまま表示

| ゲーム内の4大ステータス | 集約する ESAS パラメータ | ゲームでの役割 |
| :--- | :--- | :--- |
| **気迫 (`power`)** | `energy`（エネルギー）, `passionate`（情熱）, `aggression`（攻撃性） | 検問突破などのハッタリ・押し出しの強さ |
| **冷静 (`composure`)** | `confidence`（確信）, `concentration`（集中）, `brain_power`（思考力）, `emo_cog`（感情/論理比） | AI裁判や交渉での説得力・落ち着き |
| **動揺 (`tremor`)** | `stress`（ストレス）, `hesitation`（ためらい）, `uncertainty`（不確実さ）, `embarrassment`（困惑）, `upset`（動揺） ＋ **フィラー回数ペナルティ** | 高いと「声が震えている」「嘘をついている」とAIに見抜かれる |
| **変動 (`volatility`)** | `excitement`（興奮）, `extreme_emotion`（極端感情）, `dissatisfaction`（不満） | 高すぎると暴走AIの警戒度を刺激する |

発話全体の区間平均を取り、以下のように4大ステータスへ変換しています。

```ts
// ESAS 感情20パラメータ → ゲーム用4大ステータスへの変換（src/server/amivoice.ts 抜粋）
power = avgKeys(raw, ["energy", "passionate", "aggression"], 50);
composure = avgKeys(
  raw,
  ["confidence", "concentration", "brain_power", "emo_cog"],
  50,
);
tremor = clamp(
  avgKeys(
    raw,
    ["stress", "hesitation", "uncertainty", "embarrassment", "upset"],
    45,
  ) + fillers.length * 6,
);
volatility = avgKeys(
  raw,
  ["excitement", "extreme_emotion", "dissatisfaction"],
  45,
);
```

なお、AmiVoice 非同期HTTP API には `v1` と `v2` がありますが、公式仕様として以下の違いがあります。

- **`v1/recognitions`**: 直列処理で、**2026年12月31日を目処に提供終了予定**。発話区間がない音声でも一度ジョブ登録（`queued`）されてからエラーになる。
- **`v2/recognitions`**: 発話区間を分割して**並列処理（高速化）**し、`sentimentAnalysis=True` にも対応済み。発話区間がない音声はジョブ登録の段階で即座にエラー（`code: "o"`）を返す。

これを踏まえ、本アプリでは **`v2/recognitions` を標準エンドポイントとして採用** しつつ、万一のキュー混雑時や低遅延テスト向けに同期HTTPフォールバックも備えています。

1. **デフォルト：非同期HTTP `v2`（ESAS 感情20軸）**
   - `POST https://acp-api-async.amivoice.com/v2/recognitions` に `sentimentAnalysis=True` を付与して送信し、`sessionid` をポーリングして ESAS 20パラメータを取得します。無音・非発話音声は `v2` 仕様どおり登録時に即座に弾かれるため無駄なポーリングが発生しません。
2. **フォールバック＆低遅延切替：同期HTTP（約200ms）＋ WAV生波形解析**
   - 混雑でタイムアウトした場合や、UI下部の設定で「低遅延モード」を選んだ場合は、**同期HTTP（実測約200ms）** に自動切替します。
   - 同期HTTP時は AmiVoice の **単語信頼度（`confidence`）・フィラー回数・発話間隔** に加え、サーバー側で WAV 生波形の **RMS声量・ダイナミックレンジ・無音比率** を算出して4大ステータスを補完します。

| モード | 使うエンドポイント | 特徴 |
| :--- | :--- | :--- |
| **デフォルト（ESAS 20軸）** | `acp-api-async.amivoice.com/v2/recognitions` | `sentimentAnalysis=True` で感情20パラメータを並列高速取得 |
| **フォールバック / 低遅延** | `acp-api.amivoice.com/v1/recognize` | 約200ms応答＋単語信頼度/フィラー/WAV音響解析で補完 |

### 2. フィラー検出（`keepFillerToken=1`）で「言い淀み」をゲームルール化

AmiVoice API の `d` パラメータに `keepFillerToken=1` を指定すると、「えー」「あのー」などのフィラーが `%えー%` のように `%` で囲まれて返却されます。

これを正規表現で抽出して **「言い淀み回数」** としてカウントしつつ、画面表示用のテキストからは `%` 記号だけを取り除いて読みやすく整形しています。実際に「えーっと…」と詰まりながら弁明すると動揺スコアが跳ね上がり、AI裁判官から即座に「言い淀みが2回確認されました」と突っ込まれるため、声の演技がそのままゲーム性につながりました。

### 3. AmiVoice 独自の動的ユーザー辞書（`profileWords`）で造語・固有名詞の誤認識を防ぐ

一般的な音声認識では、`THEMIS-9`（テミスナイン）や `クロノス中枢`、`ゼロトラスト監査ログ`、`クリアランス・オメガ` のような造語・専門用語は誤変換されがちです。

AmiVoice API の強みは、管理画面で事前に辞書登録するだけでなく、**API リクエストの `d` パラメータ内の `profileWords` を使って、リクエスト単位で動的に「表記＋読み」のユーザー辞書を差し替えられる**点です。本作では選択中のシナリオに応じて固有名詞辞書を自動注入しています。

```ts
function buildDParam(
  profileWords: ProfileWord[],
  useProfileWords: boolean,
  includeSentiment: boolean,
): string {
  const parts = ["grammarFileNames=-a-general", "keepFillerToken=1"];
  if (includeSentiment) {
    parts.push("sentimentAnalysis=True");
  }
  if (useProfileWords && profileWords.length > 0) {
    const encoded = profileWords
      .map((w) => `${w.written} ${w.spoken}`)
      .join("|");
    parts.push(`profileWords=${encodeURIComponent(encoded)}`);
  }
  return parts.join(" ");
}
```

設定ドロワーから `profileWords` の ON/OFF を切り替えられるため、辞書あり／なしでの認識精度の違いもその場で検証できます。

### 4. ffmpeg 不要！ブラウザ側で 16kHz モノラル PCM WAV を直接生成

ブラウザの `MediaRecorder` は環境によって WebM/Opus や MP4 など出力形式がバラバラになりがちです。そこで `AudioContext` を使ってマイク入力を直接ダウンサンプリングし、AmiVoice API が最も扱いやすい **16kHz / 16-bit / モノラル PCM WAV** をブラウザ側だけでエンコードして送信しています。

同時に、録音データから36本の振幅ピーク配列（`waveformPeaks`）も抽出しておくことで、チャット吹き出しの中に**自分の声の本物の波形＋その場で聞き直せる再生ボタン**を表示できるようにしました。「自分の声を聞き直して、たしかにここで詰まっていたな」と振り返れるのが予想以上に楽しい体験になりました。

---

## 実プレイでの計測結果（CASE 01: AI最高裁 THEMIS-9）

実際にマイクで2ターン弁明してクリアした際のログです。

| Turn | 発話時間 | 気迫 (POWER) | 冷静 (COMP) | 動揺 (TREMOR) | 言い淀み | 信用度変化 | 警戒度変化 |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Turn 1 | 17.0s | 56 | 65 | 32 | 0回 | +24% (→59%) | -5% (→35%) |
| Turn 2 | 18.2s | 68 | 69 | 30 | 0回 | +18% (→77%) | -5% (→30%) |

- 初期信用度 35% → 2ターンで **77%**（目標75%達成）・最終警戒度 **30%**・**RANK B** で無罪評決を獲得しました。
- 逆にテスト中に「あー」「えー」と詰まりながら喋った回では動揺が **59**、言い淀み **3回** と判定され、ダイスの声補正が `-3` になり警戒度が上昇しました。同じセリフでも「話し方」でしっかり結果が変わる手応えがありました。

### 実測ログ（非同期HTTP `v2` + ESAS 感情20軸）

13秒ほどの実発話（WAV 420KB）を `v2/recognitions` に送信した際のJSONLログでは、以下のように **ESAS 感情20パラメータ・8区間** を取得できました。

```json
{"event":"amivoice.v2.submit_ok","elapsedMs":816,"sessionid":"01a27ebfb8930a3014d694c1"}
{"event":"amivoice.v2.completed","elapsedMs":15266,"sentimentSegments":8}
{"event":"turn.completed","amivoiceSource":"amivoice-sentiment","amivoiceLatencyMs":15267,"rawParamCount":20,"sakuraModel":"gpt-oss-120b","sakuraLatencyMs":11303}
```

- 非同期 `v2`（ESAS 20軸）は処理に約15秒かかるため、UIでは「解析中」表示を出しつつ、25秒超の混雑時のみ同期HTTPへフォールバックする設計にしています。

![ESAS 20軸モード・単語登録ON・無料枠カウンター表示でのプレイ画面](/images/play-esas-footer.jpg)

---

## ハマったポイント：同LANテストでの `getUserMedia` HTTPS 制約

ローカル開発機（Linux）でサーバーを立て、同LANの別PCから `http://192.168.x.x:3001` でアクセスしてマイクをテストしたところ、`navigator.mediaDevices` が `undefined` になりました。ブラウザの Secure Context 制約により、`localhost` 以外の HTTP 接続ではマイクAPIが無効化されるためです。

Hono（`@hono/node-server`）で SAN 付き自己署名証明書（`.certs/cert.pem`, `.certs/key.pem`）がある場合に自動で HTTPS 起動するように対応し、同LANの別端末からもそのままマイク録音で遊べるようにしました。

さらに公開デモ用には **Cloudflare Workers**（`cf` CLI + `wrangler.jsonc` 不要の `cloudflare.config.ts` + `@cloudflare/vite-plugin` 2.0）へデプロイし、正規 HTTPS のままブラウザで試せるようにしています。無料枠（月60分）が意図せず消費されないよう、Cloudflare KV を使った **1 IP あたり12ターン/日・全体300秒/日・月間3,000秒上限・1発話800KB上限・Same-Origin検証** の保護も組み込んでいます。

---

## まとめ

AmiVoice API の強みである **日本語の話し言葉への強さ・`profileWords` 単語登録・`keepFillerToken=1` フィラー検出・単語信頼度・感情分析** を組み合わせることで、「何を言ったか」だけでなく「どんな声で言ったか」がゲームを動かす新しい体験を作ることができました。

また、BGM（Web Audio API で生成したSFアンビエント）を**マイク録音中・聞き直し再生中だけ自動で音量を下げる（ダッキング）**工夫を入れたことで、ヘッドホンなしでも誤認識を減らしつつ没入感を保てました。

ぜひ「声の震えまで裁かれる」体験を楽しんでみてください！
