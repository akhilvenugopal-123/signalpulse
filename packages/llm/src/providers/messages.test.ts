import { describe, expect, it } from "vitest";

import { localToolCallId, type ChatMessage } from "../types";
import { toGeminiContents } from "./gemini";
import { toOllamaMessages } from "./ollama";

const localId = localToolCallId();

const conversation: ChatMessage[] = [
  { role: "user", content: "Research supportbay.example" },
  {
    role: "assistant",
    content: "",
    toolCalls: [
      { id: "gemini-id-1", name: "fetch_page", args: { url: "supportbay.example" } },
      { id: localId, name: "detect_tech_stack", args: { url: "supportbay.example" } },
    ],
  },
  { role: "tool", toolCallId: "gemini-id-1", name: "fetch_page", content: "Homepage text" },
  {
    role: "tool",
    toolCallId: localId,
    name: "detect_tech_stack",
    content: "Page not found",
    isError: true,
  },
  { role: "assistant", content: "Done." },
];

describe("toGeminiContents", () => {
  it("turns parallel tool results into one user turn, keeping only Gemini's own ids", () => {
    const contents = toGeminiContents(conversation);
    expect(contents.map((c) => c.role)).toEqual(["user", "model", "user", "model"]);
    expect(contents[1]!.parts).toEqual([
      {
        functionCall: {
          id: "gemini-id-1",
          name: "fetch_page",
          args: { url: "supportbay.example" },
        },
      },
      {
        functionCall: {
          id: undefined,
          name: "detect_tech_stack",
          args: { url: "supportbay.example" },
        },
      },
    ]);
    expect(contents[2]!.parts).toEqual([
      {
        functionResponse: {
          id: "gemini-id-1",
          name: "fetch_page",
          response: { output: "Homepage text" },
        },
      },
      {
        functionResponse: {
          id: undefined,
          name: "detect_tech_stack",
          response: { error: "Page not found" },
        },
      },
    ]);
  });

  it("replays a model turn's providerData exactly, so thought signatures survive", () => {
    const raw = {
      role: "model",
      parts: [
        { functionCall: { name: "fetch_page", args: { url: "a" } }, thoughtSignature: "sig==" },
      ],
    };
    const contents = toGeminiContents([
      { role: "user", content: "hi" },
      { role: "assistant", content: "", toolCalls: [], providerData: raw },
    ]);
    expect(contents[1]).toBe(raw);
  });

  it("starts a new user turn when a plain message follows tool results", () => {
    const contents = toGeminiContents([
      ...conversation.slice(0, 3),
      { role: "user", content: "Also check the careers page." },
    ]);
    expect(contents.map((c) => c.role)).toEqual(["user", "model", "user", "user"]);
    expect(contents[3]!.parts).toEqual([{ text: "Also check the careers page." }]);
  });
});

describe("toOllamaMessages", () => {
  it("maps tool calls and results to Ollama's tool_calls and tool_name", () => {
    expect(toOllamaMessages(conversation)).toEqual([
      { role: "user", content: "Research supportbay.example" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          { function: { name: "fetch_page", arguments: { url: "supportbay.example" } } },
          { function: { name: "detect_tech_stack", arguments: { url: "supportbay.example" } } },
        ],
      },
      { role: "tool", tool_name: "fetch_page", content: "Homepage text" },
      { role: "tool", tool_name: "detect_tech_stack", content: "Error: Page not found" },
      { role: "assistant", content: "Done." },
    ]);
  });
});
