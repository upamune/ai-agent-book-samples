import {
  tool,
  createSdkMcpServer,
  query,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import fs from "fs/promises";
import { startTui, UserInputStream, type RunLoopCallbacks } from "./tui.js";
import { borrowedBooks } from "./db.js";

type Book = {
  id: number;
  title: string;
  author: string;
};

// 青空文庫の書籍データを読み込む
const booksData: Book[] = JSON.parse(
  await fs.readFile(new URL("./books.json", import.meta.url), "utf-8")
);

// 貸出上限
const MAX_BORROWED_BOOKS = 2;

// 事前に2冊借りている状態にする（すでにDBにあればスキップされる）
borrowedBooks.add(1); // 坊っちゃん
borrowedBooks.add(2); // 人間失格

// list_books ツール
const listBooks = tool(
  "list_books",
  "青空文庫の書籍を著者名や作品名で検索します。最大10件返します。詳細はdescribe_bookで取得してください。",
  {
    searchQuery: z.string().describe("検索キーワード（著者名または作品名）"),
  },
  async (args) => {
    if (!args.searchQuery) {
      return {
        content: [
          { type: "text" as const, text: "エラー: searchQueryを指定してください。著者名または作品名で検索できます。" },
        ],
      };
    }
    const results = booksData.filter(
      (book) =>
        book.title.includes(args.searchQuery) ||
        book.author.includes(args.searchQuery)
    );
    if (results.length === 0) {
      return {
        content: [
          { type: "text" as const, text: `「${args.searchQuery}」に該当する書籍は見つかりませんでした。` },
        ],
      };
    }
    const lines = results.slice(0, 10).map(
      (b) => `- ID:${b.id} ${b.title}（${b.author}）`
    );
    return {
      content: [
        { type: "text" as const, text: `${results.length}件見つかりました（最大10件表示）:\n${lines.join("\n")}` },
      ],
    };
  }
);

// describe_book ツールの定義
const describeBook = tool(
  "describe_book",
  "指定された作品名の詳細情報（著者、あらすじ、青空文庫URL）を返します。作品について詳しく知りたいときに使ってください。",
  {
    title: z.string().describe("作品名（例: 坊っちゃん）"),
  },
  async (args) => {
    const book = booksData.find((b) => b.title === args.title);
    if (!book) {
      return {
        content: [
          {
            type: "text" as const,
            text: `エラー: 『${args.title}』は見つかりませんでした。list_booksで正確な作品名を確認してください。`,
          },
        ],
      };
    }
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(book, null, 2),
        },
      ],
    };
  }
);

// borrow_book ツール（貸出上限チェック付き）
const borrowBook = tool(
  "borrow_book",
  "指定されたIDの書籍を借ります。同時に借りられるのは2冊までです。上限に達している場合はエラーを返します。すでに貸出中の場合もエラーを返します。",
  {
    bookId: z.number().describe("借りたい書籍のID"),
  },
  async (args) => {
    // 上限チェック
    if (borrowedBooks.size >= MAX_BORROWED_BOOKS) {
      return {
        content: [
          {
            type: "text" as const,
            text: `エラー: 貸出上限（${MAX_BORROWED_BOOKS}冊）に達しています。新しい本を借りるには、先に返却してください。現在借りている本はlist_borrowed_booksで確認できます。`,
          },
        ],
      };
    }
    const book = booksData.find((b) => b.id === args.bookId);
    if (!book) {
      return {
        content: [
          {
            type: "text" as const,
            text: `エラー: ID ${args.bookId} の書籍は存在しません。`,
          },
        ],
      };
    }
    if (borrowedBooks.has(args.bookId)) {
      return {
        content: [
          {
            type: "text" as const,
            text: `エラー: 『${book.title}』はすでに貸出中です。`,
          },
        ],
      };
    }
    borrowedBooks.add(args.bookId);
    return {
      content: [
        {
          type: "text" as const,
          text: `『${book.title}』（${book.author}）を貸し出しました。現在 ${borrowedBooks.size}/${MAX_BORROWED_BOOKS} 冊借りています。`,
        },
      ],
    };
  }
);

// return_book ツール
const returnBook = tool(
  "return_book",
  "指定されたIDの書籍を返却します。借りていない書籍を返却しようとした場合はエラーを返します。",
  {
    bookId: z.number().describe("返却したい書籍のID"),
  },
  async (args) => {
    const book = booksData.find((b) => b.id === args.bookId);
    if (!book) {
      return {
        content: [
          {
            type: "text" as const,
            text: `エラー: ID ${args.bookId} の書籍は存在しません。`,
          },
        ],
      };
    }
    if (!borrowedBooks.has(args.bookId)) {
      return {
        content: [
          {
            type: "text" as const,
            text: `エラー: 『${book.title}』は貸出中ではありません。`,
          },
        ],
      };
    }
    borrowedBooks.delete(args.bookId);
    return {
      content: [
        {
          type: "text" as const,
          text: `『${book.title}』（${book.author}）を返却しました。`,
        },
      ],
    };
  }
);

// list_borrowed_books ツール
const listBorrowedBooks = tool(
  "list_borrowed_books",
  "現在借りている書籍の一覧を返します。",
  {},
  async () => {
    const borrowed = booksData.filter((book) => borrowedBooks.has(book.id));
    if (borrowed.length === 0) {
      return {
        content: [
          {
            type: "text" as const,
            text: "現在借りている書籍はありません。",
          },
        ],
      };
    }
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(borrowed, null, 2),
        },
      ],
    };
  }
);

// MCP サーバーの作成
const aozoraLibraryServer = createSdkMcpServer({
  name: "aozora-library",
  version: "1.0.0",
  tools: [listBooks, borrowBook, returnBook, listBorrowedBooks, describeBook],
});

// query() のループを定義
const runLoop = async (stream: UserInputStream, { onText, onToolCall, onResult }: RunLoopCallbacks) => {
  for await (const message of query({
    prompt: stream,
    options: {
      model: "sonnet",
      systemPrompt: `あなたは青空文庫の司書です。以下のルールに従って利用者に対応してください。

## 基本方針
- 丁寧な言葉遣いで対応する
- 利用者の質問には正確に答える
- 蔵書の情報はすべてツールから取得する
- ツールで見つからなかった作品については「蔵書にありません」と回答し、あなたの知識で補完しない

## 貸出・返却のルール
- 同時に借りられるのは2冊まで
- 貸出上限に達している場合は、まず現在借りている本を確認する
- どの本を返却するかは、必ず利用者に確認する（勝手に返却しない）

## おすすめのルール
- 利用者が何を借りるか迷っている場合は、青空文庫の人気作品をおすすめする
- 同じ著者の別作品をおすすめすることもできる`,
      mcpServers: { "aozora-library": aozoraLibraryServer },
      permissionMode: "dontAsk",
      tools: [],
      allowedTools: [
        "mcp__aozora-library__list_books",
        "mcp__aozora-library__borrow_book",
        "mcp__aozora-library__return_book",
        "mcp__aozora-library__list_borrowed_books",
        "mcp__aozora-library__describe_book",
      ],
      maxTurns: 10,
    },
  })) {
    if (message.type === "assistant" && message.message?.content) {
      for (const block of message.message.content) {
        if ("text" in block && typeof block.text === "string") {
          onText(block.text);
        }
        if ("type" in block && block.type === "tool_use" && "name" in block) {
          onToolCall?.(block.name as string, "input" in block ? JSON.stringify(block.input) : "");
        }
      }
    }
    if (message.type === "result") {
      onResult?.();
    }
  }
};

// TUI の起動
startTui({ title: "青空文庫 司書 Agent — Chapter 04", runLoop });
