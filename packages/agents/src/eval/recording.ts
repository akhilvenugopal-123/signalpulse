/**
 * The recorded demo campaign (pnpm eval --record): every model answer and embedding from one
 * live run of the example request with the injection drill. CI replays it to run the eval
 * without a key, and the hosted demo replays it instead of calling a model.
 */
import { parseCassette, type Cassette } from "@signalpulse/llm";

/**
 * Loaded on first use, as a JSON import, so bundlers ship it with the server code (a file read
 * at run time could be left out of a serverless function).
 */
export async function demoRecording(): Promise<Cassette> {
  const { default: json } = await import("../../recordings/demo-campaign.json", {
    with: { type: "json" },
  });
  return parseCassette(json as unknown);
}
