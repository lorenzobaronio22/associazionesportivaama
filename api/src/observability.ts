/**
 * Structured logs and W3C trace context helpers for the API Worker.
 *
 * The Workers runtime creates spans through the ExecutionContext tracing API.
 * Node tests have no tracing object: helpers skip spans and keep logs valid.
 */

export type LogLevel = "info" | "warn" | "error";

export type LogFields = Record<string, string | number | boolean | null | undefined>;

export type TraceCarrier = {
  traceId: string;
  spanId: string;
  traceFlags: number;
};

export type TraceFields = {
  trace_id?: string;
  span_id?: string;
  parent_span_id?: string;
};

export type SpanOptions = {
  /** W3C parent span to link this span to (a queue delivery, for example). */
  parent?: TraceCarrier | null;
  /** Remote trace to use in log correlation. Defaults to `parent`. */
  correlation?: TraceCarrier | null;
};

export type SpanAttributes = Record<string, string | number | boolean | undefined>;

const SERVICE_NAME = "ama-api";
const TRACEPARENT_PATTERN = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

export function errorName(error: unknown): string {
  if (error instanceof Error) return error.name || "Error";
  return typeof error === "string" ? "Error" : "UnknownError";
}

export function log(level: LogLevel, event: string, fields: LogFields = {}): void {
  const entry: Record<string, string | number | boolean | null> = {
    level,
    service: SERVICE_NAME,
    event,
    timestamp: new Date().toISOString(),
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) entry[key] = value;
  }
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** Reads a tracing object from a context getter that may throw in tests. */
export function optionalTracing(read: () => Tracing | undefined): Tracing | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

export function parseTraceparent(value: string | null | undefined): TraceCarrier | null {
  const match = value?.trim().toLowerCase().match(TRACEPARENT_PATTERN);
  if (!match || /^0+$/.test(match[1]) || /^0+$/.test(match[2])) return null;
  return { traceId: match[1], spanId: match[2], traceFlags: Number.parseInt(match[3], 16) };
}

export function formatTraceparent(context: TraceCarrier): string {
  const flags = (context.traceFlags & 0xff).toString(16).padStart(2, "0");
  return `00-${context.traceId}-${context.spanId}-${flags}`;
}

export function spanTraceparent(span: Span | null | undefined): string | undefined {
  if (!span) return undefined;
  return formatTraceparent(span.spanContext());
}

function fieldsForSpan(
  span: Span | null,
  correlation: TraceCarrier | null,
  parent: TraceCarrier | null = correlation,
): TraceFields {
  const context = span?.spanContext();
  const traceId = correlation?.traceId ?? context?.traceId;
  const parentSpanId = parent?.spanId ?? correlation?.spanId;
  const fields: TraceFields = {};
  if (traceId) fields.trace_id = traceId;
  if (context?.spanId) fields.span_id = context.spanId;
  if (parentSpanId) fields.parent_span_id = parentSpanId;
  return fields;
}

function activeSpan(tracing: Tracing | undefined): Span | undefined {
  try {
    return tracing?.getActiveSpan();
  } catch {
    return undefined;
  }
}

/** Correlation fields of the current request, when the runtime provides them. */
export function activeTrace(tracing: Tracing | undefined): TraceFields {
  return fieldsForSpan(activeSpan(tracing) ?? null, null);
}

/**
 * Runs `run` inside a runtime span. Thrown errors mark the span as failed and
 * are re-thrown. Without tracing (node tests) the callback still runs once.
 */
export async function withSpan<T>(
  tracing: Tracing | undefined,
  name: string,
  attributes: SpanAttributes,
  run: (span: Span | null, trace: TraceFields) => T | Promise<T>,
  options: SpanOptions = {},
): Promise<T> {
  const correlation = options.correlation ?? options.parent ?? null;
  if (!tracing) return await run(null, fieldsForSpan(null, correlation));
  // Capture the direct parent before entering the new span for accurate logs.
  const parent = options.parent ?? activeSpan(tracing)?.spanContext() ?? null;
  return await tracing.enterSpan(name, async (span) => {
    for (const [key, value] of Object.entries(attributes)) {
      if (value !== undefined) span.setAttribute(key, value);
    }
    if (options.parent) span.addLink({ context: options.parent });
    try {
      return await run(span, fieldsForSpan(span, correlation, parent));
    } catch (error) {
      span.setStatus({ code: "error" });
      span.setAttribute("error.name", errorName(error));
      throw error;
    }
  });
}
