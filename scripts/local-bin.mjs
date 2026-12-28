import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";

/** Resolve an installed CLI from the calling workspace, without npx/network.
 * A workspace-local version wins; npm's hoisted root version is the fallback.
 * Some packages hide package.json through exports, so locate it from the
 * public entry point instead. Never assume a particular node_modules layout.
 */
export function resolveLocalBin(packageName, binName = packageName, cwd = process.cwd()) {
  const require = createRequire(resolve(cwd, "package.json"));
  let manifestPath;
  try {
    manifestPath = require.resolve(`${packageName}/package.json`);
  } catch (error) {
    if (error.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error;
    let directory = dirname(require.resolve(packageName));
    while (true) {
      const candidate = resolve(directory, "package.json");
      if (
        existsSync(candidate) &&
        JSON.parse(readFileSync(candidate, "utf8")).name === packageName
      ) {
        manifestPath = candidate;
        break;
      }
      const parent = dirname(directory);
      if (parent === directory)
        throw new Error(`Cannot locate installed package ${packageName} from ${cwd}`);
      directory = parent;
    }
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const bin =
    typeof manifest.bin === "string"
      ? binName === basename(packageName)
        ? manifest.bin
        : undefined
      : manifest.bin?.[binName];
  if (!bin) throw new Error(`${packageName} does not expose the ${binName} CLI`);
  const executable = resolve(dirname(manifestPath), bin);
  if (!existsSync(executable))
    throw new Error(`Installed ${binName} CLI is missing: ${executable}`);
  return executable;
}
