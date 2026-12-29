// Serves a built static app with the Cloudflare assets runtime, so SPA/404 handling
// matches the deployed Worker. Usage: serve-assets.mjs <gest|project> <port>
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import { preview } from "vite-plus";
import { ROOT } from "./cloudflare/config.mjs";
import { resolveLocalBin } from "./local-bin.mjs";

const [app, port] = process.argv.slice(2);
const root = resolve(ROOT, app);
const built = spawnSync(
  process.execPath,
  [resolveLocalBin("cf", "cf", ROOT), "deploy", "./dist", "--dry-run"],
  { cwd: root, stdio: "inherit" },
);
if (built.error) throw built.error;
if (built.status !== 0) process.exit(built.status ?? 1);

process.chdir(root);
const server = await preview({
  root,
  configFile: false,
  plugins: [cloudflare({ inspectorPort: false, remoteBindings: false })],
  preview: { host: "127.0.0.1", port: Number(port), strictPort: true },
});
server.printUrls();
