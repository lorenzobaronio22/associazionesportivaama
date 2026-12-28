#!/usr/bin/env node
// One verified Vite+ release. First migration permits an explicit maintenance window.
import { randomUUID } from "node:crypto";
import { existsSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { Cloudflare } from "./cloudflare/client.mjs";
import {
  STATE,
  artifactFingerprint,
  loadInfrastructure,
  sourceFingerprint,
} from "./cloudflare/config.mjs";
import { inventory, validateInventory } from "./cloudflare/inventory.mjs";
import {
  activeRelease,
  checkMigrations,
  checkSecrets,
  smokeAPI,
  smokeClient,
  smokeClients,
  validateBuild,
  waitForSmoke,
} from "./cloudflare/release.mjs";
import { detachForMigration, legacyLayout } from "./cloudflare/migration.mjs";
import { prepare, printPlan, RECEIPT, runVP, store } from "./cloudflare.mjs";
import { acquireLock } from "./cloudflare/lock.mjs";

const ticketPath = resolve(STATE, "upload.json");
async function main() {
  const flags = process.argv.slice(2);
  if (flags.some((flag) => !["--plan", "--migrate", "--confirm=maintenance-window"].includes(flag)))
    throw new Error(
      "Use deploy, deploy:plan or the confirmed deploy:migrate; the strict verification gate cannot be skipped",
    );
  const migrate = flags.includes("--migrate");
  const infra = loadInfrastructure();
  if (flags.includes("--plan")) {
    printPlan(infra);
    return;
  }
  if (migrate && !flags.includes("--confirm=maintenance-window"))
    throw new Error(
      "First deployment migration requires --confirm=maintenance-window; brief client downtime is expected",
    );
  if (!migrate && flags.includes("--confirm=maintenance-window"))
    throw new Error("Maintenance confirmation is only valid with deploy:migrate");
  const cf = new Cloudflare();
  const unlock = acquireLock(migrate ? "deploy:migrate" : "deploy");
  try {
    const { state, database, widget } = await prepare(cf, infra, { permitLegacy: migrate });
    const origin = `https://${infra.model.api.hostname}`;
    if (
      (process.env.VITE_API_ORIGIN && process.env.VITE_API_ORIGIN !== origin) ||
      (process.env.PUBLIC_TURNSTILE_SITE_KEY &&
        process.env.PUBLIC_TURNSTILE_SITE_KEY !== widget.sitekey)
    )
      throw new Error(
        "Explicit production build inputs disagree with the declared API/Turnstile widget",
      );
    const buildEnv = {
      ...process.env,
      VITE_API_ORIGIN: origin,
      PUBLIC_TURNSTILE_SITE_KEY: widget.sitekey,
    };
    const source = sourceFingerprint();
    runVP(["run", "verify"], buildEnv);
    if (source !== sourceFingerprint())
      throw new Error("Source changed during verification; rerun from a stable worktree");
    validateBuild(infra, buildEnv);
    await checkSecrets(cf, infra);
    await checkMigrations(cf, infra, database.uuid);
    const current = validateInventory(
      infra,
      await inventory(cf, infra),
      migrate ? legacyLayout(infra) : undefined,
    );
    if (
      current.databases.find((db) => db.name === database.name)?.uuid !== database.uuid ||
      current.widgets.find((entry) => entry.name === infra.model.turnstile.name)?.sitekey !==
        widget.sitekey
    )
      throw new Error(
        "Database/widget identity changed during verification; inspect before deployment",
      );
    const session = randomUUID();
    const artifacts = artifactFingerprint();
    const env = { ...buildEnv, AMA_VERIFIED_DEPLOYMENT: session };
    const ticket = {
      session,
      source,
      artifacts,
      parent: process.pid,
      createdAt: Date.now(),
      database: database.uuid,
      allowed: ["api"],
    };
    const migration = {
      account: state.account,
      zone: state.zone.id,
      source,
      startedAt: new Date().toISOString(),
      steps: [],
    };
    const migrationPath = resolve(STATE, "migration.json");
    const unchanged = () => {
      if (source !== sourceFingerprint() || artifacts !== artifactFingerprint())
        throw new Error(
          "Source/build changed during deployment. Earlier uploads may have succeeded; inspect before retrying.",
        );
    };
    try {
      store(ticketPath, ticket);
      runVP(["run", "--filter", infra.model.api.name, "deploy:upload"], env);
      unchanged();
      await waitForSmoke(() => smokeAPI(infra));
      if (migrate) {
        store(migrationPath, migration);
        for (const client of infra.model.clients) {
          unchanged();
          migration.steps.push({
            client: client.name,
            hostname: client.hostname,
            status: "started",
          });
          store(migrationPath, migration);
          try {
            await detachForMigration(cf, infra, state.zone.id, client);
            ticket.allowed = [client.directory];
            store(ticketPath, ticket);
            runVP(["run", "--filter", client.directory, "deploy:upload"], env);
            unchanged();
            await waitForSmoke(() => smokeClient(client));
            migration.steps.at(-1).status = "completed";
          } catch (error) {
            migration.steps.at(-1).status = "failed";
            store(migrationPath, migration);
            throw error;
          }
          store(migrationPath, migration);
        }
      } else {
        ticket.allowed = infra.model.clients.map((client) => client.directory);
        store(ticketPath, ticket);
        runVP(["run", "--filter", "gest", "--filter", "project", "deploy:upload"], env);
        unchanged();
        await waitForSmoke(() => smokeClients(infra));
      }
      validateInventory(infra, await inventory(cf, infra));
      const deployments = await activeRelease(cf, infra);
      store(RECEIPT, {
        version: 2,
        account: state.account,
        zone: state.zone.id,
        source,
        artifacts,
        sitekey: widget.sitekey,
        deployments,
        at: new Date().toISOString(),
      });
      if (migrate) {
        migration.status = "completed";
        store(migrationPath, migration);
      }
      console.log(
        "Verified API and static asset Workers deployed on their Custom Domains. No CNAMEs or legacy redirects were created.",
      );
      if (migrate)
        console.log(
          "Migration complete. Verify user sign-in/form delivery, then use the separately confirmed infra:retire to remove unused old Workers.",
        );
    } finally {
      if (existsSync(ticketPath)) unlinkSync(ticketPath);
    }
  } finally {
    unlock();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
