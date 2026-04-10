# 90分で作ってわかる AI Agent 入門 — サンプルコード

書籍『[90分で作ってわかる AI Agent 入門](https://techbookfest.org/product/vCuRwtWVuCDknCjSmFdmEm)』のサンプルコードリポジトリです。

## 前提条件

- [mise](https://mise.jdx.dev/) がインストール済みであること
  ```bash
  curl https://mise.run | sh
  ```
- Claude にログイン済みであること（`claude /login` で実行）

## セットアップ

```bash
# mise のセットアップ（初回のみ）
mise trust
mise install

# 依存パッケージのインストール（各章ごとに必要）
cd chapter01
npm install
```

mise により Node.js 22 と Claude Code が自動でインストールされます。

## リポジトリ構成

```
ai-agent-book-samples/
├── base/          # 書籍を読みながらコードを書くための雛形
├── chapter01/     # 第1章: まず Agent を動かしてみよう
├── chapter03/     # 第3章: 複数のツールを使う Agent
├── chapter04/     # 第4章: 複数ステップのタスクを実行する Agent
└── chapter05/     # 第5章: AI Agent を Web アプリに組み込む
```

## 各章のサンプル

### base — 雛形（書籍を読みながら使う）

`index.ts` の `TODO` コメントを埋めていくことで、各章の Agent を自分で実装できます。

```bash
cd base
npm install
npm start
```

### chapter01 — 青空文庫 司書 Agent（基本）

青空文庫の蔵書を検索できる Agent です。`list_books` ツール 1 つを実装します。

```bash
cd chapter01
npm install
npm start
```

**使えるツール:**
- `list_books` — 著者名や作品名で書籍を検索する

### chapter03 — 複数のツールを使う Agent

貸出・返却・詳細表示など、複数のツールを持つ司書 Agent です。

```bash
cd chapter03
npm install
npm start
```

**使えるツール:**
- `list_books` — 書籍を検索する
- `describe_book` — 書籍の詳細情報を表示する
- `borrow_book` — 書籍を借りる
- `return_book` — 書籍を返却する
- `list_borrowed_books` — 現在借りている書籍の一覧を表示する

### chapter04 — 複数ステップのタスクを実行する Agent

貸出上限（2冊）を設けた Agent です。起動時点ですでに 2 冊借りている状態になっており、
返却 → 借りるという複数ステップのタスクを Agent が自律的に処理する様子を確認できます。

```bash
cd chapter04
npm install
npm start
```

**使えるツール:** chapter03 と同じ（貸出上限チェック付き）

### chapter05 — AI Agent を Web アプリに組み込む

Hono + htmx で構築した Web アプリに AI おすすめ機能を組み込んだ Agent です。
Structured Output を使って Agent の返答を JSON で受け取り、動的な UI に反映します。

```bash
cd chapter05
npm install
npm start
```

ブラウザで `http://localhost:8023` を開いてください。

**機能:**
- 蔵書一覧の表示・借りる・返却
- 借出履歴の表示
- AI によるおすすめ 3 冊の提案（Structured Output）

## 技術スタック

| 技術 | バージョン | 用途 |
|------|-----------|------|
| Node.js | 22 | ランタイム |
| TypeScript | 5.x | 言語 |
| @anthropic-ai/claude-agent-sdk | 0.1.x | Claude Agent SDK |
| Hono | 4.x | Web フレームワーク（chapter05） |
| htmx | 2.x | フロントエンド（chapter05） |
| zod | 3.x / 4.x | スキーマバリデーション |
| ink | 6.x | ターミナル UI（chapter01〜04） |

## ライセンス

[MIT License](LICENSE)
