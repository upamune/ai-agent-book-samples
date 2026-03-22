import React, { useState, useEffect, useRef, useCallback } from "react";
import { render, Box, Text, Static, useInput, useApp } from "ink";
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

export type RunLoopCallbacks = {
  onText: (text: string) => void;
  onToolCall?: (name: string, args: string) => void;
  onResult?: () => void;
};

export type RunLoop = (stream: UserInputStream, callbacks: RunLoopCallbacks) => Promise<void>;

type MessageInput =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string }
  | { role: "tool_call"; name: string; args: string }
  | { role: "tool_result"; name: string; result: string };

type Message = MessageInput & { key: string };

const BEAR = "ʕ•ᴥ•ʔ";

function CyclingText({ frames, interval }: { frames: readonly string[]; interval: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((v) => (v + 1) % frames.length), interval);
    return () => clearInterval(t);
  }, [frames, interval]);
  return <Text color="yellow">{frames[i]}</Text>;
}

const THINKING_FRAMES = ["ʕ•ᴥ•ʔ", "ʕ•ᴥ-ʔ", "ʕ-ᴥ•ʔ", "ʕ-ᴥ-ʔ", "ʕ˘ᴥ˘ʔ", "ʕ•ᴥ•ʔ"];
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function MessageView({ msg }: { msg: Message }) {
  switch (msg.role) {
    case "user":
      return (
        <Box marginTop={1} flexDirection="row">
          <Text color="cyan" bold>
            あなた &gt;{" "}
          </Text>
          <Text>{msg.text}</Text>
        </Box>
      );
    case "assistant":
      return (
        <Box marginTop={1} flexDirection="row">
          <Text color="yellow" bold>
            {BEAR}{" "}
          </Text>
          <Text>{msg.text}</Text>
        </Box>
      );
    case "tool_call":
      return (
        <Box marginLeft={2}>
          <Text color="magenta" dimColor>
            🔧 {msg.name}({msg.args})
          </Text>
        </Box>
      );
    case "tool_result":
      return (
        <Box marginLeft={4}>
          <Text color="green" dimColor>
            ↳ {msg.result.length > 120 ? msg.result.slice(0, 120) + "..." : msg.result}
          </Text>
        </Box>
      );
  }
}

function Header({ title }: { title: string }) {
  return (
    <Box marginBottom={1}>
      <Text color="yellow">{BEAR}</Text>
      <Text bold color="yellow">
        {" "}
        {title}
      </Text>
    </Box>
  );
}

export class UserInputStream implements AsyncIterable<SDKUserMessage> {
  private resolve: ((msg: SDKUserMessage | null) => void) | null = null;
  private queue: SDKUserMessage[] = [];
  private done = false;

  push(text: string) {
    if (this.done) return;

    const msg: SDKUserMessage = {
      type: "user",
      session_id: "",
      message: { role: "user", content: text },
      parent_tool_use_id: null,
    };
    if (this.resolve) {
      const r = this.resolve;
      this.resolve = null;
      r(msg);
    } else {
      this.queue.push(msg);
    }
  }

  close() {
    if (this.done) return;

    this.done = true;
    if (this.resolve) {
      const r = this.resolve;
      this.resolve = null;
      r(null);
    }
  }

  async *[Symbol.asyncIterator]() {
    while (true) {
      const next =
        this.queue.length > 0
          ? this.queue.shift()!
          : await new Promise<SDKUserMessage | null>((r) => {
              this.resolve = r;
            });

      if (next === null || this.done) break;
      yield next;
    }
  }
}

function App({ title, runLoop }: { title: string; runLoop: RunLoop }) {
  const { exit } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [isExiting, setIsExiting] = useState(false);
  const msgCounter = useRef(0);
  const lastText = useRef("");
  const streamRef = useRef<UserInputStream | null>(null);

  const addMessage = useCallback((msg: MessageInput) => {
    setMessages((prev) => [...prev, { ...msg, key: `msg-${msgCounter.current++}` }]);
  }, []);

  const handleSubmit = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isThinking) return;

      addMessage({ role: "user", text: trimmed });
      setInputText("");
      setIsThinking(true);
      setStreamText("");
      lastText.current = "";

      if (!streamRef.current) {
        const s = new UserInputStream();
        streamRef.current = s;
        s.push(trimmed);
        runLoop(s, {
          onText: (t) => {
            if (t !== lastText.current) {
              lastText.current = t;
              setStreamText(t);
            }
          },
          onToolCall: (name, args) => {
            addMessage({ role: "tool_call", name, args });
          },
          onResult: () => {
            if (lastText.current) {
              addMessage({ role: "assistant", text: lastText.current });
              lastText.current = "";
            }
            setIsThinking(false);
            setStreamText("");
          },
        }).catch((err) => {
          addMessage({
            role: "assistant",
            text: `エラーが発生しました: ${err instanceof Error ? err.message : String(err)}`,
          });
          setIsThinking(false);
          setStreamText("");
        });
      } else {
        streamRef.current.push(trimmed);
      }
    },
    [isThinking, addMessage, runLoop],
  );

  useEffect(() => {
    if (isExiting) {
      streamRef.current?.close();
      const timer = setTimeout(() => exit(), 1500);
      return () => clearTimeout(timer);
    }
  }, [isExiting, exit]);

  useInput(
    (input, key) => {
      if (key.ctrl && input === "d") {
        setIsExiting(true);
        return;
      }
      if (key.return) {
        handleSubmit(inputText);
        return;
      }
      if (key.backspace || key.delete) {
        setInputText((p) => p.slice(0, -1));
        return;
      }
      if (input && !key.ctrl && !key.meta) setInputText((p) => p + input);
    },
    { isActive: !isThinking && !isExiting },
  );

  if (isExiting) return <Text color="yellow" bold>ʕ˘ᴥ˘ʔ ノシ またね！</Text>;

  const headerItem = { key: "__header__", role: "header" as const, title };
  const staticItems = [headerItem, ...messages];

  return (
    <Box flexDirection="column">
      <Static items={staticItems}>
        {(item) => {
          if ("role" in item && item.role === "header") {
            return <Header key="__header__" title={(item as typeof headerItem).title} />;
          }
          return <MessageView key={(item as Message).key} msg={item as Message} />;
        }}
      </Static>

      {isThinking && (
        <Box marginTop={1} flexDirection="row">
          {streamText ? (
            <>
              <Text color="yellow" bold>
                {BEAR}{" "}
              </Text>
              <Box flexGrow={1} minWidth={0}>
                <Text wrap="truncate-end">{streamText}</Text>
              </Box>
              <Text> </Text>
              <CyclingText frames={SPINNER_FRAMES} interval={80} />
            </>
          ) : (
            <>
              <CyclingText frames={THINKING_FRAMES} interval={300} />
              <Text color="yellow"> 考え中...</Text>
            </>
          )}
        </Box>
      )}

      <Box marginTop={1} borderStyle="round" paddingX={1} width="100%">
        <Text bold color="cyan">
          ›{" "}
        </Text>
        {isThinking ? (
          <Text dimColor>応答を待っています...</Text>
        ) : inputText.length === 0 ? (
          <Text dimColor>メッセージを入力...</Text>
        ) : (
          <Text>
            {inputText}
            <Text inverse> </Text>
          </Text>
        )}
      </Box>

      <Box marginTop={1} marginLeft={2}>
        <Text dimColor>Enter 送信 · Ctrl+D 終了</Text>
      </Box>
    </Box>
  );
}

export function startTui(opts: { title: string; runLoop: RunLoop }) {
  render(<App title={opts.title} runLoop={opts.runLoop} />);
}
