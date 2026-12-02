import { describe, expect, it } from "vitest";
import { z } from "zod";

import { LLMError } from "./errors";
import { generateObject, toJsonSchema } from "./structured";
import { createFakeProvider } from "./testing";

const person = z.object({
  name: z.string().describe("Full name"),
  // zod writes a nullable string as `type: ["string", "null"]`, which toJsonSchema must rewrite.
  nickname: z.string().nullable().describe("Nickname, if any"),
  age: z.int().min(0).nullable(),
  tags: z.array(z.enum(["a", "b"])),
});

const valid = JSON.stringify({ name: "Asha", nickname: null, age: 31, tags: ["a"] });

describe("generateObject", () => {
  it("returns the parsed object when the first reply is valid", async () => {
    const provider = createFakeProvider([valid]);
    const result = await generateObject(provider, { schema: person, system: "sys", prompt: "hi" });

    expect(result.object).toEqual({ name: "Asha", nickname: null, age: 31, tags: ["a"] });
    expect(result.attempts).toBe(1);
    expect(result.model).toBe("fake-fast");

    const [call] = provider.calls;
    expect(call?.role).toBe("fast");
    expect(call?.temperature).toBe(0);
    expect(call?.system).toBe("sys");
    expect(call?.messages).toEqual([{ role: "user", content: "hi" }]);
    expect(call?.jsonSchema).toEqual(toJsonSchema(person));
  });

  it("accepts JSON wrapped in a markdown fence", async () => {
    const provider = createFakeProvider(["```json\n" + valid + "\n```"]);
    const result = await generateObject(provider, { schema: person, prompt: "hi" });
    expect(result.object.name).toBe("Asha");
  });

  it("shows the model its broken JSON and gets a corrected reply", async () => {
    const provider = createFakeProvider(['{"name": "Asha", ', valid]);
    const result = await generateObject(provider, { schema: person, prompt: "hi" });

    expect(result.attempts).toBe(2);
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 10 });
    const repair = provider.calls[1]!.messages;
    expect(repair).toHaveLength(3);
    expect(repair[1]).toEqual({ role: "assistant", content: '{"name": "Asha", ' });
    expect(repair[2]!.content).toMatch(/not valid JSON/);
  });

  it("names the failing field when the reply doesn't match the schema", async () => {
    const provider = createFakeProvider([
      JSON.stringify({ name: "Asha", nickname: null, age: "31", tags: [] }),
      valid,
    ]);
    const result = await generateObject(provider, { schema: person, prompt: "hi" });

    expect(result.attempts).toBe(2);
    expect(provider.calls[1]!.messages[2]!.content).toMatch(/did not match the schema[\s\S]*age/);
  });

  it("throws invalid_output after the last attempt", async () => {
    const provider = createFakeProvider(["nope", "still nope", valid]);
    const error = await generateObject(provider, { schema: person, prompt: "hi" }).catch((e) => e);

    expect(error).toBeInstanceOf(LLMError);
    expect((error as LLMError).kind).toBe("invalid_output");
    expect((error as LLMError).retryable).toBe(false);
    expect(provider.calls).toHaveLength(2);
  });
});

describe("toJsonSchema", () => {
  const schema = toJsonSchema(person);
  const text = JSON.stringify(schema);

  it("drops the $schema header and zod's ±2^53 integer bounds", () => {
    expect(schema).not.toHaveProperty("$schema");
    expect(text).not.toContain(String(Number.MAX_SAFE_INTEGER));
    expect(text).toContain('"minimum":0');
  });

  it("writes nullable fields as anyOf, never as a type array", () => {
    expect(text).not.toMatch(/"type":\[/);
    expect(schema).toMatchObject({
      properties: {
        nickname: {
          description: "Nickname, if any",
          anyOf: [{ type: "string" }, { type: "null" }],
        },
        age: { anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }] },
      },
    });
  });

  it("keeps descriptions, required fields and closed objects", () => {
    expect(schema).toMatchObject({
      properties: { name: { type: "string", description: "Full name" } },
      required: ["name", "nickname", "age", "tags"],
      additionalProperties: false,
    });
  });
});
