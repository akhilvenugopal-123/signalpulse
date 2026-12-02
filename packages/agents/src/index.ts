/**
 * SignalPulse's agents and LLM tasks. Step 4 adds the first one: turning the rep's request into
 * an ideal customer profile (ICP). The research agents arrive in later steps.
 */
export { icpSchema, type Icp } from "./icp/schema";
export { ICP_SYSTEM_PROMPT, MAX_REQUEST_LENGTH, parseIcp } from "./icp/parse-icp";
export { fundedSince, monthsBefore } from "./icp/dates";
export { EXPECTED_DEMO_ICP, compareIcp, type FieldCheck } from "./icp/demo-expectation";
