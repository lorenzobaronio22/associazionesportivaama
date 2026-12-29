#!/usr/bin/env node
// One backend Worker, two asset-only Workers, no retired deploy entry points.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadInfrastructure } from "./cloudflare/config.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packages = [
  ["api", "ama-api"],
  ["gest", "gest"],
  ["project", "project"],
];
const workspace = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const lock = JSON.parse(readFileSync(resolve(root, "package-lock.json"), "utf8"));
const folders = packages.map(([folder]) => folder);
if (!workspace.private || JSON.stringify(workspace.workspaces) !== JSON.stringify(folders))
  throw new Error("Expected one private npm workspace containing api, gest and project.");
if (
  lock.name !== workspace.name ||
  JSON.stringify(lock.packages[""].workspaces) !== JSON.stringify(folders)
)
  throw new Error("The root lockfile must describe the same npm workspaces.");
const toolchain = JSON.parse(
  readFileSync(resolve(root, "node_modules/vite-plus/package.json"), "utf8"),
);
if (
  workspace.devDependencies["vite-plus"] !== toolchain.version ||
  lock.packages["node_modules/vite-plus"].version !== toolchain.version
)
  throw new Error("Pin the installed Vite+ version in the manifest and root lockfile.");
for (const name of ["vite", "vitest"]) {
  if (workspace.overrides[name] !== toolchain.dependencies[name])
    throw new Error(`The ${name} override must match Vite+'s bundled version.`);
}
const tooling = (await import(pathToFileURL(resolve(root, "vite.config.ts")).href)).default;
if (tooling.run?.cache !== false)
  throw new Error("Keep verification, deployment, D1 and dev tasks uncached.");
for (const [folder, expectedName] of packages) {
  const manifest = JSON.parse(readFileSync(resolve(root, folder, "package.json"), "utf8"));
  if (existsSync(resolve(root, folder, "package-lock.json")))
    throw new Error(`${folder}: use the root workspace lockfile, not an independent lockfile.`);
  const entry = lock.packages[folder];
  const link = lock.packages[`node_modules/${expectedName}`];
  if (
    !entry ||
    manifest.name !== expectedName ||
    (entry.name ?? folder) !== expectedName ||
    !link?.link ||
    link.resolved !== folder
  )
    throw new Error(`${folder}: expected workspace package and link named ${expectedName}`);
  for (const command of ["dev", "build", "verify", "deploy"]) {
    if (!manifest.scripts[command]) throw new Error(`${folder}: missing ${command} script`);
  }
}
for (const path of [
  "iam-app",
  "projects",
  "project/site",
  "gest/worker",
  "gest/drizzle",
  "gest/functions",
  "project/functions",
  "gest/scripts/prepare-pages.mjs",
  "gest/public/_redirects",
  "project/public/_redirects",
  "scripts/cloudflare/routing.mjs",
  "api/forms/migrations",
  "api/forms/migrations.checksums.json",
  "api/scripts/check-form-migrations.mjs",
]) {
  if (existsSync(resolve(root, path)))
    throw new Error(`Retired server/deploy entry point still exists: ${path}`);
}
const config = readFileSync(resolve(root, "api/wrangler.jsonc"), "utf8");
if (!config.includes('"api.associazionesportivaama.org"') || config.includes('"assets"')) {
  throw new Error("The API must own the API domain only, with no static client asset binding.");
}
const vite = readFileSync(resolve(root, "gest/vite.config.ts"), "utf8");
if (vite.includes("@cloudflare/vite-plugin"))
  throw new Error("The static Gest client must not include a Worker build plugin.");
const title = readFileSync(resolve(root, "gest/index.html"), "utf8");
if (!title.includes("<title>Gest · Gestione associazione</title>"))
  throw new Error("The management client must use the Gest app name.");
loadInfrastructure(root);
console.log(
  "ok: one API Worker (ama-api), two asset-only Workers, one ama database and uncached Vite+ tooling",
);
