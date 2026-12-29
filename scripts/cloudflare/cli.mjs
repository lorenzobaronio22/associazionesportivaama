import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { ROOT } from "./config.mjs";
import { resolveLocalBin } from "../local-bin.mjs";

/** Runs the installed `cf` from a workspace. stdin is closed so cf never prompts.
 * With `capture`, output is returned instead of printed (it can contain data).
 */
export function runCF(directory, args, env = process.env, { capture = false } = {}) {
  const result = spawnSync(process.execPath, [resolveLocalBin("cf", "cf", ROOT), ...args], {
    cwd: resolve(ROOT, directory),
    env: { ...env, CF_SEND_TELEMETRY: "false" },
    stdio: capture ? ["ignore", "pipe", "pipe"] : ["ignore", "inherit", "inherit"],
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`cf ${args.slice(0, 3).join(" ")} failed in ${directory} (exit ${result.status})`);
  return result.stdout;
}
