import { dirname, resolve } from "node:path";
import { ROOT } from "./config.mjs";
import { resolveLocalBin } from "../local-bin.mjs";

/** Wrangler normalizes tsconfig against cwd but bundles against the config
 * directory. Keep those directories aligned for generated production configs.
 * Resolve the executable from its actual workspace before changing cwd.
 */
export function wranglerCommand(directory, input) {
  if (!["api", "gest", "project"].includes(directory))
    throw new Error("Unknown Wrangler workspace");
  const workspace = resolve(ROOT, directory);
  const args = [...input];
  const index = args.indexOf("--config");
  let cwd = workspace;
  if (index !== -1) {
    if (!args[index + 1] || args[index + 1].startsWith("--"))
      throw new Error("Wrangler config path is missing");
    args[index + 1] = resolve(workspace, args[index + 1]);
    cwd = dirname(args[index + 1]);
  }
  return { executable: resolveLocalBin("wrangler", "wrangler", workspace), args, cwd };
}
