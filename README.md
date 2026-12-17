# Flick

開いた瞬間にメモでき、フリックでステータスを動かすタスク管理アプリ。Web と Android（同じコード）。

- Web: https://flicktask.shike4419.workers.dev
- Android: [Releases の `flick.apk`](https://github.com/shikesyake/flicktask/releases/latest)

## 使い方

| 操作 | 結果 |
| --- | --- |
| 入力して Enter / 送信ボタン | 「未着手」に追加 |
| ✦ ボタン | AI がメモを複数のタスクに分解 |
| 右フリック | 未着手 → 進行中 → 完了 →（削除） |
| 左フリック | 完了 → 進行中 → 未着手 →（削除） |
| タップ | 編集・ステータス変更・AIで細分化・削除 |
| 削除・移動の直後 | トーストの「元に戻す」で取り消し |

ログインしなくても端末内で使えます。Google でログインすると端末間で同期し、AI 機能が使えます。

## 構成

```
Android (TWA) ─┐
               ├─ Cloudflare Workers ─┬─ 静的アセット (React ビルド)
ブラウザ (PWA) ─┘   (Hono API /api/*)  ├─ D1 (users / sessions / tasks)
                                      └─ Workers AI (@cf/google/gemma-4-26b-a4b-it)
```

## 技術選定と理由

### フロントエンド

| 技術 | 理由 |
| --- | --- |
| **React 19 + TypeScript** | 状態に応じて UI を細かく出し分ける画面（フリック中の表示、シート、トースト）を宣言的に書ける。型でフロントと API の食い違いを防ぐ。 |
| **Vite** | ビルドが速く、出力が静的ファイルだけなので Workers の静的アセットにそのまま載る。 |
| **Motion (motion/react)** | フリックに必要なドラッグ、速度、慣性、スプリングが一つの API で揃う。`layout` アニメーションでカードの並べ替えや削除が自然につながり、`prefers-reduced-motion` にも自動で従う。 |
| **素の CSS（`backdrop-filter`）** | Liquid Glass のすりガラス、縁の光、背景の色のにじみは CSS だけで表現でき、ライブラリを足すと重くなるだけ。 |
| **index.html に直接書いたメモ欄** | 「開いた瞬間メモ」のため。入力欄は React ではなく HTML なので、JS の読み込みを待たずに表示・フォーカス・入力でき、React は後からその要素に機能を付けるだけ（作り直さないのでカーソルもキーボードも途切れない）。 |
| **HTML 内のスケルトン** | 全画面スケルトンを JS より先に描画し、React の準備ができたらクロスフェードで本体に切り替える。 |
| **localStorage + 送信待ちキュー（ローカルファースト）** | 書き込みは同期的に端末へ保存されるので、オフラインでも電波が悪くても待ち時間ゼロ。サーバーとは後から同期する。 |
| **Service Worker（自作・小さい）** | 2回目以降はオフラインでも起動。Workbox などは機能過多なので 70 行で済ませた。 |

### Android

| 技術 | 理由 |
| --- | --- |
| **Trusted Web Activity (androidbrowserhelper)** | Web と完全に同じコードを Chrome のエンジンで全画面表示する。Google ログインは WebView ではブロックされるが、TWA は Chrome なのでそのまま動く。アプリ更新なしで Web のデプロイがそのまま反映される。 |
| **Digital Asset Links** | `/.well-known/assetlinks.json` で署名鍵とドメインを結び、URL バーなしの全画面で開く。 |
| **GitHub Actions でビルド** | APK のビルドと Releases への公開を自動化。 |

### バックエンド（Cloudflare）

| 技術 | 理由 |
| --- | --- |
| **Cloudflare Workers（静的アセット付き）** | 画面と API を 1 つの Worker で配信。世界中のエッジで動き、コールドスタートがほぼない。Pages より新しい推奨構成。 |
| **Hono** | Workers 向けに作られた軽量ルーター。依存が少なく、Cookie などのヘルパーが揃う。 |
| **D1 (SQLite)** | ユーザー・セッション・タスクのような関係データに向く。`ON CONFLICT ... WHERE` で「新しい編集が勝つ」同期と、ユーザー間の分離を 1 文で書ける。 |
| **Workers AI** | 同じ Worker からバインディングで呼べ、API キーの管理が要らない。 |
| **Gemma 4 (`@cf/google/gemma-4-26b-a4b-it`)・思考オフ** | 実際に日本語のメモで比較し、Llama 3.3 は JSON モードで出力が壊れ、Qwen 3.8 は高コストだった。Gemma 4 は思考をオフにすると約 1.5 秒・約 2 neurons で正確に分解できた。JSON スキーマで出力形式を固定している。 |

### 認証

| 技術 | 理由 |
| --- | --- |
| **Google Identity Services（ID トークン）+ jose** | 指定どおり Google のみ。ブラウザで受け取った ID トークンを Worker が Google の公開鍵で検証する（署名、発行者、宛先、有効期限、メール確認済み）。クライアントシークレットが不要。 |
| **自前のセッション（HttpOnly Cookie）** | トークンは推測不能な乱数で、D1 には SHA-256 ハッシュだけを保存。`HttpOnly; Secure; SameSite=Lax`。 |
| **CSRF 対策** | 書き込みは JSON のみ受け付け、`Origin` / `Sec-Fetch-Site` が自サイト以外なら拒否。 |
| **CSP などのヘッダー** | `_headers` で `Content-Security-Policy`、`X-Content-Type-Options` などを付与。 |

### テスト

| 種類 | 内容 |
| --- | --- |
| **Vitest（ユニット）** | フリック判定、並び順、同期のマージ、ストア（オフライン、401、編集の競合）。 |
| **@cloudflare/vitest-plugin** | 本物の Workers ランタイム（workerd）と D1 で API を検証。ログイン、Cookie 属性、CSRF、同期の新しい編集優先、ユーザー分離、入力検証、AI の回数制限、Google トークン検証（自前の鍵で署名した偽トークン）。 |
| **Playwright（E2E）** | 本番ビルドを `wrangler dev` で動かし、Pixel 7 として CDP のタッチイベントで実際にフリックする。JS 読み込み前のスケルトンと入力、IME 変換中の Enter、元に戻す、シートの引き下げ、2台目の端末との同期、オフライン起動、コンソールエラーがないこと。 |

## 開発

```bash
npm install
npm run build
npm test            # ユニット + Worker
npm run test:e2e    # Playwright（ローカルの D1 と AI スタブで wrangler dev を起動）
```

ローカルで API ごと動かす場合: `node scripts/e2e-config.mjs && npx wrangler d1 migrations apply flicktask-db --local -c .wrangler.e2e.json && npx wrangler dev -c .wrangler.e2e.json`。開発用ログインと AI スタブが有効になります（本番の設定には含まれません）。

## デプロイ

```bash
npx wrangler d1 migrations apply flicktask-db --remote
npm run deploy
```

`main` への push で、GitHub Actions がテスト後に自動デプロイします（`CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` の Secrets が必要）。

### Google ログインの設定

1. Google Cloud Console の「認証情報」で OAuth クライアント ID（ウェブ アプリケーション）を作成
2. 承認済みの JavaScript 生成元に `https://flicktask.shike4419.workers.dev` を追加
3. `wrangler.jsonc` の `GOOGLE_CLIENT_ID` に設定してデプロイ（公開して問題ない値）

### Android の署名

Secrets に `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` があればリリース署名、なければデバッグ署名の APK をビルドします。全画面表示には、署名鍵の SHA-256 が `public/.well-known/assetlinks.json` と一致している必要があります。
