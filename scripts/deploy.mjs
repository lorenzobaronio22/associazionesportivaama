#!/usr/bin/env node
// Verified release; first migration also provisions infrastructure explicitly.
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
  activeRelease,
  checkMigrations,
  checkSecrets,
  smokeAPI,
  smokeClient,
  smokeClients,
  validateBuild,
  waitForSmoke,
} from "./cloudflare/release.mjs";
import { provision, migrateDatabases } from "./cloudflare/provision.mjs";
import { detachForMigration, legacyLayout } from "./cloudflare/migration.mjs";
import { prepare, printPlan, RECEIPT, runVP, runWrangler, store } from "./cloudflare.mjs";
import { acquireLock } from "./cloudflare/lock.mjs";

export async function main(flags = process.argv.slice(2)) {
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
  const source = sourceFingerprint();
  // No remote mutation is allowed until the strict, committed-source gate passes.
  runVP(["run", "verify"]);
  const unchangedSource = () => {
    if (source !== sourceFingerprint())
      throw new Error("Source changed during verification/deployment; inspect before retrying.");
  };
  unchangedSource();
  const cf = await Cloudflare.connect(infra);
  const unlock = acquireLock(migrate ? "deploy:migrate" : "deploy");
  const ticketPath = resolve(STATE, "upload.json");
  try {
    const { state, database, widget } = migrate
      ? await provision(cf, infra, runWrangler)
      : await prepare(cf, infra);
    if (migrate) await migrateDatabases(cf, infra, database, runWrangler);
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
      throw new Error("Database/widget identity changed; inspect before deployment");
    const artifacts = artifactFingerprint();
    const env = { ...buildEnv, AMA_VERIFIED_DEPLOYMENT: randomUUID() };
    const ticket = {
      session: env.AMA_VERIFIED_DEPLOYMENT,
      account: cf.account,
      migrate,
      sitekey: widget.sitekey,
      source,
      artifacts,
      parent: process.pid,
      createdAt: Date.now(),
      database: database.uuid,
      allowed: ["api"],
    };
    const migration = {
      account: cf.account,
      zone: state.zone.id,
      source,
      startedAt: new Date().toISOString(),
      steps: [],
    };
    const migrationPath = resolve(STATE, "migration.json");
    const unchanged = () => {
      unchangedSource();
      if (artifacts !== artifactFingerprint())
        throw new Error(
          "Build changed during deployment; earlier uploads may have succeeded. Inspect before retrying.",
        );
    };
    const journal = async (client, action) => {
      migration.steps.push({ client: client.name, hostname: client.hostname, status: "started" });
      store(migrationPath, migration);
      try {
        await action();
        migration.steps.at(-1).status = "completed";
      } catch (error) {
        migration.steps.at(-1).status = "failed";
        store(migrationPath, migration);
        throw error;
      }
      store(migrationPath, migration);
    };
    try {
      // The backend is the SAME Worker as old Gest. Free that old domain before
      // replacing its mixed UI/API code, never delete/recreate its Worker/secrets.
      if (migrate)
        await journal(infra.model.clients[0], () =>
          detachForMigration(cf, infra, state.zone.id, infra.model.clients[0]),
        );
      unchanged();
      store(ticketPath, ticket);
      runVP(["run", "--filter", infra.model.api.package, "deploy:upload"], env);
      unchanged();
      await waitForSmoke(() => smokeAPI(infra));
      if (migrate) {
        for (const client of infra.model.clients) {
          await journal(client, async () => {
            unchanged();
            // Gest is already free; its no-op recheck also catches owner drift.
            await detachForMigration(cf, infra, state.zone.id, client);
            ticket.allowed = [client.directory];
            store(ticketPath, ticket);
            runVP(["run", "--filter", client.directory, "deploy:upload"], env);
            unchanged();
            await waitForSmoke(() => smokeClient(client));
          });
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
        account: cf.account,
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
        "Existing iam-app API and static Workers deployed. Auth/Resend/signup bindings preserved; no CNAMEs, key resets or legacy redirects.",
      );
      if (migrate)
        console.log(
          "Verify real users and form delivery, then separately confirm infra:retire for projects-site/projects-api only.",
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
