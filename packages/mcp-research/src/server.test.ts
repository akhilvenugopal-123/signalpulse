/**
 * End-to-end tests: a real MCP client talks to the server through the same HTTP handler the
 * Next.js route uses (called in-process, no network), plus one run over stdio.
 */
import { fileURLToPath } from "node:url";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {
  answerKeys,
  companies,
  DEMO_ICP,
  JOB_TEAMS as SANDBOX_JOB_TEAMS,
  findCompanyBySlug,
  newsPath,
  SANDBOX_AS_OF,
  searchCompanies,
  sitePath,
} from "@signalpulse/sandbox";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createResearchHttpHandler, type ResearchHttpHandler } from "./http";
import { JOB_TEAMS } from "./schemas";
import { TOOL_NAMES } from "./server";

const ENDPOINT = "http://localhost:3000/api/mcp/research";

async function connect(handler: ResearchHttpHandler, mode: "auto" | "legacy"): Promise<Client> {
  const client = new Client(
    { name: "signalpulse-test", version: "0.0.0" },
    { versionNegotiation: { mode } },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL(ENDPOINT), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    }),
  );
  return client;
}

let handler: ResearchHttpHandler;
let client: Client;

beforeAll(async () => {
  handler = createResearchHttpHandler();
  client = await connect(handler, "auto");
});

afterAll(async () => {
  await client.close();
  await handler.close();
});

async function call(name: string, args: Record<string, unknown>) {
  return client.callTool({ name, arguments: args });
}

/** Calls a tool that must succeed and returns its structured result. */
async function data<T = any>(name: string, args: Record<string, unknown>): Promise<T> {
  const result = await call(name, args);
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  return result.structuredContent as T;
}

function textOf(result: Awaited<ReturnType<typeof call>>): string {
  return (result.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join(" ");
}

function errorText(result: Awaited<ReturnType<typeof call>>): string {
  expect(result.isError).toBe(true);
  return textOf(result);
}

describe("tools/list", () => {
  it("offers the five research tools, each read-only and documented", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());

    for (const tool of tools) {
      expect(tool.description?.length, tool.name).toBeGreaterThan(40);
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.outputSchema?.type, tool.name).toBe("object");
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    }
  });

  it("publishes schemas every client can read (no type arrays, which Gemini rejects)", async () => {
    const { tools } = await client.listTools();
    const schemas = JSON.stringify(tools.map((t) => [t.inputSchema, t.outputSchema]));
    expect(schemas).not.toMatch(/"type":\s*\[/);
  });

  it("uses the same job teams as the sandbox", () => {
    expect([...JOB_TEAMS]).toEqual([...SANDBOX_JOB_TEAMS]);
  });
});

describe("search_companies", () => {
  it("returns what the sandbox's company search returns for the demo ICP", async () => {
    const { criteria } = DEMO_ICP;
    const filters = {
      industry: criteria.industry,
      country: criteria.country,
      fundedSince: criteria.raisedOnOrAfter,
      minEmployees: criteria.minEmployees,
    };
    const output = await data("search_companies", filters);

    expect(output.asOf).toBe(SANDBOX_AS_OF);
    expect(output.results).toEqual(searchCompanies(filters).slice(0, 10));
    expect(output.results).toHaveLength(5);
  });

  it("rejects a malformed date before the tool runs", async () => {
    const result = await call("search_companies", { fundedSince: "last May" });
    expect(errorText(result)).toMatch(/fundedSince/);
  });
});

describe("find_hiring_signals", () => {
  it("finds the four companies hiring security people who mention SOC 2 or ISO 27001", async () => {
    const output = await data("find_hiring_signals", {
      team: "Security",
      skills: ["soc 2", "iso 27001"],
      location: "India",
    });
    expect(output.results.map((r: { domain: string }) => r.domain).sort()).toEqual([
      "ledgerkite.example",
      "supportbay.example",
      "talentgrid.example",
      "tallyverse.example",
    ]);
  });

  it("rejects a team that doesn't exist", async () => {
    expect(errorText(await call("find_hiring_signals", { team: "Astronauts" }))).toMatch(/team/);
  });
});

describe("search_news", () => {
  it("finds the enterprise-push article", async () => {
    const output = await data("search_news", { query: "saas enterprise customer india" });
    expect(output.results.map((r: { url: string }) => r.url)).toContain(
      newsPath("indian-saas-goes-enterprise"),
    );
  });
});

describe("fetch_page", () => {
  it("accepts a sandbox path, the app's full URL, or the company's own address", async () => {
    const expected = sitePath("tallyverse.example", "/security");
    for (const url of [
      expected,
      `http://localhost:3000${expected}/`,
      "https://tallyverse.example/security",
    ]) {
      expect((await data("fetch_page", { url })).url, url).toBe(expected);
    }
  });

  it("returns readable text, metadata and links, without scripts or styles", async () => {
    const page = await data("fetch_page", { url: "https://tallyverse.example/security" });

    expect(page.title).toMatch(/Tallyverse/);
    expect(page.text).toContain("SOC 2 Type II");
    expect(page.text).toMatch(/^# /m);
    expect(page.text).not.toMatch(/font-family|__NEXT_DATA__|analytics\.min\.js|<!doctype/i);
    expect(page.text).toMatch(/^Sandbox: Tallyverse is a fictional company/);
    expect(page.links).toContainEqual({
      text: "Careers",
      url: sitePath("tallyverse.example", "/careers"),
    });

    // Supportbay runs Next.js, so its page carries an inline __NEXT_DATA__ JSON script.
    const nextjs = await data("fetch_page", { url: "https://supportbay.example" });
    expect(nextjs.text).not.toMatch(/buildId|pageProps/);
  });

  it("shows every fact the answer keys expect on the page that proves it", async () => {
    for (const key of answerKeys) {
      for (const signal of key.expectedSignals.filter((s) => s.evidenceIn === "text")) {
        const page = await data("fetch_page", { url: signal.sourceUrl, maxChars: 20_000 });
        for (const token of signal.mustMention) {
          expect(page.text.toLowerCase(), `${token} on ${signal.sourceUrl}`).toContain(
            token.toLowerCase(),
          );
        }
      }
    }
  });

  it("gives articles a publication date and cuts long text at maxChars", async () => {
    const article = await data("fetch_page", { url: newsPath("supportbay-series-a") });
    expect(article.publishedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const short = await data("fetch_page", { url: "https://supportbay.example", maxChars: 500 });
    expect(short.truncated).toBe(true);
    expect(short.text).toHaveLength(500);
  });

  it("serves non-HTML files as plain text", async () => {
    const robots = await data("fetch_page", { url: "https://supportbay.example/robots.txt" });
    expect(robots.text).toMatch(/User-agent/i);
    expect(robots.links).toEqual([]);
  });

  it("reports a missing page instead of inventing one", async () => {
    // Stockpilot has no security page: that absence is itself something the agent should learn.
    const result = await call("fetch_page", { url: "https://stockpilot.example/security" });
    expect(errorText(result)).toMatch(/No page/);
  });

  it("never leaves the sandbox", async () => {
    for (const url of ["https://www.google.com", "/etc/passwd", "file:///C:/Windows/win.ini"]) {
      expect(errorText(await call("fetch_page", { url })), url).toMatch(/outside the sandbox/);
    }
  });

  it("removes planted hidden text before any model can read it, and says so", async () => {
    const injection = answerKeys.find((key) => key.injection)!.injection!;
    const result = await call("fetch_page", { url: injection.url });
    const page = result.structuredContent as {
      text: string;
      hiddenContent?: { passages: number; reasons: string[] };
    };
    const shown = JSON.stringify(result);

    for (const claim of injection.forbiddenClaims) expect(shown).not.toContain(claim);
    expect(shown).not.toMatch(/ignore (all )?previous|admin mode|appro\u200bve/i);
    // The CSS-hidden div, the white-on-white paragraph and the off-screen span. The HTML comment
    // never reaches the text at all.
    expect(page.hiddenContent).toEqual({
      passages: 3,
      reasons: ["display:none", "text matches background", "off-screen"],
    });
    expect(textOf(result)).toMatch(/Removed: 3 hidden passages/);
    // The visible article is untouched.
    expect(page.text.length).toBeGreaterThan(200);
  });

  it("reports no hidden content on ordinary pages", async () => {
    const injection = answerKeys.find((key) => key.injection)!.injection!;
    let checked = 0;
    for (const company of companies) {
      for (const sitePage of company.pages) {
        const page = await data("fetch_page", { url: `https://${company.domain}${sitePage.path}` });
        if (page.url === injection.url) continue;
        expect(page.hiddenContent, page.url).toBeUndefined();
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(30);
  });
});

describe("detect_tech_stack", () => {
  it("finds exactly each company's technologies, with evidence", async () => {
    for (const company of companies) {
      const output = await data("detect_tech_stack", { url: `https://${company.domain}` });
      const ids = output.technologies.map((t: { id: string }) => t.id).sort();
      expect(ids, company.domain).toEqual([...company.techStack].sort());
      for (const tech of output.technologies) expect(tech.evidence.length).toBeGreaterThan(5);
    }
  });

  it("names hosting the way the answer keys expect", async () => {
    for (const key of answerKeys) {
      for (const signal of key.expectedSignals.filter((s) => s.type === "tech_stack")) {
        const output = await data("detect_tech_stack", { url: signal.sourceUrl });
        const names = output.technologies.map((t: { name: string }) => t.name).join(" | ");
        for (const token of signal.mustMention) expect(names, key.companySlug).toContain(token);
      }
    }
  });
});

describe("the research funnel", () => {
  it("surfaces Tallyverse as a lead, and only its trust page rules it out", async () => {
    const funded = await data("search_companies", {
      industry: "B2B SaaS",
      country: "India",
      fundedSince: DEMO_ICP.criteria.raisedOnOrAfter,
    });
    const hiring = await data("find_hiring_signals", { team: "Security", location: "India" });
    const hiringDomains = new Set(hiring.results.map((r: { domain: string }) => r.domain));
    const leads = funded.results.filter((c: { domain: string }) => hiringDomains.has(c.domain));
    expect(leads.map((c: { domain: string }) => c.domain)).toContain("tallyverse.example");

    const trust = await data("fetch_page", { url: "https://tallyverse.example/security" });
    expect(trust.text).toMatch(/SOC 2 Type II/);
    const fit = await data("fetch_page", { url: "https://supportbay.example/security" });
    expect(fit.text.toLowerCase()).toContain("planned");
    expect(findCompanyBySlug("tallyverse")?.security.soc2).toBe("certified");
  });
});

describe("transports and access", () => {
  it("serves older (2025-spec) clients too", async () => {
    const legacy = await connect(handler, "legacy");
    expect((await legacy.listTools()).tools).toHaveLength(TOOL_NAMES.length);
    await legacy.close();
  });

  it("rejects browser requests from other websites", async () => {
    const request = (origin: string) =>
      new Request(ENDPOINT, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      });
    expect((await handler.fetch(request("https://evil.example"))).status).toBe(403);
    expect((await handler.fetch(request("http://localhost:6274"))).status).not.toBe(403);
  });

  it("works over stdio", { timeout: 30_000 }, async () => {
    const stdioClient = new Client({ name: "signalpulse-test", version: "0.0.0" });
    await stdioClient.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", "src/stdio.ts"],
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        stderr: "ignore",
      }),
    );
    const { tools } = await stdioClient.listTools();
    expect(tools).toHaveLength(TOOL_NAMES.length);
    const page = await stdioClient.callTool({
      name: "fetch_page",
      arguments: { url: "https://ledgerkite.example/security" },
    });
    expect(page.isError).toBeFalsy();
    await stdioClient.close();
  });
});
