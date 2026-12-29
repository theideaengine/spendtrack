# Spending tracker

[English](../README.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · 日本語 · [Русский](README.ru.md) · [हिन्दी](README.hi.md)

この文書はAIで翻訳したものです。内容に違いがある場合は、英語版のREADMEが優先します。

支出を記録します。ご自身のコンピューターで動き、データはそこに残ります。

![デモデータを表示した概要ページ：小さな部屋の絵のまわりに、カテゴリ別の支出、目標、今後の請求が並んでいる](screenshot.webp)

The Idea Engine が作成しました。技術構成：Next.js 16、React 19、Prisma 7、PostgreSQL 16、Tailwind 4、Recharts、そして明細を読み取る小さな Python サービス。

## できること

- 取引、カテゴリ、月の予算、定期支払い、買い物をカテゴリに振り分けるルール
- 銀行やカードの明細（CSVまたはPDF）の取り込み。Revolut、Wise、American Express、Trading 212 の明細は名前で認識して読み取ります。その他のCSVは列の対応付けで読み取ります
- 複数の通貨（欧州中央銀行の為替レート）、口座ごとの残高、純資産
- 基準通貨を1つ選べます（初回起動時または「設定」で）。合計、グラフ、レポートはその通貨で表示されます
- 10の言語：English、简体中文、Español、Português (Brasil)、Deutsch、Français、Italiano、日本語、Русский、हिन्दी。アプリはブラウザーの言語で起動します。初回起動時または「設定」で変更できます
- 個人用と事業用の表示がある概要、推移、目標、いつもと違う支出のチェック
- 「設定」でオンにできる任意のページ：事業、領収書がない項目、出張、旅行、車、年金、引っ越し、不動産の売却
- ご自身のコンピューター上の画像認識モデル（Ollama）によるレシート写真の読み取り

コード、テスト、デモの内容はすべて架空のものです。

## 取り込み時のチェック

合計や残高の推移が印字されている明細は、1セント単位まで一致しなければ取り込まれません。アプリは、明細の印字、読み取った値、その差額を表示します。「それでも取り込む」という選択肢はありません。普通のCSVのように照合するものが何も印字されていないファイルは取り込めますが、照合できる合計がないことをアプリが知らせます。

## コンピューターから外に出るもの

標準では1つだけです。アプリは欧州中央銀行からユーロの為替レートをダウンロードします。

レシート写真は、ご自身のコンピューター上の Ollama のモデルが読み取ります。これを変える任意の設定が1つあります。`.env` に `RECEIPT_ENGINE=openrouter` とご自身の `OPENROUTER_API_KEY` を指定すると、各レシート画像は第三者のサービスである openrouter.ai に送られ、そこで読み取られます。指定しない限りオフです。明細はどこにも送信されません。

明細の読み取り機能は、コンピューター上のサービス（Ollama 用）に接続できるコンテナーで動きます。公開ポートはありません。他者が作ったファイルを読むため、読み取れる秘密情報は自分のアクセストークンだけで、データベースのパスワードやサインイン用の鍵は読めません。アプリ本体も、データベースの管理者パスワードは読めません。

## 必要なもの

- [Docker](https://docs.docker.com/get-docker/)（Compose v2 付き）
- 3つのコンテナー用に約2.5 GBの空きメモリー（データベース 0.5 GB、アプリ 1 GB、パーサー 1 GB）
- レシート写真を使う場合のみ：画像認識モデルを入れた Ollama（例：`qwen2.5vl:7b`）。Linux では、コンテナから既定の 127.0.0.1 に接続できないため、Ollama を Docker ブリッジのアドレス（例：`OLLAMA_HOST=172.17.0.1`）で待ち受けるように設定してください

## 起動

Docker を起動しておきます。ターミナルを開いて実行してください（Git がない場合は、GitHub のページで **Code** → **Download ZIP** を選んで展開し、そのフォルダーで最後の行だけを実行します）：

```bash
git clone https://github.com/theideaengine/spendtrack.git
cd spendtrack
docker compose up -d
```

<http://localhost:3170> を開きます。初回起動ではアプリをビルドするため数分かかります。2回目以降は数秒で起動します。
入力するものはありません。パスワードと鍵は自動で作成され、ご自身のコンピューターに保存されます。

最初のページでは2つの始め方を選べます：

- **デモデータで試す**：架空の1年分の支出で、すべてのページに内容があります。
- **自分のデータで始める**：ログインを作成し、空の帳簿から始めます。このときデモは削除されます。

最初のログインが作成されるまでは、このコンピューターでページを開いた人なら誰でもセットアップできます。その後は、セットアップページはサインインへ案内します。

| | |
|---|---|
| 停止 | `docker compose down`（データは残ります） |
| 更新 | `git pull` の後、`docker compose up -d --build` |
| バックアップ | 下記を参照 |
| 別のポート | `docker-compose.yml` と同じ場所の `.env` というファイルに `PORT=8080` を書き、`docker compose up -d` を実行します。Git Bash、macOS、Linux では `PORT=8080 docker compose up -d` でも動きます |
| すべて削除 | `docker compose down -v` |

### バックアップと復元

これらのコマンドは PowerShell、コマンドプロンプト、Git Bash、macOS、Linux で同じように動きます。ファイルはデータベースのコンテナー内に書き出してからコピーするので、どのシェルも文字コードを変えられません。また、データベースのコマンドは `sh -c` を通して実行するので、Windows の Git Bash が `/tmp` のパスを書き換えることもありません。

このフォルダーの `backup.sql` にバックアップします（後で安全な場所にコピーしてください）：

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql spendtrack"
docker compose cp db:/tmp/backup.sql backup.sql
```

`backup.sql` を復元します（アプリの現在の内容は置き換えられます）：

```bash
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d spendtrack -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
```

アプリにはご自身のコンピューターからのみアクセスできます。

## 知っておくとよいこと

- 各取引は元の通貨を保持します。合計では基準通貨に換算します。レートのない通貨は取り込み時に拒否され、1:1で数えることはありません。レートはユーロ基準のため、それ以外の通貨の組み合わせはユーロを経由して換算します。ある日の欧州中央銀行のレートが保存されていない場合は、`src/lib/currency.ts` の固定表を使います。
- 予算、目標、旅行の予算、月ごとの純資産は、入力または保存したときの通貨を記憶します。基準通貨を変えると表示は換算されますが、保存内容は何も変わりません。
- 翻訳はAIで行っており、母語話者の確認は受けていません。日付と数値は言語の形式に従います。ルピーの合計は lakh と crore で区切られます。入力した名前や銀行ファイル内の名前は翻訳されません。標準のカテゴリは、初回起動時の言語で保存されます。
- サインインは、1つのメールアドレスにつき1分あたり5回まで、全体で1分あたり10回までです。パスワードを5回間違えると、アカウントは15分間ロックされます。10回の制限は、このコンピューター上のすべての利用者で共有されます。
- サインアウトで終了するのは、このブラウザーのセッションだけです。パスワードを変更するページはまだありません。忘れたパスワードは再設定できないので、書き留めておいてください。
- 任意の機能をオフにしても、そのページはアドレスを指定すれば開けます。オフにするとメニューから隠れるだけで、何も削除されません。
- 予算はカテゴリごとに「予算」ページで設定します。
- 為替レートはバックグラウンドで更新されます。欧州中央銀行から取得し、最も古い取引の時点までさかのぼるため、各取引はその日のレートで換算されます。`npm run fx:update` で同じことを手動でできます（過去の全日付は `-- --full`）。任意の出張、車、引っ越し、不動産のページは、代わりに現在のレートで換算します。
- ほかにも、取引へのファイル添付、1つの取引の複数カテゴリへの分割、ルール実行の取り消し、純資産のCSV出力、定期支払いの提案があります。
- 読み込みに失敗したページは、メニュー内にエラーカードを表示します。詳細は `docker compose logs app` で確認できます。

## 開発者向け

```bash
npm ci
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db migrate parser
docker compose exec db cat /run/spendtrack/postgres_password; echo
docker compose exec parser cat /run/parser/parser_token; echo
cp .env.example .env   # 2つの値と自分で決めた JWT_SECRET をここに入れる
npx prisma generate
npm run dev            # http://localhost:3170
npm run typecheck
npm test               # vitest
npm run test:parser    # pytest、scripts/parser-requirements.txt が必要
```

## 構成

| パス | 内容 |
|---|---|
| `src/app` | ページと API ルート |
| `src/lib` | ドメインロジック（可能な限り純粋関数、単体テスト付き） |
| `src/lib/messages` | 言語ごとに1ファイル。キーは英語の文章です。`node scripts/i18n-keys.mjs de` で不足分を一覧表示します |
| `scripts/` | 明細パーサー（Python）、為替レートの更新 |
| `prisma/` | スキーマ、マイグレーション、シード |
| `docker/` | コンテナーの起動スクリプト |
| `tests/` | vitest のテスト一式、合成データを使う pytest のパーサーテスト |

## データの取り扱い

明細、エクスポート、バックアップ、ダンプは、このリポジトリに含めることはありません（`.gitignore` を参照）。
作業ツリーの外に保管してください。
