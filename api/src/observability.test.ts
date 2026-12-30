import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { formatTraceparent, parseTraceparent, withSpan } from "./observability";

const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";
const SPAN_ID = "b7ad6b7169203331";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("traceparent", () => {
  it("parses and formats a W3C trace context", () => {
    const parsed = parseTraceparent(`00-${TRACE_ID}-${SPAN_ID}-01`);
    expect(parsed).toEqual({ traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: 1 });
    expect(formatTraceparent(parsed!)).toBe(`00-${TRACE_ID}-${SPAN_ID}-01`);
  });

  it("rejects malformed and all-zero contexts", () => {
    expect(parseTraceparent(undefined)).toBeNull();
    expect(parseTraceparent("not-a-traceparent")).toBeNull();
    expect(parseTraceparent(`00-${"0".repeat(32)}-${SPAN_ID}-01`)).toBeNull();
    expect(parseTraceparent(`00-${TRACE_ID}-${"0".repeat(16)}-01`)).toBeNull();
  });
});

describe("withSpan", () => {
  it("runs the callback without tracing and carries the queue correlation", async () => {
    const result = await withSpan(undefined, "ignored", {}, (_span, trace) => trace, {
      correlation: { traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: 1 },
    });
    expect(result).toEqual({ trace_id: TRACE_ID, parent_span_id: SPAN_ID });
  });

  it("adds a link to a queue parent and keeps the producer trace id in logs", async () => {
    const spans: Array<{ name: string; links: unknown[]; attrs: Record<string, unknown> }> = [];
    const span = {
      spanContext: () => ({ traceId: "1".repeat(32), spanId: "2".repeat(16), traceFlags: 1 }),
      setAttribute: (key: string, value: unknown) => {
        spans[0].attrs[key] = value;
        return span;
      },
      setAttributes: () => span,
      addLink: (link: unknown) => {
        spans[0].links.push(link);
        return span;
      },
      setStatus: () => span,
      recordException: () => {},
      updateName: () => span,
      addLinks: () => span,
      isTraced: true,
    };
    const tracing = {
      enterSpan: async (name: string, callback: (...args: unknown[]) => unknown, ...args: unknown[]) => {
        spans.push({ name, links: [], attrs: {} });
        return await callback(span, ...args);
      },
    } as unknown as Tracing;
    const parent = { traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: 1 };
    const seen = await withSpan(
      tracing,
      "queue.consume",
      { "messaging.destination.name": "ama-form-email" },
      (_s, trace) => trace,
      { parent },
    );
    expect(spans[0]).toMatchObject({ name: "queue.consume", links: [{ context: parent }] });
    expect(spans[0].attrs["messaging.destination.name"]).toBe("ama-form-email");
    expect(seen).toEqual({ trace_id: TRACE_ID, span_id: "2".repeat(16), parent_span_id: SPAN_ID });
  });
});
