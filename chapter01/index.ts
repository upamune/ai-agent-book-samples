import {
  tool,
  createSdkMcpServer,
  query,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import fs from "fs/promises";
import { startTui, UserInputStream, type RunLoopCallbacks } from "./tui.js";

// 青空文庫の書籍データを読み込む
const booksData = JSON.parse(
  await fs.readFile(new URL("./books.json", import.meta.url), "utf-8")
);

// list_books ツールの定義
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
      (book: { title: string; author: string }) =>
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
      (b: { title: string; author: string }) => `- ${b.title}（${b.author}）`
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
    const book = booksData.find(
      (b: { title: string }) => b.title === args.title
    );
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

// MCP サーバーの作成
const libraryServer = createSdkMcpServer({
  name: "library",
  version: "1.0.0",
  tools: [listBooks, describeBook],
});

// query() のループを定義
const runLoop = async (stream: UserInputStream, { onText, onToolCall, onResult }: RunLoopCallbacks) => {
  for await (const message of query({
    prompt: stream,
    options: {
      model: "sonnet",
      systemPrompt:
        "あなたは青空文庫の司書です。利用者の質問に答えてください。" +
        "蔵書の情報はすべてツールから取得してください。ツールで見つからなかった作品については「蔵書にありません」と回答し、あなたの知識で補完しないでください。",
      mcpServers: { library: libraryServer },
      permissionMode: "dontAsk",
      tools: [],
      allowedTools: ["mcp__library__list_books", "mcp__library__describe_book"],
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
startTui({ title: "青空文庫 司書 Agent — Chapter 01", runLoop });
