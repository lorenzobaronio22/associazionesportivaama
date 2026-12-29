#!/usr/bin/env node
// Verified release for one API Worker, two static Workers and the ama D1 database.
import { randomUUID } from "node:crypto";
import { existsSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Cloudflare } from "./cloudflare/client.mjs";
import {
  STATE,
  artifactFingerprint,
  loadInfrastructure,
  sourceFingerprint,
} from "./cloudflare/config.mjs";
import { inventory, validateInventory } from "./cloudflare/inventory.mjs";
import {
  checkSecrets,
  smokeAPI,
  smokeClients,
  validateBuild,
  waitForSmoke,
} from "./cloudflare/release.mjs";
import { installSecrets, missingSecretInputs } from "./cloudflare/provision.mjs";
import { prepare, printPlan, runVP, store } from "./cloudflare.mjs";
import { acquireLock } from "./cloudflare/lock.mjs";

export async function main(flags = process.argv.slice(2)) {
  if (flags.some((flag) => !["--plan"].includes(flag)))
    throw new Error("Use deploy or deploy:plan; the strict verification gate cannot be skipped");
  const infra = loadInfrastructure();
  if (flags.includes("--plan")) {
    printPlan(infra);
    return;
  }
  const source = sourceFingerprint();
  // No remote mutation is allowed until the strict, committed-source gate passes.
  runVP(["run", "verify"]);
  const unchangedSource = () => {
    if (source !== sourceFingerprint())
      throw new Error("Source changed during verification/deployment; inspect before retrying.");
  };
  unchangedSource();
  const cf = await Cloudflare.connect(infra);
  const unlock = acquireLock("deploy");
  const ticketPath = resolve(STATE, "upload.json");
  try {
    const { database, widget } = await prepare(cf, infra);
    unchangedSource();
    const origin = `https://${infra.model.api.hostname}`;
    if (
      (process.env.VITE_API_ORIGIN && process.env.VITE_API_ORIGIN !== origin) ||
      (process.env.PUBLIC_TURNSTILE_SITE_KEY &&
        process.env.PUBLIC_TURNSTILE_SITE_KEY !== widget.sitekey)
    )
      throw new Error(
        "Explicit production build inputs disagree with the declared API/Turnstile widget",
      );
    const buildEnv = cf.deploymentEnv({
      ...process.env,
      VITE_API_ORIGIN: origin,
      PUBLIC_TURNSTILE_SITE_KEY: widget.sitekey,
    });
    runVP(["run", "build"], buildEnv);
    unchangedSource();
    validateBuild(infra, buildEnv);
    const missingInputs = await missingSecretInputs(cf, infra, buildEnv);
    if (missingInputs.length)
      throw new Error(
        `Missing secret inputs for the new ${infra.model.api.name} Worker: ${missingInputs.join(", ")}. Set them in the environment; values are never logged or stored.`,
      );
    const current = validateInventory(infra, await inventory(cf, infra));
    if (
      current.databases.find((db) => db.name === database.name)?.uuid !== database.uuid ||
      current.widgets.find((entry) => entry.name === infra.model.turnstile.name)?.sitekey !==
        widget.sitekey
    )
      throw new Error("Database/widget identity changed; inspect before deployment");
    const existingSecrets = await cf.get(
      cf.accountPath(`/workers/scripts/${infra.model.api.name}/secrets`),
      { allow404: true },
    );
    const secretNames = new Set(
      (existingSecrets ?? [])
        .filter((secret) => secret.type === "secret_text")
        .map((secret) => secret.name),
    );
    const installPendingSecrets = infra.model.api.required_secrets.some(
      (name) => !secretNames.has(name),
    );
    const artifacts = artifactFingerprint();
    const env = { ...buildEnv, AMA_VERIFIED_DEPLOYMENT: randomUUID() };
    const ticket = {
      session: env.AMA_VERIFIED_DEPLOYMENT,
      account: cf.account,
      sitekey: widget.sitekey,
      source,
      artifacts,
      parent: process.pid,
      createdAt: Date.now(),
      database: database.uuid,
      installSecrets: installPendingSecrets,
      allowed: ["api"],
    };
    const unchanged = () => {
      unchangedSource();
      if (artifacts !== artifactFingerprint())
        throw new Error(
          "Build changed during deployment; earlier uploads may have succeeded. Inspect before retrying.",
        );
    };
    try {
      store(ticketPath, ticket);
      runVP(["run", "--filter", infra.model.api.package, "deploy:upload"], env);
      unchanged();
      if (installPendingSecrets) {
        await installSecrets(cf, infra, widget, buildEnv);
        await checkSecrets(cf, infra, database.uuid);
      }
      await waitForSmoke(() => smokeAPI(infra));
      ticket.allowed = infra.model.clients.map((client) => client.directory);
      store(ticketPath, ticket);
      for (const client of infra.model.clients)
        runVP(["run", "--filter", client.directory, "deploy:upload"], env);
      unchanged();
      await waitForSmoke(() => smokeClients(infra));
      validateInventory(infra, await inventory(cf, infra));
      console.log(
        "Deployed one ama-api Worker and two static Workers on the single ama database. No CNAMEs, Pages or legacy redirects.",
      );
    } finally {
      if (existsSync(ticketPath)) unlinkSync(ticketPath);
    }
  } finally {
    unlock();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
