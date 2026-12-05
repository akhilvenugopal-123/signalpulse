import { describe, expect, it } from "vitest";

import { databaseUrl } from "./client";

const URL_ = "postgresql://user:secret@ep-x-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";

describe("databaseUrl", () => {
  it("accepts the connection string as pasted from a .env file, quotes and spaces included", () => {
    expect(databaseUrl(URL_)).toBe(URL_);
    expect(databaseUrl(`"${URL_}"`)).toBe(URL_);
    expect(databaseUrl(`  '${URL_}'\n`)).toBe(URL_);
    expect(databaseUrl("postgres://signalpulse:signalpulse@localhost:5432/signalpulse")).toContain(
      "localhost",
    );
  });

  it("fails at once, without echoing the value, when it isn't a Postgres URL", () => {
    for (const bad of [`psql '${URL_}'`, "neondb", `"${URL_}`, "https://example.com/db"]) {
      expect(() => databaseUrl(bad)).toThrow("isn't a Postgres connection string");
      try {
        databaseUrl(bad);
      } catch (error) {
        expect((error as Error).message).not.toContain("secret");
      }
    }
  });
});
