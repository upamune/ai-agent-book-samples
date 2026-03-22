import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { tool, createSdkMcpServer, query } from "@anthropic-ai/claude-agent-sdk";
import fs from "fs/promises";
import { z } from "zod";
import { borrowedBooks, borrowHistory, type HistoryEntry } from "./db.js";

type Book = {
  id: number;
  title: string;
  author: string;
  description: string;
  url: string;
};

const books: Book[] = JSON.parse(
  await fs.readFile(new URL("./books.json", import.meta.url), "utf-8")
);
const css = await fs.readFile(new URL("./style.css", import.meta.url), "utf-8");

const MAX_BORROWED = 2;
const CATALOG_SAMPLE_SIZE = 30;

// ── ヘルパー ─────────────────────────────────────────────

function getBook(id: number): Book | undefined {
  return books.find((b) => b.id === id);
}

function toBriefBooks(ids: Iterable<number>) {
  return [...ids]
    .map((id) => getBook(id))
    .filter((b): b is Book => b !== undefined)
    .map((b) => ({ id: b.id, title: b.title, author: b.author }));
}

function getBorrowedBooks(): Book[] {
  return borrowedBooks
    .ids()
    .map((id) => getBook(id))
    .filter((b): b is Book => b !== undefined);
}

function formatDate(isoString: string): string {
  const d = new Date(isoString);
  const M = d.getMonth() + 1;
  const D = d.getDate();
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${M}/${D} ${h}:${m}`;
}

// ── Agent ツール ─────────────────────────────────────────

const getBorrowHistoryTool = tool(
  "get_borrow_history",
  "借りた本の履歴と蔵書サンプルを取得します。おすすめ選定に使用してください。",
  {},
  async () => {
    const currentIds = new Set(borrowedBooks.ids());
    const historyIds = borrowHistory.ids().filter((id) => !currentIds.has(id));
    const available = books.filter((b) => !currentIds.has(b.id));
    const sample = [...available]
      .sort(() => Math.random() - 0.5)
      .slice(0, CATALOG_SAMPLE_SIZE);

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            currently_borrowed: toBriefBooks(currentIds),
            borrow_history: toBriefBooks(historyIds),
            catalog_sample: sample.map((b) => ({
              id: b.id,
              title: b.title,
              author: b.author,
              description: b.description,
            })),
          }),
        },
      ],
    };
  }
);

const recommendServer = createSdkMcpServer({
  name: "recommend",
  version: "1.0.0",
  tools: [getBorrowHistoryTool],
});

// ── Structured Output スキーマ ────────────────────────────

const RecommendationSchema = z.object({
  id: z.number(),
  reason: z.string(),
});

const RecommendationResponseSchema = z.object({
  recommendations: z.array(RecommendationSchema).length(3),
});

type Recommendation = z.infer<typeof RecommendationSchema>;

// NOTE: chapter05 では z.toJSONSchema() の $schema をそのまま渡すと structured_output が返らなかった。
// Claude Agent SDK に渡すのは実際に動いた残りの schema だけにする。
const { $schema: _draftSchema, ...recommendOutputSchema } = z.toJSONSchema(
  RecommendationResponseSchema
);

// ── JSX コンポーネント ────────────────────────────────────

const BorrowedList = ({ borrowed }: { borrowed: Book[] }) => {
  if (borrowed.length === 0) {
    return (
      <>
        <div id="borrowed-list">
          <div class="empty">
            まだ本を借りていません。
            <br />
            気になる本を借りてみましょう。
          </div>
        </div>
        <span id="borrow-count" hx-swap-oob="true" class="count-badge">
          0 / {MAX_BORROWED}
        </span>
        <div id="borrow-gate" hx-swap-oob="true" />
      </>
    );
  }

  const isFull = borrowed.length >= MAX_BORROWED;

  return (
    <>
      <div id="borrowed-list" class="borrowed-list">
        {borrowed.map((book) => (
          <div
            class="borrowed-item"
            key={book.id}
            hx-get={`/modal/${book.id}`}
            hx-target="#book-modal"
            hx-swap="innerHTML"
            {...{ "hx-on:htmx:after-request": "document.getElementById('book-modal').showModal()" }}
          >
            <div class="borrowed-info">
              <div class="borrowed-title">{book.title}</div>
              <div class="borrowed-author">{book.author}</div>
            </div>
            <button
              class="btn-return"
              hx-post={`/return/${book.id}`}
              hx-target="#borrowed-list"
              hx-swap="outerHTML"
              onclick="event.stopPropagation()"
            >
              返却
            </button>
          </div>
        ))}
      </div>
      <span id="borrow-count" hx-swap-oob="true" class="count-badge">
        {borrowed.length} / {MAX_BORROWED}
      </span>
      <div id="borrow-gate" hx-swap-oob="true" class={isFull ? "is-full" : ""} />
    </>
  );
};

const BorrowHistory = ({ history }: { history: HistoryEntry[] }) => {
  return (
    <>
      <div class="section-label" style="margin-top:1.5rem">
        借りていた本
        {history.length > 0 && <span class="count-badge">{history.length}</span>}
      </div>
      {history.length === 0 ? (
        <div class="empty">まだ返却した本はありません。</div>
      ) : (
      <div class="history-list">
        {history.map((item) => {
          const book = getBook(item.book_id);
          if (!book) return null;
          return (
            <div
              class="history-item"
              key={item.id}
              hx-get={`/modal/${book.id}?ba=${encodeURIComponent(formatDate(item.borrowed_at))}&ra=${encodeURIComponent(formatDate(item.returned_at))}`}
              hx-target="#book-modal"
              hx-swap="innerHTML"
              {...{ "hx-on:htmx:after-request": "document.getElementById('book-modal').showModal()" }}
            >
              <div class="history-book-title">{book.title}</div>
              <div class="history-book-author">{book.author}</div>
              <div class="history-dates">
                <span>{formatDate(item.borrowed_at)}</span>
                <span class="history-arrow">→</span>
                <span>{formatDate(item.returned_at)}</span>
              </div>
            </div>
          );
        })}
      </div>
      )}
    </>
  );
};

const BookCard = ({ book, isBorrowed }: { book: Book; isBorrowed: boolean }) => (
  <div id={`book-card-${book.id}`} class={`book-card${isBorrowed ? " is-borrowed" : ""}`}>
    <div class="book-id">#{String(book.id).padStart(3, "0")}</div>
    <div class="book-title">{book.title}</div>
    <div class="book-author">{book.author}</div>
    {isBorrowed ? (
      <span class="lending-badge">貸出中</span>
    ) : (
      <button
        class="btn-borrow"
        data-max={String(MAX_BORROWED)}
        hx-post={`/borrow/${book.id}`}
        hx-target="#borrowed-list"
        hx-swap="outerHTML"
      >
        借りる
      </button>
    )}
  </div>
);

const RecommendCards = ({
  recs,
  borrowedIds,
}: {
  recs: Recommendation[];
  borrowedIds: Set<number>;
}) => (
  <div class="recommend-cards">
    {recs.map((rec, i) => {
      const book = getBook(rec.id);
      if (!book) return null;
      const isBorrowed = borrowedIds.has(book.id);
      return (
        <div class="rec-card" key={rec.id}>
          <div class="rec-num">0{i + 1}</div>
          <div class="rec-title">{book.title}</div>
          <div class="rec-author">{book.author}</div>
          <div class="rec-reason">{rec.reason}</div>
          <div id={`rec-action-${book.id}`}>
            {isBorrowed ? (
              <span class="lending-badge" style="position:static;margin-top:0.5rem">貸出中</span>
            ) : (
              <button
                class="btn-borrow-small"
                data-max={String(MAX_BORROWED)}
                hx-post={`/borrow/${book.id}`}
                hx-target="#borrowed-list"
                hx-swap="outerHTML"
              >
                借りる
              </button>
            )}
          </div>
        </div>
      );
    })}
  </div>
);

const BookModalContent = ({
  book,
  borrowedAt = "",
  returnedAt = "",
}: {
  book: Book;
  borrowedAt?: string;
  returnedAt?: string;
}) => (
  <div class="modal-box">
    <div class="modal-header">
      <div>
        <div class="modal-title">{book.title}</div>
        <div class="modal-author">{book.author}</div>
      </div>
      <button
        class="modal-close"
        onclick="document.getElementById('book-modal').close()"
      >
        ✕
      </button>
    </div>
    <div class="modal-description">{book.description}</div>
    {(borrowedAt || returnedAt) && (
      <div class="modal-dates">
        <span>借りた日時</span>
        <span>{borrowedAt || "—"}</span>
        <span>返した日時</span>
        <span>{returnedAt || "—"}</span>
      </div>
    )}
    <a class="modal-link" href={book.url} target="_blank" rel="noopener noreferrer">
      青空文庫で読む →
    </a>
  </div>
);

const BookModal = () => <dialog id="book-modal"></dialog>;

const Page = ({
  borrowed,
  history,
}: {
  borrowed: Book[];
  history: HistoryEntry[];
}) => {
  const borrowedIds = new Set(borrowed.map((b) => b.id));

  return (
    <html lang="ja">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>青空図書館</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@300;400;500&display=swap"
          rel="stylesheet"
        />
        <script src="https://unpkg.com/htmx.org@2.0.4" />
        <link rel="stylesheet" href="/style.css" />
      </head>
      <body>
        <header class="header">
          <span class="header-title">青空図書館</span>
          <div class="header-divider" />
          <span class="header-sub">AI 司書サービス</span>
        </header>

        <div id="borrow-gate" class={borrowedIds.size >= MAX_BORROWED ? "is-full" : ""} />

        <div class="layout">
          <aside class="sidebar">
            <div>
              <div class="section-label">
                借りている本
                <span id="borrow-count" class="count-badge">
                  {borrowed.length} / {MAX_BORROWED}
                </span>
              </div>
              <BorrowedList borrowed={borrowed} />
            </div>

            <div id="borrow-history">
              <BorrowHistory history={history} />
            </div>
          </aside>

          <main class="main-content">
            <div class="ai-section">
              <div class="ai-header">
                <div>
                  <div class="ai-title">✦ AI おすすめ</div>
                  <div class="ai-desc">借りた本の傾向をもとに 3 冊を提案します</div>
                </div>
                <button
                  class="btn-recommend"
                  hx-post="/recommend"
                  hx-target="#recommend-result"
                  hx-swap="innerHTML"
                  hx-indicator="#ai-loading"
                  hx-disabled-elt="this"
                >
                  ✦ おすすめを教えて！
                </button>
              </div>

              <div id="ai-loading" class="ai-loading htmx-indicator">
                <div class="spinner" />
                選書中…
              </div>

              <div id="recommend-result" />
            </div>

            <div>
              <div class="catalog-header">
                <div class="section-label" style="margin-bottom:0">
                  蔵書一覧
                  <span class="count-badge" style="margin-left:0.5rem">
                    {books.length} 冊
                  </span>
                </div>
              </div>
              <div class="catalog-grid">
                {books.map((book) => (
                  <BookCard key={book.id} book={book} isBorrowed={borrowedIds.has(book.id)} />
                ))}
              </div>
            </div>
          </main>
        </div>

        <BookModal />
        <footer class="footer">
          収録作品は{" "}
          <a href="https://www.aozora.gr.jp/" target="_blank" rel="noopener noreferrer">
            青空文庫
          </a>
          {" "}が提供するパブリックドメイン作品です。
        </footer>
      </body>
    </html>
  );
};

// ── Hono ルート ──────────────────────────────────────────

const app = new Hono();

app.get("/", (c) => {
  return c.html(<Page borrowed={getBorrowedBooks()} history={borrowHistory.list()} />);
});

app.get("/modal/:id", (c) => {
  const id = Number(c.req.param("id"));
  const book = getBook(id);
  if (!book) return c.html(<></>, 404);
  const borrowedAt = c.req.query("ba") ?? "";
  const returnedAt = c.req.query("ra") ?? "";
  return c.html(<BookModalContent book={book} borrowedAt={borrowedAt} returnedAt={returnedAt} />);
});

app.get("/style.css", (c) => c.body(css, 200, { "Content-Type": "text/css" }));

app.post("/borrow/:id", (c) => {
  const id = Number(c.req.param("id"));
  const book = getBook(id);
  if (!book || borrowedBooks.has(id) || borrowedBooks.size >= MAX_BORROWED) {
    return c.html(<BorrowedList borrowed={getBorrowedBooks()} />);
  }
  borrowedBooks.add(id);
  borrowHistory.record(id);

  const borrowed = getBorrowedBooks();
  return c.html(
    <>
      <BorrowedList borrowed={borrowed} />
      <div id={`book-card-${id}`} hx-swap-oob="true">
        <BookCard book={book} isBorrowed={true} />
      </div>
      <div id={`rec-action-${id}`} hx-swap-oob="true">
        <span class="lending-badge" style="position:static;margin-top:0.5rem">貸出中</span>
      </div>
    </>
  );
});

app.post("/return/:id", (c) => {
  const id = Number(c.req.param("id"));
  const book = getBook(id);
  if (!book || !borrowedBooks.has(id)) {
    return c.html(<BorrowedList borrowed={getBorrowedBooks()} />);
  }
  borrowedBooks.delete(id);
  borrowHistory.complete(id);

  const borrowed = getBorrowedBooks();
  const history = borrowHistory.list();
  return c.html(
    <>
      <BorrowedList borrowed={borrowed} />
      <div id={`book-card-${id}`} hx-swap-oob="true">
        <BookCard book={book} isBorrowed={false} />
      </div>
      <div id={`rec-action-${id}`} hx-swap-oob="true">
        <button
          class="btn-borrow-small"
          data-max={String(MAX_BORROWED)}
          hx-post={`/borrow/${id}`}
          hx-target="#borrowed-list"
          hx-swap="outerHTML"
        >
          借りる
        </button>
      </div>
      <div id="borrow-history" hx-swap-oob="true">
        <BorrowHistory history={history} />
      </div>
    </>
  );
});

app.post("/recommend", async (c) => {
  try {
    let recs: Recommendation[] = [];
    let hasStructuredOutput = false;

    for await (const message of query({
      prompt: `おすすめの本を3冊教えてください。
最終回答は必ず structured output のみを返してください。
recommendations は3件ちょうどにしてください。
各要素には id と reason だけを含めてください。
前置き説明、Markdown、コードフェンスは不要です。`,
      options: {
        model: "sonnet",
        systemPrompt: `あなたは青空図書館のAI司書です。
get_borrow_history ツールで利用者の借り出し履歴と蔵書サンプルを取得してから、以下の方針で3冊を1冊ずつ選んでください。
1冊目: 現在借りている本と似た作者・テーマの本。現在借りている本がなければ、過去の履歴から傾向を読み取って選ぶ。
2冊目: 過去に借りたことがある本の傾向に合う本。履歴がなければ、現在借りている本の傾向から選ぶ。
3冊目: 1冊目・2冊目とは異なる作者・テーマの本（利用者がまだ触れていない系統から選ぶ）。
現在借りている本も過去の履歴もない場合は、蔵書サンプルから多様なジャンルで3冊選ぶ。
catalog_sample に含まれる本だけを選び、現在借りている本は選ばないでください。
最終回答では recommendations を3件返し、各要素には id と reason だけを含めてください。`,
        mcpServers: { recommend: recommendServer },
        permissionMode: "dontAsk",
        tools: [],
        allowedTools: ["mcp__recommend__get_borrow_history"],
        maxTurns: 5,
        outputFormat: {
          type: "json_schema",
          schema: recommendOutputSchema,
        },
      },
    })) {
      if (message.type !== "result") {
        continue;
      }

      if (
        message.subtype === "success" &&
        message.structured_output
      ) {
        const parsed = RecommendationResponseSchema.safeParse(message.structured_output);
        if (!parsed.success) {
          continue;
        }

        hasStructuredOutput = true;
        recs = parsed.data.recommendations;
      }
    }

    if (!hasStructuredOutput || recs.length === 0) {
      return c.html(
        <p style="color:#dc2626;font-size:0.8rem;padding:0.5rem 0">
          structured output を受け取れませんでした。
        </p>
      );
    }

    return c.html(<RecommendCards recs={recs} borrowedIds={new Set(borrowedBooks.ids())} />);
  } catch (e) {
    console.error("/recommend error:", e);
    const msg =
      String(e).includes("Not logged in") || String(e).includes("exit")
        ? "Claude にログインしていません。ターミナルで claude を起動し /login を実行してください。"
        : `エラーが発生しました: ${String(e)}`;
    return c.html(<p style="color:#dc2626;font-size:0.8rem;padding:0.5rem 0">{msg}</p>);
  }
});

// ── サーバー起動 ─────────────────────────────────────────

const PORT = 8023;
console.log(`Server running at http://localhost:${PORT}`);
serve({ fetch: app.fetch, port: PORT });
