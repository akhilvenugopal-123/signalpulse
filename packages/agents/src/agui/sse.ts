/**
 * AG-UI's HTTP transport: the agent answers a POST with Server-Sent Events, one JSON event per
 * `data:` frame. Both ends live here so they're tested together.
 */

/** One SSE frame for an event. */
export function encodeSse(event: unknown): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/** An SSE comment line: keeps proxies from closing the connection during a long model call. */
export const SSE_HEARTBEAT = ": keep-alive\n\n";

/**
 * Turns events into an SSE byte stream, with a heartbeat while nothing else is sent. If the
 * reader goes away, the event source is told to stop (its `return()` runs).
 */
export function sseStream(
  events: AsyncIterable<unknown>,
  heartbeatMs = 15_000,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const iterator = events[Symbol.asyncIterator]();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => clearInterval(timer);

  return new ReadableStream<Uint8Array>({
    start(controller) {
      timer = setInterval(() => controller.enqueue(encoder.encode(SSE_HEARTBEAT)), heartbeatMs);
    },
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) {
          stop();
          controller.close();
        } else {
          controller.enqueue(encoder.encode(encodeSse(next.value)));
        }
      } catch (error) {
        stop();
        controller.error(error);
      }
    },
    cancel() {
      stop();
      void iterator.return?.();
    },
  });
}

const FRAME_END = /\r?\n\r?\n/;

/** The data of one SSE frame, or undefined for a frame with none (e.g. a heartbeat). */
function frameData(frame: string): string | undefined {
  const data = frame
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""));
  return data.length > 0 ? data.join("\n") : undefined;
}

/**
 * Reads an SSE body and yields each event's parsed JSON. Frames can arrive split across
 * network chunks; comment lines (heartbeats) are skipped.
 */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  // `stream: true` keeps a multi-byte character that's split across chunks intact.
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (let end = FRAME_END.exec(buffer); end; end = FRAME_END.exec(buffer)) {
        const data = frameData(buffer.slice(0, end.index));
        buffer = buffer.slice(end.index + end[0].length);
        if (data !== undefined) yield JSON.parse(data);
      }
    }
    const data = frameData(buffer);
    if (data !== undefined) yield JSON.parse(data);
  } finally {
    await reader.cancel().catch(() => {});
  }
}
