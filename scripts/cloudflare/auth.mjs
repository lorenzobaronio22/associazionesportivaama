// Use supported Wrangler commands, never its credential files. Secret stdout
// is captured in memory only; failures never include stdout/stderr or tokens.
import { spawnSync } from "node:child_process";
import { wranglerCommand } from "./commands.mjs";

export function wranglerJSON(args, env = process.env, run = spawnSync) {
  const command = wranglerCommand("api", [...args, "--json"]);
  const result = run(process.execPath, [command.executable, ...command.args], {
    cwd: command.cwd,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...env,
      CI: "true",
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_HIDE_BANNER: "true",
      WRANGLER_WRITE_LOGS: "false",
      WRANGLER_LOG_SANITIZE: "true",
    },
  });
  if (result.status !== 0)
    throw new Error(
      "Wrangler authentication unavailable. Run npm run cloudflare:login; no credentials were logged.",
    );
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error("Wrangler returned invalid authentication metadata; no output was logged.");
  }
}
