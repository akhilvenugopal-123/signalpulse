/**
 * Server only: how this deployment gets its model answers. LLM_MODE=replay (the hosted demo)
 * replays the recorded run of the example request (packages/agents/recordings): no API key, no
 * quota, the same run every time. Anything else calls the configured model live.
 */
import { loadRootEnv } from "@signalpulse/llm/env";
import { DEMO_ICP } from "@signalpulse/sandbox";

// Imports run before the code that imports them, so load the repo-root .env here, before
// LLM_MODE is read (campaign-runtime.ts loads it too, but too late for this module).
loadRootEnv();

export const REPLAY = process.env.LLM_MODE?.trim().toLowerCase() === "replay";

/** The one request the recording covers. */
export const REPLAY_REQUEST = DEMO_ICP.query;

/**
 * How fast to replay: 1 waits as long as the model took when it was recorded, 2 twice as fast.
 * The live run's minutes were mostly free-tier rate limiting, which isn't replayed.
 */
export const REPLAY_SPEED = (() => {
  const speed = Number(process.env.REPLAY_SPEED);
  return Number.isFinite(speed) && speed > 0 ? speed : 1;
})();
