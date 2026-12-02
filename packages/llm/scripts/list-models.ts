/**
 * Lists the Gemini models your GEMINI_API_KEY can call with generateContent.
 *
 *   pnpm llm:models
 */
import { GoogleGenAI } from "@google/genai";

import { loadLLMConfig } from "../src/config";
import { loadRootEnv } from "../src/env";

loadRootEnv();
const config = loadLLMConfig(process.env, "gemini");
if (config.provider !== "gemini") throw new Error("unreachable");

const client = new GoogleGenAI({ apiKey: config.apiKey });
const rows: string[][] = [];
for await (const model of await client.models.list({ config: { pageSize: 100 } })) {
  if (!model.supportedActions?.includes("generateContent")) continue;
  const id = model.name?.replace(/^models\//, "") ?? "?";
  const using = Object.entries(config.models)
    .filter(([, name]) => name === id)
    .map(([role]) => role)
    .join(", ");
  rows.push([
    id,
    String(model.inputTokenLimit ?? ""),
    model.thinking ? "yes" : "",
    using ? `<- ${using}` : "",
  ]);
}

rows.sort((a, b) => a[0]!.localeCompare(b[0]!));
const header = ["model", "input tokens", "thinking", ""];
const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i]!.length)));
const line = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i]!)).join("  ");
console.log(line(header));
for (const row of rows) console.log(line(row));

const missing = Object.entries(config.models).filter(
  ([, name]) => !rows.some((r) => r[0] === name),
);
for (const [role, name] of missing) {
  console.warn(
    `\nWarning: the ${role} model "${name}" is not in this list. Set GEMINI_MODEL_${role.toUpperCase()} in .env.`,
  );
}
