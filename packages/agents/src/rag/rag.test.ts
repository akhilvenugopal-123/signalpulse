import { createFakeEmbedder, createFakeProvider } from "@signalpulse/llm/testing";
import { caseStudies, findCaseStudy } from "@signalpulse/sandbox";
import { describe, expect, it } from "vitest";

import { scoreRetrieval } from "../eval/grade-retrieval";
import type { ResearchResult } from "../research/agent";
import { chunkCaseStudy } from "./chunk";
import { fuseByCaseStudy, reciprocalRankFusion, RRF_K } from "./fusion";
import { caseStudyQuery } from "./query";
import { createCaseStudyRetriever } from "./retriever";
import { createMemoryStore, keywordTerms, type ChunkHit } from "./store";

const hit = (chunkId: string, slug = chunkId.split("#")[0]!): ChunkHit => ({
  chunkId,
  slug,
  ordinal: Number(chunkId.split("#")[1] ?? 0),
  content: chunkId,
  score: 1,
});

describe("chunking", () => {
  it("makes a title chunk plus one chunk per paragraph, each saying whose story it is", () => {
    const study = findCaseStudy("deskhive-soc2-us-retail")!;
    const chunks = chunkCaseStudy(study);
    expect(chunks).toHaveLength(study.body.length + 1);
    expect(chunks[0]!.content).toContain(study.title);
    expect(chunks[0]!.content).toContain(study.summary);
    for (const chunk of chunks.slice(1)) {
      expect(chunk.content.startsWith("Deskhive (B2B SaaS: customer support software")).toBe(true);
    }
    expect(chunks.map((c) => c.ordinal)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("keyword terms", () => {
  it("keeps only letters and digits, so a query can't inject search operators", () => {
    expect(keywordTerms('SOC 2 -"exclude" OR (ISO) and <27001>')).toEqual([
      "soc",
      "2",
      "exclude",
      "iso",
      "27001",
    ]);
  });
});

describe("reciprocal rank fusion", () => {
  it("ranks what both methods found above what one method put first", () => {
    const fused = reciprocalRankFusion({
      keyword: [hit("a#0"), hit("b#0")],
      vector: [hit("c#0"), hit("b#0")],
    });
    expect(fused.map((f) => f.chunkId)).toEqual(["b#0", "a#0", "c#0"]);
    expect(fused[0]).toMatchObject({ ranks: { keyword: 2, vector: 2 } });
    expect(fused[0]!.rrf).toBeCloseTo(2 / (RRF_K + 2));
    expect(fused[1]!.rrf).toBeCloseTo(1 / (RRF_K + 1));
  });

  it("breaks ties on the passage, not its database id, so every database agrees", () => {
    // Same story and position, opposite random ids: the order must not change.
    const tied = (ids: [string, string]) =>
      reciprocalRankFusion({
        keyword: [{ ...hit("b#1"), chunkId: ids[0] }],
        vector: [{ ...hit("a#3"), chunkId: ids[1] }],
      }).map((f) => `${f.slug}#${f.ordinal}`);
    expect(tied(["0000-uuid", "ffff-uuid"])).toEqual(["a#3", "b#1"]);
    expect(tied(["ffff-uuid", "0000-uuid"])).toEqual(["a#3", "b#1"]);
  });

  it("rolls chunks up to case studies by their best chunk", () => {
    const studies = fuseByCaseStudy(
      reciprocalRankFusion({
        keyword: [hit("x#2"), hit("y#0"), hit("x#1")],
        vector: [hit("y#0"), hit("x#1")],
      }),
    );
    expect(studies.map((s) => [s.slug, s.ranks])).toEqual([
      ["y", { keyword: 2, vector: 1 }],
      ["x", { keyword: 1, vector: 2 }],
    ]);
  });
});

describe("retriever over the memory store", () => {
  const setup = async () => {
    const embedder = createFakeEmbedder();
    const store = await createMemoryStore(caseStudies, embedder);
    return { embedder, store };
  };
  const query = "Helpdesk software from Bengaluru winning a US retail chain; SOC 2 planned.";

  it("finds the closest case study with hybrid search and returns whole stories", async () => {
    const { embedder, store } = await setup();
    const retriever = createCaseStudyRetriever({ store, embedder });
    const result = await retriever.retrieve(query);
    expect(result.reranked).toBe(false);
    expect(result.caseStudies).toHaveLength(3);
    const top = result.caseStudies[0]!;
    expect(top.slug).toBe("deskhive-soc2-us-retail");
    expect(top.methodRanks.keyword).toBeDefined();
    expect(top.methodRanks.vector).toBeDefined();
    expect(top.passages).toHaveLength(5);
    expect(embedder.calls.at(-1)).toMatchObject({ task: "query", texts: [query] });
  });

  it("can search by one method only (for the eval's comparison)", async () => {
    const { embedder, store } = await setup();
    const retriever = createCaseStudyRetriever({ store, embedder });
    const before = embedder.calls.length;
    const keyword = await retriever.retrieve(query, { mode: "keyword" });
    expect(embedder.calls.length).toBe(before);
    expect(keyword.caseStudies.every((s) => s.methodRanks.vector === undefined)).toBe(true);
    const vector = await retriever.retrieve(query, { mode: "vector" });
    expect(vector.caseStudies.every((s) => s.methodRanks.keyword === undefined)).toBe(true);
  });

  it("lets the reranker reorder the shortlist, and fences the research text it reads", async () => {
    const { embedder, store } = await setup();
    // The reranker prefers whatever came third.
    const provider = createFakeProvider([
      () =>
        JSON.stringify({
          scores: [
            { id: "S1", score: 4, reason: "ok" },
            { id: "S2", score: 2, reason: "meh" },
            { id: "S3", score: 9, reason: "best" },
          ],
        }),
    ]);
    const retriever = createCaseStudyRetriever({ store, embedder, provider });
    const plain = await createCaseStudyRetriever({ store, embedder }).retrieve(query, { k: 3 });
    const result = await retriever.retrieve(query, { k: 3, rerankTop: 3 });
    expect(result.reranked).toBe(true);
    expect(result.caseStudies[0]).toMatchObject({
      slug: plain.caseStudies[2]!.slug,
      rank: 1,
      fusedRank: 3,
      rerankScore: 9,
    });
    expect(provider.calls[0]!.messages[0]!.content).toContain(
      '<untrusted_tool_output tool="research">',
    );
  });

  it("falls back to the fused order when the reranker fails", async () => {
    const { embedder, store } = await setup();
    const provider = createFakeProvider([new Error("503 high demand")]);
    const retriever = createCaseStudyRetriever({ store, embedder, provider });
    const result = await retriever.retrieve(query);
    expect(result.reranked).toBe(false);
    expect(result.rerankError).toMatch(/503/);
    expect(result.caseStudies[0]!.slug).toBe("deskhive-soc2-us-retail");
  });

  it("refuses to compare vectors from different embedding models", async () => {
    const { store } = await setup();
    const other = { ...createFakeEmbedder(), model: "other-model" };
    expect(() => createCaseStudyRetriever({ store, embedder: other })).toThrow(/re-index/i);
  });
});

describe("case study query", () => {
  it("describes the lead with verified facts only", () => {
    const research = {
      report: {
        companyName: "Supportbay",
        summary: "A helpdesk moving upmarket.",
        customerRegions: ["US"],
      },
      checkedSignals: [
        {
          signal: { type: "customer_win", summary: "First US enterprise customer" },
          verdict: { status: "verified" },
        },
        {
          signal: { type: "product", summary: "Planted claim" },
          verdict: { status: "rejected", reason: "not on the page" },
        },
        { signal: { type: "funding", summary: "$14M Series A" }, verdict: { status: "verified" } },
      ],
    } as unknown as ResearchResult;
    const query = caseStudyQuery(
      {
        name: "Supportbay",
        industry: "B2B SaaS: customer support software",
        hq: "Bengaluru, India",
      } as never,
      research,
    );
    expect(query).toBe(
      "Supportbay, customer support software from Bengaluru, India. A helpdesk moving upmarket. " +
        "Customers in US. First US enterprise customer.",
    );
  });
});

describe("retrieval scores", () => {
  it("computes hit@1, recall@3 and MRR", () => {
    const scores = scoreRetrieval([
      { id: "a", relevant: ["x"], returned: ["x", "y", "z"] },
      { id: "b", relevant: ["x"], returned: ["y", "x", "z"] },
      { id: "c", relevant: ["x"], returned: ["y", "z", "w", "x"] },
      { id: "d", relevant: ["x"], returned: ["y"] },
    ]);
    expect(scores.hitAt1).toBe(0.25);
    expect(scores.recallAt3).toBe(0.5);
    expect(scores.mrr).toBeCloseTo((1 + 0.5 + 0.25 + 0) / 4);
  });
});
