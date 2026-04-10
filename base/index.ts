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

// TODO: ここにツールを定義する
//
// 例:
// const myTool = tool(
//   "tool_name",         // ツール名（snake_case）
//   "ツールの説明文",    // Agent が判断に使う説明
//   {
//     param: z.string().describe("パラメータの説明"),
//   },
//   async (args) => {
//     // 処理
//     return {
//       content: [{ type: "text" as const, text: "結果" }],
//     };
//   }
// );

// MCP サーバーの作成
const aozoraLibraryServer = createSdkMcpServer({
  name: "aozora-library",
  version: "1.0.0",
  tools: [
    // TODO: ここに定義したツールを追加する
    // 例: myTool,
  ],
});

// query() のループを定義
const runLoop = async (
  stream: UserInputStream,
  { onText, onToolCall, onResult }: RunLoopCallbacks,
) => {
  for await (const message of query({
    prompt: stream,
    options: {
      model: "sonnet",
      systemPrompt: "TODO: ここにシステムプロンプトを書く",
      mcpServers: {
        // TODO: MCP サーバーを設定する
        // 例: "aozora-library": aozoraLibraryServer,
      },
      permissionMode: "dontAsk",
      tools: [],
      allowedTools: [
        // TODO: ここに許可するツール名を追加する
        // 形式: "mcp__<サーバー名>__<ツール名>"
        // 例: "mcp__aozora-library__tool_name",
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
          onToolCall?.(
            block.name as string,
            "input" in block ? JSON.stringify(block.input) : "",
          );
        }
      }
    }
    if (message.type === "result") {
      onResult?.();
    }
  }
};

// TUI の起動
startTui({ title: "青空文庫 司書 Agent", runLoop });
