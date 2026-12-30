// One API Worker for Gest, MCP and project forms, with one D1 database named ama.
// Mode "development" is local only; every other mode is the deployed Worker.
// APP_URL and EMAIL_FROM are set by src/index.ts for the API origin.
// Secrets are installed on the Worker by the deploy script, never declared here.
import { bindings, defineConfig, triggers } from "cf/config";

// The Worker typecheck has no Node types; this file is only evaluated by Node.
declare const process: { env: Record<string, string | undefined> };

// Also the key of the local database file, so changing it hides local data.
export const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

const EMAIL_QUEUE = "ama-form-email";
const DEAD_LETTER_QUEUE = "ama-form-email-dead";

function localVars() {
  const secret = process.env.AMA_LOCAL_AUTH_SECRET;
  if (!secret) throw new Error("Start the local API with npm run dev or npm run dev:api.");
  return {
    LOCAL_API_ORIGIN: bindings.text("http://127.0.0.1:8787"),
    LOCAL_EMAIL_ORIGIN: bindings.text("http://127.0.0.1:8790"),
    TURNSTILE_SECRET_KEY: bindings.text("1x0000000000000000000000000000000AA"),
    ALLOWED_EMAILS: bindings.text(""),
    BETTER_AUTH_SECRET: bindings.text(secret),
  };
}

/** Plain vars set in the dashboard, passed by the deploy script so deploy keeps them. */
function dashboardVars() {
  const vars: Record<string, unknown> = JSON.parse(process.env.AMA_DASHBOARD_VARS || "{}");
  return Object.fromEntries(
    Object.entries(vars).map(([name, value]) => [
      name,
      typeof value === "string" ? bindings.text(value) : bindings.json(value as never),
    ]),
  );
}

export default defineConfig(({ mode }) => {
  const local = mode === "development";
  return {
    worker: {
      name: "ama-api",
      entrypoint: "./src/index.ts",
      compatibilityDate: "2026-11-28",
      compatibilityFlags: ["nodejs_compat"],
      workersDev: false,
      domains: ["api.associazionesportivaama.org"],
      // Built-in Workers Logs and Traces (free plan, no external exporter).
      // Low traffic: keep full sampling so every request can be traced.
      observability: {
        enabled: true,
        redactQueryString: true,
        logs: { enabled: true, headSamplingRate: 1, invocationLogs: true, persist: true },
        traces: { enabled: true, headSamplingRate: 1, persist: true },
      },
      env: {
        ...(local ? localVars() : dashboardVars()),
        DB: bindings.d1({
          name: "ama",
          id: local ? LOCAL_DATABASE_ID : process.env.AMA_D1_DATABASE_ID,
        }),
        FORM_RATE_LIMITER: bindings.rateLimit({
          namespace: "1001",
          simple: { limit: 5, period: 60 },
        }),
        EMAIL_QUEUE: bindings.queue({ name: EMAIL_QUEUE }),
      },
      triggers: [
        triggers.queue({
          name: EMAIL_QUEUE,
          deadLetterQueue: DEAD_LETTER_QUEUE,
          maxBatchSize: 1,
          maxRetries: 3,
        }),
        triggers.queue({ name: DEAD_LETTER_QUEUE, maxBatchSize: 1 }),
        triggers.scheduled({ schedule: "*/5 * * * *" }),
      ],
    },
  };
});
