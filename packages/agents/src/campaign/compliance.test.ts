import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { createComplianceHttpHandler } from "@signalpulse/compliance-agent";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { complianceAgent } from "./compliance";

/**
 * The compliance agent over real HTTP, mounted only where the web app mounts it, so a client that
 * looks for the card or posts anywhere else gets a 404 (the in-process agent answers any path).
 */
const MOUNT = "/api/a2a/compliance";
const CARD = `${MOUNT}/.well-known/agent-card.json`;
let server: Server;
let endpoint: string;
const requested: string[] = [];

beforeAll(async () => {
  const handler = createComplianceHttpHandler();
  server = createServer(async (req, res) => {
    const path = req.url ?? "/";
    requested.push(`${req.method} ${path}`);
    if (path !== MOUNT && path !== CARD) {
      res.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const response = await handler.fetch(
      new Request(`http://${req.headers.host}${path}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        ...(req.method === "POST" && { body: Buffer.concat(chunks) }),
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MOUNT}`;
});

afterAll(() => new Promise<void>((done) => server.close(() => done())));

describe("compliance agent client over HTTP", () => {
  it("finds the card under the agent's URL and posts to the endpoint the card names", async () => {
    requested.length = 0;
    const gate = complianceAgent({ url: endpoint });
    const verdicts = await gate.screen(["supportbay.example", "ledgerkite.example"], {
      skipExisting: true,
    });
    expect(verdicts.map((v) => [v.domain, v.allowed])).toEqual([
      ["supportbay.example", true],
      ["ledgerkite.example", false],
    ]);
    expect(requested).toEqual([`GET ${CARD}`, `POST ${MOUNT}`]);

    // The card is read once; later calls go straight to the endpoint.
    await gate.screen(["talentgrid.example"], { skipExisting: true });
    expect(requested).toEqual([`GET ${CARD}`, `POST ${MOUNT}`, `POST ${MOUNT}`]);
  });

  it("works with a trailing slash on the URL too", async () => {
    const gate = complianceAgent({ url: `${endpoint}/` });
    const [verdict] = await gate.screen(["ledgerkite.example"], { skipExisting: false });
    expect(verdict?.allowed).toBe(true);
  });
});
